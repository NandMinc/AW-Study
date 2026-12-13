// Practice sets (#204, src/ai/practice.ts): which topics need questions (first sets in the lookahead, refills after a
// quiz), what's sent for a topic, what comes back as practice questions, and writing them now with the fake AI against
// a real in-memory store.
import 'fake-indexeddb/auto';
import { fileURLToPath } from 'node:url';
import { GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setPdfAssetBase } from '../viewer/pdf';
import { graphDrawing, makePdf } from '../viewer/test-pdf';
import { LOOKAHEAD, NEW_PER_QUIZ, PRACTICE } from '../box/rules';
import { openStudyStore, type StudyStore } from '../db/store';
import { fakePdf, testPages } from '../db/test-helpers';
import type { Attempt, ChoiceQuestion, Course, Level, PracticeQuestion, ShortQuestion, Topic, TopicMap } from '../types/box';
import type { MadeQuestion } from './backend';
import { FakeAiBackend } from './fake';
import { needsStrongRead, practiceNeeds, practiceRequest, topicPages, toQuestionInputs, writePracticeNow } from './practice';
import type { FilePage, PageReading } from '../types/box';

beforeAll(() => {
  GlobalWorkerOptions.workerSrc = new URL('../../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs', import.meta.url).href;
  setPdfAssetBase(fileURLToPath(new URL('../../node_modules/pdfjs-dist/', import.meta.url)));
});

const topic = (id: string, position: number, sources = [{ fileId: 'f1', page: position + 1 }]): Topic => ({
  id,
  name: `Topic ${id}`,
  summary: `About ${id}.`,
  position,
  positionHint: '',
  difficulty: 0.5,
  sources,
  mergedFrom: [],
  splitFrom: null,
});
const mapOf = (...topics: Topic[]): TopicMap => ({ id: 'topics-c1', courseId: 'c1', version: 1, mode: 'full', topics, retired: [], fileIds: ['f1'], madeAt: '2026-12-12T00:00:00Z' });
let qn = 0;
const q = (topicId: string, level: Level, extra: Partial<ChoiceQuestion> = {}): PracticeQuestion => ({
  id: `q${++qn}`,
  courseId: 'c1',
  topicId,
  level,
  form: 'choice',
  question: `Question ${qn}?`,
  options: ['a', 'b', 'c', 'd'],
  answer: 0,
  explanation: '',
  sources: [{ fileId: 'f1', page: 1 }],
  variantOf: null,
  createdAt: '2026-12-12T00:00:00Z',
  retiredAt: null,
  flag: null,
  ...extra,
});
const shortQ = (topicId: string): ShortQuestion => ({ ...(q(topicId, 3) as ChoiceQuestion), form: 'short', level: 3, points: ['one'] }) as unknown as ShortQuestion;
const attempt = (answered: PracticeQuestion[]): Attempt =>
  ({
    id: 'a1',
    courseId: 'c1',
    profile: 'quiz',
    startedAt: '2026-12-12T09:55:00Z',
    finishedAt: '2026-12-12T10:00:00Z',
    answers: answered.map((x) => ({ form: 'choice', questionId: x.id, topicId: x.topicId, level: x.level, chosen: 0, right: true, ms: 1 })),
  }) as unknown as Attempt;
/** Looked at two hours after that quiz, in UTC. */
const WHEN = { now: new Date('2026-12-12T12:00:00Z'), timeZone: 'UTC' };
const NOW = WHEN.now.toISOString();
/** A full first set for a topic: PRACTICE.choice at levels 1-3 and PRACTICE.short. */
const fullSet = (topicId: string) => [
  ...[1, 2, 3].flatMap((l) => Array.from({ length: PRACTICE.choice[l - 1]! }, () => q(topicId, l as Level))),
  ...Array.from({ length: PRACTICE.short }, () => shortQ(topicId)),
];

