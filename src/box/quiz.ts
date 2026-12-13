// Quiz assembly (DESIGN "The black box", section 6; #206): which questions a quiz asks, at which levels, and how long
// it is, from the practice set and the learner model. Pure and instant: no network, no clock (the caller passes `now`
// and the time zone), no storage, and the same inputs and seed always give the same plan. Every pick records why, and
// so does every change of length during the quiz, for the debug view.
//
// A quiz runs like this: `assembleQuiz` makes the plan; after each answer the screen calls `adjustQuiz`, which may end
// the quiz early or add questions (always within QUIZ_MIN and QUIZ_MAX); the next question is `plan.items[answered]`,
// and the quiz is over when every item is answered. Give exam (task 11, #210) builds on the same pieces with its own
// bounds (EXAM_MIN, EXAM_MAX): `questionPool`, `levelFor`, `seeded`.
import type { Attempt, Level, PickReason, PlanChange, PlanItem, PracticeQuestion, QuizPlan, Stage, TopicMap, TopicState } from '../types/box';
import { frontier, type Frontier } from './frontier';
import { howRight } from './learner';
import {
  CHECKS_PER_QUIZ,
  END_EARLY_AFTER,
  END_EARLY_SCORE,
  EXTEND_BELOW,
  EXTEND_BY,
  GOOD_RECENT_SCORE,
  HARD_MATERIAL,
  LATE_FROM_HOUR,
  LATE_UNTIL_HOUR,
  LENGTH_WHEN_GOOD,
  LENGTH_WHEN_HARD,
  LENGTH_WHEN_LATE,
  LENGTH_WHEN_POOR,
  LEVEL_SHARES,
  MOSTLY_RIGHT,
  PER_DUE_TOPIC,
  PER_TOPIC_MAX,
  POOR_RECENT_SCORE,
  PROBE_QUESTIONS,
  QUIZ_BASE_LENGTH,
  QUIZ_MAX,
  QUIZ_MIN,
  RECENT_QUIZZES,
} from './rules';

/** A test coming up (a hook: DESIGN says it does nothing this cycle). */
export interface UpcomingTest {
  on: string; // ISO date
  topicIds: string[];
}

export interface QuizInput {
  courseId: string;
  map: TopicMap;
  /** Every current topic's state at `now`: learner.ts `replay(map, attempts, now)`. */
  states: TopicState[];
  /** The class's questions (`listQuestions`): retired and flagged ones are skipped here. */
  questions: PracticeQuestion[];
  /** The class's attempts, oldest first (`listAttempts`): past scores, and which questions were asked when. */
  attempts: Attempt[];
  now: Date;
  timeZone: string;
  seed: number;
  /** Not used yet (DESIGN section 6: a hook that does nothing this cycle). */
  upcomingTests?: UpcomingTest[];
}

/** A plan with how its length was chosen and where the frontier stood: for the debug view, never stored. */
export interface Assembly {
  plan: QuizPlan;
  /** The length aimed for, and a sentence for each thing that set it. */
  length: { target: number; why: string[] };
  frontier: Frontier;
}

/** An answer given so far: `right` is null for a short answer, marked only at the end. */
export interface Answered {
  questionId: string;
  right: boolean | null;
}

// --- Pieces Give exam reuses ---

/** A deterministic random number source from a seed (mulberry32): numbers from 0 to under 1. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/**
 * The level of a topic's next question: one below its level, at it or one above, drawn with its stage's
 * LEVEL_SHARES and clamped to 1-3.
 */
export function levelFor(stage: Exclude<Stage, 'not-started'>, level: Level, random: () => number): Level {
  const [below, at] = LEVEL_SHARES[stage];
  const r = random();
  const offset = r < below ? -1 : r < below + at ? 0 : 1;
  return Math.min(3, Math.max(1, level + offset)) as Level;
}

/**
 * The questions that can be asked, by current topic: not retired, not flagged, and written for a topic that is current
 * or was merged into exactly one current topic (a question of a split topic could be about either half, so it waits
 * for new ones). In each topic, questions never asked come first, then those asked longest ago; ties in the seed's order.
 */
export function questionPool(map: TopicMap, questions: PracticeQuestion[], attempts: Attempt[], random: () => number): Map<string, PracticeQuestion[]> {
  const resolve = resolver(map);
  const lastAsked = new Map<string, number>();
  for (const a of attempts) for (const answer of a.answers) lastAsked.set(answer.questionId, Math.max(lastAsked.get(answer.questionId) ?? 0, Date.parse(a.finishedAt)));
  const tie = new Map(questions.map((q) => [q.id, random()]));
  const pool = new Map<string, PracticeQuestion[]>();
  for (const q of questions) {
    if (q.retiredAt !== null || q.flag !== null) continue;
    const topics = resolve(q.topicId);
    if (topics.length !== 1) continue;
    pool.set(topics[0]!, [...(pool.get(topics[0]!) ?? []), q]);
  }
  for (const list of pool.values()) list.sort((a, b) => (lastAsked.get(a.id) ?? -1) - (lastAsked.get(b.id) ?? -1) || tie.get(a.id)! - tie.get(b.id)!);
  return pool;
}

