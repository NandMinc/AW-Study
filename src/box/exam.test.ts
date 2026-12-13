// Give exam's assembly (#210): coverage of the chosen topics, weighting towards the least known, mostly exam-style,
// the bounds, and the same exam for the same seed.
import { describe, expect, it } from 'vitest';
import type { Level, PracticeQuestion, Topic, TopicMap, TopicState } from '../types/box';
import { assembleExam, examWeight, type ExamInput } from './exam';
import { EXAM_LEVEL_SHARES, EXAM_MAX, EXAM_MIN, EXAM_PER_TOPIC } from './rules';

const PAST = '2026-12-01T12:00:00.000Z';
const topic = (id: string, position: number): Topic => ({ id, name: id, summary: id, position, positionHint: '', difficulty: 0.5, sources: [{ fileId: 'f', page: 1 }], mergedFrom: [], splitFrom: null });
const mapOf = (ids: string[]): TopicMap => ({ id: 'topics-c1', courseId: 'c1', version: 1, mode: 'full', topics: ids.map((id, i) => topic(id, i)).reverse(), retired: [], fileIds: ['f'], madeAt: PAST });
const state = (id: string, recall: number | null, level: Level = 2): TopicState => ({
  topicId: id,
  stage: recall === null ? 'not-started' : 'learning',
  level,
  recall,
  introducedAt: recall === null ? null : PAST,
  lastSeenAt: recall === null ? null : PAST,
  attempts: recall === null ? 0 : 2,
  card: recall === null ? null : { due: PAST, stability: 5, difficulty: 5, elapsedDays: 0, scheduledDays: 5, reps: 2, lapses: 0, state: 'review', lastReview: PAST },
});
let made = 0;
const question = (topicId: string, level: Level, form: 'choice' | 'short' = 'choice'): PracticeQuestion =>
  (form === 'choice'
    ? { id: `q${made++}`, courseId: 'c1', topicId, level, question: `${topicId}?`, explanation: '', sources: [{ fileId: 'f', page: 1 }], variantOf: null, createdAt: PAST, retiredAt: null, flag: null, form, options: ['a', 'b', 'c', 'd'], answer: 0 }
    : { id: `q${made++}`, courseId: 'c1', topicId, level: 3, question: `${topicId}?`, explanation: '', sources: [{ fileId: 'f', page: 1 }], variantOf: null, createdAt: PAST, retiredAt: null, flag: null, form, points: ['p'] }) as PracticeQuestion;
const bank = (ids: string[], each = 6) => ids.flatMap((id) => ([1, 2, 3] as Level[]).flatMap((l) => Array.from({ length: each }, () => question(id, l))));
const input = (o: Partial<ExamInput> & Pick<ExamInput, 'map' | 'states' | 'questions' | 'topicIds'>): ExamInput => ({ courseId: 'c1', attempts: [], seed: 3, ...o });
const countOf = (items: { topicId: string }[], t: string) => items.filter((i) => i.topicId === t).length;

