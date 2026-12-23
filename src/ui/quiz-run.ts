// A class's quiz from start to saved (#209): what the quiz screen calls, kept apart from React so it's tested against
// the real store. Starting needs nothing but the device (task 7's assembly, src/box/quiz.ts); only the short answers
// go to the AI, once, at the end (grade-many). Multiple choice is marked here on the spot, and again by the store
// against the stored question when the attempt is saved.
import type { AiBackend, Grade, SlideText } from '../ai/backend';
import { PAGE_TEXT, TOTAL_TEXT } from '../ai/practice';
import { usageRecords } from '../ai/usage';
import { replay } from '../box/learner';
import { assembleQuiz, questionPool, seeded, type Answered, type Assembly, type QuizInput } from '../box/quiz';
import type { ExamInput } from '../box/exam';
import type { Attempt, AttemptInput, BoxStore, Course, OptionIndex, PracticeQuestion, Topic } from '../types/box';

/** Where a class stands for a quiz: nothing uploaded, still being prepared (no questions to ask yet), or ready. */
export type ClassReadiness = 'no-files' | 'preparing' | 'ready';

export type QuizStart =
  | { kind: 'not-found' }
  | { kind: 'no-files' | 'preparing'; course: Course }
  | { kind: 'ready'; course: Course; input: QuizInput; assembly: Assembly; questions: Map<string, PracticeQuestion> };

/** An answer as the student gave it. */
export type Given = { form: 'choice'; questionId: string; chosen: OptionIndex; ms: number } | { form: 'short'; questionId: string; typed: string; ms: number };

/** The most short answers marked in one request (the helper's grade-many limit). */
export const MARK_PER_REQUEST = 20;

/** Whether a class can be quizzed now, for the class list. */
export async function readiness(store: BoxStore, courseId: string): Promise<ClassReadiness> {
  const [files, map, questions] = await Promise.all([store.listFiles(courseId), store.getTopicMap(courseId), store.listQuestions(courseId)]);
  if (files.length === 0) return 'no-files';
  if (!map) return 'preparing';
  return questionPool(map, questions, [], seeded(0)).size > 0 ? 'ready' : 'preparing';
}

/** The quiz to take now: assembled on the device from what's stored, with nothing sent anywhere. */
export async function startQuiz(store: BoxStore, courseId: string, now: Date, timeZone: string, seed: number): Promise<QuizStart> {
  const course = await store.getCourse(courseId);
  if (!course) return { kind: 'not-found' };
  const [files, map, questions, attempts] = await Promise.all([store.listFiles(courseId), store.getTopicMap(courseId), store.listQuestions(courseId), store.listAttempts(courseId)]);
  if (files.length === 0) return { kind: 'no-files', course };
  if (!map) return { kind: 'preparing', course };
  const input: QuizInput = { courseId, map, states: replay(map, attempts, now), questions, attempts, now, timeZone, seed };
  const assembly = assembleQuiz(input);
  if (assembly.plan.items.length === 0) return { kind: 'preparing', course };
  return { kind: 'ready', course, input, assembly, questions: new Map(questions.map((q) => [q.id, q])) };
}

export type ExamSetup =
  | { kind: 'not-found' }
  | { kind: 'no-files' | 'preparing'; course: Course }
  | { kind: 'ready'; course: Course; input: Omit<ExamInput, 'topicIds' | 'seed'>; topics: { topic: Topic; questions: number }[]; questions: Map<string, PracticeQuestion> };

/** What Give exam can cover: the class's topics in course order, each with how many questions it has to ask. */
export async function examSetup(store: BoxStore, courseId: string, now: Date): Promise<ExamSetup> {
  const course = await store.getCourse(courseId);
  if (!course) return { kind: 'not-found' };
  const [files, map, questions, attempts] = await Promise.all([store.listFiles(courseId), store.getTopicMap(courseId), store.listQuestions(courseId), store.listAttempts(courseId)]);
  if (files.length === 0) return { kind: 'no-files', course };
  if (!map) return { kind: 'preparing', course };
  const pool = questionPool(map, questions, attempts, seeded(0));
  if (pool.size === 0) return { kind: 'preparing', course };
  const topics = [...map.topics].sort((a, b) => a.position - b.position).map((topic) => ({ topic, questions: pool.get(topic.id)?.length ?? 0 }));
  return { kind: 'ready', course, input: { courseId, map, states: replay(map, attempts, now), questions, attempts }, topics, questions: new Map(questions.map((q) => [q.id, q])) };
}

