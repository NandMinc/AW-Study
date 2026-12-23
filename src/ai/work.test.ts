// Mapping in the background, end to end (#203): the app's real store, the helper's real queue, map round, prompt, reply
// check and sealing (helper/queue.mjs, rounds.mjs, mapping.mjs) behind a fake fetch, with only Claude faked: it reads
// the request's DATA block and answers as a careful mapper would. Nothing leaves the test.
import 'fake-indexeddb/auto';
import { FakeAiBackend } from './fake';
import { afterQuiz, afterUpload, forExam } from './after';
import { LOOKAHEAD } from '../box/rules';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error: the helper is plain JavaScript
import { createQueue, validateWork, WorkError } from '../../helper/queue.mjs';
// @ts-expect-error: the helper is plain JavaScript
import { mapRound, questionRounds, readingRound } from '../../helper/rounds.mjs';
import { openStudyStore, type StudyStore } from '../db/store';
import type { SyncState } from '../db/sync';
import { fakePdf, newDataKey, testKeyring, testPages } from '../db/test-helpers';
import { fileURLToPath } from 'node:url';
import { GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { beforeAll } from 'vitest';
import { setPdfAssetBase } from '../viewer/pdf';
import { graphDrawing, makePdf } from '../viewer/test-pdf';

beforeAll(() => {
  GlobalWorkerOptions.workerSrc = new URL('../../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs', import.meta.url).href;
  setPdfAssetBase(fileURLToPath(new URL('../../node_modules/pdfjs-dist/', import.meta.url)));
});
import type { Course } from '../types/box';
import { forgetResultsKeys, queueMapping, requestPractice, unpackNote, workOnce } from './work';

const HOUR = 3_600_000;
let clock: Date;
let n = 0;
let store: StudyStore;
let course: Course;

/**
 * Claude, faked, reading each request's DATA block. Mapping: keeps every existing topic and adds one new topic per file
 * sent that no existing topic lists pages in, on that file's first page. Questions: what the mix asks for, spread over
 * the pages, each worded differently. The blind check: agrees with every answer. `usage` is what each run reports.
 */
let written = 0;
function fakeClaude() {
  const prompts: string[] = [];
  const opts = { sameWording: false }; // every question worded the same (an AI repeating itself)
  const run = async ({ prompt, onUsage }: { prompt: string; onUsage?: (u: { input: number; output: number }) => void }) => {
    prompts.push(prompt);
    // Reading a page's picture (no DATA block): a graph, so Haiku's reading is followed by Sonnet's
    if (!prompt.includes('<<<DATA ')) {
      onUsage?.({ input: 1_500, output: 120 });
      return JSON.stringify({ pictureText: 'Read from the graph', figures: [{ label: 'Graph', description: 'Growth over time.' }], kinds: ['graph'], decorativeOnly: false, unsure: false, unsureWhy: '' });
    }
    const nonce = /<<<DATA (\w+)>>>/.exec(prompt)![1];
    const raw = JSON.parse(prompt.split(`<<<DATA ${nonce}>>>\n`)[1]!.split(`\n<<<END DATA ${nonce}>>>`)[0]!) as Record<string, unknown>;
    onUsage?.({ input: 5_000, output: 300 });
    if (Array.isArray(raw.questions)) return JSON.stringify({ answers: raw.questions.map(() => 0) }); // the blind check
    if (typeof raw.count === 'number') {
      const pages = raw.pages as { page: number }[];
      const mix = raw.mix as { choice: number[]; short: number };
      const at = (i: number) => pages[i % pages.length]!.page;
      const questions = [
        ...[1, 2, 3].flatMap((level) => Array.from({ length: mix.choice[level - 1]! }, () => ({ form: 'choice', level, question: opts.sameWording ? 'What does it mean?' : `What does idea ${++written} mean?`, options: ['a', 'b', 'c', 'd'], answer: 0, page: at(written), explanation: 'Because.' }))),
        ...Array.from({ length: mix.short }, () => ({ form: 'short', level: 3, question: `Explain idea ${++written}.`, points: ['the point'], page: at(written), explanation: 'It is so.' })),
      ];
      return JSON.stringify({ questions });
    }
    const data = raw as {
      files: { key: string; title: string; pages: { page: number }[] }[];
      existing: { key: string; pages: string }[];
    };
    const covered = new Set(data.existing.flatMap((t) => t.pages.split('; ').map((p) => p.split(' ')[0])));
    const fresh = data.files.filter((f) => !covered.has(f.key));
    return JSON.stringify({
      topics: [
        ...data.existing.map((t) => ({ key: t.key })),
        ...fresh.map((f, i) => ({ key: `N${i + 1}`, name: `Topic of ${f.title}`, summary: `What ${f.title} covers.`, hint: '', difficulty: 0.5, sources: [{ file: f.key, pages: [f.pages[0]!.page] }] })),
      ],
    });
  };
  return { run, prompts, opts };
}

/** The sync server's results key and the AI helper's queue (with its real map round), behind one fake fetch. */
function servers() {
  const calls: { method: string; url: string; body: Record<string, unknown> | null }[] = [];
  let resultsKey: unknown = null;
  let aiSignedIn = true;
  const claude = fakeClaude();
  const makeQueue = () =>
    createQueue({
      rounds: [readingRound({ people: [{ label: 'me', token: 'tok' }], run: claude.run, timeoutMs: 1_000 }), ...questionRounds({ people: [{ label: 'me', token: 'tok' }], run: claude.run, timeoutMs: 1_000 })],
      mapRounds: [mapRound({ people: [{ label: 'me', token: 'tok' }], run: claude.run, timeoutMs: 1_000 })],
      delayMs: HOUR,
      marginMs: 2 * HOUR,
      dailyPages: 100,
      now: () => clock,
    });
  const s = {
    calls,
    claude,
    queue: makeQueue(),
    signOutOfAi: () => (aiSignedIn = false),
    restart: () => (s.queue = makeQueue()),
    fetcher: (async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      const method = init.method ?? 'GET';
      const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
      calls.push({ method, url, body });
      const answer = (status: number, value: unknown = {}) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
      if (url === '/api/results-key') {
        if (method === 'GET') return resultsKey ? answer(200, resultsKey) : answer(404, { none: true });
        if (!resultsKey) {
          resultsKey = body;
          return answer(200, { saved: true });
        }
        return JSON.stringify(resultsKey) === JSON.stringify(body) ? answer(200, { saved: true }) : answer(422, { differentKey: true });
      }
      if (url.startsWith('/ai/') && !aiSignedIn) return answer(401, { error: 'Sign in.' });
      if (url === '/ai/work' && method === 'POST') {
        try {
          return answer(202, s.queue.submit('me', validateWork(body)));
        } catch (err) {
          if (err instanceof WorkError) return answer((err as { status: number }).status, { error: (err as Error).message });
          throw err;
        }
      }
      const job = url.match(/^\/ai\/work\/([\w-]+)$/);
      if (job && method === 'GET') {
        const state = s.queue.get('me', job[1]);
        return state ? answer(200, state) : answer(404, { unknown: true });
      }
      if (url === '/ai/results') {
        const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64url');
        return answer(200, {
          results: s.queue.resultsFor('me').map((r: { id: string; accountId: string; sealed: { epk: Uint8Array; iv: Uint8Array; ct: Uint8Array } }) => ({
            ...r,
            sealed: { v: 1, epk: b64(r.sealed.epk), iv: b64(r.sealed.iv), ct: b64(r.sealed.ct) },
          })),
        });
      }
      if (url === '/ai/results/confirm') return answer(200, { deleted: s.queue.confirm('me', (body as { ids: string[] }).ids) });
      return answer(404);
    }) as typeof fetch,
  };
  return s;
}

