// A class's quiz (#/class/<id>/quiz, #209; DESIGN "What the student sees", 5). It starts at once from what's on the
// device (task 7's assembly, through quiz-run.ts): no AI, works offline. One question at a time; multiple choice is
// marked on the spot with its explanation, short answers wait to be marked together at the end. After each answer
// the box may end the quiz early or add questions. The student can stop at any time: every answer given counts.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AiError, type Grade } from '../ai/backend';
import { signInUrl } from '../ai/http';
import { adjustQuiz, seeded } from '../box/quiz';
import { deviceTimeZone } from '../lib/studyDay';
import type { Attempt, OptionIndex, PlanChange, PracticeQuestion, QuizPlan } from '../types/box';
import { useAi } from './ai-context';
import { MathText } from './MathText';
import { markShortAnswers, saveQuiz, startQuiz, toAnswered, type Given, type QuizStart } from './quiz-run';
import { href } from './route';
import { useStore } from './store-context';
import { messageOf, useLoad } from './useLoad';

const LETTERS = ['A', 'B', 'C', 'D'];

export function QuizScreen({ courseId }: { courseId: string }) {
  const store = useStore();
  // A new seed each time the screen opens: a new quiz, the same one for as long as this one runs
  const [seed] = useState(() => crypto.getRandomValues(new Uint32Array(1))[0]!);
  const [startedAt] = useState(() => new Date());
  const { data, error } = useLoad(() => startQuiz(store, courseId, startedAt, deviceTimeZone(), seed), [store, courseId, seed]);

  if (error) return <p className="error">{error}</p>;
  if (data === undefined) return <p className="muted">Getting your quiz…</p>;
  if (data.kind === 'not-found') {
    return (
      <section>
        <h2>Class not found</h2>
        <p className="muted">It may have been deleted.</p>
        <a className="back" href={href({ name: 'classes' })}>← Classes</a>
      </section>
    );
  }
  const classHref = href({ name: 'class', courseId });
  return (
    <section className="quiz-screen stack" aria-labelledby="quiz-title">
      <p>
        <a className="back" href={classHref}>← {data.course.name}</a>
      </p>
      <h2 id="quiz-title">Quiz: {data.course.name}</h2>
      {data.kind === 'ready' ? (
        <Quiz start={data} seed={seed} startedAt={startedAt.toISOString()} />
      ) : (
        <div className="stack">
          <p className="muted" data-testid="quiz-not-ready">
            {data.kind === 'no-files' ? 'This class has no files yet. Add some and its quizzes are made from them.' : 'Claude is still reading this class’s files. Your first quiz will be ready soon.'}
          </p>
          <a className="button" href={classHref}>
            {data.kind === 'no-files' ? 'Add files' : 'See its files'}
          </a>
        </div>
      )}
    </section>
  );
}

type Ready = Extract<QuizStart, { kind: 'ready' }>;
type Marking = { state: 'running' } | { state: 'failed'; message: string; signIn: boolean } | { state: 'done'; marks: Map<string, Grade> | null };

