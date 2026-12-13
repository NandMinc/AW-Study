// Quiz assembly (#206): the mix, the levels, the length and how it changes during the quiz. Times and time zones are
// passed in; every plan is made from a seed.
import { describe, expect, it } from 'vitest';
import type { Attempt, AttemptAnswer, Level, PracticeQuestion, Stage, Topic, TopicMap, TopicState } from '../types/box';
import { adjustQuiz, assembleQuiz, levelFor, questionPool, seeded, type Answered, type QuizInput } from './quiz';
import {
  CHECKS_PER_QUIZ,
  END_EARLY_AFTER,
  EXTEND_BY,
  LENGTH_WHEN_GOOD,
  LENGTH_WHEN_HARD,
  LENGTH_WHEN_LATE,
  LENGTH_WHEN_POOR,
  LEVEL_SHARES,
  PER_DUE_TOPIC,
  PER_TOPIC_MAX,
  PROBE_QUESTIONS,
  QUIZ_BASE_LENGTH,
  QUIZ_MAX,
  QUIZ_MIN,
} from './rules';

const NOW = new Date('2026-12-05T18:00:00.000Z'); // 18:00 UTC, 13:00 in New York
const PAST = '2026-12-01T12:00:00.000Z';
const LATER = '2026-12-20T12:00:00.000Z';

const topic = (id: string, position: number, difficulty = 0.5): Topic => ({ id, name: id, summary: id, position, positionHint: '', difficulty, sources: [{ fileId: 'f', page: 1 }], mergedFrom: [], splitFrom: null });
const mapOf = (topics: Topic[], retired: TopicMap['retired'] = []): TopicMap => ({ id: 'topics-c1', courseId: 'c1', version: 1, mode: 'full', topics, retired, fileIds: ['f'], madeAt: PAST });
const waiting = (id: string): TopicState => ({ topicId: id, stage: 'not-started', card: null, level: 1, recall: null, introducedAt: null, lastSeenAt: null, attempts: 0 });
/** An active topic: due when `due` is in the past. */
const active = (id: string, stage: Exclude<Stage, 'not-started'>, o: { recall?: number; level?: Level; due?: string; lastSeenAt?: string } = {}): TopicState => ({
  topicId: id,
  stage,
  level: o.level ?? (stage === 'known' ? 3 : 1),
  recall: o.recall ?? 0.95,
  introducedAt: PAST,
  lastSeenAt: o.lastSeenAt ?? PAST,
  attempts: 2,
  card: { due: o.due ?? LATER, stability: 5, difficulty: 5, elapsedDays: 0, scheduledDays: 5, reps: 2, lapses: 0, state: 'review', lastReview: PAST },
});

let made = 0;
const question = (topicId: string, level: Level, o: Partial<PracticeQuestion> = {}): PracticeQuestion =>
  ({ id: `q${made++}-${topicId}-L${level}`, courseId: 'c1', topicId, level, question: `${topicId} at ${level}?`, explanation: '', sources: [{ fileId: 'f', page: 1 }], variantOf: null, createdAt: PAST, retiredAt: null, flag: null, form: 'choice', options: ['a', 'b', 'c', 'd'], answer: 0, ...o }) as PracticeQuestion;
/** `each` questions at every level for each topic. */
const bank = (ids: string[], each = 4) => ids.flatMap((id) => ([1, 2, 3] as Level[]).flatMap((l) => Array.from({ length: each }, () => question(id, l))));

const attempt = (answers: { questionId: string; topicId: string; level: Level; right: boolean }[], finishedAt = PAST, score = 0.7): Attempt => ({
  id: `a-${finishedAt}-${answers.length}`,
  courseId: 'c1',
  profile: 'quiz',
  examTopicIds: null,
  seed: 1,
  startedAt: finishedAt,
  finishedAt,
  answers: answers.map((a): AttemptAnswer => ({ form: 'choice', questionId: a.questionId, topicId: a.topicId, level: a.level, chosen: a.right ? 0 : 1, right: a.right, ms: 1000 })),
  right: answers.filter((a) => a.right).length,
  asked: answers.length,
  score,
  createdAt: finishedAt,
});