const ACCOUNT = { email: 'nathan@example.com', pulled: 0, pushedSeq: 0, keyringVersion: 1, keyringSent: '', seenAt: 0, lastSyncAt: null, lastError: null } satisfies SyncState;

/** An unlocked store, signed in for sync (an account), with a class. The clock moves a second each time it's read. */
async function setUp(store_?: StudyStore, dataKey?: CryptoKey) {
  let tick = clock.getTime();
  store = store_ ?? (await openStudyStore({ name: `work-${++n}`, deps: { clock: () => new Date((tick += 1_000)) } }));
  const key = dataKey ?? (await newDataKey());
  await store.setUp(await testKeyring(key), key);
  await store.setSyncState(ACCOUNT);
  course = await store.createCourse({ name: 'Chemistry' });
  return key;
}
const upload = (fileName: string) => store.addFile({ courseId: course.id, title: '', fileName, data: fakePdf(fileName), pages: testPages(3, (p) => `${fileName} page ${p}`) });
const options = (s: ReturnType<typeof servers>) => ({ fetcher: s.fetcher, now: () => clock, timeZone: 'UTC' });
/** Moves the clock to the next batch and lets the helper's queue run. */
async function batch(s: ReturnType<typeof servers>) {
  clock = new Date(clock.getTime() + HOUR);
  await s.queue.tick();
}