function Quiz({ start, seed, startedAt }: { start: Ready; seed: number; startedAt: string }) {
  const store = useStore();
  const ai = useAi();
  const [plan, setPlan] = useState<QuizPlan>(start.assembly.plan);
  const [given, setGiven] = useState<Given[]>([]);
  const [showing, setShowing] = useState(0); // the question on screen
  const [typed, setTyped] = useState('');
  const [finished, setFinished] = useState<string | null>(null); // finishedAt
  const [marking, setMarking] = useState<Marking | null>(null);
  const [saved, setSaved] = useState<Attempt | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const shownAt = useRef(performance.now());
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const courseId = start.course.id;

  const save = async (all: Given[], marks: Map<string, Grade> | null, finishedAt: string) => {
    setProblem(null);
    try {
      setSaved(await saveQuiz(store, { courseId, seed, startedAt, finishedAt }, all, marks));
    } catch (err) {
      setProblem(messageOf(err));
    }
  };

  const finish = async (all: Given[]) => {
    const finishedAt = new Date().toISOString();
    setFinished(finishedAt);
    if (all.length === 0) return;
    if (!all.some((g) => g.form === 'short')) {
      setMarking({ state: 'done', marks: null });
      return save(all, null, finishedAt);
    }
    setMarking({ state: 'running' });
    abort.current = new AbortController();
    try {
      const marks = await markShortAnswers(store, ai, all, start.questions, abort.current.signal);
      setMarking({ state: 'done', marks });
      await save(all, marks, finishedAt);
    } catch (err) {
      if (err instanceof AiError && err.code === 'cancelled') return;
      setMarking({ state: 'failed', message: messageOf(err), signIn: err instanceof AiError && err.code === 'signed-out' });
    } finally {
      abort.current = null;
    }
  };

  if (finished) {
    return (
      <Results
        start={start}
        given={given}
        marking={marking}
        saved={saved}
        problem={problem}
        onRetryMarking={() => void finish(given)}
        onSaveWithout={() => (setMarking({ state: 'done', marks: null }), void save(given, null, finished))}
        onRetrySave={() => void save(given, marking?.state === 'done' ? marking.marks : null, finished)}
      />
    );
  }

  const item = plan.items[showing]!;
  const question = start.questions.get(item.questionId)!;
  const current = given[showing];
  const last = showing + 1 >= plan.items.length;
  const change = current ? plan.changes.find((c) => c.afterQuestion === showing + 1) : undefined;

  // After each answer the box may end the quiz or add questions (adjustQuiz); the plan it returns is the quiz now
  const answer = (g: Given) => {
    const all = [...given, g];
    setGiven(all);
    setPlan(adjustQuiz(plan, start.input, toAnswered(all, start.questions)));
    return all;
  };
  const next = (all: Given[], now: QuizPlan) => {
    setTyped('');
    if (showing + 1 >= now.items.length) return void finish(all);
    setShowing(showing + 1);
    shownAt.current = performance.now();
  };
  const stop = () => void finish(given);

  const header = (
    <div className="row">
      <p className="muted small" data-testid="quiz-position">
        Question {showing + 1} of {plan.items.length}
      </p>
      <button type="button" className="link" onClick={stop}>
        Stop here
      </button>
    </div>
  );

  if (question.form === 'short') {
    // Kept as typed on Next, marked with the others at the end
    const submit = () => {
      const all = answer({ form: 'short', questionId: question.id, typed: typed.slice(0, 1000), ms: Math.round(performance.now() - shownAt.current) });
      next(all, adjustQuiz(plan, start.input, toAnswered(all, start.questions)));
    };
    return (
      <div className="stack quiz" data-testid="quiz-question" data-level={item.level}>
        {header}
        <p className="question">
          <MathText text={question.question} />
        </p>
        <label htmlFor={`short-${question.id}`} className="muted small">
          Your answer: a sentence or two. It’s marked when the quiz ends.
        </label>
        <textarea id={`short-${question.id}`} rows={4} maxLength={1000} value={typed} autoFocus onChange={(e) => setTyped(e.target.value)} />
        <div className="row">
          <button type="button" className="primary" onClick={submit}>
            {last ? 'See your score' : 'Next question'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <ChoiceQuestion
      key={question.id}
      header={header}
      question={question}
      level={item.level}
      order={shuffled(seed, showing)}
      chosen={current?.form === 'choice' ? current.chosen : null}
      change={change ?? null}
      last={last}
      onChoose={(chosen) => answer({ form: 'choice', questionId: question.id, chosen, ms: Math.round(performance.now() - shownAt.current) })}
      onNext={() => next(given, plan)}
    />
  );
}

/** The four options in an order of their own for this quiz and question (the stored order would teach "it's C"). */
function shuffled(seed: number, index: number): OptionIndex[] {
  const random = seeded(seed + index * 7919);
  const order: OptionIndex[] = [0, 1, 2, 3];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}

function ChoiceQuestion({
  header,
  question,
  level,
  order,
  chosen,
  change,
  last,
  onChoose,
  onNext,
}: {
  header: ReactNode;
  question: Extract<PracticeQuestion, { form: 'choice' }>;
  level: number;
  order: OptionIndex[];
  chosen: OptionIndex | null;
  change: PlanChange | null;
  last: boolean;
  onChoose: (chosen: OptionIndex) => void;
  onNext: () => void;
}) {
  const right = chosen === question.answer;
  return (
    <div className="stack quiz" data-testid="quiz-question" data-level={level}>
      {header}
      <p className="question">
        <MathText text={question.question} />
      </p>
      <div className="options" role="group" aria-label="Answers">
        {order.map((stored, shown) => {
          const state = chosen === null ? '' : stored === question.answer ? 'right' : stored === chosen ? 'wrong' : 'other';
          return (
            <button key={stored} type="button" className={`option ${state}`} disabled={chosen !== null} aria-pressed={chosen === stored} onClick={() => onChoose(stored)}>
              <span className="letter">{LETTERS[shown]}</span> <MathText text={question.options[stored]} />
            </button>
          );
        })}
      </div>
      {chosen !== null && (
        <div className="stack feedback" role="status" data-testid="quiz-feedback">
          <p className={right ? 'verdict right' : 'verdict wrong'}>
            {right ? (
              'Right.'
            ) : (
              <>
                Not quite. The answer is {LETTERS[order.indexOf(question.answer)]}: <MathText text={question.options[question.answer]} />.
              </>
            )}
          </p>
          {question.explanation && (
            <p>
              <MathText text={question.explanation} />
            </p>
          )}
          {change && (
            <p className="muted small" data-testid="quiz-change">
              {change.change === 'ended' ? 'You’re doing well, so this quiz ends here.' : `${change.by} more question${change.by === 1 ? '' : 's'} on what you missed.`}
            </p>
          )}
          {/* Ask Claude about this question (#207) goes here once it's in */}
          <div className="row">
            <button type="button" className="primary" onClick={onNext} autoFocus>
              {last ? 'See your score' : 'Next question'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Results({
  start,
  given,
  marking,
  saved,
  problem,
  onRetryMarking,
  onSaveWithout,
  onRetrySave,
}: {
  start: Ready;
  given: Given[];
  marking: Marking | null;
  saved: Attempt | null;
  problem: string | null;
  onRetryMarking: () => void;
  onSaveWithout: () => void;
  onRetrySave: () => void;
}) {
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
