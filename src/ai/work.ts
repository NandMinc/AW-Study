// AI work in the background, the device's side, for the black box (#203; docs/DESIGN.md "What drives the background
// work", docs/SECURITY.md "AI work in the background"). Rebuilt from the prototype's runner (#168, removed in #202) for
// the box's jobs, starting with mapping a class into topics:
//   queueMapping: the same request mapClass sends (./map-class.ts), as map work on the helper's queue, with a note
//                 sealed by this device's key (which class, mode and map version) that the helper carries back unread;
//   workOnce:     one round (WorkRunner, every few minutes while unlocked): make sure the account has a results key,
//                 file finished results (save the map, keep the usage, confirm so the helper deletes it), and check
//                 the jobs sent (one the helper forgot in a restart is sent again).
// Nothing happens on a device without an account (sync off): results come back through it. Without one, the app maps
// with mapClass while it's open.
import { StoreError, type StudyStore } from '../db/store';
import type { SentWork, WorkNote, WorkState } from '../db/work';
import { openResult } from '../lib/results-key';
import type { MapMode } from '../types/box';
import { CryptoError, type EncryptedRecord, type ResultsKey, type SealedResult } from '../types/crypto';
import { buildMapRequest, dropDeleted, getMapMode } from './map-class';
import { readUsage, usageRecords } from './usage';

export const WORK = {
  /** A job the helper gave up on isn't sent again for this long. */
  retryAfterMs: 86_400_000,
};

type Fetch = typeof fetch;

export interface WorkOptions {
  fetcher?: Fetch;
  now?: () => Date;
}

export interface WorkRound {
  mapped: string[]; // classes whose new map was saved this round
  resent: string[]; // classes mapped again: their job was forgotten, or its result was made from an older map
  problem: string | null;
}

const b64 = (bytes: Uint8Array) => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64 = (text: string) => {
  const t = text.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(t + '='.repeat((4 - (t.length % 4)) % 4)), (c) => c.charCodeAt(0));
};
const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
const json = { 'Content-Type': 'application/json' };

class WorkProblem extends Error {}

/** A sealed note as bytes: its version, the 12-byte IV, then the ciphertext. */
export function packNote(sealed: EncryptedRecord): string {
  const out = new Uint8Array(1 + 12 + sealed.ct.length);
  out[0] = sealed.v;
  out.set(sealed.iv, 1);
  out.set(sealed.ct, 13);
  return b64(out);
}

export function unpackNote(text: string): EncryptedRecord {
  const bytes = fromB64(text);
  if (bytes[0] !== 1 || bytes.length < 13 + 16) throw new Error('Not a sealed note.');
  return { v: 1, iv: bytes.slice(1, 13), ct: bytes.slice(13) };
}

/** The account id results are bound to: the same on every device of the account (a hash of its public key). */
export async function accountIdOf(publicKey: Uint8Array): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', publicKey as Uint8Array<ArrayBuffer>)).slice(0, 32);
}

const keys = new WeakMap<StudyStore, ResultsKey>();

/** The account's results key, made and sent to the sync server the first time. */
export async function ensureResultsKey(store: StudyStore, fetcher: Fetch = fetch): Promise<ResultsKey> {
  const known = keys.get(store);
  if (known) return known;
  const fetchKey = async () => {
    const res = await fetcher('/api/results-key', { credentials: 'same-origin' });
    if (res.status === 404) return null;
    if (!res.ok) throw new WorkProblem('Couldn’t reach your account.');
    const body = (await res.json()) as { publicKey: string; sealed: { v: 1; iv: string; ct: string } };
    return { publicKey: fromB64(body.publicKey), sealed: { v: 1 as const, iv: fromB64(body.sealed.iv), ct: fromB64(body.sealed.ct) } };
  };
  const open = async (k: { publicKey: Uint8Array; sealed: EncryptedRecord }) => {
    try {
      return await store.openResultsKey(k.publicKey, k.sealed);
    } catch (err) {
      if (err instanceof CryptoError) throw new WorkProblem('Your account’s results key on the server isn’t yours: background AI work is off. Tell Nathan.');
      throw err;
    }
  };
  let found = await fetchKey();
  let key: ResultsKey;
  if (found) key = await open(found);
  else {
    const made = await store.makeResultsKey();
    const res = await fetcher('/api/results-key', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: json,
      body: JSON.stringify({ publicKey: b64(made.upload.publicKey), sealed: { v: 1, iv: b64(made.upload.sealed.iv), ct: b64(made.upload.sealed.ct) } }),
    });
    if (res.ok) key = made.key;
    else if (res.status === 422 && (found = await fetchKey())) key = await open(found); // another device made one first
    else throw new WorkProblem('Couldn’t save your results key.');
  }
  keys.set(store, key);
  return key;
}

