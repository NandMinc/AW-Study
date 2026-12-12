// Encryption at rest (#16, docs/SECURITY.md): what's on disk, locking, the keyring rules, sealing
// what was written before setup, and the schema steps that dropped milestone 2's flashcards (#26) and the
// prototype's records (step 11, the black box rebuild's fresh start, #202).
// Uses the real crypto (with few PBKDF2 iterations).
import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { afterEach, describe, expect, it } from 'vitest';
import { newRecoveryKey, wrapWithPasskey, wrapWithPassphrase, wrapWithRecoveryKey } from '../lib/crypto';
import { CryptoError, type Keyring } from '../types/crypto';
import { DB_VERSION, openHonedDb, RECORD_STORES } from './schema';
import { openStudyStore, type StudyStore } from './store';
import { containsText, fakePdf, newDataKey, testKeyring, testPages } from './test-helpers';

const MARKER = 'SECRET-MARKER-42';
const T0 = new Date('2026-11-18T18:00:00Z');
let counter = 0;
const opened: StudyStore[] = [];
const freshName = () => `enc-${++counter}`;

async function open(name: string, deps = {}) {
  const store = await openStudyStore({ name, deps });
  opened.push(store);
  return store;
}

afterEach(() => {
  for (const store of opened.splice(0)) store.close();
});

/** Some of everything, containing MARKER wherever a person (or the AI) can write, and inside the PDF. */
async function writeEverything(store: StudyStore) {
  const course = await store.createCourse({ name: `Class ${MARKER}` });
  const file = await store.addFile({
    courseId: course.id,
    title: `Deck ${MARKER}`,
    fileName: `${MARKER}.pdf`,
    data: fakePdf(MARKER),
    pages: testPages(2, (n) => `page ${n} ${MARKER}`),
  });
  await store.savePageReading({
    fileId: file.id,
    page: 1,
    fingerprint: { text: 't1', look: 'l1' },
    pictureText: `picture words ${MARKER}`,
    figures: [{ label: 'Figure 1', description: `a diagram ${MARKER}` }],
    kinds: ['diagram'],
    decorativeOnly: false,
    model: 'claude-haiku-5-5',
  });
  const map = await store.saveTopicMap(course.id, {
    mode: 'full',
    topics: [{ id: 't1', name: `Topic ${MARKER}`, summary: `About ${MARKER}`, position: 0, positionHint: 'Week 1', difficulty: 0.5, sources: [{ fileId: file.id, page: 1 }], mergedFrom: [], splitFrom: null }],
    retired: [],
    fileIds: [file.id],
  });
  const [choice, short] = await store.addQuestions(course.id, [
    { form: 'choice', topicId: 't1', level: 1, question: `Which ${MARKER}?`, options: [`A ${MARKER}`, 'B', 'C', 'D'], answer: 0, explanation: `Because ${MARKER}`, sources: [{ fileId: file.id, page: 1 }], variantOf: null },
    { form: 'short', topicId: 't1', level: 3, question: `Why ${MARKER}?`, points: [`point ${MARKER}`], explanation: '', sources: [{ fileId: file.id, page: 2 }], variantOf: null },
  ]);
  await store.recordAttempt({
    courseId: course.id,
    profile: 'quiz',
    examTopicIds: null,
    seed: 1,
    startedAt: T0.toISOString(),
    finishedAt: T0.toISOString(),
    answers: [
      { form: 'choice', questionId: choice!.id, chosen: 0, ms: 1000 },
      { form: 'short', questionId: short!.id, typed: `typed ${MARKER}`, mark: 1, feedback: `feedback ${MARKER}`, ms: 1000 },
    ],
  });
  await store.recordUsage({ courseId: course.id, kind: 'map-topics', model: `model ${MARKER}`, mode: 'full', tokensIn: 10, tokensOut: 5, ms: 100, at: T0.toISOString() });
  return { course, file, map, choice: choice! };
}

/** Every row of every store, as stored. */
async function rawRows(name: string) {
  const db = await openHonedDb(name);
  const rows: Record<string, unknown[]> = {};
  for (const store of [...RECORD_STORES, 'meta'] as const) rows[store] = await db.getAll(store);
  db.close();
  return rows;
}

async function setUpNew(name: string) {
  const store = await open(name);
  const key = await newDataKey();
  await store.setUp(await testKeyring(key), key);
  return { store, key };
}

