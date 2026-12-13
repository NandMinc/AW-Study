// Studying end to end (#209, #210): files added, the class mapped and its practice sets written through the AI helper
// (answered here by a fake one, so no usage is spent and nothing leaves the test), then a quiz with Ask Claude and its
// short answers marked at the end, and Give exam, including writing questions for a topic that had none. Without an
// account the work runs in the app, in the background (src/ui/ai-work.ts).
import { makePdf } from '../../src/viewer/test-pdf';
import { addClass, classRow, watchProblems } from './class-helpers';
import { expect, test, type Page } from './fixtures';
import { openUnlocked } from './lock-helpers';

test.use({ serviceWorkers: 'block' }); // Playwright's routing doesn't see a service worker's requests

const pdf = (week: number) =>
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
async function fakeHelper(page: Page, refuse: { set: ((pages: string) => boolean) | null } = { set: null }) {
  const jobs: string[] = [];
  let n = 0;
  await page.route('**/ai/**', async (route) => {
    const job = new URL(route.request().url()).pathname.replace(/^\/ai\//, '');
    jobs.push(job);
    const body = (route.request().postDataJSON() ?? {}) as Body;
    const usage = [{ kind: job, model: 'claude-haiku-5-5', tokensIn: 10, tokensOut: 5, ms: 1, calls: 1 }];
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
async function answerAll(page: Page, question: string, next: RegExp) {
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

test('a class is read and mapped after an upload, then quizzed, with Ask Claude and short answers marked', async ({ page }) => {
  const problems = await watchProblems(page);
  // Week 2's first set fails at first, so the class is ready on Week 1 alone; after the quiz it's written
  const refuse = { set: (pages: string) => pages.includes('Week 2') } as { set: ((pages: string) => boolean) | null };
  const jobs = await fakeHelper(page, refuse);
  await openUnlocked(page);
  await addClass(page, 'Biology');
  await classRow(page, 'Biology').getByRole('link', { name: 'Biology', exact: true }).click();
  expect(jobs).toEqual([]); // opening screens sends nothing

  await page.getByLabel('Add files').setInputFiles([
    { name: 'Week 1.pdf', mimeType: 'application/pdf', buffer: pdf(1) },
    { name: 'Week 2.pdf', mimeType: 'application/pdf', buffer: pdf(2) },
  ]);
  // Mapped, its first practice set written, and the class ready without leaving the screen
  await expect(page.getByRole('link', { name: 'Start a quiz' })).toBeVisible();
  await expect(page.getByTestId('work-problem')).toBeVisible();
  expect(jobs[0]).toBe('map');
  expect(jobs).toContain('questions');

  refuse.set = null;
  await page.getByRole('link', { name: 'Start a quiz' }).click();
  const question = page.getByTestId('quiz-question');
  await expect(question).toBeVisible();
  const box = question.locator('textarea');
  if (await box.isVisible()) {
    await box.fill('It lowers activation energy.');
    await page.getByRole('button', { name: /Next question|See your score/ }).click();
  }
  // A choice answered: its feedback, then a chat about it
  await page.getByTestId('quiz-question').getByRole('button', { name: /Right \d+/ }).click();
  await expect(page.getByTestId('quiz-feedback')).toContainText('Right.');
  await page.getByRole('button', { name: 'Ask Claude about this question' }).click();
  const chat = page.getByRole('region', { name: 'Ask Claude' });
  await chat.getByLabel('Your question').fill('Why is that the answer?');
  await chat.getByRole('button', { name: 'Send' }).click();
  await expect(chat.getByRole('list', { name: 'Chat' })).toContainText('It lowers the energy needed');
  await page.getByRole('button', { name: /Next question|See your score/ }).click();

  await answerAll(page, 'quiz-question', /Next question|See your score/);
  await expect(page.getByTestId('quiz-score')).toContainText('right (100%)');
  // Ending the quiz wrote what the class needs next: Week 2's first set, so Give exam can now pick it
  await page.getByRole('link', { name: 'Back to Biology' }).click();
  await expect(page.getByTestId('work-problem')).toHaveCount(0);
  await page.getByRole('link', { name: 'Give exam' }).click();
  await expect(page.getByRole('checkbox', { name: 'Week 2' })).toBeEnabled();
  // Everything sent went to the helper, for a job the student's actions started
  expect([...new Set(jobs)].sort()).toEqual(['chat', 'map', 'questions', 'read', ...(jobs.includes('grade-many') ? ['grade-many'] : [])].sort());
  expect(await problems()).toEqual([]);
});

test('Give exam writes questions for a topic that had none when asked, then gives the exam on both', async ({ page }) => {
  const problems = await watchProblems(page);
  const refuse = { set: (pages: string) => pages.includes('Week 2') } as { set: ((pages: string) => boolean) | null };
  const jobs = await fakeHelper(page, refuse);
  await openUnlocked(page);
  await addClass(page, 'Chemistry');
  await classRow(page, 'Chemistry').getByRole('link', { name: 'Chemistry', exact: true }).click();
  await page.getByLabel('Add files').setInputFiles([
    { name: 'Week 1.pdf', mimeType: 'application/pdf', buffer: pdf(1) },
    { name: 'Week 2.pdf', mimeType: 'application/pdf', buffer: pdf(2) },
  ]);
  // Week 2's set couldn't be written: the class is ready on Week 1, and says what went wrong
  await expect(page.getByRole('link', { name: 'Give exam' })).toBeVisible();
  await expect(page.getByTestId('work-problem')).toContainText('Claude couldn’t read this class’s files');

  await page.getByRole('link', { name: 'Give exam' }).click();
  const picker = page.getByRole('form', { name: 'Choose the topics' });
  const week2 = picker.getByRole('checkbox', { name: 'Week 2' });
  await expect(week2).toBeDisabled();
  refuse.set = null;
  await picker.getByRole('button', { name: 'Write questions for the topic without any' }).click();
  await expect(week2).toBeEnabled();
  await week2.check();
  await expect(picker.getByRole('checkbox', { name: 'All topics' })).toBeChecked();
  await picker.getByRole('button', { name: 'Start the exam' }).click();

  await answerAll(page, 'exam-question', /Next question|Finish the exam/);
  await expect(page.getByTestId('quiz-score')).toContainText('right (100%)');
  expect(jobs.filter((j) => !['map', 'read', 'questions', 'grade-many'].includes(j))).toEqual([]);
  expect(await problems()).toEqual([]);
});
