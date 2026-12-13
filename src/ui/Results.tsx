// The end of a quiz or an exam (#209, #210): its short answers marked by the AI (grade-many), the attempt saved, and
// the results: the score, each short answer's mark, and the choices to look at again. If marking fails, the student
// can try again or save without the short answers (never a made-up mark). `useFinish` does the work; `Results`
// shows it.
import { useEffect, useRef, useState } from 'react';
import { afterQuiz } from '../ai/after';
import { AiError, type Grade } from '../ai/backend';
import { signInUrl } from '../ai/http';
import type { Attempt, Course, PracticeQuestion } from '../types/box';
import { useAi } from './ai-context';
import { startWork } from './ai-work';
import { AskClaude } from './AskClaude';
import { MathText } from './MathText';
import { markShortAnswers, saveQuiz, type Given, type SaveRun } from './quiz-run';
import { href } from './route';
import { useStore } from './store-context';
import { messageOf } from './useLoad';

export type Marking = { state: 'running' } | { state: 'failed'; message: string; signIn: boolean } | { state: 'done'; marks: Map<string, Grade> | null };

export interface Finishing {
  finished: string | null; // finishedAt, once the student finished or stopped
  marking: Marking | null;
  saved: Attempt | null;
  problem: string | null;
  finish: (all: Given[]) => Promise<void>;
  retryMarking: (all: Given[]) => void;
  saveWithout: (all: Given[]) => void;
  retrySave: (all: Given[]) => void;
}

/** Marking and saving at the end; `run` without its finishedAt, which is when `finish` is called. */
export function useFinish(questions: Map<string, PracticeQuestion>, run: Omit<SaveRun, 'finishedAt'>): Finishing {
  const store = useStore();
  const ai = useAi();
  const [finished, setFinished] = useState<string | null>(null);
  const [marking, setMarking] = useState<Marking | null>(null);
  const [saved, setSaved] = useState<Attempt | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const save = async (all: Given[], marks: Map<string, Grade> | null, finishedAt: string) => {
    setProblem(null);
    try {
      setSaved(await saveQuiz(store, { ...run, finishedAt }, all, marks));
    } catch (err) {
      return setProblem(messageOf(err));
    }
    // Refills, and the next topics' first sets as the frontier moves: in the background (src/ai/after.ts)
    void startWork(run.courseId, run.exam ? 'exam' : 'quiz', () => afterQuiz(store, ai, run.courseId));
  };

  const finish = async (all: Given[], at = finished ?? new Date().toISOString()) => {
    setFinished(at);
    if (all.length === 0) return;
    if (!all.some((g) => g.form === 'short')) {
      setMarking({ state: 'done', marks: null });
      return save(all, null, at);
    }
    setMarking({ state: 'running' });
    abort.current = new AbortController();
    try {
      const marks = await markShortAnswers(store, ai, all, questions, abort.current.signal);
      setMarking({ state: 'done', marks });
      await save(all, marks, at);
    } catch (err) {
      if (err instanceof AiError && err.code === 'cancelled') return;
      setMarking({ state: 'failed', message: messageOf(err), signIn: err instanceof AiError && err.code === 'signed-out' });
    } finally {
      abort.current = null;
    }
  };

  return {
    finished,
    marking,
    saved,
    problem,
    finish: (all) => finish(all),
    retryMarking: (all) => void finish(all),
    saveWithout: (all) => (setMarking({ state: 'done', marks: null }), void save(all, null, finished!)),
    retrySave: (all) => void save(all, marking?.state === 'done' ? marking.marks : null, finished!),
  };
}

