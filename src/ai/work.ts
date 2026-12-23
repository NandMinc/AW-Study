// AI work in the background, the device's side, for the black box (#203; docs/DESIGN.md "What drives the background
// work", docs/SECURITY.md "AI work in the background"). Rebuilt from the prototype's runner (#168, removed in #202) for
// the box's jobs, starting with mapping a class into topics:
//   queueMapping: the same request mapClass sends (./map-class.ts), as map work on the helper's queue, with a note
//                 sealed by this device's key (which class, mode and map version) that the helper carries back unread;
//   requestPractice: after a quiz (or a new map), the class's practice sets are to be looked at (#204);
//   workOnce:     one round (WorkRunner, every few minutes while unlocked): make sure the account has a results key,
//                 file finished results (save the map or the questions, keep the usage, confirm so the helper deletes
//                 it), check the jobs sent (one the helper forgot in a restart is sent again), and send the practice
//                 sets the pending classes need (./practice.ts). A practice set is ordinary page work (the helper's
//                 reading, questions, blind-check and rewrite rounds); its note says which topic and pages it was.
// Every job follows something the student did: an upload (mapping, then its new topics' sets) or a quiz (refills).
// Offline, pending classes simply wait for a round that can reach the helper.
// Nothing happens on a device without an account (sync off): results come back through it. Without one, the app maps
// with mapClass while it's open.
import { StoreError, type StudyStore } from '../db/store';
import type { SentWork, WorkNote, WorkState } from '../db/work';
import { keyedFingerprint, openResult } from '../lib/results-key';
import { deviceTimeZone } from '../lib/studyDay';
import type { MapMode } from '../types/box';
import { CryptoError, type EncryptedRecord, type ResultsKey, type SealedResult } from '../types/crypto';
import type { MadeQuestion } from './backend';
import { buildMapRequest, dropDeleted, getMapMode } from './map-class';
import { drawHardPages, practiceNeeds, practiceRequest, topicPages, toQuestionInputs, withPictures } from './practice';
import { readUsage, usageRecords } from './usage';

export const WORK = {
  /** A job the helper gave up on isn't sent again for this long. */
  retryAfterMs: 86_400_000,
};

type Fetch = typeof fetch;

export interface WorkOptions {
  fetcher?: Fetch;
  now?: () => Date;
  /** The student's time zone, for the frontier's daily cap (default: this device's). */
  timeZone?: string;
}

