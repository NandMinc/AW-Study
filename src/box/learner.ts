// The learner model (DESIGN "The black box", section 3; #205): each topic's memory tracked with FSRS (`ts-fsrs`), its
// level beside it, and its stage. Nothing here is stored: the state is rebuilt by replaying the class's attempts in
// order, through the topic map's lineage, so it's always exactly what the history says. Pure: no network, no clock
// (the caller passes `now`), no storage.
import { createEmptyCard, fsrs, Rating, State, type Card, type Grade } from 'ts-fsrs';
import type { Attempt, AttemptAnswer, FsrsCard, Level, RetiredTopic, Stage, TopicMap, TopicState } from '../types/box';
import { FAST_TRACK_LEVEL, FSRS_MAXIMUM_INTERVAL_DAYS, FSRS_REQUEST_RETENTION, KNOWN_RECALL, LEVEL_UP_RUN, MOSTLY_RIGHT, RIGHT_ENOUGH } from './rules';

const DAY_MS = 86_400_000;

/** Fuzz off and no learning steps: one review per topic per quiz, and replay gives the same cards every time. */
export const scheduler = fsrs({
  enable_fuzz: false,
  enable_short_term: false,
  request_retention: FSRS_REQUEST_RETENTION,
  maximum_interval: FSRS_MAXIMUM_INTERVAL_DAYS,
});

export type TopicGrade = 'again' | 'hard' | 'good' | 'easy';
const RATING: Record<TopicGrade, Grade> = { again: Rating.Again, hard: Rating.Hard, good: Rating.Good, easy: Rating.Easy };

/** How right one answer was, 0 to 1: a choice is right or not; a short answer is its mark ÷ points. */
export function howRight(answer: AttemptAnswer): number {
  return answer.form === 'choice' ? (answer.right ? 1 : 0) : answer.outOf > 0 ? answer.mark / answer.outOf : 0;
}

/**
 * The grade one quiz gives a topic, from that topic's answers in it, weighted by level: all right is Good, or Easy
 * when one was above the topic's level (or at its first contact: a fast-track); mostly right is Hard; else Again.
 */
export function gradeTopic(answers: AttemptAnswer[], level: Level, firstContact: boolean): TopicGrade {
  const weight = answers.reduce((n, a) => n + a.level, 0);
  const weighted = weight === 0 ? 0 : answers.reduce((n, a) => n + a.level * howRight(a), 0) / weight;
  if (answers.length > 0 && answers.every((a) => howRight(a) === 1)) {
    return firstContact || answers.some((a) => a.level > level) ? 'easy' : 'good';
  }
  return weighted >= MOSTLY_RIGHT ? 'hard' : 'again';
}

/**
 * The level after a quiz's answers, in the order asked: LEVEL_UP_RUN right answers in a row at or above the level
 * raise it by one; a wrong answer at or below it lowers it by one (at most one level down per quiz, never below 1).
 * A wrong answer above the level only ends the run.
 */
export function nextLevel(level: Level, run: number, answers: AttemptAnswer[]): { level: Level; run: number } {
  let dropped = false;
  for (const a of answers) {
    if (howRight(a) >= RIGHT_ENOUGH) {
      if (a.level >= level) run += 1;
      if (run >= LEVEL_UP_RUN && level < 3) {
        level = (level + 1) as Level;
        run = 0;
      }
    } else {
      run = 0;
      if (a.level <= level && level > 1 && !dropped) {
        level = (level - 1) as Level;
        dropped = true;
      }
    }
  }
  return { level, run };
}

/** One topic while replaying. */
interface Working {
  card: Card | null;
  level: Level;
  run: number;
  fastTracked: boolean;
  introducedAt: string | null;
  lastSeenAt: string | null;
  previousReview: string | null; // the review before the last, for elapsedDays
  attempts: number;
}

const notStarted = (): Working => ({ card: null, level: 1, run: 0, fastTracked: false, introducedAt: null, lastSeenAt: null, previousReview: null, attempts: 0 });

/**
 * FSRS's chance the student would recall it at `at`, 0 to 1: FSRS-6's forgetting curve, R = (1 + f·t/S)^-d with
 * f = 0.9^(-1/d) - 1, its decay d from the scheduler's own parameters. Unlike ts-fsrs's `retrievability`, which counts
 * whole days (so a topic failed this morning reads 1 all day), t is in fractional days.
 */
export function recallAt(card: Card, at: Date): number {
  if (card.state === State.New || !card.last_review || card.stability <= 0) return 0;
  const days = Math.max(0, (at.getTime() - card.last_review.getTime()) / DAY_MS);
  const decay = scheduler.parameters.w[20]!;
  const factor = 0.9 ** (-1 / decay) - 1;
  return Math.min(1, Math.max(0, (1 + (factor * days) / card.stability) ** -decay));
}

/** One quiz's answers about one topic: one FSRS review at the quiz's end, then the level. */
function review(w: Working, answers: AttemptAnswer[], at: Date): Working {
  const firstContact = w.card === null;
  const grade = gradeTopic(answers, w.level, firstContact);
  const card = scheduler.next(w.card ?? createEmptyCard(at), at, RATING[grade]).card;
  let { level, run } = nextLevel(w.level, w.run, answers);
  let fastTracked = w.fastTracked;
  if (firstContact && grade === 'easy') {
    level = Math.max(level, FAST_TRACK_LEVEL) as Level;
    fastTracked = true;
  }
  const iso = at.toISOString();
  return { card, level, run, fastTracked, introducedAt: w.introducedAt ?? iso, lastSeenAt: iso, previousReview: w.lastSeenAt, attempts: w.attempts + 1 };
}

