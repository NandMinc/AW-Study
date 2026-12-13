// The developer panel (#211; DESIGN "Developer panel"): the inside of the black box, for Matt and Nathan. `#/developer`
// turns it on for this device and holds the topic map mode, the usage totals and the classes; `#/developer/<id>` is a
// class's debug view: its topic map with lineage, the frontier, each topic's state and questions (flagging a bad one),
// and each quiz's or exam's plan made again from its seed. Settings links here only once it's on. Nothing in it loads
// from outside the app; the only AI work it starts is a re-map the developer taps.
import { useState } from 'react';
import { afterQuiz } from '../ai/after';
import { getMapMode, mapClass, setMapMode } from '../ai/map-class';
import { summariseUsage, type UsageTotals } from '../ai/usage';
import type { Attempt, MapMode, PracticeQuestion, QuestionFlag, TopicMap } from '../types/box';
import { useAi } from './ai-context';
import { startWork, useWork } from './ai-work';
import { classDebug, devOn, LEVEL_NAMES, planAgain, setDevOn } from './dev';
import { href } from './route';
import { useStore } from './store-context';
import { messageOf, useLoad } from './useLoad';

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const count = (n: number) => n.toLocaleString('en-US');
const when = (iso: string) => new Date(iso).toLocaleString();
const percent = (n: number | null) => (n === null ? '–' : `${Math.round(n * 100)}%`);

export function DeveloperScreen() {
  const store = useStore();
  const [on, setOn] = useState(devOn);
  const [mode, setMode] = useState<MapMode>(getMapMode);
  const { data, error } = useLoad(async () => {
    const [courses, usage] = await Promise.all([store.listCourses(), store.listUsage()]);
    return { courses, usage: summariseUsage(usage) };
  }, [store]);

  const back = (
    <p>
      <a className="back" href={href({ name: 'settings' })}>← Settings</a>
    </p>
  );
  if (!on) {
    return (
      <section className="stack" aria-labelledby="dev-title">
        {back}
        <h2 id="dev-title">Developer</h2>
        <p className="muted">Tools for looking inside the black box: topic maps, the frontier, quiz plans and AI usage. They stay on this device and send nothing.</p>
        <p>
          <button type="button" className="primary" onClick={() => (setDevOn(true), setOn(true))}>
            Turn on developer tools on this device
          </button>
        </p>
      </section>
    );
  }
  const pickMode = (m: MapMode) => (setMapMode(m), setMode(m));
  const names = new Map((data?.courses ?? []).map((c) => [c.id, c.name]));
  const u = data?.usage;
  return (
    <section className="stack" aria-labelledby="dev-title">
      {back}
      <h2 id="dev-title">Developer</h2>

      <h3>Topic mapping</h3>
      <div role="radiogroup" aria-label="Topic map mode" className="stack">
        <label className="inline">
          <input type="radio" name="map-mode" checked={mode === 'incremental'} onChange={() => pickMode('incremental')} /> Incremental: new files against the map so far
        </label>
        <label className="inline">
          <input type="radio" name="map-mode" checked={mode === 'full'} onChange={() => pickMode('full')} /> Full re-map: every file, every time
        </label>
      </div>

      <h3>AI usage on this device</h3>
      {error && <p className="error">{error}</p>}
      {u && (
        <table className="dev-table" data-testid="usage">
          <thead>
            <tr>
              <th scope="col">What</th>
              <th scope="col">Jobs</th>
              <th scope="col">Tokens in</th>
              <th scope="col">Tokens out</th>
              <th scope="col">Time</th>
            </tr>
          </thead>
          <tbody>
            <UsageRow label="Everything" totals={u.all} />
            <UsageRow label="Mapping, full" totals={u.byMode.full} />
            <UsageRow label="Mapping, incremental" totals={u.byMode.incremental} />
            {Object.entries(u.byKind).map(([kind, t]) => (
              <UsageRow key={`k-${kind}`} label={`Job: ${kind}`} totals={t!} />
            ))}
            {Object.entries(u.byModel).map(([model, t]) => (
              <UsageRow key={`m-${model}`} label={`Model: ${model}`} totals={t} />
            ))}
            {Object.entries(u.byCourse).map(([id, t]) => (
              <UsageRow key={`c-${id}`} label={id === '' ? 'No class' : `Class: ${names.get(id) ?? 'deleted'}`} totals={t} />
            ))}
          </tbody>
        </table>
      )}

      <h3>Classes</h3>
      {data && data.courses.length === 0 && <p className="muted">No classes yet.</p>}
      <ul className="list">
        {data?.courses.map((c) => (
          <li key={c.id}>
            <a href={href({ name: 'debug', courseId: c.id })}>Debug {c.name}</a>
          </li>
        ))}
      </ul>

      <p>
        <button type="button" onClick={() => (setDevOn(false), setOn(false))}>
          Turn off developer tools
        </button>
      </p>
    </section>
  );
}

