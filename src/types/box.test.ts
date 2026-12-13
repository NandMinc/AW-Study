// The black box contract (#201): its id rule (sync finds a record's latest change by id alone, so kinds of records
// never share ids, #120), and example records the type check holds to the contract's shapes.
import { describe, expect, it } from 'vitest';
import { pageReadingId, topicMapId, type Attempt, type ChoiceQuestion, type PracticeQuestion, type QuizPlan, type ShortQuestion, type TopicMap } from './box';

const uuid = 'f3c2a1b0-1234-4abc-8def-0123456789ab';

describe('ids', () => {
  it('derived ids are prefixed, so they never equal a random id or each other', () => {
    expect(topicMapId(uuid)).toBe(`topics-${uuid}`);
    expect(pageReadingId(uuid, 7)).toBe(`reading-${uuid}-7`);
    expect(topicMapId(uuid)).not.toBe(uuid);
    expect(pageReadingId(uuid, 1)).not.toBe(topicMapId(uuid));
    // and a class's topic map can't take another kind of record's prefixed id (the old exam style was `style-`)
    expect(topicMapId(uuid).startsWith('style-')).toBe(false);
  });

  it('a page reading id names its file and page, so the same page always has the same id', () => {
    expect(pageReadingId('file-1', 12)).toBe(pageReadingId('file-1', 12));
    expect(pageReadingId('file-1', 1)).not.toBe(pageReadingId('file-11', 1)); // the dash keeps them apart
  });
});

describe('example records (checked by the type check)', () => {
  const at = '2026-12-12T18:00:00.000Z';
  const page = { fileId: 'f1', page: 12 };
  const map = {
    id: topicMapId('c1'),
    courseId: 'c1',
    version: 2,
    mode: 'incremental',
    topics: [
      {
        id: 't3',
        name: 'Resonance',
        summary: 'Delocalised electrons drawn as several structures.',
        position: 0,
        positionHint: 'Week 4',
        difficulty: 0.6,
        sources: [page],
        mergedFrom: ['t1', 't2'],
        splitFrom: null,
      },
    ],
    retired: [
      { id: 't0', name: 'An old file’s topic', replacedBy: [], retiredAt: at }, // dropped (#218)
      { id: 't1', name: 'Resonance forms', replacedBy: ['t3'], retiredAt: at },
      { id: 't2', name: 'Delocalisation', replacedBy: ['t3'], retiredAt: at },
    ],
    fileIds: ['f1'],
    madeAt: at,
  } satisfies TopicMap;

  const base = { courseId: 'c1', topicId: 't3', explanation: '', sources: [page], createdAt: at, retiredAt: null, flag: null };
  const choice: ChoiceQuestion = { ...base, id: 'q1', level: 2, form: 'choice', question: 'Which structure contributes most?', options: ['A', 'B', 'C', 'D'], answer: 1, variantOf: null };
  const short: ShortQuestion = { ...base, id: 'q2', level: 3, form: 'short', question: 'Why is the acetate ion stable?', points: ['the charge is shared over two oxygens'], variantOf: 'q0' };
  const questions: PracticeQuestion[] = [choice, short];

  const attempt = {
    id: 'a1',
    courseId: 'c1',
    profile: 'exam',
    examTopicIds: ['t3'],
    seed: 42,
    startedAt: at,
    finishedAt: at,
    answers: [
      { form: 'choice', questionId: 'q1', topicId: 't3', level: 2, chosen: 1, right: true, ms: 9000 },
      { form: 'short', questionId: 'q2', topicId: 't3', level: 3, typed: 'Shared charge', mark: 1, outOf: 1, feedback: 'Yes.', ms: 30000 },
    ],
    right: 2,
    asked: 2,
    score: 1,
    createdAt: at,
  } satisfies Attempt;

  const plan = {
    courseId: 'c1',
    profile: 'quiz',
    examTopicIds: null,
    seed: 7,
    bounds: { min: 5, max: 25 },
    items: [{ questionId: 'q1', topicId: 't3', level: 2, reason: 'due' }],
    changes: [{ afterQuestion: 5, change: 'ended', by: 0, why: 'All due topics answered well.' }],
  } satisfies QuizPlan;

  it('a short question is always level 3, and multiple choice has exactly four options (the type check refuses others)', () => {
    // @ts-expect-error a short answer is exam-style: level 3 only
    const lower: ShortQuestion = { ...short, level: 2 };
    // @ts-expect-error four options, no more
    const five: ChoiceQuestion = { ...choice, options: ['A', 'B', 'C', 'D', 'E'] };
    expect([lower.form, five.form]).toEqual(['short', 'choice']);
  });

  it('hold together: the lineage, the questions, an exam attempt and a plan all point at the same topic', () => {
    const current = new Set(map.topics.map((t) => t.id));
    expect(map.retired.every((r) => r.replacedBy.every((id) => current.has(id)))).toBe(true);
    expect(questions.every((q) => current.has(q.topicId))).toBe(true);
    expect(attempt.answers.every((a) => current.has(a.topicId))).toBe(true);
    expect(plan.items.every((i) => current.has(i.topicId))).toBe(true);
  });
});