const input = (o: Partial<QuizInput> & Pick<QuizInput, 'map' | 'states' | 'questions'>): QuizInput => ({ courseId: 'c1', attempts: [], now: NOW, timeZone: 'UTC', seed: 7, ...o });
const topicsOf = (items: { topicId: string }[]) => [...new Set(items.map((i) => i.topicId))];

describe('quiz assembly', () => {
  it('is the same plan for the same inputs and seed, and every pick says why', () => {
    const ids = ['t0', 't1', 't2', 't3', 't4', 't5'];
    const m = mapOf(ids.map((id, i) => topic(id, i)));
    const states = [active('t0', 'learning', { due: PAST, recall: 0.7 }), active('t1', 'learning', { due: PAST, recall: 0.8, level: 2 }), active('t2', 'new'), active('t3', 'known'), waiting('t4'), waiting('t5')];
    const i = input({ map: m, states, questions: bank(ids) });
    const a = assembleQuiz(i);
    expect(assembleQuiz(i)).toEqual(a);
    expect(a.plan.items.length).toBeGreaterThanOrEqual(QUIZ_MIN);
    expect(a.plan.items.length).toBeLessThanOrEqual(QUIZ_MAX);
    expect(a.plan).toMatchObject({ courseId: 'c1', profile: 'quiz', examTopicIds: null, seed: 7, bounds: { min: QUIZ_MIN, max: QUIZ_MAX }, changes: [] });
    for (const item of a.plan.items) expect(['due', 'weak', 'new', 'probe', 'check', 'anchor']).toContain(item.reason);
    // Never the same question twice
    expect(new Set(a.plan.items.map((x) => x.questionId)).size).toBe(a.plan.items.length);
    // Another seed picks differently somewhere (the levels drawn, or which of equal questions)
    const others = [1, 2, 3, 4, 5].map((seed) => assembleQuiz({ ...i, seed }).plan.items.map((x) => x.questionId).join());
    expect(others.some((o) => o !== a.plan.items.map((x) => x.questionId).join())).toBe(true);
  });

  it('serves due reviews first (lowest recall first), then weak topics, probes, new ones and a check', () => {
    const ids = ['due-high', 'due-low', 'weak', 'new', 'known-a', 'known-b', 'p0', 'p1'];
    const m = mapOf(ids.map((id, i) => topic(id, i)));
    const questions = bank(ids);
    const weakQ = questions.find((q) => q.topicId === 'weak')!;
    const states = [
      active('due-high', 'learning', { due: PAST, recall: 0.85 }),
      active('due-low', 'learning', { due: PAST, recall: 0.6 }),
      active('weak', 'learning', { recall: 0.95 }),
      active('new', 'new'),
      active('known-a', 'known', { lastSeenAt: '2026-11-20T00:00:00.000Z' }),
      active('known-b', 'known', { lastSeenAt: '2026-11-01T00:00:00.000Z' }),
      waiting('p0'),
      waiting('p1'),
    ];
    // The last quiz on 'weak' went wrong
    const attempts = [attempt([{ questionId: weakQ.id, topicId: 'weak', level: weakQ.level, right: false }])];
    const { plan, frontier } = assembleQuiz(input({ map: m, states, questions, attempts }));
    // Not coping on average? 0.85, 0.6, 0.95, 0.95, 0.95, 0.95 average 0.875: introducing
    expect(frontier.introduce).toEqual(['p0', 'p1']);
    expect(topicsOf(plan.items)).toEqual(['due-low', 'due-high', 'weak', 'p0', 'p1', 'new', 'known-b']);
    const first = (t: string) => plan.items.find((x) => x.topicId === t)!;
    expect(first('due-low').reason).toBe('due');
    expect(first('weak').reason).toBe('weak');
    expect(first('new').reason).toBe('new');
    // The known topic seen longest ago gets the check, and only CHECKS_PER_QUIZ of them
    expect(plan.items.filter((x) => x.reason === 'check')).toHaveLength(CHECKS_PER_QUIZ);
    expect(first('known-b')).toMatchObject({ reason: 'check', level: 3 });
    // Probes: PROBE_QUESTIONS level-1 questions each, together
    for (const p of ['p0', 'p1']) {
      const probe = plan.items.filter((x) => x.topicId === p);
      expect(probe).toHaveLength(PROBE_QUESTIONS);
      expect(probe.every((x) => x.level === 1 && x.reason === 'probe')).toBe(true);
    }
    const at = plan.items.findIndex((x) => x.topicId === 'p0');
    expect(plan.items.slice(at, at + PROBE_QUESTIONS).every((x) => x.topicId === 'p0')).toBe(true);
    // No topic past PER_TOPIC_MAX
    for (const t of ids) expect(plan.items.filter((x) => x.topicId === t).length).toBeLessThanOrEqual(PER_TOPIC_MAX);
  });

  it('asks a probe only at level 1, and skips a new topic with no level-1 question', () => {
    const m = mapOf([topic('p0', 0), topic('p1', 1), topic('l', 2)]);
    const questions = [question('p0', 1), question('p0', 2), question('p0', 2), question('p1', 2), question('p1', 3), ...bank(['l'])];
    const { plan } = assembleQuiz(input({ map: m, states: [waiting('p0'), waiting('p1'), active('l', 'learning', { due: PAST })], questions }));
    expect(plan.items.filter((x) => x.topicId === 'p0')).toEqual([expect.objectContaining({ level: 1, reason: 'probe' })]);
    expect(plan.items.some((x) => x.topicId === 'p1')).toBe(false);
  });

  it('keeps an exam-style anchor for every known topic it asks about', () => {
    const ids = ['k0', 'k1', 'k2'];
    const m = mapOf(ids.map((id, i) => topic(id, i)));
    const states = ids.map((id) => active(id, 'known', { due: PAST, recall: 0.86 }));
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { plan } = assembleQuiz(input({ map: m, states, questions: bank(ids), seed }));
      for (const t of ids) expect(plan.items.find((x) => x.topicId === t)).toMatchObject({ level: 3, reason: 'anchor' });
    }
  });

  it('draws each question’s level from its topic’s stage, below, at or above its level', () => {
    for (const stage of ['new', 'learning', 'known'] as const) {
      const [below, at] = LEVEL_SHARES[stage];
      expect(levelFor(stage, 2, () => 0)).toBe(1);
      expect(levelFor(stage, 2, () => below - 1e-9)).toBe(1);
      expect(levelFor(stage, 2, () => below)).toBe(2);
      expect(levelFor(stage, 2, () => below + at - 1e-9)).toBe(2);
      expect(levelFor(stage, 2, () => below + at)).toBe(3);
      // Never outside 1-3
      expect(levelFor(stage, 1, () => 0)).toBe(1);
      expect(levelFor(stage, 3, () => 0.999)).toBe(3);
    }
    // Over many draws, roughly in the shares
    const random = seeded(3);
    const counts = [0, 0, 0];
    for (let i = 0; i < 3000; i++) counts[levelFor('learning', 2, random) - 1]! += 1;
    LEVEL_SHARES.learning.forEach((share, i) => expect(Math.abs(counts[i]! / 3000 - share)).toBeLessThan(0.04));
  });

  it('takes the nearest level when a topic has none at the level drawn', () => {
    const m = mapOf([topic('t', 0)]);
    const questions = [question('t', 3), question('t', 3), question('t', 3), question('t', 3), question('t', 3)];
    const { plan } = assembleQuiz(input({ map: m, states: [active('t', 'new', { due: PAST })], questions }));
    expect(plan.items).toHaveLength(PER_TOPIC_MAX);
    expect(plan.items.every((x) => x.level === 3)).toBe(true);
  });

  it('asks unseen questions first, then the ones asked longest ago', () => {
    const m = mapOf([topic('t', 0)]);
    const qs = [question('t', 1), question('t', 1), question('t', 1)];
    const attempts = [
      attempt([{ questionId: qs[0]!.id, topicId: 't', level: 1, right: true }], '2026-11-01T00:00:00.000Z'),
      attempt([{ questionId: qs[1]!.id, topicId: 't', level: 1, right: true }], '2026-11-10T00:00:00.000Z'),
    ];
    for (const seed of [1, 2, 3]) expect(questionPool(m, qs, attempts, seeded(seed)).get('t')!.map((q) => q.id)).toEqual([qs[2]!.id, qs[0]!.id, qs[1]!.id]);
  });

  it('skips retired and flagged questions, and follows the lineage to today’s topics', () => {
    const m = mapOf([topic('merged', 0), topic('half-a', 1), topic('half-b', 2)], [
      { id: 'old-1', name: 'old', replacedBy: ['merged'], retiredAt: PAST },
      { id: 'parent', name: 'parent', replacedBy: ['half-a', 'half-b'], retiredAt: PAST },
      { id: 'gone', name: 'gone', replacedBy: [], retiredAt: PAST },
    ]);
    const fromOld = question('old-1', 1);
    const ok = question('merged', 1);
    const retired = question('merged', 1, { retiredAt: PAST });
    const flagged = question('merged', 1, { flag: 'wrong-answer' });
    const fromParent = question('parent', 1);
    const fromGone = question('gone', 1);
    const pool = questionPool(m, [fromOld, ok, retired, flagged, fromParent, fromGone], [], seeded(1));
    expect(pool.get('merged')!.map((q) => q.id).sort()).toEqual([fromOld.id, ok.id].sort());
    // A split parent's questions could be about either half: neither gets them
    expect(pool.has('half-a') || pool.has('half-b')).toBe(false);
    expect([...pool.values()].flat().some((q) => q.id === fromGone.id)).toBe(false);
  });

  it('counts a topic weak from answers given under a retired id', () => {
    const m = mapOf([topic('merged', 0), topic('fine', 1)], [{ id: 'old', name: 'old', replacedBy: ['merged'], retiredAt: '2026-12-02T00:00:00.000Z' }]);
    const questions = bank(['merged', 'fine']);
    const attempts = [attempt([{ questionId: 'gone-q', topicId: 'old', level: 2, right: false }])];
    const { plan } = assembleQuiz(input({ map: m, states: [active('merged', 'learning'), active('fine', 'learning')], questions, attempts }));
    expect(plan.items[0]).toMatchObject({ topicId: 'merged', reason: 'weak' });
  });
});

