// The developer panel's logic (#211) against the real store (in-memory IndexedDB).
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openStudyStore, type StudyStore } from '../db/store';
import { fakePdf, testPages } from '../db/test-helpers';
import type { PracticeQuestionInput, Topic } from '../types/box';
import { classDebug, devOn, planAgain, setDevOn } from './dev';
import { saveQuiz, startQuiz, type Given } from './quiz-run';
import { assembleExam } from '../box/exam';
import { replay } from '../box/learner';

const NOW = new Date('2026-12-13T18:00:00.000Z');
let counter = 0;
let store: StudyStore;
// The store's clock, which stamps what it saves: an hour before the first quiz unless a test moves it
let clock = new Date(NOW.getTime() - 3_600_000);

beforeEach(async () => {
  clock = new Date(NOW.getTime() - 3_600_000);
  store = await openStudyStore({ name: `dev-${++counter}`, deps: { clock: () => clock } });
});
afterEach(() => store.close());

const topic = (id: string, position: number, fileId: string): Topic => ({ id, name: `Topic ${id}`, summary: `About ${id}.`, position, positionHint: '', difficulty: 0.5, sources: [{ fileId, page: 1 }], mergedFrom: [], splitFrom: null });
const choice = (topicId: string, level: 1 | 2 | 3, n: number, fileId: string): PracticeQuestionInput => ({ form: 'choice', topicId, level, question: `${topicId} question ${level}.${n}?`, options: ['a', 'b', 'c', 'd'], answer: 2, explanation: '', sources: [{ fileId, page: 1 }], variantOf: null });

/** A class of three topics in course order (stored out of order), t1 and t2 with questions, t3 with none. */
async function setUp() {
  const course = await store.createCourse({ name: 'Chemistry' });
  const file = await store.addFile({ courseId: course.id, title: '', fileName: 'Week 1.pdf', data: fakePdf(), pages: testPages(2, (n) => `Page ${n}`) });
  await store.saveTopicMap(course.id, { mode: 'full', topics: [topic('t2', 1, file.id), topic('t3', 2, file.id), topic('t1', 0, file.id)], retired: [], fileIds: [file.id] });
  await store.addQuestions(course.id, ['t1', 't2'].flatMap((t) => [1, 2, 3].flatMap((l) => [1, 2].map((n) => choice(t, l as 1 | 2 | 3, n, file.id)))));
  return course;
}

/** A quiz started now and answered: right on the first `rightFirst` questions, wrong after. */
async function takeQuiz(courseId: string, seed: number, at: Date, rightFirst: number) {
  const start = await startQuiz(store, courseId, at, 'UTC', seed);
  if (start.kind !== 'ready') throw new Error(start.kind);
  const given: Given[] = start.assembly.plan.items.map((item, i) => ({ form: 'choice', questionId: item.questionId, chosen: i < rightFirst ? 2 : 0, ms: 1000 }));
  const finishedAt = new Date(at.getTime() + 5 * 60_000).toISOString();
  return (await saveQuiz(store, { courseId, seed, startedAt: at.toISOString(), finishedAt, exam: null }, given, null))!;
}

describe('the dev flag', () => {
  it('is off until turned on, on this device only', () => {
    const storage = new Map<string, string>();
    const fake = { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v), removeItem: (k: string) => void storage.delete(k) } as Storage;
    expect(devOn(fake)).toBe(false);
    setDevOn(true, fake);
    expect(devOn(fake)).toBe(true);
    setDevOn(false, fake);
    expect(devOn(fake)).toBe(false);
    expect(devOn(null)).toBe(false);
  });
});

