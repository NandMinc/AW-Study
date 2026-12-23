// A class's quiz from start to saved (#209), against the real store (in-memory IndexedDB) and the fake AI.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FakeAiBackend } from '../ai/fake';
import { adjustQuiz } from '../box/quiz';
import { openStudyStore, type StudyStore } from '../db/store';
import { fakePdf, testPages } from '../db/test-helpers';
import type { Course, PracticeQuestionInput, Topic } from '../types/box';
import { assembleExam } from '../box/exam';
import { replay } from '../box/learner';
// @ts-expect-error: the helper is plain JavaScript
import { JOBS } from '../../helper/jobs.mjs';
import { examSetup, markShortAnswers, MARK_PER_REQUEST, readiness, saveQuiz, startQuiz, toAnswered, type Given } from './quiz-run';

const NOW = new Date('2026-12-12T18:00:00.000Z');
let counter = 0;
let store: StudyStore;

beforeEach(async () => {
  store = await openStudyStore({ name: `quiz-run-${++counter}` });
});
afterEach(() => store.close());

const topic = (id: string, position: number, fileId: string): Topic => ({ id, name: `Topic ${id}`, summary: `About ${id}.`, position, positionHint: '', difficulty: 0.5, sources: [{ fileId, page: 1 }], mergedFrom: [], splitFrom: null });
const choice = (topicId: string, level: 1 | 2 | 3, n: number, fileId: string): PracticeQuestionInput => ({ form: 'choice', topicId, level, question: `${topicId} question ${level}.${n}?`, options: ['a', 'b', 'c', 'd'], answer: 2, explanation: '', sources: [{ fileId, page: 1 }], variantOf: null });
const short = (topicId: string, n: number, fileId: string, page = 2): PracticeQuestionInput => ({ form: 'short', topicId, level: 3, question: `${topicId} short ${n}?`, points: ['alpha', 'beta'], explanation: '', sources: [{ fileId, page }], variantOf: null });

async function classWithFile(): Promise<{ course: Course; fileId: string }> {
  const course = await store.createCourse({ name: 'Chemistry' });
  const file = await store.addFile({ courseId: course.id, title: '', fileName: 'Week 1.pdf', data: fakePdf(), pages: testPages(3, (n) => `Page ${n} says alpha and beta`) });
  return { course, fileId: file.id };
}