describe('on disk', () => {
  it('nothing a person wrote appears anywhere in the database, in any store', async () => {
    const name = freshName();
    const { store } = await setUpNew(name);
    await writeEverything(store);
    const rows = await rawRows(name);
    for (const s of RECORD_STORES) expect(rows[s]!.length, `nothing written to ${s}`).toBeGreaterThan(0);
    for (const [storeName, list] of Object.entries(rows)) {
      expect(containsText(list, MARKER), `plaintext found in ${storeName}`).toBe(false);
    }
  });

  it('keeps the change log’s readable fields exactly as SECURITY.md lists them', async () => {
    const name = freshName();
    const { store } = await setUpNew(name);
    await writeEverything(store);
    const rows = await rawRows(name);
    expect(Object.keys(rows.changes![0] as object).sort()).toEqual(['at', 'enc', 'entity', 'entityId', 'id', 'op', 'seq']);
    // The black box's stores' readable fields are checked in box.test.ts
  });

  it('before setup, records are plain, and setUp seals all of them', async () => {
    const name = freshName();
    const store = await open(name);
    await writeEverything(store);
    expect(containsText((await rawRows(name)).courses, MARKER)).toBe(true); // plain before setup
    const key = await newDataKey();
    await store.setUp(await testKeyring(key), key);
    const rows = await rawRows(name);
    for (const s of RECORD_STORES) {
      expect(rows[s]!.every((r) => 'enc' in (r as object)), `unsealed rows left in ${s}`).toBe(true);
      expect(containsText(rows[s], MARKER), `plaintext left in ${s}`).toBe(false);
    }
  });

  it('a record moved into another record’s place won’t decrypt', async () => {
    const name = freshName();
    const { store } = await setUpNew(name);
    const a = await store.createCourse({ name: 'a' });
    const b = await store.createCourse({ name: 'b' });
    const db = await openHonedDb(name);
    const rowA = (await db.get('courses', a.id)) as { enc: unknown };
    const rowB = (await db.get('courses', b.id)) as object;
    await db.put('courses', { ...rowB, enc: rowA.enc } as never); // b's place, a's ciphertext
    db.close();
    await expect(store.getCourse(b.id)).rejects.toBeInstanceOf(CryptoError);
    expect((await store.getCourse(a.id))!.name).toBe('a');
  });
});

describe('locking', () => {
  it('is new, then unlocked after setUp, locked when opened again, and unlocked by the right key', async () => {
    const name = freshName();
    const first = await open(name);
    expect(first.status()).toBe('new');
    expect(await first.getKeyring()).toBeNull();
    const key = await newDataKey();
    await first.setUp(await testKeyring(key), key);
    expect(first.status()).toBe('unlocked');
    const { course } = await writeEverything(first);
    first.close();

    const again = await open(name);
    expect(again.status()).toBe('locked');
    expect((await again.getKeyring())!.entries.map((e) => e.method).sort()).toEqual(['passphrase', 'recovery']);
    await again.unlock(key);
    expect(again.status()).toBe('unlocked');
    expect((await again.getCourse(course.id))!.name).toBe(`Class ${MARKER}`);
  });

  it('refuses everything while locked, with code "locked"', async () => {
    const name = freshName();
    const { store } = await setUpNew(name);
    const { course, file, choice } = await writeEverything(store);
    store.lock();
    expect(store.status()).toBe('locked');
    const page = { fileId: file.id, page: 1 };
    const calls: [string, () => Promise<unknown>][] = [
      ['listCourses', () => store.listCourses()],
      ['getCourse', () => store.getCourse(course.id)],
      ['createCourse', () => store.createCourse({ name: 'x' })],
      ['renameCourse', () => store.renameCourse(course.id, 'x')],
      ['deleteCourse', () => store.deleteCourse(course.id)],
      ['listFiles', () => store.listFiles(course.id)],
      ['addFile', () => store.addFile({ courseId: course.id, title: 'x', fileName: 'x.pdf', data: fakePdf(), pages: testPages(1) })],
      ['renameFile', () => store.renameFile(file.id, 'x')],
      ['deleteFile', () => store.deleteFile(file.id)],
      ['getFileData', () => store.getFileData(file.id)],
      ['getFilePages', () => store.getFilePages(file.id)],
      ['listPageReadings', () => store.listPageReadings(file.id)],
      ['savePageReading', () => store.savePageReading({ fileId: file.id, page: 1, fingerprint: { text: 't', look: 'l' }, pictureText: '', figures: [], kinds: [], decorativeOnly: true, model: 'm' })],
      ['getTopicMap', () => store.getTopicMap(course.id)],
      ['saveTopicMap', () => store.saveTopicMap(course.id, { mode: 'full', topics: [], retired: [], fileIds: [] })],
      ['listQuestions', () => store.listQuestions(course.id)],
      ['addQuestions', () => store.addQuestions(course.id, [{ form: 'choice', topicId: 't1', level: 1, question: 'q', options: ['a', 'b', 'c', 'd'], answer: 0, explanation: '', sources: [page], variantOf: null }])],
      ['retireQuestion', () => store.retireQuestion(choice.id)],
      ['flagQuestion', () => store.flagQuestion(choice.id, 'other')],
      ['recordAttempt', () => store.recordAttempt({ courseId: course.id, profile: 'quiz', examTopicIds: null, seed: 1, startedAt: T0.toISOString(), finishedAt: T0.toISOString(), answers: [{ form: 'choice', questionId: choice.id, chosen: 0, ms: 1 }] })],
      ['listAttempts', () => store.listAttempts(course.id)],
      ['recordUsage', () => store.recordUsage({ courseId: null, kind: 'read', model: 'm', mode: null, tokensIn: 1, tokensOut: 1, ms: 1, at: T0.toISOString() })],
      ['listUsage', () => store.listUsage()],
      ['changesSince', () => store.changesSince(0)],
      ['exportSealed', () => store.exportSealed()],
      ['addKeyringEntry', async () => store.addKeyringEntry((await store.getKeyring())!.entries[0]!)],
    ];
    for (const [label, call] of calls) {
      await expect(call(), label).rejects.toMatchObject({ code: 'locked' });
    }
    expect(await store.getKeyring()).not.toBeNull(); // still readable while locked
  });

  it('refuses a key that isn’t this store’s, and stays locked', async () => {
    const name = freshName();
    const { store } = await setUpNew(name);
    store.lock();
    await expect(store.unlock(await newDataKey())).rejects.toMatchObject({ code: 'wrong-key' });
    expect(store.status()).toBe('locked');
  });

  it('can’t be set up twice, or unlocked before setup', async () => {
    const name = freshName();
    const store = await open(name);
    await expect(store.unlock(await newDataKey())).rejects.toMatchObject({ code: 'invalid' });
    const key = await newDataKey();
    await store.setUp(await testKeyring(key), key);
    await expect(store.setUp(await testKeyring(key), key)).rejects.toMatchObject({ code: 'invalid' });
  });
});