/** For tests: forget the results keys opened so far. */
export function forgetResultsKeys(store: StudyStore) {
  keys.delete(store);
}

/** Whether this class already has a mapping on its way (sent, and not given up on). */
const mappingOut = (state: WorkState, courseId: string) => Object.values(state.sent).some((w) => w.kind === 'map' && w.courseId === courseId && !w.failedAt);

/** Sends the class's mapping as map work. Gives the job id, or null when there's nothing new to map. */
async function sendMapping(store: StudyStore, key: ResultsKey, accountId: string, state: WorkState, courseId: string, mode: MapMode, now: Date, fetcher: Fetch, fileIds?: string[]): Promise<string | null> {
  const request = await buildMapRequest(store, courseId, mode, fileIds);
  if (!request) return null;
  const map = await store.getTopicMap(courseId);
  const id = crypto.randomUUID();
  const note: WorkNote = { kind: 'map', courseId, mode, mapVersion: map?.version ?? null, fileIds: request.files.map((f) => f.id) };
  const body = { kind: 'map', id, accountId, publicKey: b64(key.publicKey), neededBy: null, note: packNote(await store.sealWorkNote(id, note)), map: request };
  const res = await fetcher('/ai/work', { method: 'POST', credentials: 'same-origin', headers: json, body: JSON.stringify(body) });
  if (res.status === 401 || res.status === 403) throw new WorkProblem('Sign in for AI to get your files mapped into topics.');
  if (!res.ok) throw new WorkProblem('The AI helper couldn’t take the work right now.');
  state.sent[id] = { kind: 'map', courseId, sentAt: now.toISOString() } satisfies SentWork;
  return id;
}

/**
 * Asks for this class to be mapped in the background (after an upload). Null on a device without an account (map now
 * with mapClass instead); otherwise the job id, or null when there's nothing new or a mapping is already on its way
 * (it will be followed by another when it comes back from an older map). Problems are thrown as Error messages.
 */
export async function queueMapping(store: StudyStore, courseId: string, options: WorkOptions & { mode?: MapMode; fileIds?: string[] } = {}): Promise<string | null> {
  const fetcher = options.fetcher ?? fetch;
  const now = (options.now ?? (() => new Date()))();
  if (!(await store.getSyncState())) return null;
  await dropDeleted(store, courseId); // on the device, now: no AI needed to take pages away
  const state = await store.getWorkState();
  if (mappingOut(state, courseId)) return null;
  const key = await ensureResultsKey(store, fetcher);
  const id = await sendMapping(store, key, await accountIdOf(key.publicKey), state, courseId, options.mode ?? getMapMode(), now, fetcher, options.fileIds);
  await store.setWorkState(state);
  return id;
}

interface Result {
  id: string;
  accountId: string;
  sealed: { v: 1; epk: string; iv: string; ct: string };
}