beforeEach(() => {
  clock = new Date('2026-12-12T15:00:00Z');
});
afterEach(() => {
  forgetResultsKeys(store);
  store.close();
});

describe('mapping in the background, end to end', () => {
  it('sends nothing on a device without an account', async () => {
    await setUp();
    await store.setSyncState(null);
    await upload('Week 1.pdf');
    const s = servers();
    expect(await queueMapping(store, course.id, { ...options(s), mode: 'incremental' })).toBeNull();
    expect(await workOnce(store, options(s))).toBeNull();
    expect(s.calls).toEqual([]);
  });

  it('sends the mapping as map work, then files the sealed map and its cost', async () => {
    await setUp();
    const week1 = await upload('Week 1.pdf');
    const s = servers();
    const id = await queueMapping(store, course.id, { ...options(s), mode: 'incremental' });
    expect(id).toEqual(expect.any(String));
    // The results key was made and saved once; the job carries the map request and a note the helper can't read
    expect(s.calls.filter((c) => c.url === '/api/results-key' && c.method === 'PUT')).toHaveLength(1);
    const sent = s.calls.find((c) => c.url === '/ai/work')!.body as { kind: string; note: string; map: { mode: string; files: { id: string }[] } };
    expect(sent.kind).toBe('map');
    expect(sent.map.files.map((f) => f.id)).toEqual([week1.id]);
    expect(() => unpackNote(sent.note)).not.toThrow();
    expect(sent.note).not.toContain(course.id);
    // A mapping already on its way isn't sent twice
    expect(await queueMapping(store, course.id, { ...options(s), mode: 'incremental' })).toBeNull();

    // Before the batch: nothing to file
    expect(await workOnce(store, options(s))).toEqual({ mapped: [], questions: expect.any(Number), practice: expect.any(Array), resent: [], problem: null });
    await batch(s);
    expect(await workOnce(store, options(s))).toEqual({ mapped: [course.id], questions: expect.any(Number), practice: expect.any(Array), resent: [], problem: null });
    const map = (await store.getTopicMap(course.id))!;
    expect(map.topics.map((t) => t.name)).toEqual(['Topic of Week 1']);
    expect(map.topics[0]!.sources).toEqual([{ fileId: week1.id, page: 1 }]);
    expect(await store.listUsage(course.id)).toEqual([expect.objectContaining({ kind: 'map-topics', mode: 'incremental', model: 'claude-sonnet-5-5', tokensIn: 5_000, tokensOut: 300 })]);
    // Confirmed: the helper deleted it, and this device forgot the job; the new topic's practice set went out (#204)
    expect(s.queue.resultsFor('me')).toEqual([]);
    expect(Object.values((await store.getWorkState()).sent)).toEqual([expect.objectContaining({ kind: 'practice', courseId: course.id, topicId: map.topics[0]!.id })]);
  });

  it('after a file is deleted: its topic is dropped on the device, and nothing is sent when nothing is new (#218)', async () => {
    await setUp();
    const week1 = await upload('Week 1.pdf');
    const week2 = await upload('Week 2.pdf');
    const s = servers();
    await queueMapping(store, course.id, { ...options(s), mode: 'incremental' });
    await batch(s);
    await workOnce(store, options(s));
    expect((await store.getTopicMap(course.id))!.topics).toHaveLength(2);
    await store.deleteFile(week1.id);
    const sent = s.calls.filter((c) => c.url === '/ai/work').length;
    expect(await queueMapping(store, course.id, { ...options(s), mode: 'incremental' })).toBeNull();
    expect(s.calls.filter((c) => c.url === '/ai/work').length).toBe(sent);
    const map = (await store.getTopicMap(course.id))!;
    expect(map.fileIds).toEqual([week2.id]);
    expect(map.topics.map((t) => t.name)).toEqual(['Topic of Week 2']);
    expect(map.retired.map((r) => r.replacedBy)).toEqual([[]]);
  });

  it('keeps ids across uploads: the second mapping sends only the new file, with the existing topics', async () => {
    await setUp();
    await upload('Week 1.pdf');
    const s = servers();
    await queueMapping(store, course.id, { ...options(s), mode: 'incremental' });
    await batch(s);
    await workOnce(store, options(s));
    const first = (await store.getTopicMap(course.id))!.topics[0]!;
    const week2 = await upload('Week 2.pdf');
    await queueMapping(store, course.id, { ...options(s), mode: 'incremental' });
    expect((s.calls.filter((c) => c.url === '/ai/work').at(-1)!.body as { map: { files: { id: string }[] } }).map.files.map((f) => f.id)).toEqual([week2.id]);
    await batch(s);
    await workOnce(store, options(s));
    const map = (await store.getTopicMap(course.id))!;
    expect(map.version).toBe(2);
    expect(map.topics.map((t) => t.id)).toEqual([first.id, expect.any(String)]);
    expect(map.topics[1]!.name).toBe('Topic of Week 2');
  });

  it('never saves a map made from an older one: maps again from what the class has now', async () => {
    await setUp();
    await upload('Week 1.pdf');
    const s = servers();
    await queueMapping(store, course.id, { ...options(s), mode: 'full' });
    // Meanwhile the class is mapped another way (another device, or while the app was open)
    await store.saveTopicMap(course.id, {
      mode: 'full',
      topics: [{ id: 'mine', name: 'Mine', summary: 'Made here.', position: 0, positionHint: '', difficulty: 0.5, sources: [{ fileId: (await store.listFiles(course.id))[0]!.id, page: 2 }], mergedFrom: [], splitFrom: null }],
      retired: [],
      fileIds: [(await store.listFiles(course.id))[0]!.id],
    });
    await batch(s);
    const round = await workOnce(store, options(s));
    expect(round).toEqual({ mapped: [], questions: expect.any(Number), practice: expect.any(Array), resent: [course.id], problem: null });
    expect((await store.getTopicMap(course.id))!.topics.map((t) => t.id)).toEqual(['mine']);
    // The cost of the stale result still counts; the new job starts from version 1
    expect(await store.listUsage(course.id)).toHaveLength(1);
    await batch(s);
    expect((await workOnce(store, options(s)))!.mapped).toEqual([course.id]);
    expect((await store.getTopicMap(course.id))!.topics[0]!.id).toBe('mine');
  });

  it('never saves a map made from an older one, even one the store would take (it would undo a rename)', async () => {
    await setUp();
    await upload('Week 1.pdf');
    const s = servers();
    await queueMapping(store, course.id, { ...options(s), mode: 'incremental' });
    await batch(s);
    await workOnce(store, options(s));
    const v1 = (await store.getTopicMap(course.id))!;
    await upload('Week 2.pdf');
    await queueMapping(store, course.id, { ...options(s), mode: 'incremental' });
    // Meanwhile version 2 renames the topic: the job's result (made from version 1) keeps the old name
    await store.saveTopicMap(course.id, { mode: 'incremental', topics: v1.topics.map((t) => ({ ...t, name: 'Renamed here' })), retired: [], fileIds: v1.fileIds });
    await batch(s);
    expect(await workOnce(store, options(s))).toEqual({ mapped: [], questions: expect.any(Number), practice: expect.any(Array), resent: [course.id], problem: null });
    await batch(s);
    await workOnce(store, options(s));
    const map = (await store.getTopicMap(course.id))!;
    expect(map.version).toBe(3);
    expect(map.topics.map((t) => t.name)).toEqual(['Renamed here', 'Topic of Week 2']);
  });

  it('confirms and drops a result it can’t file (a note that isn’t one of the box’s jobs)', async () => {
    await setUp();
    await upload('Week 1.pdf');
    const s = servers();
    await queueMapping(store, course.id, { ...options(s), mode: 'incremental' });
    const body = s.calls.find((c) => c.url === '/ai/work')!.body!;
    const { packNote } = await import('./work');
    const old = { ...body, id: 'old-job', note: packNote(await store.sealWorkNote('old-job', { deckId: 'd', sectionId: 's', pages: [] } as never)) };
    await s.fetcher('/ai/work', { method: 'POST', body: JSON.stringify(old) });
    await batch(s);
    expect((await workOnce(store, options(s)))!.mapped).toEqual([course.id]);
    expect(s.queue.resultsFor('me')).toEqual([]);
  });

  it('sends a job again when the helper restarted and forgot it', async () => {
    await setUp();
    await upload('Week 1.pdf');
    const s = servers();
    const first = await queueMapping(store, course.id, { ...options(s), mode: 'incremental' });
    s.restart();
    const round = await workOnce(store, options(s));
    expect(round).toEqual({ mapped: [], questions: expect.any(Number), practice: expect.any(Array), resent: [course.id], problem: null });
    const ids = Object.keys((await store.getWorkState()).sent);
    expect(ids).toHaveLength(1);
    expect(ids[0]).not.toBe(first);
    await batch(s);
    expect((await workOnce(store, options(s)))!.mapped).toEqual([course.id]);
  });

  it('leaves a result for a device that has the class, and drops one for a class deleted here', async () => {
    const dataKey = await setUp();
    await upload('Week 1.pdf');
    const s = servers();
    await queueMapping(store, course.id, { ...options(s), mode: 'incremental' });
    await batch(s);
    // Another device of the same account (same data key and results key), without this class yet: leaves it
    const mine = store;
    const other = await openStudyStore({ name: `work-${++n}` });
    await other.setUp(await testKeyring(dataKey), dataKey);
    await other.setSyncState(ACCOUNT);
    expect(await workOnce(other, options(s))).toEqual({ mapped: [], questions: expect.any(Number), practice: expect.any(Array), resent: [], problem: null });
    expect(s.queue.resultsFor('me')).toHaveLength(1);
    forgetResultsKeys(other);
    other.close();
    // This device sent it, but the class was deleted here meanwhile: confirmed and forgotten
    store = mine;
    await store.deleteCourse(course.id);
    expect(await workOnce(store, options(s))).toEqual({ mapped: [], questions: expect.any(Number), practice: expect.any(Array), resent: [], problem: null });
    expect(s.queue.resultsFor('me')).toEqual([]);
    expect((await store.getWorkState()).sent).toEqual({});
  });

  it('says what went wrong, and keeps it for Settings', async () => {
    await setUp();
    await upload('Week 1.pdf');
    const s = servers();
    s.signOutOfAi();
    await expect(queueMapping(store, course.id, { ...options(s), mode: 'incremental' })).rejects.toThrow(/Sign in for AI/);
    const round = await workOnce(store, options(s));
    expect(round?.problem).toMatch(/Sign in for AI/);
    expect((await store.getWorkState()).problem).toMatch(/Sign in for AI/);
  });

  it('forgets the prototype’s jobs kept on this device', async () => {
    await setUp();
    await store.setWorkState({ sent: { old: { sectionId: 's', deckId: 'd', pages: [1], sentAt: '2026-11-26T00:00:00Z' } as never }, problem: null, lastRound: null });
    expect((await store.getWorkState()).sent).toEqual({});
  });
});

