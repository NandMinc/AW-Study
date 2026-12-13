// The developer panel's logic (#211; DESIGN "Developer panel"), apart from React. The panel shows Matt and Nathan the
// inside of the black box, so it's hidden unless this device's dev flag is on (a local setting, nothing sent). The
// debug view reads only what's stored; a quiz's or exam's plan isn't stored, so it's made again from its seed with what
// the class held when it started (DESIGN: "the same inputs and seed give the same plan").
import { assembleExam } from '../box/exam';
import { frontier, type Frontier } from '../box/frontier';
import { replay } from '../box/learner';
import { adjustQuiz, assembleQuiz, questionPool, seeded, type QuizInput } from '../box/quiz';
import type { Attempt, BoxStore, Course, Level, PracticeQuestion, QuizPlan, Topic, TopicMap, TopicState } from '../types/box';

export const DEV_FLAG_KEY = 'honed.dev.panel';

function local(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Whether this device shows the developer panel. */
export function devOn(storage: Storage | null = local()): boolean {
  return storage?.getItem(DEV_FLAG_KEY) === 'on';
}

export function setDevOn(on: boolean, storage: Storage | null = local()): void {
  if (on) storage?.setItem(DEV_FLAG_KEY, 'on');
  else storage?.removeItem(DEV_FLAG_KEY);
}

export interface TopicDebug {
  topic: Topic;
  state: TopicState | null;
  /** When FSRS next wants it (its card's due date), or null while not started. */
  due: string | null;
  /** Questions that can still be asked (not retired or flagged), by level 1, 2, 3. */
  counts: [number, number, number];
}

export interface ClassDebug {
  course: Course;
  map: TopicMap | null;
  topics: TopicDebug[]; // in course order
  frontier: Frontier | null;
  questions: PracticeQuestion[];
  attempts: Attempt[]; // newest first
}

/** Everything the debug view shows for a class, now. Null when there's no such class. */
export async function classDebug(store: BoxStore, courseId: string, now: Date, timeZone: string): Promise<ClassDebug | null> {
  const course = await store.getCourse(courseId);
  if (!course) return null;
  const [map, questions, attempts] = await Promise.all([store.getTopicMap(courseId), store.listQuestions(courseId), store.listAttempts(courseId)]);
  const newestFirst = [...attempts].sort((a, b) => b.finishedAt.localeCompare(a.finishedAt));
  if (!map) return { course, map: null, topics: [], frontier: null, questions, attempts: newestFirst };
  const states = replay(map, attempts, now);
  const stateOf = new Map(states.map((s) => [s.topicId, s]));
  const pool = questionPool(map, questions, [], seeded(0));
  // In course order: the store keeps a map's topics by position
  const topics = map.topics.map((topic): TopicDebug => {
    const state = stateOf.get(topic.id) ?? null;
    const counts: [number, number, number] = [0, 0, 0];
    for (const q of pool.get(topic.id) ?? []) counts[q.level - 1]! += 1;
    return { topic, state, due: state?.card?.due ?? null, counts };
  });
  return { course, map, topics, frontier: frontier(map, states, now, timeZone), questions, attempts: newestFirst };
}

export interface PlanAgain {
  plan: QuizPlan;
  /** What set its length (a quiz's target, or the exam's), one sentence each. */
  why: string[];
  /** The questions it planned that the attempt didn't ask, or asked that it didn't plan: 0 when it matches. */
  differences: number;
}

/**
 * An attempt's plan made again from its seed: the class's current map with the questions and attempts there were when
 * it started, then (for a quiz) each answer given, as the quiz adjusted itself. If the map changed since, or a question
 * has been retired, it can differ from what was asked; `differences` says by how much.
 */
export function planAgain(attempt: Attempt, map: TopicMap, questions: PracticeQuestion[], attempts: Attempt[], timeZone: string): PlanAgain {
  const now = new Date(attempt.startedAt);
  const before = attempts.filter((a) => a.finishedAt <= attempt.startedAt && a.id !== attempt.id);
  const then = questions.filter((q) => q.createdAt <= attempt.startedAt);
  const states = replay(map, before, now);
  let plan: QuizPlan;
  let why: string[];
  if (attempt.profile === 'exam') {
    const exam = assembleExam({ courseId: attempt.courseId, map, states, questions: then, attempts: before, topicIds: attempt.examTopicIds ?? [], seed: attempt.seed });
    plan = exam.plan;
    why = exam.why;
  } else {
    const input: QuizInput = { courseId: attempt.courseId, map, states, questions: then, attempts: before, now, timeZone, seed: attempt.seed };
    const assembly = assembleQuiz(input);
    plan = assembly.plan;
    why = assembly.length.why;
    const answered = attempt.answers.map((a) => ({ questionId: a.questionId, right: a.form === 'short' ? null : a.right }));
    for (let n = 1; n <= answered.length; n++) plan = adjustQuiz(plan, input, answered.slice(0, n));
  }
  const planned = plan.items.slice(0, attempt.answers.length).map((i) => i.questionId);
  const differences = attempt.answers.filter((a, i) => planned[i] !== a.questionId).length;
  return { plan, why, differences };
}

/** A level's name in the debug view. */
export const LEVEL_NAMES: Record<Level, string> = { 1: 'recognise', 2: 'apply', 3: 'exam-style' };
