// The store's part in AI work done in the background (#168, 5c; docs/SECURITY.md "AI work in the background").
// The data key never leaves the store, so the work client asks the store to make or open the results key, and
// to seal and open a job's note (what the job is about: the helper carries it back without reading it).
// The work state (which jobs this device sent) is this device's own, in `meta`: never synced, never in backups.
import { decryptRecord, encryptRecord } from '../lib/crypto';
import { newResultsKey, openResultsKey } from '../lib/results-key';
import type { EncryptedRecord, NewResultsKey, ResultsKey } from '../types/crypto';
import type { Level, MapMode, PageRef } from '../types/box';
import type { HonedDb } from './schema';
import { StoreError } from './store';

/**
 * A job's note, as the device seals it: what the result is about (#203: the black box's jobs). Mapping: the class, the
 * mode, and the map version it was made from (a result made from an older map than the class has now is stale).
 */
export type WorkNote =
  | { kind: 'map'; courseId: string; mode: MapMode; mapVersion: number | null; fileIds: string[] }
  /**
   * A practice set (#204): the topic, its pages in the order they were numbered 1…, and a refill's variants by level.
   * `refill` (#208) labels its usage record; a note sealed before it was added has none (counted as a first set).
   */
  | { kind: 'practice'; courseId: string; topicId: string; refs: PageRef[]; variantOf: Record<Level, string[]>; refill?: boolean };

/** A job this device sent, until its result is filed. */
export interface SentWork {
  kind: 'map' | 'practice';
  courseId: string;
  topicId?: string; // practice: the topic it's for
  sentAt: string;
  /** The helper gave up on it: not sent again until WORK.retryAfterMs has passed. */
  failedAt?: string;
}

/** This device's background work (meta `work`). */
export interface WorkState {
  sent: Record<string, SentWork>; // by job id
  /** Classes whose practice sets are to be looked at next round (#204): after a quiz, or a new map. */
  pending?: string[];
  /** Topics to write first, as soon as they can go (an exam's chosen topics with no questions yet, #210). */
  priority?: string[];
  /** The last problem, for Settings (null when the last round went well). */
  problem: string | null;
  lastRound: string | null;
}

export const workNoteAad = (jobId: string) => `honed:v1:work-note:${jobId}`;

export interface WorkStore {
  /** Makes a new results key for the account (unlocked only). */
  makeResultsKey(): Promise<{ upload: NewResultsKey; key: ResultsKey }>;
  /** Opens the account's results key from the server's copy; refuses one that isn't the account's. */
  openResultsKey(publicKey: Uint8Array, sealed: EncryptedRecord): Promise<ResultsKey>;
  sealWorkNote(jobId: string, note: WorkNote): Promise<EncryptedRecord>;
  openWorkNote(jobId: string, sealed: EncryptedRecord): Promise<WorkNote>;
  getWorkState(): Promise<WorkState>;
  setWorkState(state: WorkState | null): Promise<void>;
}

export const EMPTY_WORK: WorkState = { sent: {}, problem: null, lastRound: null };

export function workMethods({ db, key }: { db: HonedDb; key: () => CryptoKey | null }): WorkStore {
  const requireKey = () => {
    const k = key();
    if (!k) throw new StoreError('locked', 'Unlock first.');
    return k;
  };
  return {
    makeResultsKey: async () => newResultsKey(requireKey()),
    openResultsKey: async (publicKey, sealed) => openResultsKey(requireKey(), publicKey, sealed),
    sealWorkNote: async (jobId, note) => encryptRecord(requireKey(), workNoteAad(jobId), note),
    openWorkNote: async (jobId, sealed) => decryptRecord<WorkNote>(requireKey(), workNoteAad(jobId), sealed),
    async getWorkState() {
      const value = (await db.get('meta', 'work'))?.value as WorkState | undefined;
      if (!value) return { ...EMPTY_WORK, sent: {} };
      // The prototype's jobs (sections, before #202) have no kind: forget them
      const kinds = new Set(['map', 'practice']);
      const sent = Object.fromEntries(Object.entries(value.sent ?? {}).filter(([, w]) => kinds.has((w as Partial<SentWork>)?.kind as string)));
      return { problem: value.problem ?? null, lastRound: value.lastRound ?? null, sent, pending: value.pending ?? [], priority: value.priority ?? [] };
    },
    async setWorkState(state) {
      if (state === null) await db.delete('meta', 'work');
      else await db.put('meta', { key: 'work', value: state });
    },
  };
}