describe('which topics need questions', () => {
  it('nothing before the class has a map', () => {
    expect(practiceNeeds(null, [], [], WHEN)).toEqual([]);
  });

  it('first sets for the frontier’s lookahead, in course order; those it brings in now are needed now', () => {
    const map = mapOf(topic('t3', 2), topic('t1', 0), topic('t2', 1), topic('t4', 3), topic('t5', 4));
    const needs = practiceNeeds(map, [], [], WHEN);
    expect(needs.map((n) => n.topicId)).toEqual(['t1', 't2', 't3'].slice(0, LOOKAHEAD));
    expect(needs[0]).toEqual({ topicId: 't1', reason: 'first', mix: { choice: PRACTICE.choice, short: PRACTICE.short }, variantOf: { 1: [], 2: [], 3: [] }, neededBy: NOW });
    // The frontier brings NEW_PER_QUIZ in now: the rest of the lookahead waits for the next batch
    expect(needs.map((n) => n.neededBy)).toEqual(needs.map((_, i) => (i < NEW_PER_QUIZ ? NOW : null)));
  });

  it('an exam’s topics with no questions come first and are needed now, even past the lookahead (#210)', () => {
    const map = mapOf(topic('t1', 0), topic('t2', 1), topic('t3', 2), topic('t4', 3), topic('t5', 4));
    const needs = practiceNeeds(map, fullSet('t2'), [], { ...WHEN, priority: ['t5', 't2', 'gone'] });
    expect(needs.map((n) => [n.topicId, n.neededBy])).toEqual([
      ['t5', NOW], // first, though past the lookahead
      ['t1', NOW],
      ['t3', null],
    ]); // t2 has its set already; 'gone' isn't in the map
  });

  it('moves on only as the student does: a started topic leaves the lookahead, the next comes in', () => {
    const map = mapOf(topic('t1', 0), topic('t2', 1), topic('t3', 2), topic('t4', 3));
    const sets = [...fullSet('t1'), ...fullSet('t2'), ...fullSet('t3')];
    // Written but not started: nothing more
    expect(practiceNeeds(map, sets, [], WHEN)).toEqual([]);
    // t1 started (one question answered): t4 comes into the lookahead
    const one = sets.find((x) => x.topicId === 't1' && x.level === 1)!;
    expect(practiceNeeds(map, sets, [attempt([one])], WHEN).map((n) => [n.topicId, n.reason])).toEqual([['t4', 'first']]);
  });

  it('refills a level with too few unseen questions, as variants of the seen ones, oldest first', () => {
    const map = mapOf(topic('t1', 0));
    const set = fullSet('t1');
    const level1 = set.filter((x) => x.level === 1); // 4
    const seen = level1.slice(0, 2); // 2 unseen left: below 3
    const [need] = practiceNeeds(map, set, [attempt(seen)], WHEN);
    expect(need).toMatchObject({ topicId: 't1', reason: 'refill', mix: { choice: [2, 0, 0], short: 0 }, variantOf: { 1: seen.map((x) => x.id), 2: [], 3: [] } });
    // Needed by the topic's next review (FSRS's due date after that quiz), or now once that has passed
    expect(need!.neededBy! > NOW).toBe(true);
    const [later] = practiceNeeds(map, set, [attempt(seen)], { ...WHEN, now: new Date('2027-06-01T00:00:00Z') });
    expect(later!.neededBy).toBe('2027-06-01T00:00:00.000Z');
    // Exactly the threshold left unseen (3): no refill yet
    expect(practiceNeeds(map, set, [attempt(level1.slice(0, 1))], WHEN)).toEqual([]);
  });

  it('counts level 3’s short answer, and leaves out retired and flagged questions', () => {
    const map = mapOf(topic('t1', 0));
    const set = fullSet('t1');
    // Level 3 has 3 choice + 1 short = 4 unseen: fine. Retire one and flag one: 2 left, below 3
    const l3 = set.filter((x) => x.level === 3 && x.form === 'choice');
    l3[0]!.retiredAt = '2026-12-12T00:00:00Z';
    l3[1]!.flag = 'wrong-answer';
    const [need] = practiceNeeds(map, set, [], WHEN);
    expect(need?.mix).toEqual({ choice: [0, 0, 2], short: 0 });
  });
});

