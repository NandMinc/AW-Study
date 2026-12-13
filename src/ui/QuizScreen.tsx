// A class's quiz (#/class/<id>/quiz, #209; DESIGN "What the student sees", 5). It starts at once from what's on the
// device (task 7's assembly, through quiz-run.ts): no AI, works offline. One question at a time; multiple choice is
// marked on the spot with its explanation, short answers wait to be marked together at the end. After each answer
// the box may end the quiz early or add questions. The student can stop at any time: every answer given counts.
import { useRef, useState, type ReactNode } from 'react';
import { adjustQuiz, seeded } from '../box/quiz';
import { deviceTimeZone } from '../lib/studyDay';
import type { OptionIndex, PlanChange, PracticeQuestion, QuizPlan } from '../types/box';
import { AskClaude } from './AskClaude';
import { MathText } from './MathText';
import { startQuiz, toAnswered, type Given, type QuizStart } from './quiz-run';
import { Results, useFinish } from './Results';
import { href } from './route';
import { useStore } from './store-context';
import { useLoad } from './useLoad';

export const LETTERS = ['A', 'B', 'C', 'D'];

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

function Quiz({ start, seed, startedAt }: { start: Ready; seed: number; startedAt: string }) {
  const [plan, setPlan] = useState<QuizPlan>(start.assembly.plan);
  const [given, setGiven] = useState<Given[]>([]);
  const [showing, setShowing] = useState(0); // the question on screen
  const [typed, setTyped] = useState('');
  const shownAt = useRef(performance.now());
  const finishing = useFinish(start.questions, { courseId: start.course.id, seed, startedAt, exam: null });
  const finish = finishing.finish;

  if (finishing.finished) return <Results start={start} given={given} finishing={finishing} />;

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
export function shuffled(seed: number, index: number): OptionIndex[] {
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
        <>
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
          </div>
          <AskClaude key={question.id} question={question} given={{ form: 'choice', chosen }} />
          <div className="row">
            <button type="button" className="primary" onClick={onNext} autoFocus>
              {last ? 'See your score' : 'Next question'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
