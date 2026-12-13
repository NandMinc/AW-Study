import { afterEach, describe, expect, it } from 'vitest';
import { AiError } from '../ai/backend';
import { clearWork, onWorkSettled, startWork, workState } from './ai-work';

afterEach(() => clearWork());

describe('startWork', () => {
  it('runs one piece of work at a time, in the order started', async () => {
    const log: string[] = [];
    let release!: () => void;
    const first = startWork('a', 'upload', async () => {
      log.push('first starts');
      await new Promise<void>((r) => (release = r));
      log.push('first ends');
      return { queued: true };
    });
    const second = startWork('b', 'quiz', async () => {
      log.push('second starts');
      return { done: true, questions: 2 };
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(log).toEqual(['first starts']);
    expect(workState('a')).toEqual({ kind: 'upload', running: true, problem: null });
    expect(workState('b')?.running).toBe(true);
    release();
    expect(await first).toEqual({ queued: true });
    expect(await second).toEqual({ done: true, questions: 2 });
    expect(log).toEqual(['first starts', 'first ends', 'second starts']);
    expect(workState('a')).toEqual({ kind: 'upload', running: false, problem: null });
  });

  it('keeps the problem a failure hit, and says when it was signing in; the next work still runs', async () => {
    expect(await startWork('a', 'exam', () => Promise.reject(new AiError('signed-out', 'x')))).toBeNull();
    expect(workState('a')).toEqual({ kind: 'exam', running: false, problem: { message: 'You’re not signed in for AI.', signIn: true } });
    expect(await startWork('b', 'quiz', () => Promise.reject(new Error('The store is locked.')))).toBeNull();
    expect(workState('b')?.problem).toEqual({ message: 'The store is locked.', signIn: false });
    expect(await startWork('a', 'upload', async () => ({ queued: true }))).toEqual({ queued: true });
    expect(workState('a')?.problem).toBeNull();
  });

  it('announces each class as its work settles, failed or not', async () => {
    const settled: string[] = [];
    const stop = onWorkSettled((id) => settled.push(id));
    await startWork('a', 'upload', async () => ({ queued: true }));
    await startWork('b', 'quiz', () => Promise.reject(new Error('no')));
    stop();
    await startWork('c', 'quiz', async () => ({ queued: true }));
    expect(settled).toEqual(['a', 'b']);
  });

  it('forgets every state on clearWork', async () => {
    await startWork('a', 'upload', async () => ({ queued: true }));
    clearWork();
    expect(workState('a')).toBeNull();
  });
});
