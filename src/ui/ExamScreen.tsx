// Give exam (#/class/<id>/exam, #210; DESIGN "The black box", section 7). The student picks what it covers (all of
// the class's topics, or any set, by name in course order), then takes it: built on the device (src/box/exam.ts),
// weighted to the topics they know least, mostly exam-style, with no feedback until the end. Short answers are
// marked then, as in a quiz, and the exam counts like one: one FSRS review for each topic it asked about.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { forExam } from '../ai/after';
import { signInUrl } from '../ai/http';
import { assembleExam } from '../box/exam';
import { EXAM_MAX } from '../box/rules';
import type { OptionIndex, PracticeQuestion } from '../types/box';
import { useAi } from './ai-context';
import { startWork, useWork } from './ai-work';
import { MathText } from './MathText';
import { LETTERS, shuffled } from './QuizScreen';
import { examSetup, type ExamSetup, type Given } from './quiz-run';
import { Results, useFinish } from './Results';
import { href } from './route';
import { useStore } from './store-context';
import { useLoad } from './useLoad';

type Ready = Extract<ExamSetup, { kind: 'ready' }>;

export function ExamScreen({ courseId, dataVersion = 0 }: { courseId: string; dataVersion?: number }) {
  const store = useStore();
  const [now] = useState(() => new Date());
  const { data, error, reload } = useLoad(() => examSetup(store, courseId, now), [store, courseId, now]);
  const [chosen, setChosen] = useState<string[] | null>(null);
  // Questions written for topics that had none (the picker's button) show up once the work settles or is filed from
  // the helper's queue (App bumps dataVersion); never once the exam has started, which keeps the questions it began with
  const picking = chosen === null;
  const firstVersion = useRef(dataVersion);
  useEffect(() => {
    if (picking && dataVersion !== firstVersion.current) void reload();
  }, [picking, dataVersion, reload]);

  if (error) return <p className="error">{error}</p>;
  if (data === undefined) return <p className="muted">Loading…</p>;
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
    <section className="stack" aria-labelledby="exam-title">
      <p>
        <a className="back" href={classHref}>← {data.course.name}</a>
      </p>
      <h2 id="exam-title">Exam: {data.course.name}</h2>
      {data.kind !== 'ready' ? (
        <div className="stack">
          <p className="muted" data-testid="exam-not-ready">
            {data.kind === 'no-files' ? 'This class has no files yet. Add some and its questions are made from them.' : 'Claude is still reading this class’s files. You can give yourself an exam once its questions are ready.'}
          </p>
          <a className="button" href={classHref}>
            {data.kind === 'no-files' ? 'Add files' : 'See its files'}
          </a>
        </div>
      ) : chosen ? (
        <Exam setup={data} topicIds={chosen} startedAt={now.toISOString()} />
      ) : (
        <Picker key={data.topics.map((t) => t.questions).join()} setup={data} onStart={setChosen} />
      )}
    </section>
  );
}

/** Which topics the exam covers: all, or any set, by name in course order. All the ones with questions to start. */
function Picker({ setup, onStart }: { setup: Ready; onStart: (topicIds: string[]) => void }) {
  const store = useStore();
  const ai = useAi();
  const work = useWork(setup.course.id);
  const empty = setup.topics.filter((t) => t.questions === 0).map((t) => t.topic.id);
  // A tap asks for the empty topics' practice sets first, needed now (src/ai/after.ts forExam)
  const writeEmpty = () => void startWork(setup.course.id, 'exam', () => forExam(store, ai, setup.course.id, empty));
  const askable = setup.topics.filter((t) => t.questions > 0).map((t) => t.topic.id);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(askable.slice(0, EXAM_MAX)));
  const all = picked.size === askable.length;
  const tooMany = picked.size > EXAM_MAX;
  const toggle = (id: string) => setPicked((p) => (p.has(id) ? new Set([...p].filter((x) => x !== id)) : new Set([...p, id])));

  const start = (e: FormEvent) => {
    e.preventDefault();
    if (picked.size > 0 && !tooMany) onStart([...picked]);
  };

  return (
    <form className="stack" noValidate onSubmit={start} aria-label="Choose the topics">
      <p>What should the exam cover? It spends its time where you’re weakest, and shows your answers only at the end.</p>
      <label className="inline">
        <input type="checkbox" checked={all} onChange={() => setPicked(all ? new Set() : new Set(askable))} /> All topics
      </label>
      <ul className="list" aria-label="Topics">
        {setup.topics.map(({ topic, questions }) => (
          <li key={topic.id}>
            <label className="inline">
              <input type="checkbox" disabled={questions === 0} checked={picked.has(topic.id)} onChange={() => toggle(topic.id)} /> {topic.name}
              {questions === 0 && <span className="muted small"> (no questions yet)</span>}
            </label>
          </li>
        ))}
      </ul>
      {empty.length > 0 &&
        (work?.running ? (
          <p className="muted" role="status" data-testid="exam-writing">
            Claude is writing questions. The topics without any can be picked once they’re in.
          </p>
        ) : (
          <div className="stack">
            {work?.problem && (
              <p className="error" role="alert">
                Claude couldn’t write them: {work.problem.message}
                {work.problem.signIn && (
                  <>
                    {' '}
                    <a href={signInUrl()} target="_blank" rel="noopener">
                      Sign in for AI
                    </a>
                  </>
                )}
              </p>
            )}
            <p>
              <button type="button" onClick={writeEmpty}>
                Write questions for the {empty.length === 1 ? 'topic' : `${empty.length} topics`} without any
              </button>
            </p>
          </div>
        ))}
      {tooMany && (
        <p className="error" role="alert">
          An exam can cover at most {EXAM_MAX} topics.
        </p>
      )}
      <div className="row">
        <button type="submit" className="primary" disabled={picked.size === 0 || tooMany}>
          Start the exam
        </button>
      </div>
    </form>
  );
}

