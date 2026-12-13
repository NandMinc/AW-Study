// A stand-in AiBackend for tests and for building screens: answers instantly from the slide text,
// sends nothing anywhere, costs nothing. It records every request, and can be told to fail.
import type { Level, Topic } from '../types/box';
import {
  AiError,
  type AiBackend,
  type AiErrorCode,
  type AiStatus,
  type ChatRequest,
  type ChatResult,
  type GradeManyRequest,
  type GradeManyResult,
  type GradeRequest,
  type MadeQuestion,
  type MadeQuestionsResult,
  type MakeQuestionsRequest,
  type MapTopicsRequest,
  type MapTopicsResult,
  type PageReadingResult,
  type ReadPageRequest,
  type WrittenQuestion,
  type WrittenRequest,
} from './backend';

export type FakeCall =
  | { job: 'status' }
  | { job: 'makeQuestions'; request: MakeQuestionsRequest }
  | { job: 'makeWrittenQuestions'; request: WrittenRequest }
  | { job: 'gradeAnswer'; request: GradeRequest }
  | { job: 'gradeMany'; request: GradeManyRequest }
  | { job: 'chat'; request: ChatRequest }
  | { job: 'readPage'; request: ReadPageRequest }
  | { job: 'mapTopics'; request: MapTopicsRequest };

export class FakeAiBackend implements AiBackend {
  readonly calls: FakeCall[] = [];
  /** Set to make the next calls fail with this error code. */
  failWith: AiErrorCode | null = null;
  /** Questions written so far: numbers each one, so the fake never repeats itself (a real model avoids repeats). */
  private written = 0;

  async status(): Promise<AiStatus> {
    this.record({ job: 'status' });
    return { email: 'student@example.com', usedToday: this.calls.filter((c) => c.job !== 'status').length, dailyLimit: 200 };
  }

  /** `count` questions over the slides with text: with a `mix`, its levels and short answers in that order; without, level 2. */
  async makeQuestions(request: MakeQuestionsRequest): Promise<MadeQuestionsResult> {
    this.record({ job: 'makeQuestions', request });
    const pages = request.pages.filter((p) => p.text.trim() !== '');
    if (pages.length === 0) throw new AiError('unavailable', 'Nothing to ask about.');
    const kinds: (Level | 'short')[] = request.mix
      ? [...request.mix.choice.flatMap((n, i) => Array<Level>(n).fill((i + 1) as Level)), ...Array<'short'>(request.mix.short).fill('short')]
      : Array<Level>(request.count).fill(2);
    const questions = kinds.map((kind, i): MadeQuestion => {
      const page = pages[i % pages.length]!;
      const fact = firstWords(page.text);
      if (kind === 'short') {
        return { form: 'short', level: 3, question: `Question ${++this.written}: explain “${fact}” in a sentence.`, points: [fact.toLowerCase()], page: page.page, explanation: `It says “${fact}”.` };
      }
      return {
        form: 'choice',
        level: kind,
        question: `Question ${++this.written}: which is on the slide that says “${fact}”?`,
        options: [fact, `Not ${fact}`, `Neither (${i + 1})`, `Both (${i + 1})`],
        answer: 0,
        page: page.page,
        explanation: `Slide ${page.page} says “${fact}”.`,
      };
    });
    return { questions, usage: [{ kind: 'practice-set', model: 'claude-sonnet-5-5', tokensIn: 2000, tokensOut: 400, ms: 20, calls: 1 }] };
  }

  async makeWrittenQuestions(request: WrittenRequest): Promise<WrittenQuestion[]> {
    this.record({ job: 'makeWrittenQuestions', request });
    const pages = request.pages.filter((p) => p.text.trim() !== '');
    if (pages.length === 0) throw new AiError('unavailable', 'Nothing to ask about.');
    return Array.from({ length: request.count }, (_, i) => {
      const page = pages[i % pages.length]!;
      const fact = firstWords(page.text);
      return { question: `Explain what slide ${page.page} says (${i + 1}).`, points: [fact.toLowerCase()], page: page.page };
    });
  }

