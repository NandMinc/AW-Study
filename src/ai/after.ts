// The AI work that follows what the student did (CLAUDE.md "AI": every job follows an upload, a quiz ending or a tap),
// in one place for the screens to call. With an account the work goes to the helper's queue and comes back sealed
// (./work.ts, WorkRunner files it); without one it runs now, while the app is open (mapClass, writePracticeNow).
//
//   afterUpload: a file added (or deleted): map the class, then write the practice sets its new topics need.
//   afterQuiz:   a quiz or exam saved: refills, and the next topics' first sets as the frontier moves.
//   forExam:     topics chosen for an exam that have no questions yet: their sets first, needed now (#210).
//
// Each gives how the work went: 'queued' (background; the screen needn't wait), or 'done' with the questions added now.
// Fails as the AI fails (AiError) when it runs now, or with the store's errors; never throws for "nothing to do".
import type { StudyStore } from '../db/store';
import type { AiBackend } from './backend';
import { mapClass } from './map-class';
import { writePracticeNow } from './practice';
import { queueMapping, requestPractice, type WorkOptions } from './work';

export type AfterOutcome = { queued: true } | { done: true; questions: number };

interface AfterOptions extends WorkOptions {
  signal?: AbortSignal;
}

async function hasAccount(store: StudyStore) {
  return (await store.getSyncState()) !== null;
}

export async function afterUpload(store: StudyStore, ai: AiBackend, courseId: string, options: AfterOptions = {}): Promise<AfterOutcome> {
  if (await hasAccount(store)) {
    await queueMapping(store, courseId, options); // its result marks the class for practice when it's filed
    await requestPractice(store, courseId); // a delete alone (dropped topics) can still move the lookahead
    return { queued: true };
  }
  await mapClass(store, ai, courseId, { now: options.now, signal: options.signal });
  return { done: true, questions: await writePracticeNow(store, ai, courseId, { now: options.now, timeZone: options.timeZone, signal: options.signal }) };
}

export async function afterQuiz(store: StudyStore, ai: AiBackend, courseId: string, options: AfterOptions = {}): Promise<AfterOutcome> {
  if (await requestPractice(store, courseId)) return { queued: true };
  return { done: true, questions: await writePracticeNow(store, ai, courseId, { now: options.now, timeZone: options.timeZone, signal: options.signal }) };
}

export async function forExam(store: StudyStore, ai: AiBackend, courseId: string, topicIds: string[], options: AfterOptions = {}): Promise<AfterOutcome> {
  if (await requestPractice(store, courseId, { priority: topicIds })) return { queued: true };
  const questions = await writePracticeNow(store, ai, courseId, { now: options.now, timeZone: options.timeZone, priority: topicIds, signal: options.signal });
  return { done: true, questions };
}
