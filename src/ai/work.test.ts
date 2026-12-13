// Mapping in the background, end to end (#203): the app's real store, the helper's real queue, map round, prompt, reply
// check and sealing (helper/queue.mjs, rounds.mjs, mapping.mjs) behind a fake fetch, with only Claude faked: it reads
// the request's DATA block and answers as a careful mapper would. Nothing leaves the test.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error: the helper is plain JavaScript
import { createQueue, validateWork, WorkError } from '../../helper/queue.mjs';
// @ts-expect-error: the helper is plain JavaScript
import { mapRound } from '../../helper/rounds.mjs';
import { openStudyStore, type StudyStore } from '../db/store';
import type { SyncState } from '../db/sync';
import { fakePdf, newDataKey, testKeyring, testPages } from '../db/test-helpers';
import type { Course } from '../types/box';
import { forgetResultsKeys, queueMapping, unpackNote, workOnce } from './work';

const HOUR = 3_600_000;
let clock: Date;
let n = 0;
let store: StudyStore;
let course: Course;

/**
 * Claude, faked: keeps every existing topic and adds one new topic per file sent that no existing topic lists pages in,
 * on that file's first page. `usage` is what each run reports.
 */
function fakeClaude() {
  const prompts: string[] = [];
  const run = async ({ prompt, onUsage }: { prompt: string; onUsage?: (u: { input: number; output: number }) => void }) => {
    prompts.push(prompt);
    const nonce = /<<<DATA (\w+)>>>/.exec(prompt)![1];
    const data = JSON.parse(prompt.split(`<<<DATA ${nonce}>>>\n`)[1]!.split(`\n<<<END DATA ${nonce}>>>`)[0]!) as {
      files: { key: string; title: string; pages: { page: number }[] }[];
      existing: { key: string; pages: string }[];
    };
    const covered = new Set(data.existing.flatMap((t) => t.pages.split('; ').map((p) => p.split(' ')[0])));
    const fresh = data.files.filter((f) => !covered.has(f.key));
    onUsage?.({ input: 5_000, output: 300 });
    return JSON.stringify({
      topics: [
        ...data.existing.map((t) => ({ key: t.key })),
        ...fresh.map((f, i) => ({ key: `N${i + 1}`, name: `Topic of ${f.title}`, summary: `What ${f.title} covers.`, hint: '', difficulty: 0.5, sources: [{ file: f.key, pages: [f.pages[0]!.page] }] })),
      ],
    });
  };
  return { run, prompts };
}

/** The sync server's results key and the AI helper's queue (with its real map round), behind one fake fetch. */
function servers() {
  const calls: { method: string; url: string; body: Record<string, unknown> | null }[] = [];
  let resultsKey: unknown = null;
  let aiSignedIn = true;
  const claude = fakeClaude();
  const makeQueue = () =>
    createQueue({
      rounds: [{ name: 'read', run: async () => ({ done: true, output: null }) }],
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
const options = (s: ReturnType<typeof servers>) => ({ fetcher: s.fetcher, now: () => clock });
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
    expect(await workOnce(store, options(s))).toEqual({ mapped: [], resent: [], problem: null });
    await batch(s);
    expect(await workOnce(store, options(s))).toEqual({ mapped: [course.id], resent: [], problem: null });
    const map = (await store.getTopicMap(course.id))!;
    expect(map.topics.map((t) => t.name)).toEqual(['Topic of Week 1']);
    expect(map.topics[0]!.sources).toEqual([{ fileId: week1.id, page: 1 }]);
    expect(await store.listUsage(course.id)).toEqual([expect.objectContaining({ kind: 'map-topics', mode: 'incremental', model: 'claude-sonnet-5-5', tokensIn: 5_000, tokensOut: 300 })]);
    // Confirmed: the helper deleted it, and this device forgot the job
    expect(s.queue.resultsFor('me')).toEqual([]);
    expect((await store.getWorkState()).sent).toEqual({});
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
    expect(round).toEqual({ mapped: [], resent: [course.id], problem: null });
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
    expect(await workOnce(store, options(s))).toEqual({ mapped: [], resent: [course.id], problem: null });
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
    expect(round).toEqual({ mapped: [], resent: [course.id], problem: null });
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
    expect(await workOnce(other, options(s))).toEqual({ mapped: [], resent: [], problem: null });
    expect(s.queue.resultsFor('me')).toHaveLength(1);
    forgetResultsKeys(other);
    other.close();
    // This device sent it, but the class was deleted here meanwhile: confirmed and forgotten
    store = mine;
    await store.deleteCourse(course.id);
    expect(await workOnce(store, options(s))).toEqual({ mapped: [], resent: [], problem: null });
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