describe('Give exam', () => {
  it('asks every chosen topic, and only those, as an exam of the chosen topics', () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const { plan, leftOut } = assembleExam(input({ map: mapOf(ids), states: ids.map((id) => state(id, 0.9)), questions: bank(ids), topicIds: ['d', 'b', 'zz'] }));
    expect(plan).toMatchObject({ profile: 'exam', examTopicIds: ['b', 'd'], bounds: { min: EXAM_MIN, max: EXAM_MAX }, changes: [] });
    expect(new Set(plan.items.map((i) => i.topicId))).toEqual(new Set(['b', 'd']));
    expect(plan.items.every((i) => i.reason === 'exam-weight')).toBe(true);
    expect(new Set(plan.items.map((i) => i.questionId)).size).toBe(plan.items.length);
    expect(leftOut).toEqual([]);
  });

  it('gives the topics known least the most questions, each at least one', () => {
    const ids = ['strong', 'weak', 'unstarted', 'low-level'];
    const states = [state('strong', 0.97, 3), state('weak', 0.5, 2), state('unstarted', null), state('low-level', 0.97, 1)];
    const { plan } = assembleExam(input({ map: mapOf(ids), states, questions: bank(ids), topicIds: ids }));
    const n = (t: string) => countOf(plan.items, t);
    expect(ids.every((t) => n(t) >= 1)).toBe(true);
    expect(n('weak')).toBeGreaterThan(n('strong'));
    expect(n('unstarted')).toBeGreaterThan(n('weak'));
    expect(n('low-level')).toBeGreaterThan(n('strong'));
    // A weak topic with one question has no more to give: the others take its share, and the exam keeps its length
    const thin = assembleExam(input({ map: mapOf(['weak', 'strong']), states: [state('weak', 0.2, 1), state('strong', 0.97, 3)], questions: [question('weak', 3), ...bank(['strong'])], topicIds: ['weak', 'strong'] }));
    expect(thin.plan.items).toHaveLength(EXAM_MIN);
    expect(countOf(thin.plan.items, 'weak')).toBe(1);
    expect(examWeight(undefined)).toBe(examWeight({ recall: null, level: 1 }));
    expect(examWeight({ recall: 0.5, level: 2 })).toBeGreaterThan(examWeight({ recall: 0.9, level: 2 }));
    expect(examWeight({ recall: 0.9, level: 1 })).toBeGreaterThan(examWeight({ recall: 0.9, level: 3 }));
  });

  it('aims for EXAM_PER_TOPIC a topic within the bounds, and is shorter only when there aren’t enough questions', () => {
    const ids = Array.from({ length: 30 }, (_, i) => `t${i}`);
    const exam = (k: number, questions = bank(ids)) => assembleExam(input({ map: mapOf(ids), states: ids.map((id) => state(id, 0.8)), questions, topicIds: ids.slice(0, k) }));
    expect(exam(1).plan.items).toHaveLength(EXAM_MIN);
    expect(exam(7).plan.items).toHaveLength(Math.max(EXAM_MIN, 7 * EXAM_PER_TOPIC));
    expect(exam(30).plan.items).toHaveLength(EXAM_MAX);
    // Two questions in the whole topic: two, and it says so
    const few = exam(1, [question('t0', 3), question('t0', 1)]);
    expect(few.plan.items).toHaveLength(2);
    expect(few.why.at(-1)).toContain('Only 2 questions');
  });

  it('never has more topics than EXAM_MAX: the least known are kept', () => {
    const ids = Array.from({ length: EXAM_MAX + 2 }, (_, i) => `t${i}`);
    const states = ids.map((id, i) => state(id, i < 2 ? 0.99 : 0.6, i < 2 ? 3 : 2)); // t0 and t1 known best
    const { plan, why } = assembleExam(input({ map: mapOf(ids), states, questions: bank(ids, 1), topicIds: ids }));
    expect(plan.items).toHaveLength(EXAM_MAX);
    expect(new Set(plan.items.map((i) => i.topicId)).size).toBe(EXAM_MAX);
    expect(plan.items.some((i) => i.topicId === 't0' || i.topicId === 't1')).toBe(false);
    expect(why.join(' ')).toContain(`${EXAM_MAX} least known`);
  });

  it('leaves out chosen topics with no questions yet, and says which', () => {
    const { plan, leftOut, why } = assembleExam(input({ map: mapOf(['a', 'b', 'c']), states: [], questions: bank(['b']), topicIds: ['a', 'b', 'c'] }));
    expect(leftOut).toEqual(['a', 'c']);
    expect(new Set(plan.items.map((i) => i.topicId))).toEqual(new Set(['b']));
    expect(plan.examTopicIds).toEqual(['a', 'b', 'c']);
    expect(why.join(' ')).toContain('2 with no questions yet');
    // Nothing to ask at all: an empty exam
    expect(assembleExam(input({ map: mapOf(['a']), states: [], questions: [], topicIds: ['a'] })).plan.items).toEqual([]);
  });

  it('is mostly exam-style, with short answers as often as the practice set has them', () => {
    const ids = Array.from({ length: 12 }, (_, i) => `t${i}`);
    const questions = [...bank(ids, 10), ...ids.flatMap((id) => Array.from({ length: 10 }, () => question(id, 3, 'short')))];
    const levels = [0, 0, 0];
    let short = 0;
    let level3 = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const { plan } = assembleExam(input({ map: mapOf(ids), states: ids.map((id) => state(id, 0.8)), questions, topicIds: ids, seed }));
      const byId = new Map(questions.map((q) => [q.id, q]));
      for (const i of plan.items) {
        levels[i.level - 1]! += 1;
        if (i.level === 3) {
          level3 += 1;
          if (byId.get(i.questionId)!.form === 'short') short += 1;
        }
      }
    }
    const total = levels.reduce((a, b) => a + b, 0);
    EXAM_LEVEL_SHARES.forEach((share, i) => expect(Math.abs(levels[i]! / total - share)).toBeLessThan(0.05));
    // Half of each topic's level-3 questions are short answers
    expect(Math.abs(short / level3 - 0.5)).toBeLessThan(0.08);
  });

  it('is the same exam for the same seed, in an order of its own', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
    const i = input({ map: mapOf(ids), states: ids.map((id) => state(id, 0.8)), questions: bank(ids), topicIds: ids });
    const a = assembleExam(i);
    expect(assembleExam(i)).toEqual(a);
    expect(assembleExam({ ...i, seed: 4 }).plan.items).not.toEqual(a.plan.items);
    // Mixed, not topic by topic
    const runs = a.plan.items.filter((x, k) => k > 0 && x.topicId !== a.plan.items[k - 1]!.topicId).length;
    expect(runs).toBeGreaterThan(ids.length);
  });
});