/** The current topics an id stands for: itself, what replaced it (through later retirements), or none if dropped. */
function resolver(map: TopicMap): (id: string) => string[] {
  const current = new Set(map.topics.map((t) => t.id));
  const replacedBy = new Map(map.retired.map((r) => [r.id, r.replacedBy]));
  const live = (id: string, seen: Set<string>): string[] => {
    if (current.has(id)) return [id];
    if (seen.has(id)) return [];
    seen.add(id);
    return [...new Set((replacedBy.get(id) ?? []).flatMap((n) => live(n, seen)))];
  };
  return (id) => live(id, new Set());
}

/** The score so far, weighted by level, over the marked answers (short answers wait for the end); null if none. */
export function runningScore(plan: QuizPlan, answered: Answered[]): number | null {
  const levelOf = new Map(plan.items.map((i) => [i.questionId, i.level]));
  let weight = 0;
  let got = 0;
  for (const a of answered) {
    if (a.right === null) continue;
    const level = levelOf.get(a.questionId) ?? 1;
    weight += level;
    if (a.right) got += level;
  }
  return weight === 0 ? null : got / weight;
}

// --- Assembly ---

type Category = 'due' | 'weak' | 'probe' | 'new' | 'check' | 'filler';

interface Slot {
  topicId: string;
  category: Category;
  stage: Exclude<Stage, 'not-started'>;
  level: Level;
  /** How many questions this topic may have in the quiz. */
  cap: number;
  given: number;
}

/**
 * The quiz to ask now. Topics in this order: reviews that are due (lowest recall first), weak ones (their last quiz
 * mostly wrong), the frontier's new topics (a probe: PROBE_QUESTIONS level-1 questions each), new topics on their
 * second contact, then CHECKS_PER_QUIZ known topics not due (seen longest ago). Each gets one question in turn, then
 * another round, up to PER_TOPIC_MAX each, until the length is reached. When that's still short, the other active
 * topics fill in as checks, lowest recall first. A known topic's first question is level 3 (the anchor); the rest are drawn by
 * stage (`levelFor`), taking the nearest level when a topic has none at the one drawn. A topic with no questions to
 * ask is skipped, and a class without enough questions gets a shorter quiz (never a made-up one).
 */
export function assembleQuiz(input: QuizInput): Assembly {
  const random = seeded(input.seed);
  const pool = questionPool(input.map, input.questions, input.attempts, random);
  const f = frontier(input.map, input.states, input.now, input.timeZone);
  const slots = orderTopics(input, f, pool);
  const length = chooseLength(input, slots);

  const used = new Set<string>();
  const items: PlanItem[] = [];
  const take = (slot: Slot, reason: PickReason, level: Level) => {
    const list = pool.get(slot.topicId) ?? [];
    // A probe is level 1 only: no other level stands in for it
    const q = pick(reason === 'probe' ? list.filter((x) => x.level === 1) : list, level, used);
    if (!q) return false;
    used.add(q.id);
    slot.given += 1;
    items.push({ questionId: q.id, topicId: slot.topicId, level: q.level, reason });
    return true;
  };
  const ask = (slot: Slot) => {
    if (slot.given >= slot.cap) return false;
    if (slot.category === 'probe') return take(slot, 'probe', 1);
    if (slot.stage === 'known' && slot.given === 0) return take(slot, slot.category === 'check' || slot.category === 'filler' ? 'check' : 'anchor', 3);
    const reason: PickReason = slot.category === 'filler' ? 'check' : slot.category;
    return take(slot, reason, levelFor(slot.stage, slot.level, random));
  };

  // Round by round, one question per topic, until the goal; a probe is asked whole (its questions together) while
  // the quiz has room for it under QUIZ_MAX
  const fill = (round: Slot[], goal: number) => {
    for (let progress = true; progress && items.length < goal; ) {
      progress = false;
      for (const slot of round) {
        if (items.length >= goal) break;
        if (slot.category === 'probe' && items.length + slot.cap > QUIZ_MAX) continue;
        const count = slot.category === 'probe' ? slot.cap : 1;
        for (let i = 0; i < count; i++) if (ask(slot)) progress = true;
      }
    }
  };
  fill(slots.filter((s) => s.category !== 'filler'), length.target);
  fill(slots.filter((s) => s.category === 'filler'), length.target);

  const plan: QuizPlan = { courseId: input.courseId, profile: 'quiz', examTopicIds: null, seed: input.seed, bounds: { min: QUIZ_MIN, max: QUIZ_MAX }, items, changes: [] };
  if (items.length < QUIZ_MIN) length.why.push(`Only ${items.length} question${items.length === 1 ? '' : 's'} can be asked yet.`);
  return { plan, length, frontier: f };
}