describe('a class’s quiz', () => {
  it('says whether a class has files, is still being prepared, or can be quizzed', async () => {
    const course = await store.createCourse({ name: 'Empty' });
    expect(await readiness(store, course.id)).toBe('no-files');
    expect(await startQuiz(store, course.id, NOW, 'UTC', 1)).toMatchObject({ kind: 'no-files' });
    const { course: c, fileId } = await classWithFile();
    expect(await readiness(store, c.id)).toBe('preparing'); // no topic map yet
    await store.saveTopicMap(c.id, { mode: 'full', topics: [topic('t1', 0, fileId)], retired: [], fileIds: [fileId] });
    expect(await readiness(store, c.id)).toBe('preparing'); // no questions yet
    expect(await startQuiz(store, c.id, NOW, 'UTC', 1)).toMatchObject({ kind: 'preparing' });
    await store.addQuestions(c.id, [choice('t1', 1, 1, fileId)]);
    expect(await readiness(store, c.id)).toBe('ready');
    expect(await startQuiz(store, 'nope', NOW, 'UTC', 1)).toEqual({ kind: 'not-found' });
  });

  it('starts from the device alone, marks choices on the spot, and saves what was answered', async () => {
    const { course, fileId } = await classWithFile();
    await store.saveTopicMap(course.id, { mode: 'full', topics: [topic('t1', 0, fileId), topic('t2', 1, fileId)], retired: [], fileIds: [fileId] });
    await store.addQuestions(course.id, ['t1', 't2'].flatMap((t) => [1, 2, 3].flatMap((l) => [1, 2].map((n) => choice(t, l as 1 | 2 | 3, n, fileId)))));
    const ai = new FakeAiBackend();
    const start = await startQuiz(store, course.id, NOW, 'UTC', 5);
    if (start.kind !== 'ready') throw new Error(start.kind);
    // The first quiz probes the frontier's first topics
    expect(start.assembly.plan.items.map((i) => i.reason).every((r) => r === 'probe')).toBe(true);
    expect(await startQuiz(store, course.id, NOW, 'UTC', 5)).toEqual(start); // the same seed, the same quiz

    const [a, b] = start.assembly.plan.items;
    const given: Given[] = [
      { form: 'choice', questionId: a!.questionId, chosen: 2, ms: 900 },
      { form: 'choice', questionId: b!.questionId, chosen: 0, ms: 1200 },
    ];
    expect(toAnswered(given, start.questions)).toEqual([
      { questionId: a!.questionId, right: true },
      { questionId: b!.questionId, right: false },
    ]);
    // Stopped after two: both count, and nothing went to the AI
    const attempt = await saveQuiz(store, { courseId: course.id, seed: 5, startedAt: NOW.toISOString(), finishedAt: '2026-12-12T18:03:00.000Z', exam: null }, given, await markShortAnswers(store, ai, given, start.questions));
    expect(attempt).toMatchObject({ profile: 'quiz', seed: 5, asked: 2, right: 1 });
    expect(ai.calls).toEqual([]);
    expect((await store.listAttempts(course.id)).map((x) => x.id)).toEqual([attempt!.id]);
    // The next quiz starts from the new history: those topics are no longer probes
    const next = await startQuiz(store, course.id, new Date('2026-12-14T18:00:00.000Z'), 'UTC', 5);
    if (next.kind !== 'ready') throw new Error(next.kind);
    expect(next.assembly.plan.items.some((i) => i.reason !== 'probe')).toBe(true);
    // And adjusts as answers come in (the same input it was made from)
    expect(adjustQuiz(next.assembly.plan, next.input, [])).toBe(next.assembly.plan);
  });

  it('marks short answers at the end with their pages, sends no blank ones, and batches them', async () => {
    const { course, fileId } = await classWithFile();
    const other = await store.addFile({ courseId: course.id, title: '', fileName: 'Week 2.pdf', data: fakePdf(), pages: testPages(2, (n) => `Week 2 page ${n}`) });
    await store.saveTopicMap(course.id, { mode: 'full', topics: [topic('t1', 0, fileId)], retired: [], fileIds: [fileId, other.id] });
    const added = await store.addQuestions(course.id, [
      ...Array.from({ length: MARK_PER_REQUEST + 2 }, (_, i) => short('t1', i, fileId)),
      { ...short('t1', 99, other.id), sources: [{ fileId: other.id, page: 2 }] },
    ]);
    const questions = new Map(added.map((q) => [q.id, q]));
    const given: Given[] = added.map((q, i) => ({ form: 'short', questionId: q.id, typed: i === 0 ? '   ' : 'alpha only', ms: 1000 }));
    const ai = new FakeAiBackend();
    const marks = await markShortAnswers(store, ai, given, questions);
    // The blank one is 0 and never sent; the rest in batches of MARK_PER_REQUEST
    expect(marks.get(added[0]!.id)).toEqual({ mark: 0, outOf: 2, feedback: 'No answer.' });
    const sent = ai.calls.flatMap((c) => (c.job === 'gradeMany' ? [c.request] : []));
    expect(sent.map((r) => r.items.length)).toEqual([MARK_PER_REQUEST, added.length - 1 - MARK_PER_REQUEST]);
    expect(sent.flatMap((r) => r.items.map((i) => i.answer)).every((a) => a === 'alpha only')).toBe(true);
    // Each request carries its questions' pages, numbered within it: page 2 of each file, not confused
    expect(sent[0]!.slides).toEqual([{ page: 1, text: 'Page 2 says alpha and beta' }]);
    expect(sent[1]!.slides).toEqual([{ page: 1, text: 'Page 2 says alpha and beta' }, { page: 2, text: 'Week 2 page 2' }]);
    expect(sent[1]!.items.at(-1)!.page).toBe(2);
    expect(marks.get(added[1]!.id)).toMatchObject({ mark: 1, outOf: 2 });
    // Each request's cost kept under the class, as marking (#208)
    expect((await store.listUsage(course.id)).map((u) => u.kind)).toEqual(['mark', 'mark']);

    // Saved with their marks; or, when they couldn't be marked, without them (never a made-up mark)
    const run = { courseId: course.id, seed: 1, startedAt: NOW.toISOString(), finishedAt: NOW.toISOString(), exam: null };
    const withMarks = await saveQuiz(store, run, given.slice(0, 2), marks);
    expect(withMarks!.answers.map((a) => (a.form === 'short' ? a.mark : -1))).toEqual([0, 1]);
    expect(await saveQuiz(store, run, given.slice(0, 2), null)).toBeNull();
  });

  it('keeps what it sends for marking within the helper’s limits, however dense the pages', async () => {
    const { course, fileId } = await classWithFile();
    const dense = await store.addFile({ courseId: course.id, title: '', fileName: 'Textbook.pdf', data: fakePdf(), pages: testPages(MARK_PER_REQUEST, (n) => `Page ${n} `.padEnd(9_000, 'x')) });
    await store.saveTopicMap(course.id, { mode: 'full', topics: [topic('t1', 0, fileId)], retired: [], fileIds: [fileId, dense.id] });
    const added = await store.addQuestions(course.id, Array.from({ length: MARK_PER_REQUEST }, (_, i) => short('t1', i, dense.id, i + 1)));
    const given: Given[] = added.map((q) => ({ form: 'short', questionId: q.id, typed: 'alpha', ms: 1000 }));
    const ai = new FakeAiBackend();
    const marks = await markShortAnswers(store, ai, given, new Map(added.map((q) => [q.id, q])));
    expect(marks.size).toBe(added.length);
    const sent = ai.calls.flatMap((c) => (c.job === 'gradeMany' ? [c.request] : []));
    expect(sent.flatMap((r) => r.items.map((i) => i.question))).toEqual(added.map((q) => q.question));
    for (const r of sent) {
      expect(() => JOBS['grade-many'].validate(r)).not.toThrow(); // the helper's own check
      for (const item of r.items) expect(r.slides.find((s) => s.page === item.page)!.text).toMatch(new RegExp(`^Page ${added.findIndex((q) => q.question === item.question) + 1} `));
    }
  });

  it('saves the choices without the short answers when marking failed', async () => {
    const { course, fileId } = await classWithFile();
    await store.saveTopicMap(course.id, { mode: 'full', topics: [topic('t1', 0, fileId)], retired: [], fileIds: [fileId] });
    const [c, s] = await store.addQuestions(course.id, [choice('t1', 1, 1, fileId), short('t1', 1, fileId)]);
    const given: Given[] = [
      { form: 'choice', questionId: c!.id, chosen: 2, ms: 500 },
      { form: 'short', questionId: s!.id, typed: 'alpha', ms: 500 },
    ];
    // During the quiz the short answer isn't marked yet: it counts neither way
    const questions = new Map([c!, s!].map((q) => [q.id, q]));
    expect(toAnswered(given, questions)).toEqual([
      { questionId: c!.id, right: true },
      { questionId: s!.id, right: null },
    ]);
    const ai = new FakeAiBackend();
    ai.failWith = 'unavailable';
    await expect(markShortAnswers(store, ai, given, new Map([c!, s!].map((q) => [q.id, q])))).rejects.toMatchObject({ code: 'unavailable' });
    const attempt = await saveQuiz(store, { courseId: course.id, seed: 1, startedAt: NOW.toISOString(), finishedAt: NOW.toISOString(), exam: null }, given, null);
    expect(attempt!.answers.map((a) => a.form)).toEqual(['choice']);
  });

  it('sets up Give exam: the topics in course order with their question counts, and saves an exam that counts like a quiz', async () => {
    const { course, fileId } = await classWithFile();
    expect(await examSetup(store, course.id, NOW)).toMatchObject({ kind: 'preparing' });
    await store.saveTopicMap(course.id, { mode: 'full', topics: [topic('t2', 1, fileId), topic('t1', 0, fileId), topic('t3', 2, fileId)], retired: [], fileIds: [fileId] });
    await store.addQuestions(course.id, ['t1', 't2'].flatMap((t) => [1, 2, 3].map((l) => choice(t, l as 1 | 2 | 3, 1, fileId))));
    const setup = await examSetup(store, course.id, NOW);
    if (setup.kind !== 'ready') throw new Error(setup.kind);
    expect(setup.topics.map((t) => [t.topic.id, t.questions])).toEqual([['t1', 3], ['t2', 3], ['t3', 0]]);
    expect(await examSetup(store, 'nope', NOW)).toEqual({ kind: 'not-found' });

    const exam = assembleExam({ ...setup.input, topicIds: ['t1', 't2', 't3'], seed: 9 });
    expect(exam.leftOut).toEqual(['t3']);
    const given: Given[] = exam.plan.items.map((i) => ({ form: 'choice', questionId: i.questionId, chosen: 2, ms: 1000 }));
    const attempt = await saveQuiz(store, { courseId: course.id, seed: 9, startedAt: NOW.toISOString(), finishedAt: '2026-12-12T18:20:00.000Z', exam: exam.plan.examTopicIds }, given, null);
    expect(attempt).toMatchObject({ profile: 'exam', examTopicIds: ['t1', 't2', 't3'], asked: 6, score: 1 });
    // One FSRS review for each topic it asked about; none for the one it couldn't
    const states = replay((await store.getTopicMap(course.id))!, await store.listAttempts(course.id), new Date('2026-12-13T18:00:00.000Z'));
    expect(states.map((s) => [s.topicId, s.attempts])).toEqual([['t1', 1], ['t2', 1], ['t3', 0]]);
  });
});