function Exam({ setup, topicIds, startedAt }: { setup: Ready; topicIds: string[]; startedAt: string }) {
  const [seed] = useState(() => crypto.getRandomValues(new Uint32Array(1))[0]!);
  const exam = useMemo(() => assembleExam({ ...setup.input, topicIds, seed }), [setup, topicIds, seed]);
  const finishing = useFinish(setup.questions, { courseId: setup.course.id, seed, startedAt, exam: exam.plan.examTopicIds });
  const [given, setGiven] = useState<Given[]>([]);
  const [showing, setShowing] = useState(0);
  const [choice, setChoice] = useState<OptionIndex | null>(null);
  const [typed, setTyped] = useState('');
  const shownAt = useRef(performance.now());

  if (finishing.finished) return <Results start={{ course: setup.course, questions: setup.questions }} given={given} finishing={finishing} />;

  const items = exam.plan.items;
  const item = items[showing]!;
  const question = setup.questions.get(item.questionId)!;
  const last = showing + 1 >= items.length;
  const ms = () => Math.round(performance.now() - shownAt.current);

  const next = () => {
    const answer: Given | null =
      question.form === 'short'
        ? { form: 'short', questionId: question.id, typed: typed.slice(0, 1000), ms: ms() }
        : choice === null
          ? null
          : { form: 'choice', questionId: question.id, chosen: choice, ms: ms() };
    if (!answer) return;
    const all = [...given, answer];
    setGiven(all);
    setChoice(null);
    setTyped('');
    if (last) return void finishing.finish(all);
    setShowing(showing + 1);
    shownAt.current = performance.now();
  };

  return (
    <div className="stack quiz" data-testid="exam-question" data-level={item.level}>
      {showing === 0 && exam.leftOut.length > 0 && (
        <p className="muted small" data-testid="exam-left-out">
          Left out, with no questions yet: {exam.leftOut.map((id) => setup.topics.find((t) => t.topic.id === id)!.topic.name).join(', ')}.
        </p>
      )}
      <div className="row">
        <p className="muted small" data-testid="exam-position">
          Question {showing + 1} of {items.length}
        </p>
        <button type="button" className="link" onClick={() => void finishing.finish(given)}>
          Stop here
        </button>
      </div>
      <p className="question">
        <MathText text={question.question} />
      </p>
      {question.form === 'short' ? (
        <>
          <label htmlFor={`short-${question.id}`} className="muted small">
            Your answer: a sentence or two. It’s marked when the exam ends.
          </label>
          <textarea id={`short-${question.id}`} rows={4} maxLength={1000} value={typed} autoFocus onChange={(e) => setTyped(e.target.value)} />
        </>
      ) : (
        <Options question={question} order={shuffled(seed, showing)} choice={choice} onChoose={setChoice} />
      )}
      <div className="row">
        <button type="button" className="primary" disabled={question.form === 'choice' && choice === null} onClick={next}>
          {last ? 'Finish the exam' : 'Next question'}
        </button>
      </div>
    </div>
  );
}

/** The options with no right or wrong shown: the one chosen is marked until Next. */
function Options({ question, order, choice, onChoose }: { question: Extract<PracticeQuestion, { form: 'choice' }>; order: OptionIndex[]; choice: OptionIndex | null; onChoose: (o: OptionIndex) => void }) {
  return (
    <div className="options" role="group" aria-label="Answers">
      {order.map((stored, shown) => (
        <button key={stored} type="button" className={`option${choice === stored ? ' chosen' : ''}`} aria-pressed={choice === stored} onClick={() => onChoose(stored)}>
          <span className="letter">{LETTERS[shown]}</span> <MathText text={question.options[stored]} />
        </button>
      ))}
    </div>
  );
}
