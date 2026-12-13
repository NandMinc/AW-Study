// Give exam (DESIGN "The black box", section 7; #210): an exam on the topics the student chose, built on the device
// from the practice set and the learner model, like a quiz (src/box/quiz.ts) but with the exam profile: every chosen
// topic asked at least once, the rest of the questions shared out towards the topics known least, mostly exam-style,
// and a length within EXAM_MIN and EXAM_MAX. No feedback until the end, so nothing changes its length while it runs.
// Pure and deterministic: the same inputs and seed give the same exam, and it says why it's the length it is.
import type { Level, PlanItem, PracticeQuestion, QuizPlan, TopicMap, TopicState, Attempt } from '../types/box';
import { pick, questionPool, seeded } from './quiz';
import { EXAM_LEVEL_SHARES, EXAM_LEVEL_WEIGHT, EXAM_MAX, EXAM_MIN, EXAM_PER_TOPIC, EXAM_RECALL_WEIGHT } from './rules';

export interface ExamInput {
  courseId: string;
  map: TopicMap;
  /** Every current topic's state now: learner.ts `replay(map, attempts, now)`. */
  states: TopicState[];
  questions: PracticeQuestion[];
  attempts: Attempt[];
  /** The topics the student chose (any order; ids not in the map are ignored). */
  topicIds: string[];
  seed: number;
}

export interface ExamAssembly {
  plan: QuizPlan;
  /** Chosen topics with no questions to ask yet: the exam goes ahead without them. */
  leftOut: string[];
  /** A sentence for each thing that set the length, for the debug view. */
  why: string[];
}

/** How much of the exam a topic should get: more for lower recall and lower level. A topic not started counts as recall 0. */
export function examWeight(state: Pick<TopicState, 'recall' | 'level'> | undefined): number {
  const recall = state?.recall ?? 0;
  const level = state?.level ?? 1;
  return 1 + EXAM_RECALL_WEIGHT * (1 - recall) + (EXAM_LEVEL_WEIGHT * (3 - level)) / 2;
}

/** A level drawn from EXAM_LEVEL_SHARES. */
function examLevel(random: () => number): Level {
  const r = random();
  const [one, two] = EXAM_LEVEL_SHARES;
  return r < one ? 1 : r < one + two ? 2 : 3;
}

/**
 * The exam. Chosen topics in course order; those with no questions yet are left out (`leftOut`); at most EXAM_MAX are
 * kept (the least known). It aims for EXAM_PER_TOPIC questions a topic within EXAM_MIN and EXAM_MAX (fewer only when
 * the topics haven't that many questions). Each topic gets one; each further question goes to the topic with the
 * most weight per question it already has (`examWeight`), while it has questions left. Levels come from
 * EXAM_LEVEL_SHARES, the nearest level standing in; short answers come up as often as the topic's practice set has
 * them. The questions are asked in an order mixed by the seed.
 */
export function assembleExam(input: ExamInput): ExamAssembly {
  const random = seeded(input.seed);
  const pool = questionPool(input.map, input.questions, input.attempts, random);
  const stateOf = new Map(input.states.map((s) => [s.topicId, s]));
  const wanted = new Set(input.topicIds);
  const chosen = [...input.map.topics].sort((a, b) => a.position - b.position).filter((t) => wanted.has(t.id));
  const leftOut = chosen.filter((t) => !pool.has(t.id)).map((t) => t.id);
  const why: string[] = [`${chosen.length} topic${chosen.length === 1 ? '' : 's'} chosen.`];
  if (leftOut.length > 0) why.push(`${leftOut.length} with no questions yet, left out.`);

  let topics = chosen.filter((t) => pool.has(t.id)).map((t) => ({ id: t.id, position: t.position, weight: examWeight(stateOf.get(t.id)), room: pool.get(t.id)!.length, count: 0 }));
  if (topics.length > EXAM_MAX) {
    topics = [...topics].sort((a, b) => b.weight - a.weight || a.position - b.position).slice(0, EXAM_MAX).sort((a, b) => a.position - b.position);
    why.push(`Only the ${EXAM_MAX} least known kept: an exam has at most ${EXAM_MAX} questions.`);
  }

  const aim = Math.min(EXAM_MAX, Math.max(EXAM_MIN, EXAM_PER_TOPIC * topics.length));
  const room = topics.reduce((n, t) => n + t.room, 0);
  const target = Math.min(aim, room);
  if (topics.length > 0) why.push(`Aiming for ${aim}: ${EXAM_PER_TOPIC} a topic, within ${EXAM_MIN}-${EXAM_MAX}.`);
  if (target < aim) why.push(`Only ${room} question${room === 1 ? '' : 's'} can be asked.`);

  for (const t of topics) t.count = 1;
  for (let given = topics.length; given < target; given++) {
    let best: (typeof topics)[number] | null = null;
    for (const t of topics) if (t.count < t.room && (!best || t.weight / t.count > best.weight / best.count)) best = t;
    if (!best) break;
    best.count += 1;
  }

  const items: PlanItem[] = [];
  const used = new Set<string>();
  for (const t of topics) {
    for (let i = 0; i < t.count; i++) {
      const q = pick(pool.get(t.id)!, examLevel(random), used);
      if (!q) break;
      used.add(q.id);
      items.push({ questionId: q.id, topicId: t.id, level: q.level, reason: 'exam-weight' });
    }
  }
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }

  const plan: QuizPlan = {
    courseId: input.courseId,
    profile: 'exam',
    examTopicIds: chosen.map((t) => t.id),
    seed: input.seed,
    bounds: { min: EXAM_MIN, max: EXAM_MAX },
    items,
    changes: [],
  };
  return { plan, leftOut, why };
}