describe('practice sets in the background, end to end (#204)', () => {
  /** Runs the helper's queue until nothing is waiting (reading round, then questions, each a tick). */
  async function settle(s: ReturnType<typeof servers>) {
    for (let i = 0; i < 4; i++) await batch(s);
  }
  /** A class uploaded, mapped in the background, and its first practice set sent. */
  async function mapped(s: ReturnType<typeof servers>) {
    await setUp();
    const file = await upload('Week 1.pdf');
    await queueMapping(store, course.id, { ...options(s), mode: 'incremental' });
    await batch(s);
    const round = (await workOnce(store, options(s)))!;
    const topic = (await store.getTopicMap(course.id))!.topics[0]!;
    return { file, topic, round };
  }

  it('sends a new topic’s set as page work, then files questions at every level under the topic', async () => {
    const s = servers();
    const { file, topic, round } = await mapped(s);
    expect(round.practice).toEqual([topic.id]);
    const job = s.calls.filter((c) => c.url === '/ai/work').at(-1)!.body as { kind?: string; neededBy: string | null; reading: string; pages: { page: number; image: null; fp: string }[]; questions: { requests: { pages: number[]; count: number }[] }; note: string };
    expect(job.kind).toBeUndefined(); // ordinary page work
    expect(job.neededBy).toBe(clock.toISOString()); // the frontier brings it in now: the next quiz probes it
    expect(job.reading).toBe('quick');
    expect(job.pages.map((p) => p.page)).toEqual([1]); // numbered 1… (the topic has one page)
    expect(job.pages[0]!.fp).toMatch(/^[0-9a-f]{64}$/);
    expect(job.questions.requests[0]!.count).toBe(12);
    expect(job.note).not.toContain(topic.id);

    await settle(s);
    const filed = (await workOnce(store, options(s)))!;
    const questions = await store.listQuestions(course.id);
    expect(filed.questions).toBe(questions.length);
    expect([1, 2, 3].map((l) => questions.filter((q) => q.level === l).length)).toEqual([4, 4, 4]);
    expect(questions.every((q) => q.topicId === topic.id && q.variantOf === null && q.sources[0]!.fileId === file.id && q.sources[0]!.page === 1)).toBe(true);
    expect((await store.listUsage(course.id)).map((u) => u.kind)).toContain('practice-set');
    // Filing it sent nothing more: the next sets follow the student
    expect(filed.practice).toEqual([]);
    expect((await store.getWorkState()).sent).toEqual({});
  });

  it('an exam’s topic past the lookahead goes first, needed now, and then no longer waits as a priority (#210)', async () => {
    await setUp();
    for (const week of [1, 2, 3, 4]) await upload(`Week ${week}.pdf`);
    const s = servers();
    await queueMapping(store, course.id, { ...options(s), mode: 'incremental' });
    await batch(s);
    const first = (await workOnce(store, options(s)))!;
    const topics = (await store.getTopicMap(course.id))!.topics;
    expect(first.practice).toEqual(topics.slice(0, LOOKAHEAD).map((t) => t.id));
    const last = topics.at(-1)!;
    expect(await requestPractice(store, course.id, { priority: [last.id] })).toBe(true);
    expect((await store.getWorkState()).priority).toEqual([last.id]);
    expect((await workOnce(store, options(s)))!.practice).toEqual([last.id]);
    const job = s.calls.filter((c) => c.url === '/ai/work').at(-1)!.body as { neededBy: string | null };
    expect(job.neededBy).toBe(clock.toISOString());
    expect((await store.getWorkState()).priority).toEqual([]);
  });

  it('with an account, afterUpload, afterQuiz and forExam only queue: nothing is asked of the AI now', async () => {
    await setUp();
    await upload('Week 1.pdf');
    const s = servers();
    const ai = new FakeAiBackend();
    expect(await afterUpload(store, ai, course.id, options(s))).toEqual({ queued: true });
    expect(s.calls.filter((c) => c.url === '/ai/work').map((c) => (c.body as { kind?: string }).kind)).toEqual(['map']);
    expect(await afterQuiz(store, ai, course.id, options(s))).toEqual({ queued: true });
    expect(await forExam(store, ai, course.id, ['t-later'], options(s))).toEqual({ queued: true });
    expect((await store.getWorkState()).priority).toEqual(['t-later']);
    expect(ai.calls).toEqual([]);
  });

  it('after a quiz, refills what ran low as variants of what was answered', async () => {
    const s = servers();
    const { topic } = await mapped(s);
    await settle(s);
    await workOnce(store, options(s));
    const level2 = (await store.listQuestions(course.id)).filter((q) => q.level === 2);
    await store.recordAttempt({ courseId: course.id, profile: 'quiz', examTopicIds: null, seed: 1, startedAt: clock.toISOString(), finishedAt: clock.toISOString(), answers: level2.slice(0, 3).map((q) => ({ form: 'choice', questionId: q.id, chosen: 0, ms: 1_000 })) });
    expect(await requestPractice(store, course.id)).toBe(true);
    expect((await workOnce(store, options(s)))!.practice).toEqual([topic.id]);
    await settle(s);
    await workOnce(store, options(s));
    const variants = (await store.listQuestions(course.id)).filter((q) => q.variantOf !== null);
    expect(variants.length).toBe(3);
    expect(variants.every((q) => q.level === 2 && level2.slice(0, 3).some((a) => a.id === q.variantOf))).toBe(true);
    // Its cost is a refill's, the first set's stays a practice set's (#208)
    const kinds = (await store.listUsage(course.id)).map((u) => u.kind);
    expect(kinds.filter((k) => k === 'refill').length).toBeGreaterThan(0);
    expect(kinds.filter((k) => k === 'practice-set').length).toBeGreaterThan(0);
  });

  it('waits while offline, and goes when it can reach the helper', async () => {
    const s = servers();
    await setUp();
    await upload('Week 1.pdf');
    await queueMapping(store, course.id, { ...options(s), mode: 'incremental' });
    await batch(s);
    const online = s.fetcher;
    const offline = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/ai/work' && init?.method === 'POST') throw new TypeError('Failed to fetch');
      return online(input, init);
    }) as typeof fetch;
    // The map is filed, then sending its practice set fails: the class stays pending
    const round = (await workOnce(store, { fetcher: offline, now: () => clock }))!;
    expect(round.problem).toMatch(/Offline/);
    expect((await store.getWorkState()).pending).toEqual([course.id]);
    expect(await store.getTopicMap(course.id)).not.toBeNull();
    const back = (await workOnce(store, options(s)))!;
    expect(back.practice).toHaveLength(1);
    expect((await store.getWorkState()).pending).toEqual([]);
  });

  it('files nothing for a topic that’s gone meanwhile (merged away), and confirms it', async () => {
    const s = servers();
    const { file, topic } = await mapped(s);
    await store.saveTopicMap(course.id, {
      mode: 'full',
      topics: [{ ...topic, id: 'merged', mergedFrom: [topic.id], sources: [{ fileId: file.id, page: 1 }] }],
      retired: [{ id: topic.id, name: topic.name, replacedBy: ['merged'] }],
      fileIds: [file.id],
    });
    await settle(s);
    expect((await workOnce(store, options(s)))!.questions).toBe(0);
    expect(await store.listQuestions(course.id)).toEqual([]);
    expect(s.queue.resultsFor('me')).toEqual([]);
  });

  it('sends a topic’s set once: asked again while it’s on its way, nothing more goes', async () => {
    const s = servers();
    await mapped(s);
    await requestPractice(store, course.id);
    expect((await workOnce(store, options(s)))!.practice).toEqual([]);
    expect(s.calls.filter((c) => c.url === '/ai/work' && c.method === 'POST')).toHaveLength(2); // the mapping, the set
  });

  it('never sends again by itself when a set comes back short: that waits for the student', async () => {
    const s = servers();
    s.claude.opts.sameWording = true; // the 11 multiple-choice questions come back as one, repeated: 10 left out
    await mapped(s);
    await settle(s);
    const round = (await workOnce(store, options(s)))!;
    expect(round.questions).toBe(2); // one multiple choice, and the short answer
    expect(round.practice).toEqual([]);
    expect((await store.getWorkState()).sent).toEqual({});
  });

  it('sends a topic’s hard page as a picture, and keeps what Sonnet read on it', async () => {
    const s = servers();
    await setUp();
    const pdf = makePdf([{ title: 'Growth', body: 'A graph of growth.', drawing: graphDrawing(100, 150, 300, 200) }, { title: 'Words', body: 'Only words.' }]);
    const file = await store.addFile({
      courseId: course.id,
      title: '',
      fileName: 'Week 1.pdf',
      data: pdf,
      pages: [
        { page: 1, text: 'Growth A graph of growth.', sort: 'pictures', fingerprint: { text: 't1', look: 'l1' } },
        { page: 2, text: 'Words Only words.', sort: 'text', fingerprint: { text: 't2', look: 'l2' } },
      ],
    });
    await store.savePageReading({ fileId: file.id, page: 1, fingerprint: { text: 't1', look: 'l1' }, pictureText: 'Haiku saw this', figures: [], kinds: ['graph'], decorativeOnly: false, model: 'claude-haiku-5-5' });
    await store.saveTopicMap(course.id, { mode: 'full', topics: [{ id: 't1', name: 'Growth', summary: 'Growth.', position: 0, positionHint: '', difficulty: 0.5, sources: [{ fileId: file.id, page: 1 }, { fileId: file.id, page: 2 }], mergedFrom: [], splitFrom: null }], retired: [], fileIds: [file.id] });
    await requestPractice(store, course.id);
    await workOnce(store, options(s));
    const job = s.calls.filter((c) => c.url === '/ai/work').at(-1)!.body as { reading: string; pages: { page: number; text: string; image: string | null }[] };
    expect(job.reading).toBe('full');
    expect(job.pages[0]!.image).toMatch(/^iVBORw0KGgo/); // a PNG, base64url
    expect(job.pages[0]!.text).toBe('Growth A graph of growth.'); // its own text only: Haiku's old reading isn't sent
    expect(job.pages[1]!.image).toBeNull();
    await settle(s);
    expect((await workOnce(store, options(s)))!.questions).toBeGreaterThan(0);
    // Haiku read it, found a graph, and Sonnet read it again: Sonnet's reading is kept
    expect((await store.listPageReadings(file.id))[0]).toMatchObject({ page: 1, model: 'claude-sonnet-5-5', pictureText: 'Read from the graph' });
    expect((await store.listUsage(course.id)).filter((u) => u.kind === 'read').map((u) => u.model).sort()).toEqual(['claude-haiku-5-5', 'claude-sonnet-5-5']);
  });

  it('keeps a quiz that ends in the middle of a round (#240)', async () => {
    await setUp();
    const s = servers();
    let quiz: Promise<unknown> | null = null;
    const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/ai/results') {
        quiz = requestPractice(store, course.id, { priority: ['t1'] });
        await new Promise((resolve) => setTimeout(resolve, 20)); // long enough to be saved, were nothing in its way
      }
      return s.fetcher(input, init);
    }) as typeof fetch;
    await workOnce(store, { ...options(s), fetcher });
    await quiz;
    expect(await store.getWorkState()).toMatchObject({ pending: [course.id], priority: ['t1'] });
  });

  it('asks for practice only on a device with an account', async () => {
    await setUp();
    await store.setSyncState(null);
    expect(await requestPractice(store, course.id)).toBeNull();
  });
});