/** Files finished results: saves each map and its usage, and confirms them. Classes made stale are given back. */
async function fileResults(store: StudyStore, key: ResultsKey, accountId: string, state: WorkState, now: Date, fetcher: Fetch): Promise<{ mapped: string[]; stale: { courseId: string; mode: MapMode }[] }> {
  const res = await fetcher('/ai/results', { credentials: 'same-origin' });
  if (res.status === 401 || res.status === 403) throw new WorkProblem('Sign in for AI to get your files mapped into topics.');
  if (res.status === 501) throw new WorkProblem('Background AI work isn’t switched on.');
  if (!res.ok) throw new WorkProblem('Couldn’t reach the AI helper.');
  const { results } = (await res.json()) as { results: Result[] };
  const mapped: string[] = [];
  const stale: { courseId: string; mode: MapMode }[] = [];
  const done: string[] = [];
  for (const r of results) {
    if (r.accountId !== accountId) continue; // another account's (a test account on the same AI sign-in): not ours
    const sealed: SealedResult = { v: 1, epk: fromB64(r.sealed.epk), iv: fromB64(r.sealed.iv), ct: fromB64(r.sealed.ct) };
    let out: { note: string | null; result: unknown; usage?: unknown };
    let note: WorkNote;
    try {
      out = JSON.parse(new TextDecoder().decode(await openResult(key, accountId, r.id, sealed)));
      if (!out.note) throw new Error('no note');
      note = await store.openWorkNote(r.id, unpackNote(out.note));
      if (note?.kind !== 'map') throw new Error('not a job of the box'); // the prototype's sections
    } catch {
      done.push(r.id); // can't be opened or filed: nothing to keep it for
      delete state.sent[r.id];
      continue;
    }
    const course = await store.getCourse(note.courseId);
    if (!course) {
      // Not on this device (yet): leave it for a device that has the class (sync may bring it here later)
      if (!state.sent[r.id]) continue;
      done.push(r.id); // this device sent it, so the class was deleted here: nothing to file it under
      delete state.sent[r.id];
      continue;
    }
    const usage = readUsage(out.usage);
    for (const u of usageRecords(usage, { courseId: note.courseId, mode: note.mode, at: now.toISOString() })) await store.recordUsage(u);
    const current = await store.getTopicMap(note.courseId);
    const map = (out.result as { map?: unknown } | null)?.map;
    if ((current?.version ?? null) !== note.mapVersion || !map) {
      // Made from an older map than the class has now (another device mapped it meanwhile): saving it would undo that
      stale.push({ courseId: note.courseId, mode: note.mode });
    } else {
      try {
        await store.saveTopicMap(note.courseId, map as Parameters<StudyStore['saveTopicMap']>[1]);
        mapped.push(note.courseId);
      } catch (err) {
        if (!(err instanceof StoreError)) throw err;
        // The map doesn't fit the class any more (a file deleted meanwhile, say): map it again from what's there now
        stale.push({ courseId: note.courseId, mode: note.mode });
      }
    }
    done.push(r.id);
    delete state.sent[r.id];
  }
  if (done.length) {
    await fetcher('/ai/results/confirm', { method: 'POST', credentials: 'same-origin', headers: json, body: JSON.stringify({ ids: done }) });
  }
  return { mapped, stale };
}

/** Checks the jobs sent: forgets those done and fetched, keeps failed ones a day, and gives back the forgotten ones. */
async function checkSent(state: WorkState, now: Date, fetcher: Fetch): Promise<{ courseId: string }[]> {
  const forgotten: { courseId: string }[] = [];
  for (const [id, sent] of Object.entries(state.sent)) {
    if (sent.failedAt) {
      if (now.getTime() - Date.parse(sent.failedAt) > WORK.retryAfterMs) delete state.sent[id];
      continue;
    }
    const res = await fetcher(`/ai/work/${encodeURIComponent(id)}`, { credentials: 'same-origin' });
    if (res.status === 404) {
      delete state.sent[id]; // the helper restarted: send it again
      forgotten.push({ courseId: sent.courseId });
    } else if (res.ok) {
      const job = (await res.json()) as { state: string; fetched?: boolean };
      if (job.state === 'failed') state.sent[id] = { ...sent, failedAt: now.toISOString() };
      else if (job.state === 'done' && job.fetched) delete state.sent[id]; // another device of the account filed it
    }
  }
  return forgotten;
}

/**
 * One round of background work. Null on a device without an account (sync off): nothing is sent. Problems are kept in
 * the work state (for Settings) and given back, never thrown.
 */
export async function workOnce(store: StudyStore, options: WorkOptions = {}): Promise<WorkRound | null> {
  const fetcher = options.fetcher ?? fetch;
  const now = (options.now ?? (() => new Date()))();
  if (!(await store.getSyncState())) return null;
  const state = await store.getWorkState();
  const round: WorkRound = { mapped: [], resent: [], problem: null };
  try {
    const key = await ensureResultsKey(store, fetcher);
    const accountId = await accountIdOf(key.publicKey);
    const filed = await fileResults(store, key, accountId, state, now, fetcher);
    round.mapped = filed.mapped;
    const forgotten = await checkSent(state, now, fetcher);
    // Map again: a stale result's class in its mode (full sends everything again; incremental, what's still unmapped);
    // a forgotten job's class in the mode set now
    const again = new Map<string, MapMode>([...forgotten.map((f) => [f.courseId, getMapMode()] as const), ...stale(filed)]);
    for (const [courseId, mode] of again) {
      if (mappingOut(state, courseId)) continue;
      if (await sendMapping(store, key, accountId, state, courseId, mode, now, fetcher)) round.resent.push(courseId);
    }
  } catch (err) {
    if (!(err instanceof WorkProblem)) throw err;
    round.problem = err.message;
  } finally {
    await store.setWorkState({ ...state, problem: round.problem, lastRound: now.toISOString() });
  }
  return round;
}

const stale = (filed: { stale: { courseId: string; mode: MapMode }[] }) => filed.stale.map((s) => [s.courseId, s.mode] as const);
