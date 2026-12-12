// The class list (#/, the home page). A stand-in from the black box rebuild's task 3 (#202) until the new screens
// (#209): the classes by name, adding one (a name is all it needs), deleting one after asking. Uploading and quizzes
// come with #209.
import { useState, type FormEvent } from 'react';
import { COURSE_NAME_MAX } from '../db/box';
import type { Course } from '../types/box';
import { ConfirmDialog } from './ConfirmDialog';
import { useStore } from './store-context';
import { messageOf, useLoad } from './useLoad';

export function ClassesScreen() {
  const store = useStore();
  const { data, error, reload } = useLoad(() => store.listCourses(), [store]);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<Course | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="muted">Loading…</p>;

  const confirmDelete = async () => {
    const course = deleting!;
    setDeleting(null);
    setProblem(null);
    try {
      await store.deleteCourse(course.id);
    } catch (err) {
      setProblem(messageOf(err));
    }
    await reload();
  };

  return (
    <section aria-labelledby="classes-title">
      <h2 id="classes-title" className="page-title">
        Classes
      </h2>
      {data.length === 0 && !adding && <p className="muted" data-testid="classes-empty">No classes yet. Add one to get started.</p>}
      <ul className="list" aria-label="Your classes">
        {data.map((course) => (
          <li key={course.id} className="item" data-testid="class-row">
            <h3 className="class-name">{course.name}</h3>
            <button type="button" onClick={() => setDeleting(course)} aria-label={`Delete ${course.name}`}>
              Delete
            </button>
          </li>
        ))}
      </ul>
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
      {adding ? (
        <AddClass
          onCancel={() => setAdding(false)}
          onAdded={async () => {
            setAdding(false);
            await reload();
          }}
        />
      ) : (
        <button type="button" className={data.length === 0 ? 'round primary' : 'round'} aria-label="Add a class" onClick={() => setAdding(true)}>
          +
        </button>
      )}
      {deleting && (
        <ConfirmDialog
          title={`Delete “${deleting.name}”?`}
          message="Its files, questions and quiz history are deleted too, on every device it syncs to."
          confirmLabel="Delete"
          onCancel={() => setDeleting(null)}
          onConfirm={() => void confirmDelete()}
        />
      )}
    </section>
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