/** The answers so far, as assembly reads them: a choice right or wrong, a short answer not marked yet. */
export function toAnswered(given: Given[], questions: Map<string, PracticeQuestion>): Answered[] {
  return given.map((g) => {
    const q = questions.get(g.questionId);
    return { questionId: g.questionId, right: g.form === 'short' ? null : q?.form === 'choice' && q.answer === g.chosen };
  });
}

/**
 * Marks the short answers through the AI, MARK_PER_REQUEST at a time, with the text of the pages each question came
 * from. A blank answer is 0 and never sent. Returns each one's grade by question id. Each request's cost is kept as a
 * usage record under the class (#208).
 */
export async function markShortAnswers(store: BoxStore, ai: AiBackend, given: Given[], questions: Map<string, PracticeQuestion>, signal?: AbortSignal, now: () => Date = () => new Date()): Promise<Map<string, Grade>> {
  const marks = new Map<string, Grade>();
  const shorts = given.flatMap((g) => {
    const q = questions.get(g.questionId);
    return g.form === 'short' && q?.form === 'short' ? [{ g, q }] : [];
  });
  const sent = shorts.filter(({ g, q }) => {
    if (g.typed.trim() !== '') return true;
    marks.set(q.id, { mark: 0, outOf: q.points.length, feedback: 'No answer.' });
    return false;
  });
  const pagesOf = new Map<string, Promise<{ page: number; text: string }[]>>();
  const textOf = async (fileId: string, page: number) => {
    if (!pagesOf.has(fileId)) pagesOf.set(fileId, store.getFilePages(fileId).catch(() => []));
    return (await pagesOf.get(fileId)!).find((p) => p.page === page)?.text.slice(0, PAGE_TEXT) ?? '';
  };
  for (let i = 0; i < sent.length; ) {
    // As many answers as fit: MARK_PER_REQUEST, and their pages within what the helper takes in one request
    const batch: typeof sent = [];
    // Pages from several files are numbered 1, 2, 3... in this request, so they can't be confused
    const numbered = new Map<string, number>();
    const slides: SlideText[] = [];
    let used = 0;
    while (i < sent.length && batch.length < MARK_PER_REQUEST) {
      const fresh = new Map<string, string>();
      for (const ref of sent[i]!.q.sources) {
        const key = `${ref.fileId}#${ref.page}`;
        if (!numbered.has(key) && !fresh.has(key)) fresh.set(key, await textOf(ref.fileId, ref.page));
      }
      const more = [...fresh.values()].reduce((n, t) => n + t.length, 0);
      if (batch.length > 0 && used + more > TOTAL_TEXT) break;
      used += more;
      for (const [key, text] of fresh) {
        numbered.set(key, slides.length + 1);
        slides.push({ page: slides.length + 1, text });
      }
      batch.push(sent[i]!);
      i += 1;
    }
    const items = batch.map(({ g, q }) => ({ question: q.question, points: q.points, answer: g.typed.trim(), page: numbered.get(`${q.sources[0]!.fileId}#${q.sources[0]!.page}`)! }));
    const { grades, usage } = await ai.gradeMany({ slides, items }, signal);
    for (const record of usageRecords(usage, { courseId: batch[0]!.q.courseId, at: now().toISOString() })) await store.recordUsage(record);
    batch.forEach(({ q }, k) => marks.set(q.id, grades[k]!));
  }
  return marks;
}

/**
 * Saves the quiz or exam as an attempt. `marks` null saves it without its short answers (they couldn't be marked: never a
 * made-up mark); a quiz with nothing left to save returns null.
 */
/** What an attempt is saved with: an exam names the topics chosen for it, a quiz has `exam: null`. */
export interface SaveRun {
  courseId: string;
  seed: number;
  startedAt: string;
  finishedAt: string;
  exam: string[] | null;
}

export async function saveQuiz(
  store: BoxStore,
  run: SaveRun,
  given: Given[],
  marks: Map<string, Grade> | null,
): Promise<Attempt | null> {
  const answers = given.flatMap((g): AttemptInput['answers'] => {
    if (g.form === 'choice') return [g];
    const m = marks?.get(g.questionId);
    return m ? [{ form: 'short' as const, questionId: g.questionId, typed: g.typed, mark: m.mark, feedback: m.feedback, ms: g.ms }] : [];
  });
  if (answers.length === 0) return null;
  return store.recordAttempt({ courseId: run.courseId, profile: run.exam ? 'exam' : 'quiz', examTopicIds: run.exam, seed: run.seed, startedAt: run.startedAt, finishedAt: run.finishedAt, answers });
}