export function Results({ start, given, finishing }: { start: { course: Course; questions: Map<string, PracticeQuestion> }; given: Given[]; finishing: Finishing }) {
  const { marking, saved, problem } = finishing;
  const onRetryMarking = () => finishing.retryMarking(given);
  const onSaveWithout = () => finishing.saveWithout(given);
  const onRetrySave = () => finishing.retrySave(given);
  const classHref = href({ name: 'class', courseId: start.course.id });
  const choices = given.filter((g): g is Extract<Given, { form: 'choice' }> => g.form === 'choice');
  const missed = choices.filter((g) => {
    const q = start.questions.get(g.questionId);
    return q?.form === 'choice' && q.answer !== g.chosen;
  });
  const marks = marking?.state === 'done' ? marking.marks : null;
  const shorts = given.filter((g): g is Extract<Given, { form: 'short' }> => g.form === 'short');

  return (
    <div className="stack" data-testid="quiz-done">
      {given.length === 0 ? (
        <p className="muted">No questions answered, so there’s nothing to save.</p>
      ) : saved ? (
        <p className="score" data-testid="quiz-score">
          {formatRight(saved.right)} of {saved.asked} right ({Math.round(saved.score * 100)}%)
        </p>
      ) : marking?.state === 'running' ? (
        <p className="muted" role="status">
          Marking your short answers…
        </p>
      ) : marking?.state === 'failed' ? (
        <div className="stack">
          <p className="error" role="alert">
            Your short answers couldn’t be marked: {marking.message}
          </p>
          {marking.signIn && (
            <p className="muted">
              <a href={signInUrl()} target="_blank" rel="noopener">
                Sign in for AI
              </a>{' '}
              (opens a new tab: sign in, close it, then press Try marking again).
            </p>
          )}
          <div className="row">
            <button type="button" className="primary" onClick={onRetryMarking}>
              Try marking again
            </button>
            {choices.length > 0 && (
              <button type="button" onClick={onSaveWithout}>
                Save without them
              </button>
            )}
          </div>
          <p className="muted small">
            {choices.length > 0 ? 'Saved without them, the short answers don’t count. Your multiple-choice answers are kept either way.' : 'This quiz was only short answers, so there’s nothing to save without them.'}
          </p>
        </div>
      ) : problem ? (
        <>
          <p className="error" role="alert">
            Couldn’t save this quiz: {problem}
          </p>
          <button type="button" onClick={onRetrySave}>
            Try saving again
          </button>
        </>
      ) : (
        <p className="muted">Saving…</p>
      )}

      {marks && shorts.length > 0 && (
        <>
          <h3>Your short answers</h3>
          <ul className="list" data-testid="short-results">
            {shorts.map((g) => {
              const q = start.questions.get(g.questionId) as Extract<PracticeQuestion, { form: 'short' }>;
              const m = marks.get(g.questionId)!;
              return (
                <li key={g.questionId} className="item">
                  <div className="item-main stack">
                    <span>
                      <MathText text={q.question} />
                    </span>
                    <span className="small prewrap">{g.typed.trim() || 'No answer.'}</span>
                    <span className="small" data-testid="short-mark">
                      {m.mark} of {m.outOf}: {m.feedback}
                    </span>
                    {m.mark < m.outOf && <span className="muted small">A full answer says: {q.points.join('; ')}.</span>}
                    <AskClaude question={q} given={{ form: 'short', typed: g.typed, mark: m.mark, outOf: m.outOf, feedback: m.feedback }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {missed.length > 0 && (
        <>
          <h3>To look at again</h3>
          <ul className="list" data-testid="missed">
            {missed.map((g) => {
              const q = start.questions.get(g.questionId) as Extract<PracticeQuestion, { form: 'choice' }>;
              return (
                <li key={g.questionId} className="item">
                  <div className="item-main">
                    <span>
                      <MathText text={q.question} />
                    </span>
                    <span className="small">
                      Answer: <MathText text={q.options[q.answer]} />
                    </span>
                    <AskClaude question={q} given={{ form: 'choice', chosen: g.chosen }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <div className="row">
        <a className="button primary" href={href({ name: 'classes' })}>
          Done
        </a>
        <a className="button" href={classHref}>
          Back to {start.course.name}
        </a>
      </div>
    </div>
  );
}

/** "7" or "6.5": short answers count mark ÷ points. */
function formatRight(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, '');
}
