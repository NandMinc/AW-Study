// A class (#/class/<id>, #209): its files, adding more at any time (one or many PDFs, read and sorted on the device),
// and the way to its quiz. While its files are still being prepared, a quiet line says so. Deleting a class, or one
// of its files, asks first.
import { useState } from 'react';
import type { ClassFile } from '../types/box';
import { ConfirmDialog } from './ConfirmDialog';
import { readiness } from './quiz-run';
import { go, href } from './route';
import { useStore } from './store-context';
import { readUpload, UploadProblem } from './upload';
import { messageOf, useLoad } from './useLoad';

export function ClassScreen({ courseId }: { courseId: string }) {
  const store = useStore();
  const { data, error, reload } = useLoad(async () => {
    const course = await store.getCourse(courseId);
    if (!course) return null;
    const [files, ready] = await Promise.all([store.listFiles(courseId), readiness(store, courseId)]);
    return { course, files, ready };
  }, [store, courseId]);
  const [adding, setAdding] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [deleting, setDeleting] = useState<{ kind: 'class' } | { kind: 'file'; file: ClassFile } | null>(null);

  if (error) return <p className="error">{error}</p>;
  if (data === undefined) return <p className="muted">Loading…</p>;
  if (data === null) {
    return (
      <section>
        <h2>Class not found</h2>
        <p className="muted">It may have been deleted.</p>
        <a className="back" href={href({ name: 'classes' })}>← Classes</a>
      </section>
    );
  }
  const { course, files, ready } = data;

  // One file after another: each read on the device, then stored; a file that can't be added says why
  const upload = async (picked: File[]) => {
    setProblems([]);
    const found: string[] = [];
    for (const file of picked) {
      setAdding(file.name);
      try {
        await store.addFile({ courseId, ...(await readUpload(file)) });
      } catch (err) {
        found.push(err instanceof UploadProblem ? err.message : `“${file.name}” couldn’t be added: ${messageOf(err)}`);
      }
    }
    // The topic map is made from the new files here once #222 lands (mapClass after addFile)
    setAdding(null);
    setProblems(found);
    await reload();
  };

  const confirmDelete = async () => {
    const what = deleting!;
    setDeleting(null);
    try {
      if (what.kind === 'class') {
        await store.deleteCourse(courseId);
        go({ name: 'classes' });
        return;
      }
      await store.deleteFile(what.file.id);
      await reload();
    } catch (err) {
      setProblems([messageOf(err)]);
    }
  };

  return (
    <section className="stack" aria-labelledby="class-title">
      <p>
        <a className="back" href={href({ name: 'classes' })}>← Classes</a>
      </p>
      <h2 id="class-title" className="page-title">
        {course.name}
      </h2>
      {ready === 'ready' ? (
        <div className="row">
          <a className="button primary start" href={href({ name: 'quiz', courseId })}>
            Start a quiz
          </a>
          <a className="button" href={href({ name: 'exam', courseId })}>
            Give exam
          </a>
        </div>
      ) : ready === 'preparing' ? (
        <p className="muted" role="status" data-testid="preparing">
          Claude is still reading your files. Your first quiz will be ready soon.
        </p>
      ) : (
        <p className="muted" data-testid="no-files">
          Add the class’s files (slides, handouts, past exams, as PDFs) and {course.name}’s quizzes are made from them.
        </p>
      )}

      <h3>Files</h3>
      {files.length > 0 && (
        <ul className="list" aria-label="Files">
          {files.map((file) => (
            <li key={file.id} className="item" data-testid="file-row">
              <span className="item-main">
                <span>{file.title}</span>
                <span className="muted small">
                  {file.pageCount} page{file.pageCount === 1 ? '' : 's'}
                </span>
              </span>
              <button type="button" onClick={() => setDeleting({ kind: 'file', file })} aria-label={`Delete ${file.title}`}>
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        <p className="muted" role="status" data-testid="adding">
          Adding “{adding}”…
        </p>
      ) : (
        <label className="button file-pick">
          Add files
          <input
            type="file"
            className="visually-hidden"
            accept="application/pdf,.pdf"
            multiple
            onChange={(e) => {
              const picked = [...(e.target.files ?? [])];
              e.target.value = '';
              if (picked.length > 0) void upload(picked);
            }}
          />
        </label>
      )}
      {problems.map((p) => (
        <p key={p} className="error" role="alert">
          {p}
        </p>
      ))}
      <p className="muted small">Claude reads their text to write {course.name}’s questions.</p>

      <p>
        <button type="button" className="link danger-text" onClick={() => setDeleting({ kind: 'class' })}>
          Delete this class
        </button>
      </p>
      {deleting && (
        <ConfirmDialog
          title={deleting.kind === 'class' ? `Delete “${course.name}”?` : `Delete “${deleting.file.title}”?`}
          message={
            deleting.kind === 'class'
              ? 'Its files, questions and quiz history are deleted too, on every device it syncs to.'
              : 'Its pages are deleted from this class. Your quiz history stays.'
          }
          confirmLabel="Delete"
          onCancel={() => setDeleting(null)}
          onConfirm={() => void confirmDelete()}
        />
      )}
    </section>
  );
}