describe('classDebug', () => {
  it('shows each topic in course order with its askable questions by level, its state and the frontier', async () => {
    const course = await setUp();
    const qs = await store.listQuestions(course.id);
    await store.flagQuestion(qs.find((q) => q.topicId === 't1' && q.level === 3)!.id, 'wrong-answer');
    const before = await classDebug(store, course.id, NOW, 'UTC');
    expect(before!.topics.map((t) => t.topic.id)).toEqual(['t1', 't2', 't3']);
    expect(before!.topics.map((t) => t.counts)).toEqual([
      [2, 2, 1], // the flagged one isn't counted
      [2, 2, 2],
      [0, 0, 0],
    ]);
    expect(before!.topics.every((t) => t.state?.stage === 'not-started' && t.due === null)).toBe(true);
    expect(before!.frontier).toMatchObject({ why: 'introducing' });
    expect(before!.frontier!.lookahead[0]).toBe('t1');

    await takeQuiz(course.id, 3, NOW, 99);
    const after = await classDebug(store, course.id, new Date(NOW.getTime() + 3_600_000), 'UTC');
    const t1 = after!.topics[0]!;
    expect(t1.state!.attempts).toBe(1);
    expect(t1.due).not.toBeNull();
    expect(t1.due! > NOW.toISOString()).toBe(true);
    expect(after!.attempts).toHaveLength(1);
  });

  it('says when there is no class, and shows a class with no map yet', async () => {
    expect(await classDebug(store, 'nope', NOW, 'UTC')).toBeNull();
    const course = await store.createCourse({ name: 'Empty' });
    expect(await classDebug(store, course.id, NOW, 'UTC')).toMatchObject({ map: null, topics: [], frontier: null });
  });

  it('lists attempts newest first', async () => {
    const course = await setUp();
    const first = await takeQuiz(course.id, 1, NOW, 99);
    const second = await takeQuiz(course.id, 2, new Date(NOW.getTime() + 86_400_000), 99);
    expect((await classDebug(store, course.id, NOW, 'UTC'))!.attempts.map((a) => a.id)).toEqual([second.id, first.id]);
  });
});

describe('planAgain', () => {
  it('makes a quiz’s plan again from its seed, with what the class held when it started, its changes included', async () => {
    const course = await setUp();
    const first = await takeQuiz(course.id, 7, NOW, 99);
    // Questions added and another quiz taken later don't change the first quiz's plan
    const qs = await store.listQuestions(course.id);
    const fileId = qs[0]!.sources[0]!.fileId;
    clock = new Date(NOW.getTime() + 3_600_000); // after the first quiz started
    // More on t1 and t2 (unseen, so picked first if they counted) and t3's first
    await store.addQuestions(course.id, [...['t1', 't2'].flatMap((t) => [1, 2, 3].flatMap((l) => [3, 4].map((n) => choice(t, l as 1 | 2 | 3, n, fileId)))), choice('t3', 1, 1, fileId), choice('t3', 2, 1, fileId), choice('t3', 3, 1, fileId)]);
    const later = new Date(NOW.getTime() + 2 * 86_400_000);
    const second = await takeQuiz(course.id, 8, later, 0); // all wrong: it grows
    const [map, questions, attempts] = [(await store.getTopicMap(course.id))!, await store.listQuestions(course.id), await store.listAttempts(course.id)];

    const again = planAgain(first, map, questions, attempts, 'UTC');
    expect(again.differences).toBe(0);
    expect(again.plan.items.slice(0, first.answers.length).map((i) => i.questionId)).toEqual(first.answers.map((a) => a.questionId));
    expect(again.why.length).toBeGreaterThan(0);

    const grown = planAgain(second, map, questions, attempts, 'UTC');
    expect(grown.differences).toBe(0);
    expect(grown.plan.changes.some((c) => c.change === 'extended')).toBe(true);
  });

  it('makes an exam’s plan again, and counts what differs when the class changed since', async () => {
    const course = await setUp();
    const [map, questions] = [(await store.getTopicMap(course.id))!, await store.listQuestions(course.id)];
    const exam = assembleExam({ courseId: course.id, map, states: replay(map, [], NOW), questions, attempts: [], topicIds: ['t1', 't2'], seed: 4 });
    const given: Given[] = exam.plan.items.map((i) => ({ form: 'choice', questionId: i.questionId, chosen: 2, ms: 500 }));
    const attempt = (await saveQuiz(store, { courseId: course.id, seed: 4, startedAt: NOW.toISOString(), finishedAt: '2026-12-13T18:20:00.000Z', exam: ['t1', 't2'] }, given, null))!;
    const again = planAgain(attempt, map, questions, [attempt], 'UTC');
    expect(again).toMatchObject({ differences: 0, plan: { profile: 'exam', examTopicIds: ['t1', 't2'] } });
    expect(again.plan.items.map((i) => i.reason).every((r) => r === 'exam-weight')).toBe(true);

    // A question it asked, flagged since: the plan made again can't ask it, so they differ
    await store.flagQuestion(attempt.answers[0]!.questionId, 'duplicate');
    expect(planAgain(attempt, map, await store.listQuestions(course.id), [attempt], 'UTC').differences).toBeGreaterThan(0);
  });
});