/** Each topic the quiz could ask about, in the order it's served, with its category and how many questions it may have. */
function orderTopics(input: QuizInput, f: Frontier, pool: Map<string, PracticeQuestion[]>): Slot[] {
  const now = input.now.getTime();
  const has = (id: string) => (pool.get(id)?.length ?? 0) > 0;
  const weak = weakTopics(input);
  const active = input.states.filter((s) => s.stage !== 'not-started' && s.card !== null && s.recall !== null && has(s.topicId));
  const byRecall = (a: TopicState, b: TopicState) => a.recall! - b.recall! || a.level - b.level;
  const slot = (s: Pick<TopicState, 'topicId' | 'stage' | 'level'>, category: Category, cap: number): Slot => ({
    topicId: s.topicId,
    category,
    stage: s.stage === 'not-started' ? 'new' : s.stage,
    level: s.level,
    cap,
    given: 0,
  });

  const isDue = (s: TopicState) => Date.parse(s.card!.due) <= now;
  const due = active.filter(isDue).sort(byRecall);
  const rest = active.filter((s) => !isDue(s));
  const weakOnes = rest.filter((s) => weak.has(s.topicId)).sort(byRecall);
  const newOnes = rest.filter((s) => s.stage === 'new' && !weak.has(s.topicId)).sort(byRecall);
  const known = rest.filter((s) => s.stage === 'known' && !weak.has(s.topicId));
  const checks = [...known].sort((a, b) => (a.lastSeenAt ?? '').localeCompare(b.lastSeenAt ?? '') || byRecall(a, b)).slice(0, CHECKS_PER_QUIZ);
  const taken = new Set([...due, ...weakOnes, ...newOnes, ...checks].map((s) => s.topicId));
  const filler = rest.filter((s) => !taken.has(s.topicId)).sort(byRecall);

  return [
    ...due.map((s) => slot(s, 'due', PER_TOPIC_MAX)),
    ...weakOnes.map((s) => slot(s, 'weak', PER_TOPIC_MAX)),
    ...f.introduce.map((id) => slot({ topicId: id, stage: 'new', level: 1 }, 'probe', PROBE_QUESTIONS)),
    ...newOnes.map((s) => slot(s, 'new', PER_TOPIC_MAX)),
    ...checks.map((s) => slot(s, 'check', 1)),
    ...filler.map((s) => slot(s, 'filler', PER_TOPIC_MAX)),
  ];
}

/** Active topics whose last quiz went mostly wrong (below MOSTLY_RIGHT, weighted by level), through the lineage. */
function weakTopics(input: QuizInput): Set<string> {
  const resolve = resolver(input.map);
  const last = new Map<string, number>(); // topic → its score in the latest attempt that asked about it
  for (const attempt of input.attempts) {
    const byTopic = new Map<string, { got: number; weight: number }>();
    for (const a of attempt.answers) {
      for (const t of resolve(a.topicId)) {
        const s = byTopic.get(t) ?? { got: 0, weight: 0 };
        byTopic.set(t, { got: s.got + a.level * howRight(a), weight: s.weight + a.level });
      }
    }
    for (const [t, s] of byTopic) last.set(t, s.weight === 0 ? 0 : s.got / s.weight);
  }
  return new Set([...last].filter(([, score]) => score < MOSTLY_RIGHT).map(([t]) => t));
}

/** The first question at `level` not yet used; failing that, the nearest level (the lower first). */
export function pick(list: PracticeQuestion[], level: Level, used: Set<string>): PracticeQuestion | null {
  for (const l of [level, level - 1, level + 1, level - 2, level + 2]) {
    const q = list.find((x) => x.level === l && !used.has(x.id));
    if (q) return q;
  }
  return null;
}