describe('which pages want a strong read first', () => {
  const page = (sort: FilePage['sort']): FilePage => ({ page: 1, text: 'x', sort, fingerprint: { text: 't', look: 'l' } });
  const reading = (model: string, kinds: PageReading['kinds'], decorativeOnly = false) => ({ model, kinds, decorativeOnly }) as PageReading;
  it('a picture page not read yet, or one Haiku read that holds hard content', () => {
    expect(needsStrongRead(page('pictures'))).toBe(true);
    expect(needsStrongRead(page('pictures'), reading('claude-haiku-5-5', ['graph']))).toBe(true);
    expect(needsStrongRead(page('pictures'), reading('claude-haiku-5-5', ['diagram', 'chemistry']))).toBe(true);
  });
  it('not a text page, Sonnet’s reading, easy content or decoration', () => {
    expect(needsStrongRead(page('text'))).toBe(false);
    expect(needsStrongRead(page('blank'))).toBe(false);
    expect(needsStrongRead(page('pictures'), reading('claude-sonnet-5-5', ['graph']))).toBe(false);
    expect(needsStrongRead(page('pictures'), reading('claude-haiku-5-5', ['diagram', 'text']))).toBe(false);
    expect(needsStrongRead(page('pictures'), reading('claude-haiku-5-5', ['graph'], true))).toBe(false);
  });
});

describe('what goes to the AI and what comes back', () => {
  const pages = [
    { ref: { fileId: 'f2', page: 7 }, text: 'Seven', fingerprint: { text: 't', look: 'l' }, hard: false, plain: 'Seven' },
    { ref: { fileId: 'f1', page: 3 }, text: 'Three', fingerprint: { text: 't', look: 'l' }, hard: false, plain: 'Three' },
  ];
  const need = { topicId: 't1', reason: 'refill' as const, neededBy: null, mix: { choice: [1, 1, 0] as [number, number, number], short: 0 }, variantOf: { 1: ['old1'], 2: [], 3: [] } };

  it('numbers the topic’s pages 1… in order, and avoids repeating the topic’s questions', () => {
    const existing = [q('t1', 1, { question: 'Already asked?' }), q('t2', 1, { question: 'Another topic?' })];
    expect(practiceRequest(pages, need, existing)).toEqual({ pages: [{ page: 1, text: 'Seven' }, { page: 2, text: 'Three' }], count: 2, mix: need.mix, avoid: ['Already asked?'] });
  });

  it('turns pages back into references, pairs variants by level, and leaves out repeats', () => {
    const made: MadeQuestion[] = [
      { form: 'choice', level: 1, question: 'New one?', options: ['a', 'b', 'c', 'd'], answer: 2, page: 2, explanation: 'x' },
      { form: 'choice', level: 2, question: 'Level two?', options: ['a', 'b', 'c', 'd'], answer: 1, page: 1, explanation: '' },
      { form: 'choice', level: 1, question: 'new ONE', options: ['a', 'b', 'c', 'd'], answer: 0, page: 1, explanation: '' }, // a repeat
      { form: 'choice', level: 1, question: 'Already asked', options: ['a', 'b', 'c', 'd'], answer: 0, page: 1, explanation: '' }, // the class has it
      { form: 'choice', level: 1, question: 'Nowhere?', options: ['a', 'b', 'c', 'd'], answer: 0, page: 9, explanation: '' }, // no page 9
      { form: 'short', level: 3, question: 'Explain?', points: ['p'], page: 1, explanation: 'm' },
    ];
    const inputs = toQuestionInputs(made, 't1', pages.map((p) => p.ref), need.variantOf, [q('t1', 1, { question: 'Already asked?' })]);
    expect(inputs).toEqual([
      { form: 'choice', topicId: 't1', level: 1, question: 'New one?', options: ['a', 'b', 'c', 'd'], answer: 2, explanation: 'x', sources: [{ fileId: 'f1', page: 3 }], variantOf: 'old1' },
      { form: 'choice', topicId: 't1', level: 2, question: 'Level two?', options: ['a', 'b', 'c', 'd'], answer: 1, explanation: '', sources: [{ fileId: 'f2', page: 7 }], variantOf: null },
      { form: 'short', topicId: 't1', level: 3, question: 'Explain?', points: ['p'], explanation: 'm', sources: [{ fileId: 'f2', page: 7 }], variantOf: null },
    ]);
  });
});

