// The AI work after what the student did (src/ai/after.ts), on a device without an account: it runs now, with the fake
// AI against a real in-memory store. The account side (queued for the helper) is in work.test.ts.
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { LOOKAHEAD } from '../box/rules';
import { openStudyStore, type StudyStore } from '../db/store';
import { fakePdf, testPages } from '../db/test-helpers';
import type { Course } from '../types/box';
import { afterQuiz, afterUpload, forExam } from './after';
import { FakeAiBackend } from './fake';

const WHEN = { now: () => new Date('2026-12-13T12:00:00Z'), timeZone: 'UTC' };
let n = 0;
let store: StudyStore;
let ai: FakeAiBackend;
let course: Course;

beforeEach(async () => {
  let tick = Date.parse('2026-12-13T09:00:00Z');
  store = await openStudyStore({ name: `after-${++n}`, deps: { clock: () => new Date((tick += 1_000)) } });
  ai = new FakeAiBackend();
  course = await store.createCourse({ name: 'Chemistry' });
});

const upload = (fileName: string) => store.addFile({ courseId: course.id, title: '', fileName, data: fakePdf(fileName), pages: testPages(3, (p) => `${fileName} page ${p} says fact ${p}`) });
const topicsWithQuestions = async () => new Set((await store.listQuestions(course.id)).map((q) => q.topicId));

describe('without an account: the work runs now', () => {
  it('after an upload: maps the class, then writes the lookahead’s first sets', async () => {
    for (const week of [1, 2, 3, 4, 5]) await upload(`Week ${week}.pdf`);
    const outcome = await afterUpload(store, ai, course.id, WHEN);
    const map = (await store.getTopicMap(course.id))!;
    expect(map.topics).toHaveLength(5);
    expect(outcome).toEqual({ done: true, questions: (await store.listQuestions(course.id)).length });
    expect([...(await topicsWithQuestions())]).toEqual(map.topics.slice(0, LOOKAHEAD).map((t) => t.id));
    // Nothing new: nothing asked
    const calls = ai.calls.length;
    expect(await afterUpload(store, ai, course.id, WHEN)).toEqual({ done: true, questions: 0 });
    expect(ai.calls.length).toBe(calls);
  });

  it('for an exam: a chosen topic past the lookahead gets its set at once', async () => {
    for (const week of [1, 2, 3, 4, 5]) await upload(`Week ${week}.pdf`);
    await afterUpload(store, ai, course.id, WHEN);
    const last = (await store.getTopicMap(course.id))!.topics.at(-1)!;
    expect((await topicsWithQuestions()).has(last.id)).toBe(false);
    expect(await forExam(store, ai, course.id, [last.id], WHEN)).toEqual({ done: true, questions: expect.any(Number) });
    expect((await topicsWithQuestions()).has(last.id)).toBe(true);
  });

  it('after a quiz: refills what ran low', async () => {
    await upload('Week 1.pdf');
    await afterUpload(store, ai, course.id, WHEN);
    const level1 = (await store.listQuestions(course.id)).filter((q) => q.level === 1 && q.form === 'choice').slice(0, 3);
    await store.recordAttempt({ courseId: course.id, profile: 'quiz', examTopicIds: null, seed: 1, startedAt: '2026-12-13T10:00:00.000Z', finishedAt: '2026-12-13T10:05:00.000Z', answers: level1.map((q) => ({ form: 'choice', questionId: q.id, chosen: 0, ms: 1 })) });
    const outcome = await afterQuiz(store, ai, course.id, WHEN);
    expect(outcome).toMatchObject({ done: true });
    expect((await store.listQuestions(course.id)).filter((q) => q.variantOf !== null).length).toBe((outcome as { questions: number }).questions);
  });
});