/** How many questions to aim for, and why: past scores, what's due, how hard its topics are, the time of day; within the bounds. */
function chooseLength(input: QuizInput, slots: Slot[]): { target: number; why: string[] } {
  const why: string[] = [`Starting from ${QUIZ_BASE_LENGTH}.`];
  let n = QUIZ_BASE_LENGTH;
  const due = slots.filter((s) => s.category === 'due').length;
  if (due > 0) {
    n += due * PER_DUE_TOPIC;
    why.push(`${due} topic${due === 1 ? '' : 's'} due: +${due * PER_DUE_TOPIC}.`);
  }
  const recent = input.attempts.filter((a) => a.profile === 'quiz').slice(-RECENT_QUIZZES);
  if (recent.length > 0) {
    const average = recent.reduce((s, a) => s + a.score, 0) / recent.length;
    if (average >= GOOD_RECENT_SCORE) {
      n += LENGTH_WHEN_GOOD;
      why.push(`Recent scores are good (${Math.round(average * 100)}%): ${LENGTH_WHEN_GOOD}.`);
    } else if (average < POOR_RECENT_SCORE) {
      n += LENGTH_WHEN_POOR;
      why.push(`Recent scores are low (${Math.round(average * 100)}%): +${LENGTH_WHEN_POOR}.`);
    }
  }
  const difficulty = new Map(input.map.topics.map((t) => [t.id, t.difficulty]));
  const inPlay = slots.map((s) => difficulty.get(s.topicId) ?? 0);
  if (inPlay.length > 0 && inPlay.reduce((a, b) => a + b, 0) / inPlay.length >= HARD_MATERIAL) {
    n += LENGTH_WHEN_HARD;
    why.push(`Hard material: ${LENGTH_WHEN_HARD}.`);
  }
  const hour = localHour(input.now, input.timeZone);
  if (hour >= LATE_FROM_HOUR || hour < LATE_UNTIL_HOUR) {
    n += LENGTH_WHEN_LATE;
    why.push(`Late at night: ${LENGTH_WHEN_LATE}.`);
  }
  const target = Math.min(QUIZ_MAX, Math.max(QUIZ_MIN, n));
  if (target !== n) why.push(`Kept within ${QUIZ_MIN}-${QUIZ_MAX}.`);
  return { target, why };
}

/** The hour, 0-23, on the wall clock of `timeZone`. */
function localHour(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', hourCycle: 'h23' }).formatToParts(at);
  return Number(parts.find((p) => p.type === 'hour')?.value);
}

// --- During the quiz ---

/**
 * The plan after another answer. It ends early once at least END_EARLY_AFTER of the planned questions (and QUIZ_MIN)
 * are answered with a score so far of at least END_EARLY_SCORE. At the last planned question, a score below
 * EXTEND_BELOW adds up to EXTEND_BY questions (never past QUIZ_MAX): first on the topics answered wrong, a level
 * lower than the miss, then on the plan's other topics. Short answers aren't marked until the end, so they count for
 * neither. `input` must be the one the plan was assembled from. Returns the same plan when nothing changes.
 */
export function adjustQuiz(plan: QuizPlan, input: QuizInput, answered: Answered[]): QuizPlan {
  const n = answered.length;
  const { min, max } = plan.bounds;
  const score = runningScore(plan, answered);
  if (score === null || n > plan.items.length) return plan;

  if (n < plan.items.length) {
    const enough = Math.max(min, Math.ceil(plan.items.length * END_EARLY_AFTER));
    if (n < enough || score < END_EARLY_SCORE) return plan;
    const change: PlanChange = { afterQuestion: n, change: 'ended', by: 0, why: `${Math.round(score * 100)}% right after ${n} of ${plan.items.length}: ending early.` };
    return { ...plan, items: plan.items.slice(0, n), changes: [...plan.changes, change] };
  }

  if (score >= EXTEND_BELOW) return plan;
  const random = seeded(input.seed + plan.changes.length + 1);
  const pool = questionPool(input.map, input.questions, input.attempts, random);
  const used = new Set(plan.items.map((i) => i.questionId));
  const room = Math.min(EXTEND_BY, max - n);
  const extra: PlanItem[] = [];
  const asked = new Map(plan.items.map((i) => [i.questionId, i]));
  const missed = answered.filter((a) => a.right === false).map((a) => asked.get(a.questionId)!);
  const others = [...new Map(plan.items.map((i) => [i.topicId, i])).values()];
  for (const from of [...missed, ...others]) {
    if (extra.length >= room) break;
    const level = Math.max(1, from.level - (missed.includes(from) ? 1 : 0)) as Level;
    const q = pick(pool.get(from.topicId) ?? [], level, used);
    if (!q) continue;
    used.add(q.id);
    extra.push({ questionId: q.id, topicId: from.topicId, level: q.level, reason: 'weak' });
  }
  if (extra.length === 0) return plan;
  const change: PlanChange = { afterQuestion: n, change: 'extended', by: extra.length, why: `${Math.round(score * 100)}% right after ${n}: ${extra.length} more on what was missed.` };
  return { ...plan, items: [...plan.items, ...extra], changes: [...plan.changes, change] };
}