describe('the keyring', () => {
  const passkeyEntry = async (key: CryptoKey) =>
    wrapWithPasskey(key, { credentialId: new Uint8Array([1, 2]), prfSalt: new Uint8Array(32), prfOutput: new Uint8Array(32).fill(5), label: 'iPhone' });

  it('setUp needs a way to unlock and a recovery key', async () => {
    const key = await newDataKey();
    const noRecovery: Keyring = { v: 1, entries: [await wrapWithPassphrase(key, 'p', { iterations: 1000 })] };
    const noUnlock: Keyring = { v: 1, entries: [await wrapWithRecoveryKey(key, await newRecoveryKey())] };
    const store = await open(freshName());
    await expect(store.setUp(noRecovery, key)).rejects.toMatchObject({ code: 'invalid' });
    await expect(store.setUp(noUnlock, key)).rejects.toMatchObject({ code: 'invalid' });
    expect(store.status()).toBe('new');
  });

  it('adds and removes entries, but never the last way in or the last recovery key', async () => {
    const { store, key } = await setUpNew(freshName());
    const ring = (await store.getKeyring())!;
    const passphrase = ring.entries.find((e) => e.method === 'passphrase')!;
    const recovery = ring.entries.find((e) => e.method === 'recovery')!;

    await expect(store.removeKeyringEntry(passphrase.id)).rejects.toMatchObject({ code: 'invalid' }); // last way in
    await expect(store.removeKeyringEntry(recovery.id)).rejects.toMatchObject({ code: 'invalid' }); // last recovery
    const passkey = await passkeyEntry(key);
    await store.addKeyringEntry(passkey);
    await store.removeKeyringEntry(passphrase.id); // fine now: the passkey still unlocks
    expect((await store.getKeyring())!.entries.map((e) => e.method).sort()).toEqual(['passkey', 'recovery']);
    await expect(store.removeKeyringEntry(passkey.id)).rejects.toMatchObject({ code: 'invalid' });
    await expect(store.removeKeyringEntry('no-such-id')).rejects.toMatchObject({ code: 'not-found' });
  });

  it('replaces every entry of a method in one go (change passphrase, new recovery key)', async () => {
    const { store, key } = await setUpNew(freshName());
    const newPassphrase = await wrapWithPassphrase(key, 'new one', { iterations: 1000 });
    await store.replaceKeyringEntries('passphrase', newPassphrase);
    const entries = (await store.getKeyring())!.entries;
    expect(entries.filter((e) => e.method === 'passphrase').map((e) => e.id)).toEqual([newPassphrase.id]);
    await expect(store.replaceKeyringEntries('recovery', newPassphrase)).rejects.toMatchObject({ code: 'invalid' });
  });

  it('changing the keyring never rewrites a record', async () => {
    const name = freshName();
    const { store, key } = await setUpNew(name);
    await writeEverything(store);
    const before = await rawRows(name);
    await store.addKeyringEntry(await passkeyEntry(key));
    await store.replaceKeyringEntries('recovery', await wrapWithRecoveryKey(key, await newRecoveryKey()));
    const after = await rawRows(name);
    for (const s of RECORD_STORES) expect(after[s], s).toEqual(before[s]);
  });
});

