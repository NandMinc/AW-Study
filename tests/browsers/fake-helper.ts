// A fake AI helper for browser tests that take a class through the AI's jobs (#209, #211): it answers map, read,
// questions, grade-many and chat as the real helper would, so no usage is spent and nothing leaves the test. Specs
// using it block service workers (Playwright's routing doesn't see a service worker's requests).
import { makePdf } from '../../src/viewer/test-pdf';
import { expect, type Page } from './fixtures';

/** A two-page PDF for week `week`. */
export const pdf = (week: number) =>
  Buffer.from(makePdf(Array.from({ length: 2 }, (_, i) => ({ title: `Week ${week} slide ${i + 1}`, body: `Week ${week}: enzymes lower activation energy, point ${i + 1}.` }))));

interface Body {
  files?: { id: string; title: string; pages: { page: number; text: string }[] }[];
  present?: string[];
  existing?: { id: string; position: number }[];
  pages?: { page: number; text: string }[];
  mix?: { choice: [number, number, number]; short: number };
  items?: { points: string[] }[];
}

/** A fake AI helper: every job it was asked for, by name; `refuse` makes it refuse a practice set for some pages. */
export async function fakeHelper(page: Page, refuse: { set: ((pages: string) => boolean) | null } = { set: null }) {
  const jobs: string[] = [];
  let n = 0;
  await page.route('**/ai/**', async (route) => {
    const job = new URL(route.request().url()).pathname.replace(/^\/ai\//, '');
    jobs.push(job);
    const body = (route.request().postDataJSON() ?? {}) as Body;
    // Usage as the helper names its kinds (helper/usage.mjs), 10 tokens in and 5 out each
    const kind = ({ map: 'map-topics', questions: 'practice-set', 'grade-many': 'mark', chat: 'ask', read: 'read' } as Record<string, string>)[job];
    const usage = [{ kind, model: 'claude-haiku-5-5', tokensIn: 10, tokensOut: 5, ms: 1, calls: 1 }];
    const reply = (value: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(value) });
    if (job === 'map') {
      const kept = body.existing ?? [];
      const added = body.files!.map((f, i) => ({
        id: `topic-${f.id}`,
        name: f.title,
        summary: `What ${f.title} covers.`,
        position: kept.length + i,
        positionHint: '',
        difficulty: 0.4,
        sources: f.pages.map((p) => ({ fileId: f.id, page: p.page })),
        mergedFrom: [],
        splitFrom: null,
      }));
      return reply({ topics: [...kept, ...added], retired: [], fileIds: body.present, usage });
    }
    if (job === 'questions') {
      const text = body.pages!.map((p) => p.text).join(' ');
      if (refuse.set?.(text)) return reply({ questions: [], usage });
      const at = body.pages![0]!.page;
      const mix = body.mix ?? { choice: [0, 4, 0], short: 0 };
      const questions = [
        ...mix.choice.flatMap((count, level) =>
          Array.from({ length: count }, () => {
            n++;
            return { form: 'choice', level: level + 1, question: `Question ${n} on ${text.slice(0, 6)}?`, options: [`Right ${n}`, `Wrong ${n}a`, `Wrong ${n}b`, `Wrong ${n}c`], answer: 0, page: at, explanation: `Because of point ${n}.` };
          }),
        ),
        ...Array.from({ length: mix.short }, () => {
          n++;
          return { form: 'short', question: `Explain idea ${n}.`, points: ['Lowers activation energy'], page: at, explanation: '' };
        }),
      ];
      return reply({ questions, usage });
    }
    // A page drawn as a picture is read first (src/ai/practice.ts needsStrongRead): nothing on it but its text
    if (job === 'read') return reply({ model: 'claude-haiku-5-5', reading: { pictureText: '', figures: [], kinds: ['text'], decorativeOnly: true }, usage });
    if (job === 'grade-many') return reply({ marks: body.items!.map((i) => ({ mark: i.points.length, outOf: i.points.length, feedback: 'Well put.' })), usage });
    if (job === 'chat') return reply({ text: 'It lowers the energy needed to start the reaction.', usage });
    return route.fulfill({ status: 404, body: '{}' });
  });
  return jobs;
}

/** Answers what's on screen until the end: the right option, or a sentence for a short answer. */
export async function answerAll(page: Page, question: string, next: RegExp) {
  for (let i = 0; i < 45; i++) {
    const shown = page.getByTestId(question);
    await expect(shown.or(page.getByTestId('quiz-done'))).toBeVisible();
    if (await page.getByTestId('quiz-done').isVisible()) return;
    const box = shown.locator('textarea');
    if (await box.isVisible()) await box.fill('It lowers activation energy.');
    else await shown.getByRole('button', { name: /Right \d+/ }).click();
    await page.getByRole('button', { name: next }).click();
  }
  throw new Error('never ended');
}
