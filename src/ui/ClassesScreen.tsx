// The class list (#/, the home page; #209, DESIGN "What the student sees"): each class one tap from its quiz. A class
// with no files yet asks for one, and one whose files are still being prepared (no questions to ask yet) says so;
// either tap opens the class, where its files are added. Adding a class takes a name only (DESIGN default). The
// first run's Getting started checklist and tour (#136) sit on top.
import { useState, type FormEvent } from 'react';
import { COURSE_NAME_MAX } from '../db/box';
import type { Course } from '../types/box';
import { GettingStarted } from './GettingStarted';
import type { StartProgress } from './getting-started';
import { readiness, type ClassReadiness } from './quiz-run';
import { href } from './route';
import { useStore } from './store-context';
import { messageOf, useLoad } from './useLoad';

const STATUS: Record<ClassReadiness, string> = {
  'no-files': 'Add a file to start',
  preparing: 'Still being prepared: your quiz is on its way',
  ready: 'Tap for a quiz',
};

export function ClassesScreen({ tour = false }: { tour?: boolean }) {
  const store = useStore();
  const { data, error, reload } = useLoad(async () => {
    const courses = await store.listCourses();
    const rows = await Promise.all(
      courses.map(async (course) => {
        const [ready, files, attempts] = await Promise.all([readiness(store, course.id), store.listFiles(course.id), store.listAttempts(course.id)]);
        return { course, ready, files: files.length, quizzed: attempts.length > 0 };
      }),
    );
    const start: StartProgress = {
      classes: rows.length,
      withFiles: rows.filter((r) => r.files > 0).length,
      quizzed: rows.some((r) => r.quizzed),
      courseId: (rows.find((r) => r.files === 0) ?? rows[0])?.course.id ?? null,
    };
    return { rows, start };
  }, [store]);
  const [adding, setAdding] = useState(false);

  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="muted">Loading…</p>;

  return (
    <section aria-labelledby="classes-title">
      <h2 id="classes-title" className="page-title">
        Classes
      </h2>
      <GettingStarted start={data.start} tour={tour} onAddClass={() => setAdding(true)} />
      {data.rows.length === 0 && !adding && <p className="muted" data-testid="classes-empty">No classes yet. Add one to get started.</p>}
      <ul className="list" aria-label="Your classes">
        {data.rows.map(({ course, ready }) => (
          <ClassRow key={course.id} course={course} ready={ready} />
        ))}
      </ul>
      {adding ? (
        <AddClass
          onCancel={() => setAdding(false)}
          onAdded={async () => {
            setAdding(false);
            await reload();
          }}
        />
      ) : (
        <button type="button" className={data.rows.length === 0 ? 'round primary' : 'round'} aria-label="Add a class" onClick={() => setAdding(true)}>
          +
        </button>
      )}
    </section>
  );
}

function ClassRow({ course, ready }: { course: Course; ready: ClassReadiness }) {
  const target = ready === 'ready' ? href({ name: 'quiz', courseId: course.id }) : href({ name: 'class', courseId: course.id });
  return (
    <li className="item" data-testid="class-row" data-ready={ready}>
      <a className="item-main item-link" href={target} aria-label={ready === 'ready' ? `Quiz on ${course.name}` : course.name}>
        <h3 className="class-name">{course.name}</h3>
        <span className="muted small" data-testid="class-status">
          {STATUS[ready]}
        </span>
      </a>
      <div className="row">
        {ready === 'ready' && (
          <a className="button" href={href({ name: 'exam', courseId: course.id })} aria-label={`${course.name}: give exam`}>
            Exam
          </a>
        )}
        <a className="button" href={href({ name: 'class', courseId: course.id })} aria-label={`${course.name}: files`}>
          Files
        </a>
      </div>
    </li>
  );
}

function AddClass({ onCancel, onAdded }: { onCancel: () => void; onAdded: () => Promise<void> }) {
  const store = useStore();
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setProblem('Give the class a name.');
    setSaving(true);
    try {
      await store.createCourse({ name });
      await onAdded();
    } catch (err) {
      setProblem(messageOf(err));
      setSaving(false);
    }
  };

  return (
    <form className="editor stack" noValidate onSubmit={(e) => void save(e)} aria-label="New class">
      <label>
        Class name
        <input value={name} maxLength={COURSE_NAME_MAX} onChange={(e) => setName(e.target.value)} autoFocus />
      </label>
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
      <div className="row">
        <button type="submit" className="primary" disabled={saving}>
          Add class
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