describe('setUp and interrupted setUps', () => {
  it('seals what was written before setup, reporting progress, and everything reads back the same', async () => {
    const name = freshName();
    const store = await open(name);
    const { course } = await writeEverything(store);
    const questionsBefore = await store.listQuestions(course.id);
    const changesBefore = await store.changesSince(0);

    const progress: [number, number][] = [];
    const key = await newDataKey();
    await store.setUp(await testKeyring(key), key, (done, total) => progress.push([done, total]));
    const total = progress[0]![1];
    expect(total).toBeGreaterThan(0);
    expect(progress.at(-1)).toEqual([total, total]);
    expect(progress.map((p) => p[0])).toEqual([...progress.map((p) => p[0])].sort((a, b) => a - b)); // only goes up

    expect(await store.listQuestions(course.id)).toEqual(questionsBefore);
    expect(await store.changesSince(0)).toEqual(changesBefore);
    expect(containsText(await rawRows(name), MARKER)).toBe(false);
  });

  it('a setUp interrupted half-way is finished by the next unlock, losing nothing', async () => {
    const name = freshName();
    const store = await open(name, { migrationBatch: 1 });
    const { course, file } = await writeEverything(store);
    const mapBefore = await store.getTopicMap(course.id);
    const pdfBefore = await store.getFileData(file.id);
    const key = await newDataKey();
    let calls = 0;
    const closedHalfWay = store.setUp(await testKeyring(key), key, () => {
      if (++calls === 3) throw new Error('the page was closed');
    });
    await expect(closedHalfWay).rejects.toThrow('the page was closed');
    const rows = await rawRows(name);
    const all = RECORD_STORES.flatMap((s) => rows[s]!);
    expect(all.some((r) => 'enc' in (r as object))).toBe(true); // some sealed...
    expect(all.some((r) => !('enc' in (r as object)))).toBe(true); // ...some not yet
    store.close();

    const again = await open(name);
    expect(again.status()).toBe('locked'); // set up, so it needs the key
    await again.unlock(key);
    expect(await again.getTopicMap(course.id)).toEqual(mapBefore);
    expect(await again.getFileData(file.id)).toEqual(pdfBefore);
    const after = await rawRows(name);
    for (const s of RECORD_STORES) expect(after[s]!.every((r) => 'enc' in (r as object)), s).toBe(true);
    expect(after.meta!.some((r) => (r as { key: string }).key === 'migration')).toBe(false);
  });
});

describe('milestone 2’s flashcards are dropped (schema step 4)', () => {
  /** Exactly what milestone 2's schema step 1 made. */
  const stepOne = (db: import('idb').IDBPDatabase) => {
    db.createObjectStore('meta', { keyPath: 'key' });
    db.createObjectStore('decks', { keyPath: 'id' });
    db.createObjectStore('notes', { keyPath: 'id' }).createIndex('byDeck', 'deckId');
    const cards = db.createObjectStore('cards', { keyPath: 'id' });
    cards.createIndex('byDeck', 'deckId');
    cards.createIndex('byNote', 'noteId');
    const reviews = db.createObjectStore('reviews', { keyPath: 'id' });
    reviews.createIndex('byCard', 'cardId');
    reviews.createIndex('byTime', 'reviewedAt');
    db.createObjectStore('changes', { keyPath: 'seq', autoIncrement: true });
  };
  const change = (entity: string, entityId: string) => ({ id: `ch-${entityId}`, deviceId: 'd', at: T0.toISOString(), entity, entityId, op: 'put', data: null });

  it('a version 1 database opens, without its card stores or their changes, and works', async () => {
    const name = freshName();
    const v1 = await openDB(name, 1, { upgrade: (db) => stepOne(db as never) });
    await v1.put('decks', { id: 'old-deck', name: 'Old', createdAt: T0.toISOString(), updatedAt: T0.toISOString() });
    await v1.put('changes', change('deck', 'old-deck'));
    await v1.put('meta', { key: 'deviceId', value: 'kept-device' });
    v1.close();

    const store = await open(name);
    expect(store.deviceId()).toBe('kept-device');
    expect(store.status()).toBe('new');
    expect(await store.changesSince(0)).toEqual([]);
    await writeEverything(store);
    const db = await openHonedDb(name);
    expect(db.version).toBe(DB_VERSION);
    expect([...db.objectStoreNames].sort()).toEqual([...RECORD_STORES, 'meta'].sort());
    db.close();
  });

});