describe('quiz length', () => {
  const ids = Array.from({ length: 12 }, (_, i) => `t${i}`);
  const m = (difficulty = 0.5) => mapOf(ids.map((id, i) => topic(id, i, difficulty)));
  /** `due` topics due; the rest learning and not due. */
  const states = (due: number) => ids.map((id, i) => active(id, 'learning', i < due ? { due: PAST } : {}));
  const questions = bank(ids);
  const plain = (o: Partial<QuizInput> = {}) => assembleQuiz(input({ map: m(), states: states(0), questions, ...o }));

  it('starts from the base and adds for each topic due', () => {
    expect(plain().length.target).toBe(QUIZ_BASE_LENGTH);
    expect(plain().plan.items).toHaveLength(QUIZ_BASE_LENGTH);
    const due = assembleQuiz(input({ map: m(), states: states(3), questions: bank(ids) }));
    expect(due.length.target).toBe(QUIZ_BASE_LENGTH + 3 * PER_DUE_TOPIC);
    expect(due.length.why.join(' ')).toContain('3 topics due');
  });

  it('is shorter after good scores and longer after poor ones (the last few quizzes)', () => {
    const q = bank(ids)[0]!;
    const quizzes = (score: number) => [0, 1, 2, 3].map((i) => attempt([{ questionId: q.id, topicId: 't0', level: 1, right: true }], `2026-11-2${i}T00:00:00.000Z`, score));
    expect(plain({ attempts: quizzes(0.9) }).length.target).toBe(QUIZ_BASE_LENGTH + LENGTH_WHEN_GOOD);
    expect(plain({ attempts: quizzes(0.5) }).length.target).toBe(QUIZ_BASE_LENGTH + LENGTH_WHEN_POOR);
    expect(plain({ attempts: quizzes(0.7) }).length.target).toBe(QUIZ_BASE_LENGTH);
    // Only the most recent count: an old poor run, then good ones
    const mixed = [...quizzes(0.2), ...quizzes(0.95).map((a, i) => ({ ...a, id: `b${i}`, finishedAt: `2026-12-0${i + 1}T00:00:00.000Z` }))];
    expect(plain({ attempts: mixed }).length.target).toBe(QUIZ_BASE_LENGTH + LENGTH_WHEN_GOOD);
  });

  it('is shorter for hard material and late at night in the student’s time zone', () => {
    expect(assembleQuiz(input({ map: m(0.8), states: states(0), questions: bank(ids) })).length.target).toBe(QUIZ_BASE_LENGTH + LENGTH_WHEN_HARD);
    // 18:00 UTC is 03:00 in Tokyo (late) and 13:00 in New York (not)
    expect(plain({ timeZone: 'Asia/Tokyo' }).length.target).toBe(QUIZ_BASE_LENGTH + LENGTH_WHEN_LATE);
    expect(plain({ timeZone: 'America/New_York' }).length.target).toBe(QUIZ_BASE_LENGTH);
  });

  it('stays within the bounds, and the upcoming-tests hook changes nothing yet', () => {
    const many = Array.from({ length: 40 }, (_, i) => `d${i}`);
    const big = assembleQuiz(input({ map: mapOf(many.map((id, i) => topic(id, i))), states: many.map((id) => active(id, 'learning', { due: PAST })), questions: bank(many) }));
    expect(big.length.target).toBe(QUIZ_MAX);
    expect(big.plan.items).toHaveLength(QUIZ_MAX);
    const small = plain({ timeZone: 'Asia/Tokyo', map: m(0.8), attempts: [attempt([], PAST, 0.95)] });
    expect(small.length.target).toBe(QUIZ_MIN);
    expect(plain({ upcomingTests: [{ on: '2026-12-08', topicIds: ['t0'] }] })).toEqual(plain());
  });

  it('fills up with other topics, and is shorter only when there aren’t enough questions', () => {
    // One topic due with a single question: the rest of the class fills in as checks
    const qs = [question('t0', 1), ...bank(ids.slice(1), 1)];
    const states1 = ids.map((id, i) => active(id, 'learning', i === 0 ? { due: PAST } : {}));
    const { plan, length } = assembleQuiz(input({ map: m(), states: states1, questions: qs }));
    expect(plan.items).toHaveLength(length.target);
    expect(plan.items[0]).toMatchObject({ topicId: 't0', reason: 'due' });
    expect(plan.items.slice(1).every((x) => x.reason === 'check' && x.topicId !== 't0')).toBe(true);
    // Too few questions in the whole class
    const { plan: short, length: shortLength } = assembleQuiz(input({ map: mapOf([topic('t0', 0)]), states: [active('t0', 'learning', { due: PAST })], questions: [question('t0', 1), question('t0', 2)] }));
    expect(short.items).toHaveLength(2);
    expect(shortLength.why.at(-1)).toContain('Only 2 questions');
    // No questions at all: an empty plan, never a made-up question
    expect(assembleQuiz(input({ map: m(), states: states(2), questions: [] })).plan.items).toEqual([]);
  });
});