function UsageRow({ label, totals }: { label: string; totals: UsageTotals }) {
  return (
    <tr>
      <th scope="row">{label}</th>
      <td>{count(totals.jobs)}</td>
      <td>{count(totals.tokensIn)}</td>
      <td>{count(totals.tokensOut)}</td>
      <td>{(totals.ms / 1000).toFixed(1)} s</td>
    </tr>
  );
}

const FLAGS: { flag: QuestionFlag; label: string }[] = [
  { flag: 'wrong-answer', label: 'Wrong answer' },
  { flag: 'duplicate', label: 'Duplicate' },
  { flag: 'off-topic', label: 'Off-topic' },
  { flag: 'other', label: 'Other' },
];

export function DebugScreen({ courseId, dataVersion = 0 }: { courseId: string; dataVersion?: number }) {
  const store = useStore();
  const ai = useAi();
  const work = useWork(courseId);
  const [problem, setProblem] = useState<string | null>(null);
  const { data, error, reload } = useLoad(() => classDebug(store, courseId, new Date(), timeZone()), [store, courseId, dataVersion]);

  const back = (
    <p>
      <a className="back" href={href({ name: 'developer' })}>← Developer</a>
    </p>
  );
  if (!devOn()) return <section>{back}<p className="muted">Developer tools are off on this device.</p></section>;
  if (error) return <p className="error">{error}</p>;
  if (data === undefined) return <p className="muted">Loading…</p>;
  if (data === null) return <section>{back}<h2>Class not found</h2></section>;
  const { course, map, topics, frontier, questions, attempts } = data;
  const nameOf = (id: string) => map?.topics.find((t) => t.id === id)?.name ?? map?.retired.find((r) => r.id === id)?.name ?? id;

  // Every file mapped again in the mode set above, then the sets the class needs: run now, in the background
  const remap = () =>
    void startWork(courseId, 'upload', async () => {
      const fileIds = (await store.listFiles(courseId)).map((f) => f.id);
      await mapClass(store, ai, courseId, { fileIds });
      return afterQuiz(store, ai, courseId);
    });
  const flag = async (q: PracticeQuestion, f: QuestionFlag | null) => {
    setProblem(null);
    try {
      await store.flagQuestion(q.id, f);
      await reload();
    } catch (err) {
      setProblem(messageOf(err));
    }
  };

  return (
    <section className="stack dev" aria-labelledby="debug-title">
      {back}
      <h2 id="debug-title">Debug: {course.name}</h2>
      <p>
        <button type="button" onClick={remap} disabled={work?.running}>
          {work?.running ? 'Working…' : `Map again (${getMapMode()})`}
        </button>
      </p>
      {work?.problem && <p className="error" role="alert">{work.problem.message}</p>}
      {problem && <p className="error" role="alert">{problem}</p>}

      {!map ? (
        <p className="muted">No topic map yet.</p>
      ) : (
        <>
          <p className="muted small">
            Map version {map.version}: {map.mode}, made {when(map.madeAt)} from {map.fileIds.length} file{map.fileIds.length === 1 ? '' : 's'}.
          </p>
          {frontier && (
            <>
              <h3>Frontier</h3>
              <ul className="small" data-testid="frontier">
                <li>Now: {frontier.why}; active topics’ average recall {percent(frontier.averageRecall)}</li>
                <li>Introducing: {frontier.introduce.map(nameOf).join(', ') || 'none'}</li>
                <li>Lookahead: {frontier.lookahead.map(nameOf).join(', ') || 'none'}</li>
              </ul>
            </>
          )}

          <h3>Topics, in course order</h3>
          <table className="dev-table" data-testid="topics">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Topic</th>
                <th scope="col">Stage</th>
                <th scope="col">Level</th>
                <th scope="col">Recall</th>
                <th scope="col">Next due</th>
                <th scope="col">Questions (1/2/3)</th>
              </tr>
            </thead>
            <tbody>
              {topics.map(({ topic, state, due, counts }) => (
                <tr key={topic.id}>
                  <td>{topic.position}</td>
                  <th scope="row">
                    {topic.name}
                    <span className="muted small dev-id"> {topic.id}</span>
                    {topic.positionHint && <span className="muted small"> ({topic.positionHint})</span>}
                    {topic.mergedFrom.length > 0 && <span className="muted small"> merged from {topic.mergedFrom.map(nameOf).join(', ')}</span>}
                    {topic.splitFrom && <span className="muted small"> split from {nameOf(topic.splitFrom)}</span>}
                  </th>
                  <td>{state?.stage ?? '–'}</td>
                  <td>{state && state.attempts > 0 ? state.level : '–'}</td>
                  <td>{percent(state?.recall ?? null)}</td>
                  <td>{due ? when(due) : '–'}</td>
                  <td>{counts.join(' / ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {map.retired.length > 0 && (
            <>
              <h3>Retired topics</h3>
              <ul className="small" data-testid="retired">
                {map.retired.map((r) => (
                  <li key={r.id}>
                    {r.name} → {r.replacedBy.length ? r.replacedBy.map(nameOf).join(', ') : 'dropped'} ({when(r.retiredAt)})
                  </li>
                ))}
              </ul>
            </>
          )}

          <h3>Questions</h3>
          {topics.map(({ topic }) => {
            const mine = questions.filter((q) => q.topicId === topic.id);
            if (mine.length === 0) return null;
            return (
              <details key={topic.id} data-testid="topic-questions">
                <summary>
                  {topic.name} ({mine.length})
                </summary>
                <ul className="list">
                  {mine.map((q) => (
                    <li key={q.id} className="item stack" data-testid="debug-question">
                      <span>
                        Level {q.level} ({LEVEL_NAMES[q.level]}), {q.form === 'short' ? 'short answer' : 'multiple choice'}
                        {q.retiredAt && ', retired'}
                        {q.flag && <strong>, flagged: {q.flag}</strong>}
                      </span>
                      <span>{q.question}</span>
                      {q.form === 'choice' ? <span className="small">Answer: {q.options[q.answer]}</span> : <span className="small">Points: {q.points.join('; ')}</span>}
                      <span className="row">
                        {q.flag ? (
                          <button type="button" onClick={() => void flag(q, null)}>
                            Unflag
                          </button>
                        ) : (
                          FLAGS.map(({ flag: f, label }) => (
                            <button key={f} type="button" onClick={() => void flag(q, f)}>
                              {label}
                            </button>
                          ))
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            );
          })}

          <h3>Quizzes and exams</h3>
          {attempts.length === 0 && <p className="muted">None yet.</p>}
          {attempts.map((a) => (
            <AttemptPlan key={a.id} attempt={a} map={map} questions={questions} attempts={attempts} nameOf={nameOf} />
          ))}
        </>
      )}
    </section>
  );
}

function AttemptPlan({ attempt, map, questions, attempts, nameOf }: { attempt: Attempt; map: TopicMap; questions: PracticeQuestion[]; attempts: Attempt[]; nameOf: (id: string) => string }) {
  const [open, setOpen] = useState(false);
  const again = open ? planAgain(attempt, map, questions, attempts, timeZone()) : null;
  const asked = new Set(attempt.answers.map((x) => x.questionId));
  return (
    <details data-testid="attempt" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        {attempt.profile === 'exam' ? 'Exam' : 'Quiz'}, {when(attempt.startedAt)}: {attempt.right} of {attempt.asked} right ({Math.round(attempt.score * 100)}%)
      </summary>
      {again && (
        <div className="stack small" data-testid="plan">
          {again.differences > 0 && (
            <p className="muted">
              Made again from its seed ({attempt.seed}) with the class as it is now: {again.differences} of the questions asked differ (the map or questions
              changed since).
            </p>
          )}
          <ul>
            {again.why.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
          <ol>
            {again.plan.items.map((item) => (
              <li key={item.questionId}>
                {nameOf(item.topicId)}, level {item.level}: {item.reason}
                {!asked.has(item.questionId) && ' (not asked)'}
              </li>
            ))}
          </ol>
          {again.plan.changes.map((c) => (
            <p key={c.afterQuestion}>
              After question {c.afterQuestion}: {c.change === 'ended' ? 'ended' : `${c.by} more`}. {c.why}
            </p>
          ))}
        </div>
      )}
    </details>
  );
}
