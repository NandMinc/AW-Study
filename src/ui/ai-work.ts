// The AI work a screen starts after what the student did (#209, #210): src/ai/after.ts's afterUpload, afterQuiz and
// forExam, run one at a time in the background so no screen waits on them. Each class has the state of its latest
// work (running, or the problem it hit) for its screens to show, and every settled piece of work is announced, so the
// app reloads what it shows (App bumps its data version, as WorkRunner does). With an account the work is only queued
// here (the helper does it; WorkRunner files the result); without one it runs now, while the app stays open.
import { useSyncExternalStore } from 'react';
import { AiError } from '../ai/backend';
import type { AfterOutcome } from '../ai/after';
import { messageOf } from './useLoad';

export type WorkKind = 'upload' | 'quiz' | 'exam';

export interface WorkState {
  kind: WorkKind;
  running: boolean;
  problem: { message: string; signIn: boolean } | null;
}

const states = new Map<string, WorkState>();
const watchers = new Set<() => void>();
const settledWatchers = new Set<(courseId: string) => void>();
let chain: Promise<unknown> = Promise.resolve();

function set(courseId: string, state: WorkState) {
  states.set(courseId, state);
  for (const w of watchers) w();
}

/** Starts `run` after any work already started, and returns how it went (null if it failed: the problem is kept). */
export function startWork(courseId: string, kind: WorkKind, run: () => Promise<AfterOutcome>): Promise<AfterOutcome | null> {
  set(courseId, { kind, running: true, problem: null });
  const done = chain.then(async () => {
    try {
      const outcome = await run();
      set(courseId, { kind, running: false, problem: null });
      return outcome;
    } catch (err) {
      const signIn = err instanceof AiError && err.code === 'signed-out';
      set(courseId, { kind, running: false, problem: { message: signIn ? 'You’re not signed in for AI.' : messageOf(err), signIn } });
      return null;
    } finally {
      for (const w of settledWatchers) w(courseId);
    }
  });
  chain = done;
  return done;
}

/** A class's latest work, or null if none was started since the app opened. */
export function workState(courseId: string): WorkState | null {
  return states.get(courseId) ?? null;
}

/** Calls `watch` each time a piece of work settles; returns the way to stop. */
export function onWorkSettled(watch: (courseId: string) => void): () => void {
  settledWatchers.add(watch);
  return () => void settledWatchers.delete(watch);
}

/** Forgets every class's state (on lock: the next person to unlock starts clean). Work on its way still finishes. */
export function clearWork(): void {
  states.clear();
  for (const w of watchers) w();
}

export function useWork(courseId: string): WorkState | null {
  return useSyncExternalStore(
    (watch) => {
      watchers.add(watch);
      return () => void watchers.delete(watch);
    },
    () => workState(courseId),
  );
}