describe('during the quiz', () => {
  const ids = ['t0', 't1', 't2', 't3'];
  const base = () => input({ map: mapOf(ids.map((id, i) => topic(id, i))), states: ids.map((id) => active(id, 'learning', { level: 2, due: PAST })), questions: bank(ids) });
  const answers = (plan: { items: { questionId: string }[] }, rights: (boolean | null)[]): Answered[] => rights.map((right, i) => ({ questionId: plan.items[i]!.questionId, right }));

  it('ends early when it’s going well, but not before enough is answered', () => {
    const i = base();
    const { plan } = assembleQuiz(i);
    const enough = Math.max(QUIZ_MIN, Math.ceil(plan.items.length * END_EARLY_AFTER));
    expect(adjustQuiz(plan, i, answers(plan, Array(enough - 1).fill(true)))).toBe(plan);
    const ended = adjustQuiz(plan, i, answers(plan, Array(enough).fill(true)));
    expect(ended.items).toEqual(plan.items.slice(0, enough));
    expect(ended.changes).toEqual([expect.objectContaining({ afterQuestion: enough, change: 'ended', by: 0 })]);
    expect(ended.changes[0]!.why).toMatch(/ending early/);
    // One wrong among them: carries on
    expect(adjustQuiz(plan, i, answers(plan, [false, ...Array(enough - 1).fill(true)]))).toBe(plan);
  });

  it('doesn’t count short answers, which are marked at the end', () => {
    const i = base();
    const { plan } = assembleQuiz(i);
    const enough = Math.max(QUIZ_MIN, Math.ceil(plan.items.length * END_EARLY_AFTER));
    // All short so far: no score, no change
    expect(adjustQuiz(plan, i, answers(plan, Array(enough).fill(null)))).toBe(plan);
    // The marked ones all right: ends, however many short answers came between
    expect(adjustQuiz(plan, i, answers(plan, [null, null, null, ...Array(enough - 3).fill(true)])).changes[0]!.change).toBe('ended');
  });

  it('adds questions at the end when it’s going badly: on what was missed, a level lower, never past the maximum', () => {
    const i = base();
    const { plan } = assembleQuiz(i);
    const n = plan.items.length;
    // Badly, but not yet at the end: no change
    expect(adjustQuiz(plan, i, answers(plan, Array(n - 1).fill(false)))).toBe(plan);
    const rights = Array(n).fill(false).map((_, k) => k % 3 === 2);
    const grown = adjustQuiz(plan, i, answers(plan, rights));
    expect(grown.items.slice(0, n)).toEqual(plan.items);
    expect(grown.items).toHaveLength(n + EXTEND_BY);
    expect(grown.changes).toEqual([expect.objectContaining({ afterQuestion: n, change: 'extended', by: EXTEND_BY })]);
    const extra = grown.items.slice(n);
    const firstMiss = plan.items[0]!;
    expect(extra[0]).toMatchObject({ topicId: firstMiss.topicId, level: Math.max(1, firstMiss.level - 1), reason: 'weak' });
    expect(new Set(grown.items.map((x) => x.questionId)).size).toBe(grown.items.length);
    // Missed topics come first, even when the plan's first topic was answered right
    const firstRight = plan.items.map((x) => x.topicId === plan.items[0]!.topicId);
    const missedLater = plan.items.find((x) => x.topicId !== plan.items[0]!.topicId)!;
    expect(adjustQuiz(plan, i, answers(plan, firstRight)).items[n]).toMatchObject({ topicId: missedLater.topicId, level: Math.max(1, missedLater.level - 1) });
    // The same answers give the same extension
    expect(adjustQuiz(plan, i, answers(plan, rights))).toEqual(grown);
    // At the maximum: nothing more
    const full = { ...plan, bounds: { min: QUIZ_MIN, max: n } };
    expect(adjustQuiz(full, i, answers(plan, rights))).toBe(full);
    // Room for one only
    expect(adjustQuiz({ ...plan, bounds: { min: QUIZ_MIN, max: n + 1 } }, i, answers(plan, rights)).items).toHaveLength(n + 1);
    // Going well enough at the end: no change
    expect(adjustQuiz(plan, i, answers(plan, Array(n).fill(true).map((_, k) => k !== 0)))).toBe(plan);
  });

  it('adds nothing when no unused question is left', () => {
    const i = input({ map: mapOf([topic('t0', 0)]), states: [active('t0', 'learning', { due: PAST })], questions: [question('t0', 1), question('t0', 1), question('t0', 2), question('t0', 2), question('t0', 3)] });
    const { plan } = assembleQuiz(i);
    expect(plan.items).toHaveLength(PER_TOPIC_MAX);
    // Only the plan's own questions exist: every one is used
    expect(adjustQuiz(plan, { ...i, questions: i.questions.filter((q) => plan.items.some((x) => x.questionId === q.id)) }, answers(plan, Array(plan.items.length).fill(false)))).toBe(plan);
  });
});