describe('writing them now (no account), against the store', () => {
  let n = 0;
  let store: StudyStore;
  let course: Course;
  beforeEach(async () => {
    let tick = Date.parse('2026-12-12T09:00:00Z');
    store = await openStudyStore({ name: `practice-${++n}`, deps: { clock: () => new Date((tick += 1_000)) } });
    course = await store.createCourse({ name: 'Chemistry' });
  });

  /** A 12-page file mapped into 4 topics of 3 pages each. */
  async function mapped() {
    const file = await store.addFile({ courseId: course.id, title: '', fileName: 'Week 1.pdf', data: fakePdf(), pages: testPages(12, (p) => `Week 1 page ${p} says fact ${p}`) });
    const topics = [0, 1, 2, 3].map((i) => topic(`t${i + 1}`, i, [1, 2, 3].map((k) => ({ fileId: file.id, page: i * 3 + k }))));
    await store.saveTopicMap(course.id, { mode: 'full', topics, retired: [], fileIds: [file.id] });
    return file;
  }

  it('reads a topic’s pages in the order of its sources, with what their pictures hold, skipping a deleted file', async () => {
    const file = await mapped();
    await store.savePageReading({ fileId: file.id, page: 2, fingerprint: { text: 't2', look: 'l2' }, pictureText: 'From the picture', figures: [], kinds: ['diagram'], decorativeOnly: false, model: 'claude-haiku-5-5' });
    const pages = await topicPages(store, topic('x', 0, [{ fileId: file.id, page: 2 }, { fileId: 'gone', page: 1 }, { fileId: file.id, page: 1 }]));
    expect(pages.map((p) => p.ref)).toEqual([{ fileId: file.id, page: 2 }, { fileId: file.id, page: 1 }]);
    expect(pages[0]!.text).toContain('From the picture');
  });

  it('writes the lookahead’s first sets, every level, and nothing more until the student moves on', async () => {
    await mapped();
    const ai = new FakeAiBackend();
    const added = await writePracticeNow(store, ai, course.id);
    const questions = await store.listQuestions(course.id);
    expect(added).toBe(questions.length);
    expect([...new Set(questions.map((x) => x.topicId))]).toEqual(['t1', 't2', 't3']);
    for (const t of ['t1', 't2', 't3']) {
      const mine = questions.filter((x) => x.topicId === t);
      expect([1, 2, 3].map((l) => mine.filter((x) => x.level === l).length)).toEqual([PRACTICE.choice[0], PRACTICE.choice[1], PRACTICE.choice[2]! + PRACTICE.short]);
      expect(mine.every((x) => x.sources[0]!.page >= 1)).toBe(true);
    }
    // Asked again with nothing new: no request
    const calls = ai.calls.length;
    expect(await writePracticeNow(store, ai, course.id)).toBe(0);
    expect(ai.calls.length).toBe(calls);
  });

  it('reads a topic’s hard pages from their pictures first, keeps the reading, and reads them only once', async () => {
    // A real PDF: page 1 has a graph (sorted as pictures, read by Haiku at upload as a graph), page 2 is text
    const pdf = makePdf([{ title: 'Growth', body: 'A graph of growth.', drawing: graphDrawing(100, 150, 300, 200) }, { title: 'Words', body: 'Only words.' }]);
    const pages: FilePage[] = [
      { page: 1, text: 'Growth A graph of growth.', sort: 'pictures', fingerprint: { text: 't1', look: 'l1' } },
      { page: 2, text: 'Words Only words.', sort: 'text', fingerprint: { text: 't2', look: 'l2' } },
    ];
    const file = await store.addFile({ courseId: course.id, title: '', fileName: 'Week 1.pdf', data: pdf, pages });
    await store.savePageReading({ fileId: file.id, page: 1, fingerprint: { text: 't1', look: 'l1' }, pictureText: '', figures: [], kinds: ['graph'], decorativeOnly: false, model: 'claude-haiku-5-5' });
    await store.saveTopicMap(course.id, { mode: 'full', topics: [topic('t1', 0, [{ fileId: file.id, page: 1 }, { fileId: file.id, page: 2 }])], retired: [], fileIds: [file.id] });
    const ai = new FakeAiBackend();
    await writePracticeNow(store, ai, course.id);
    const reads = ai.calls.filter((c) => c.job === 'readPage') as Extract<FakeAiBackend['calls'][number], { job: 'readPage' }>[];
    expect(reads).toHaveLength(1);
    expect([...reads[0]!.request.image.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]); // a PNG of the page
    expect(reads[0]!.request.text).toBe('Growth A graph of growth.');
    // The new reading replaced Haiku's, and the questions were written with it
    expect((await store.listPageReadings(file.id))[0]).toMatchObject({ page: 1, pictureText: 'Words from the picture.' });
    const asked = ai.calls.find((c) => c.job === 'makeQuestions') as Extract<FakeAiBackend['calls'][number], { job: 'makeQuestions' }>;
    expect(asked.request.pages[0]!.text).toContain('Words from the picture.');
    expect((await store.listUsage(course.id)).map((u) => [u.kind, u.model]).sort()).toEqual([['practice-set', 'claude-sonnet-5-5'], ['read', 'claude-haiku-5-5']]);
    // Its kinds are easy now (the fake reads a diagram): a refill doesn't read it again
    const seen = (await store.listQuestions(course.id)).filter((q) => q.level === 1).slice(0, 3);
    await store.recordAttempt({ courseId: course.id, profile: 'quiz', examTopicIds: null, seed: 1, startedAt: '2026-12-12T10:00:00.000Z', finishedAt: '2026-12-12T10:05:00.000Z', answers: seen.map((q) => ({ form: 'choice', questionId: q.id, chosen: 0, ms: 1 })) });
    await writePracticeNow(store, ai, course.id);
    expect(ai.calls.filter((c) => c.job === 'readPage')).toHaveLength(1);
  });

  it('every request leaves a usage record under the class: first sets as practice sets, a refill as a refill (#208)', async () => {
    await mapped();
    const ai = new FakeAiBackend();
    await writePracticeNow(store, ai, course.id, { now: () => new Date('2026-12-12T09:30:00Z') });
    const first = await store.listUsage(course.id);
    expect(first.map((u) => [u.kind, u.courseId])).toEqual(Array(3).fill(['practice-set', course.id]));
    expect(first.length).toBe(ai.calls.filter((c) => c.job === 'makeQuestions').length);
    const seen = (await store.listQuestions(course.id)).filter((x) => x.topicId === 't1' && x.level === 1 && x.form === 'choice').slice(0, 3);
    await store.recordAttempt({ courseId: course.id, profile: 'quiz', examTopicIds: null, seed: 1, startedAt: '2026-12-12T10:00:00.000Z', finishedAt: '2026-12-12T10:05:00.000Z', answers: seen.map((q) => ({ form: 'choice', questionId: q.id, chosen: 0, ms: 1 })) });
    await writePracticeNow(store, ai, course.id, { now: () => new Date('2026-12-12T10:30:00Z') });
    const kinds = (await store.listUsage(course.id)).filter((u) => u.at === '2026-12-12T10:30:00.000Z').map((u) => u.kind);
    expect(kinds.sort()).toEqual(['practice-set', 'refill']); // t4 came into the lookahead; t1 ran low
    expect(kinds.length).toBe(ai.calls.filter((c) => c.job === 'makeQuestions').length - 3);
  });

  it('after a quiz: refills what ran low as variants, and brings the next topic into the lookahead', async () => {
    await mapped();
    const ai = new FakeAiBackend();
    await writePracticeNow(store, ai, course.id);
    const level1 = (await store.listQuestions(course.id)).filter((x) => x.topicId === 't1' && x.level === 1 && x.form === 'choice');
    const answered = level1.slice(0, 3);
    await store.recordAttempt({
      courseId: course.id,
      profile: 'quiz',
      examTopicIds: null,
      seed: 1,
      startedAt: '2026-12-12T10:00:00.000Z',
      finishedAt: '2026-12-12T10:05:00.000Z',
      answers: answered.map((x) => ({ form: 'choice', questionId: x.id, chosen: 0, ms: 1_000 })),
    });
    await writePracticeNow(store, ai, course.id);
    const after = await store.listQuestions(course.id);
    expect(after.some((x) => x.topicId === 't4')).toBe(true);
    const variants = after.filter((x) => x.topicId === 't1' && x.variantOf !== null);
    expect(variants.length).toBeGreaterThan(0);
    expect(variants.every((x) => x.level === 1 && answered.some((a) => a.id === x.variantOf))).toBe(true);
    // Nothing was retired: coverage only grows
    expect(after.filter((x) => x.retiredAt !== null)).toEqual([]);
  });
});