describe('the black box rebuild’s fresh start (schema step 11, #202)', () => {
  it('a database from the prototype (version 10) opens empty: its stores, changes and keyring gone, its device id kept', async () => {
    const name = freshName();
    const v10 = await openDB(name, 10, {
      upgrade(db) {
        db.createObjectStore('meta', { keyPath: 'key' });
        db.createObjectStore('changes', { keyPath: 'seq', autoIncrement: true });
        for (const s of ['courses', 'exams', 'slideDecks', 'deckFiles', 'deckPages', 'lectures', 'sections', 'questions', 'quizAttempts', 'studySessions', 'settings', 'annotations', 'materials', 'materialFiles', 'materialPages', 'examStyles', 'pageReadings']) {
          db.createObjectStore(s, { keyPath: 'id' });
        }
      },
    });
    await v10.put('meta', { key: 'deviceId', value: 'kept-device' });
    await v10.put('meta', { key: 'keyring', value: { v: 1, entries: [] } });
    await v10.put('meta', { key: 'keycheck', value: { iv: 'x', ct: 'y' } });
    await v10.put('meta', { key: 'sync', value: { email: 'old@example.com' } });
    await v10.put('courses', { id: 'c1', enc: 'sealed' });
    await v10.put('sections', { id: 's1', courseId: 'c1', enc: 'sealed' });
    await v10.put('changes', { id: 'ch1', deviceId: 'd', at: T0.toISOString(), entity: 'course', entityId: 'c1', op: 'put', enc: 'sealed' });
    v10.close();

    const store = await open(name);
    expect(store.deviceId()).toBe('kept-device');
    expect(store.status()).toBe('new'); // set up again: the keyring went with the old data
    expect(await store.getSyncState()).toBeNull();
    expect(await store.listCourses()).toEqual([]);
    expect(await store.changesSince(0)).toEqual([]);
    const db = await openHonedDb(name);
    expect(db.version).toBe(DB_VERSION);
    expect([...db.objectStoreNames].sort()).toEqual([...RECORD_STORES, 'meta'].sort());
    expect((await db.getAll('meta')).map((r) => r.key)).toEqual(['deviceId']);
    db.close();
    await writeEverything(store); // and it works
  });
});

describe('speed', () => {
  it('lists 2,000 encrypted questions (time printed for the PR)', async () => {
    const { store } = await setUpNew(freshName());
    const course = await store.createCourse({ name: 'Big' });
    const file = await store.addFile({ courseId: course.id, title: 'Big', fileName: 'big.pdf', data: fakePdf(), pages: testPages(200) });
    await store.saveTopicMap(course.id, { mode: 'full', topics: [{ id: 't1', name: 'All', summary: 'Everything', position: 0, positionHint: '', difficulty: 0.5, sources: [{ fileId: file.id, page: 1 }], mergedFrom: [], splitFrom: null }], retired: [], fileIds: [file.id] });
    for (let i = 0; i < 10; i++) {
      const batch = Array.from({ length: 200 }, (_, j) => ({ form: 'choice' as const, topicId: 't1', level: 2 as const, question: `Question ${i}-${j}?`, options: ['a', 'b', 'c', 'd'] as [string, string, string, string], answer: 0 as const, explanation: '', sources: [{ fileId: file.id, page: (j % 200) + 1 }], variantOf: null }));
      await store.addQuestions(course.id, batch);
    }
    const start = performance.now();
    const questions = await store.listQuestions(course.id);
    const ms = performance.now() - start;
    expect(questions).toHaveLength(2_000);
    console.log(`2,000 encrypted questions: listQuestions ${ms.toFixed(0)} ms (Node + fake-indexeddb)`);
  }, 120_000);
});