/** Which of two started states is weaker: lower recall at `at`, then lower level, then fewer reviews. */
function weaker(a: Working, b: Working, at: Date): Working {
  const ra = recallAt(a.card!, at);
  const rb = recallAt(b.card!, at);
  if (ra !== rb) return ra < rb ? a : b;
  if (a.level !== b.level) return a.level < b.level ? a : b;
  return a.card!.reps <= b.card!.reps ? a : b;
}

const STATE_NAME: Record<number, FsrsCard['state']> = { [State.New]: 'new', [State.Learning]: 'learning', [State.Review]: 'review', [State.Relearning]: 'relearning' };

function cardJson(w: Working): FsrsCard {
  const c = w.card!;
  return {
    due: c.due.toISOString(),
    stability: c.stability,
    difficulty: c.difficulty,
    elapsedDays: w.previousReview && w.lastSeenAt ? Math.floor((Date.parse(w.lastSeenAt) - Date.parse(w.previousReview)) / DAY_MS) : 0,
    scheduledDays: c.scheduled_days,
    reps: c.reps,
    lapses: c.lapses,
    state: STATE_NAME[c.state] ?? 'review',
    lastReview: c.last_review ? c.last_review.toISOString() : null,
  };
}

/** The stage: not started; new until its second quiz (unless fast-tracked); known at level 3 with good recall. */
export function stageOf(w: { card: unknown; level: Level; attempts: number; fastTracked: boolean }, recall: number | null): Stage {
  if (w.card === null || recall === null) return 'not-started';
  if (w.level === 3 && recall >= KNOWN_RECALL) return 'known';
  if (w.attempts < 2 && !w.fastTracked) return 'new';
  return 'learning';
}

function toState(topicId: string, w: Working, now: Date): TopicState {
  const recall = w.card ? recallAt(w.card, now) : null;
  return {
    topicId,
    stage: stageOf(w, recall),
    card: w.card ? cardJson(w) : null,
    level: w.level,
    recall,
    introducedAt: w.introducedAt,
    lastSeenAt: w.lastSeenAt,
    attempts: w.attempts,
  };
}

type Event = { at: number; kind: 0; attempt: Attempt } | { at: number; kind: 1; retired: RetiredTopic[] };

/**
 * Every current topic's state at `now`, in course order, rebuilt from the class's attempts. Attempts and the map's
 * retirements are replayed in time order (an attempt before a retirement at the same moment):
 * - an answer counts for the topic it was asked under, or, once that's retired, for what replaced it;
 * - a merge gives the new topic the weakest of its sources' states (its own included, if it had one);
 * - a split gives each new topic a copy of the parent's state;
 * - a dropped topic (nothing replaced it) takes its answers with it; an id the map never had counts for nothing.
 * Each quiz or exam is one FSRS review per topic it asked about, at the moment it finished.
 */
export function replay(map: TopicMap, attempts: Attempt[], now: Date): TopicState[] {
  const replacedBy = new Map<string, string[]>(); // retired so far
  const states = new Map<string, Working>();

  /** The topics an id stands for now: itself, or what replaced it (through later retirements too). */
  const live = (id: string, seen = new Set<string>()): string[] => {
    if (seen.has(id)) return [];
    seen.add(id);
    const next = replacedBy.get(id);
    return next === undefined ? [id] : [...new Set(next.flatMap((n) => live(n, seen)))];
  };

  const events: Event[] = [];
  for (const attempt of attempts) events.push({ at: Date.parse(attempt.finishedAt), kind: 0, attempt });
  const byTime = new Map<string, RetiredTopic[]>();
  for (const r of map.retired) byTime.set(r.retiredAt, [...(byTime.get(r.retiredAt) ?? []), r]);
  for (const [at, retired] of byTime) events.push({ at: Date.parse(at), kind: 1, retired });
  // By time; at the same moment, attempts (listed first) before retirements, and attempts in the order given
  const order = events.map((e, i) => ({ e, i })).sort((a, b) => a.e.at - b.e.at || a.i - b.i);

  for (const { e } of order) {
    const at = new Date(e.at);
    if (e.kind === 0) {
      const byTopic = new Map<string, AttemptAnswer[]>();
      for (const answer of e.attempt.answers) {
        for (const t of live(answer.topicId)) byTopic.set(t, [...(byTopic.get(t) ?? []), answer]);
      }
      for (const [t, answers] of byTopic) states.set(t, review(states.get(t) ?? notStarted(), answers, at));
      continue;
    }
    // A mapping retired these topics at this moment
    const sources = e.retired.map((r) => ({ r, state: states.get(r.id) }));
    for (const { r } of sources) {
      replacedBy.set(r.id, r.replacedBy);
      states.delete(r.id);
    }
    const inherited = new Map<string, Working[]>();
    for (const { r, state } of sources) {
      if (!state) continue;
      for (const target of new Set(r.replacedBy.flatMap((y) => live(y)))) inherited.set(target, [...(inherited.get(target) ?? []), state]);
    }
    for (const [target, from] of inherited) {
      const own = states.get(target);
      const all = own && own.card !== null ? [own, ...from] : from;
      const weakest = all.reduce((a, b) => weaker(a, b, at));
      const introduced = all.map((s) => s.introducedAt!).sort()[0]!;
      const lastSeen = all.map((s) => s.lastSeenAt!).sort().at(-1)!;
      states.set(target, { ...weakest, introducedAt: introduced, lastSeenAt: lastSeen, attempts: Math.max(...all.map((s) => s.attempts)) });
    }
  }

  return [...map.topics].sort((a, b) => a.position - b.position).map((t) => toState(t.id, states.get(t.id) ?? notStarted(), now));
}