export interface WorkRound {
  mapped: string[]; // classes whose new map was saved this round
  questions: number; // practice questions added this round
  practice: string[]; // topics whose practice sets were sent this round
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

const turns = new WeakMap<StudyStore, Promise<unknown>>();

/**
 * Each of these reads the work state, talks to the helper and saves the state again, so they take turns (#240): a quiz
 * ending in the middle of a round was forgotten when the round saved its own older copy.
 */
function oneAtATime<T>(store: StudyStore, run: () => Promise<T>): Promise<T> {
  const mine = (turns.get(store) ?? Promise.resolve()).then(run);
  turns.set(store, mine.catch(() => {}));
  return mine;
}

/** Whether this topic already has a practice set on its way. */
const practiceOut = (state: WorkState, topicId: string) => Object.values(state.sent).some((w) => w.kind === 'practice' && w.topicId === topicId && !w.failedAt);
const addPending = (state: WorkState, courseId: string) => {
  state.pending = [...new Set([...(state.pending ?? []), courseId])];
};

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
export function queueMapping(store: StudyStore, courseId: string, options: WorkOptions & { mode?: MapMode; fileIds?: string[] } = {}): Promise<string | null> {
  return oneAtATime(store, () => queueMappingNow(store, courseId, options));
}

async function queueMappingNow(store: StudyStore, courseId: string, options: WorkOptions & { mode?: MapMode; fileIds?: string[] }): Promise<string | null> {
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

/**
 * After a quiz ends (or a class is mapped): the class's practice sets are looked at in the next round, which sends what
 * they need. `priority`: topics to write first, needed now (an exam's chosen topics with no questions yet, #210). Null
 * on a device without an account (write them now with writePracticeNow instead).
 */
export async function requestPractice(store: StudyStore, courseId: string, options: { priority?: string[] } = {}): Promise<boolean | null> {
  if (!(await store.getSyncState())) return null;
  return oneAtATime(store, async () => {
    const state = await store.getWorkState();
    addPending(state, courseId);
    if (options.priority?.length) state.priority = [...new Set([...(state.priority ?? []), ...options.priority])];
    await store.setWorkState(state);
    return true;
  });
}

/** Sends the practice sets a pending class needs, a job per topic without one on its way. Gives the topics sent. */
async function sendPractice(store: StudyStore, key: ResultsKey, accountId: string, state: WorkState, courseId: string, now: Date, timeZone: string, fetcher: Fetch): Promise<string[]> {
  if (!(await store.getCourse(courseId))) return [];
  const map = await store.getTopicMap(courseId);
  const questions = await store.listQuestions(courseId);
  const sent: string[] = [];
  const when = { now, timeZone, priority: state.priority ?? [] };
  for (const need of practiceNeeds(map, questions, await store.listAttempts(courseId), when)) {
    if (practiceOut(state, need.topicId)) continue;
    const topic = map!.topics.find((t) => t.id === need.topicId)!;
    const found = await topicPages(store, topic);
    if (!found.length) continue;
    // Its hard pages go as pictures, for the helper's reading round to read well (Sonnet for hard content, #204)
    const images = await drawHardPages(store, found);
    const pages = withPictures(found, images);
    const request = practiceRequest(pages, need, questions);
    const id = crypto.randomUUID();
    const note: WorkNote = { kind: 'practice', courseId, topicId: topic.id, refs: pages.map((p) => p.ref), variantOf: need.variantOf, refill: need.reason === 'refill' };
    const body = {
      id,
      accountId,
      publicKey: b64(key.publicKey),
      neededBy: need.neededBy,
      note: packNote(await store.sealWorkNote(id, note)),
      reading: images.size ? 'full' : 'quick',
      pages: await Promise.all(pages.map(async (p, i) => ({ page: i + 1, fp: await keyedFingerprint(key, p.fingerprint), text: request.pages[i]!.text, image: images.has(i) ? b64(images.get(i)!) : null }))),
      questions: { requests: [{ pages: request.pages.map((p) => p.page), count: request.count, mix: request.mix }], guide: null, avoid: request.avoid ?? [] },
    };
    const res = await fetcher('/ai/work', { method: 'POST', credentials: 'same-origin', headers: json, body: JSON.stringify(body) });
    if (res.status === 401 || res.status === 403) throw new WorkProblem('Sign in for AI to get your practice questions written.');
    if (!res.ok) throw new WorkProblem('The AI helper couldn’t take the work right now.');
    state.sent[id] = { kind: 'practice', courseId, topicId: topic.id, sentAt: now.toISOString() } satisfies SentWork;
    state.priority = (state.priority ?? []).filter((t) => t !== topic.id); // on its way: no longer waiting to go first
    sent.push(topic.id);
  }
  return sent;
}

interface Result {
  id: string;
  accountId: string;
  sealed: { v: 1; epk: string; iv: string; ct: string };
}

/** Files finished results: saves each map and its usage, and confirms them. Classes made stale are given back. */
async function fileResults(store: StudyStore, key: ResultsKey, accountId: string, state: WorkState, now: Date, fetcher: Fetch): Promise<{ mapped: string[]; stale: { courseId: string; mode: MapMode }[]; questions: number }> {
  const res = await fetcher('/ai/results', { credentials: 'same-origin' });
  if (res.status === 401 || res.status === 403) throw new WorkProblem('Sign in for AI to get your files mapped into topics.');
  if (res.status === 501) throw new WorkProblem('Background AI work isn’t switched on.');
  if (!res.ok) throw new WorkProblem('Couldn’t reach the AI helper.');
  const { results } = (await res.json()) as { results: Result[] };
  const mapped: string[] = [];
  const stale: { courseId: string; mode: MapMode }[] = [];
  let questions = 0;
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
      if (note?.kind !== 'map' && note?.kind !== 'practice') throw new Error('not a job of the box'); // the prototype's sections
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
    for (const u of usageRecords(usage, { courseId: note.courseId, mode: note.kind === 'map' ? note.mode : null, refill: note.kind === 'practice' && note.refill === true, at: now.toISOString() })) await store.recordUsage(u);
    if (note.kind === 'practice') {
      // Not looked at again because of this: the next sets follow the student (a quiz), never one set the next
      questions += await filePractice(store, note, out.result);
      done.push(r.id);
      delete state.sent[r.id];
      continue;
    }
    const current = await store.getTopicMap(note.courseId);
    const map = (out.result as { map?: unknown } | null)?.map;
    if ((current?.version ?? null) !== note.mapVersion || !map) {
      // Made from an older map than the class has now (another device mapped it meanwhile): saving it would undo that
      stale.push({ courseId: note.courseId, mode: note.mode });
    } else {
      try {
        await store.saveTopicMap(note.courseId, map as Parameters<StudyStore['saveTopicMap']>[1]);
        mapped.push(note.courseId);
        addPending(state, note.courseId); // its new topics' practice sets (this follows the upload)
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
  return { mapped, stale, questions };
}

/**
 * Files a practice set: first what its pages' pictures were read as (kept, so they're read once), then its questions
 * under its topic. A topic that's gone (merged, split, dropped) gets no questions.
 */
async function filePractice(store: StudyStore, note: Extract<WorkNote, { kind: 'practice' }>, result: unknown): Promise<number> {
  const readings = (result as { readings?: unknown } | null)?.readings;
  if (Array.isArray(readings)) {
    const pagesOf = new Map<string, Awaited<ReturnType<StudyStore['getFilePages']>>>();
    for (const item of readings as { page: number; model: string; reading: { pictureText: string; figures: { label: string; description: string }[]; kinds: string[]; decorativeOnly: boolean } }[]) {
      const ref = note.refs[item.page - 1];
      if (!ref) continue;
      try {
        if (!pagesOf.has(ref.fileId)) pagesOf.set(ref.fileId, await store.getFilePages(ref.fileId));
        const page = pagesOf.get(ref.fileId)!.find((p) => p.page === ref.page);
        if (!page) continue;
        const { pictureText, figures, kinds, decorativeOnly } = item.reading;
        await store.savePageReading({ fileId: ref.fileId, page: ref.page, fingerprint: page.fingerprint, pictureText, figures, kinds: kinds as never, decorativeOnly, model: item.model });
      } catch (err) {
        if (!(err instanceof StoreError)) throw err; // the file or page left the class meanwhile: nothing to keep
      }
    }
  }
  const made = (result as { questions?: unknown } | null)?.questions;
  if (!Array.isArray(made) || !made.length) return 0;
  const map = await store.getTopicMap(note.courseId);
  if (!map?.topics.some((t) => t.id === note.topicId)) return 0;
  const inputs = toQuestionInputs(made as MadeQuestion[], note.topicId, note.refs, note.variantOf, await store.listQuestions(note.courseId));
  if (!inputs.length) return 0;
  try {
    return (await store.addQuestions(note.courseId, inputs)).length;
  } catch (err) {
    if (err instanceof StoreError) return 0; // a page or the topic left the class meanwhile: the next round writes again
    throw err;
  }
}

/** Checks the jobs sent: forgets those done and fetched, keeps failed ones a day, and gives back the forgotten ones. */
async function checkSent(state: WorkState, now: Date, fetcher: Fetch): Promise<{ courseId: string }[]> {
  // Forgotten mappings are given back; a forgotten practice set's class is looked at again
  const forgotten: { courseId: string }[] = [];
  for (const [id, sent] of Object.entries(state.sent)) {
    if (sent.failedAt) {
      if (now.getTime() - Date.parse(sent.failedAt) > WORK.retryAfterMs) delete state.sent[id];
      continue;
    }
    const res = await fetcher(`/ai/work/${encodeURIComponent(id)}`, { credentials: 'same-origin' });
    if (res.status === 404) {
      delete state.sent[id]; // the helper restarted: send it again
      if (sent.kind === 'practice') addPending(state, sent.courseId);
      else forgotten.push({ courseId: sent.courseId });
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
export function workOnce(store: StudyStore, options: WorkOptions = {}): Promise<WorkRound | null> {
  return oneAtATime(store, () => workOnceNow(store, options));
}

async function workOnceNow(store: StudyStore, options: WorkOptions): Promise<WorkRound | null> {
  const fetcher = options.fetcher ?? fetch;
  const now = (options.now ?? (() => new Date()))();
  if (!(await store.getSyncState())) return null;
  const state = await store.getWorkState();
  const round: WorkRound = { mapped: [], questions: 0, practice: [], resent: [], problem: null };
  try {
    const key = await ensureResultsKey(store, fetcher);
    const accountId = await accountIdOf(key.publicKey);
    const filed = await fileResults(store, key, accountId, state, now, fetcher);
    round.mapped = filed.mapped;
    round.questions = filed.questions;
    const forgotten = await checkSent(state, now, fetcher);
    // Map again: a stale result's class in its mode (full sends everything again; incremental, what's still unmapped);
    // a forgotten job's class in the mode set now
    const again = new Map<string, MapMode>([...forgotten.map((f) => [f.courseId, getMapMode()] as const), ...stale(filed)]);
    for (const [courseId, mode] of again) {
      if (mappingOut(state, courseId)) continue;
      if (await sendMapping(store, key, accountId, state, courseId, mode, now, fetcher)) round.resent.push(courseId);
    }
    // Practice sets for the classes waiting (a class with a mapping on its way waits for its new map)
    for (const courseId of [...(state.pending ?? [])]) {
      if (mappingOut(state, courseId)) continue;
      round.practice.push(...(await sendPractice(store, key, accountId, state, courseId, now, options.timeZone ?? deviceTimeZone(), fetcher)));
      state.pending = (state.pending ?? []).filter((c) => c !== courseId);
    }
  } catch (err) {
    // A fetch that couldn't reach the server at all (offline): what's pending waits for a round that can (#204)
    if (err instanceof TypeError) round.problem = 'Offline: background AI work waits until you’re back online.';
    else if (!(err instanceof WorkProblem)) throw err;
    else round.problem = err.message;
  } finally {
    await store.setWorkState({ ...state, problem: round.problem, lastRound: now.toISOString() });
  }
  return round;
}

const stale = (filed: { stale: { courseId: string; mode: MapMode }[] }) => filed.stale.map((s) => [s.courseId, s.mode] as const);