  async gradeAnswer(request: GradeRequest) {
    this.record({ job: 'gradeAnswer', request });
    const answer = request.answer.toLowerCase();
    const mark = request.points.filter((p) => answer.includes(p.toLowerCase())).length;
    return { mark, outOf: request.points.length, feedback: mark === request.points.length ? 'All there.' : 'Some points are missing.' };
  }

  /** Like gradeAnswer, one per item: a point is made when the answer contains it. */
  async gradeMany(request: GradeManyRequest): Promise<GradeManyResult> {
    this.record({ job: 'gradeMany', request });
    const grades = request.items.map((item) => {
      const answer = item.answer.toLowerCase();
      const mark = item.points.filter((p) => answer.includes(p.toLowerCase())).length;
      return { mark, outOf: item.points.length, feedback: mark === item.points.length ? 'All there.' : 'Some points are missing.' };
    });
    return { grades, usage: [{ kind: 'mark', model: 'claude-sonnet-5-5', tokensIn: 800, tokensOut: 120, ms: 10, calls: 1 }] };
  }


  /** Answers the student's last turn by quoting it, saying which option was right (or the first point). */
  async chat(request: ChatRequest): Promise<ChatResult> {
    this.record({ job: 'chat', request });
    const last = request.turns.at(-1)!.text;
    const right = request.form === 'choice' ? request.options[request.answer] : request.points[0]!;
    return {
      text: `About “${firstWords(last)}”: the answer is “${right}”. Reply ${Math.ceil(request.turns.length / 2)}.`,
      usage: [{ kind: 'ask', model: 'claude-sonnet-5-5', tokensIn: 500, tokensOut: 50, ms: 10, calls: 1 }],
    };
  }

  async readPage(request: ReadPageRequest): Promise<PageReadingResult> {
    this.record({ job: 'readPage', request });
    return { model: 'claude-haiku-5-5', reading: { pictureText: 'Words from the picture.', figures: [{ label: 'Figure 1', description: 'A fake figure.' }], kinds: ['diagram'], decorativeOnly: false }, usage: [{ kind: 'read', model: 'claude-haiku-5-5', tokensIn: 1500, tokensOut: 100, ms: 10, calls: 1 }] };
  }

  /**
   * Keeps every existing topic as it was (its pages still in the class's files), and adds one topic for each file sent
   * that no topic comes from yet, covering its pages with text, after the existing ones. Ids are fresh UUIDs.
   */
  async mapTopics(request: MapTopicsRequest): Promise<MapTopicsResult> {
    this.record({ job: 'mapTopics', request });
    const present = new Set(request.present);
    const kept = request.existing
      .map((t) => ({ ...t, sources: t.sources.filter((s) => present.has(s.fileId)), mergedFrom: [], splitFrom: null }))
      .filter((t) => t.sources.length > 0);
    const covered = new Set(kept.flatMap((t) => t.sources.map((s) => s.fileId)));
    const added: Topic[] = request.files
      .filter((f) => !covered.has(f.id))
      .map((f) => ({ f, pages: f.pages.filter((p) => p.text.trim() !== '') }))
      .filter(({ pages }) => pages.length > 0)
      .map(({ f, pages }) => ({
        id: crypto.randomUUID(),
        name: `Topic from ${f.title}`.slice(0, 120),
        summary: firstWords(pages[0]!.text) || 'What this file covers.',
        position: 0,
        positionHint: '',
        difficulty: 0.5,
        sources: pages.map((p) => ({ fileId: f.id, page: p.page })),
        mergedFrom: [],
        splitFrom: null,
      }));
    const topics = [...kept, ...added].map((t, position) => ({ ...t, position }));
    if (topics.length === 0) throw new AiError('unavailable', 'Nothing to map.');
    return {
      map: { mode: request.mode, topics, retired: [], fileIds: [...request.present] },
      usage: [{ kind: 'map-topics', model: 'claude-sonnet-5-5', tokensIn: 1_000, tokensOut: 100, ms: 10, calls: 1 }],
    };
  }

  private record(call: FakeCall) {
    this.calls.push(call);
    if (this.failWith) throw new AiError(this.failWith, `Fake failure: ${this.failWith}.`);
  }
}

function firstWords(text: string): string {
  return text.trim().split(/\s+/).slice(0, 6).join(' ');
}
