// The on-device database: IndexedDB, the browser's built-in database (works in every engine,
// including real Safari and Playwright's WebKit; OPFS + SQLite didn't, see docs/PROGRESS.md).
//
// Migrations are numbered: DB_VERSION goes up by one for each change, and upgrade() runs every step
// between the user's old version and the new one, in order. Never edit a step that has shipped:
// users' devices already ran it. Add a new one.
//
// Step 11 (Dec 12, 2026, #202) is the black box rebuild's fresh start (docs/DESIGN.md "Fresh start"): it deletes
// every store of the prototype, clears the change log and the keyring (the device is set up again), and makes the
// stores in src/types/box.ts. Steps 1-10 still run first on an old device, exactly as they shipped.
//
// Records are stored in one of two forms (docs/SECURITY.md):
// - Plain (a Course, ClassFile, Topic map ... as in src/types/box.ts): before the user sets up
//   encryption, and for data that setUp hasn't encrypted yet.
// - Sealed: only the fields the indexes need stay readable (docs/SECURITY.md "After the black box
//   rebuild"); everything else is in `enc`, AES-GCM encrypted with the data key. A record is sealed
//   exactly when it has an `enc` field.
import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction } from 'idb';
import type { Attempt, ClassFile, Course, FilePage, PageReading, PracticeQuestion, TopicMap, UsageRecord } from '../types/box';
import type { EncryptedRecord } from '../types/crypto';

export const DB_NAME = 'honed';
export const DB_VERSION = 11;

/**
 * One row of the change log: every write, in order, with the device that made it. Sync ships these between devices
 * (encrypted). `data` is the whole record after a put, null after a delete; never file bytes or pages.
 */
export interface ChangeRecord {
  seq?: number; // local order, given by IndexedDB
  id: string;
  deviceId: string;
  at: string;
  entity: 'course' | 'file' | 'pageReading' | 'topicMap' | 'question' | 'attempt' | 'usage';
  entityId: string;
  op: 'put' | 'delete';
  data: Course | ClassFile | PageReading | TopicMap | PracticeQuestion | Attempt | UsageRecord | null;
}

export interface SealedChange {
  seq?: number;
  id: string;
  at: string;
  entity: ChangeRecord['entity'];
  entityId: string;
  op: ChangeRecord['op'];
  enc: EncryptedRecord;
}

/** A record as stored once sealed: its readable fields (docs/SECURITY.md) and `enc`. */
export interface Sealed {
  id: string;
  courseId?: string;
  fileId?: string;
  enc: EncryptedRecord;
}

/** A file's PDF. Plain before setup; sealed with encryptBytes (raw bytes, not JSON). */
export interface FileData {
  id: string; // the file's id
  data: Uint8Array;
}

/** A file's pages, as sorted on the device when it was added. */
export interface FilePages {
  id: string; // the file's id
  pages: FilePage[];
}

export interface HonedSchema extends DBSchema {
  // deviceId (string), keyring (Keyring), keycheck (EncryptedRecord), migration ('running'),
  // remembered (RememberedKey, #99), sync (SyncState, #105), syncFiles (string[], #108)
  meta: { key: string; value: { key: string; value: unknown } };
  changes: { key: number; value: ChangeRecord | SealedChange; indexes: { byId: string; byEntity: string } };
  courses: { key: string; value: Course | Sealed };
  files: { key: string; value: ClassFile | Sealed; indexes: { byCourse: string } };
  fileData: { key: string; value: FileData | Sealed };
  filePages: { key: string; value: FilePages | Sealed };
  pageReadings: { key: string; value: PageReading | Sealed; indexes: { byCourse: string; byFile: string } };
  topicMaps: { key: string; value: TopicMap | Sealed; indexes: { byCourse: string } };
  questions: { key: string; value: PracticeQuestion | Sealed; indexes: { byCourse: string } };
  attempts: { key: string; value: Attempt | Sealed; indexes: { byCourse: string } };
  usage: { key: string; value: UsageRecord | Sealed };
}

export type HonedDb = IDBPDatabase<HonedSchema>;
export type RecordStore = 'changes' | 'courses' | 'files' | 'fileData' | 'filePages' | 'pageReadings' | 'topicMaps' | 'questions' | 'attempts' | 'usage';
/** Every store of records (everything but meta): what setUp seals and backups (#18) copy. */
export const RECORD_STORES: RecordStore[] = ['changes', 'courses', 'files', 'fileData', 'filePages', 'pageReadings', 'topicMaps', 'questions', 'attempts', 'usage'];

/** Milestone 2's flashcard stores and change-log entities, dropped by step 4. */
const FLASHCARD_STORES = ['decks', 'notes', 'cards', 'reviews'];
const FLASHCARD_ENTITIES = new Set(['deck', 'note', 'card', 'review']);

/** The prototype's stores (steps 3-10), deleted by step 11. `courses`, `questions` and `pageReadings` are made again. */
const PROTOTYPE_STORES = [
  'courses',
  'exams',
  'slideDecks',
  'deckFiles',
  'deckPages',
  'lectures',
  'sections',
  'questions',
  'quizAttempts',
  'studySessions',
  'settings',
  'annotations',
  'materials',
  'materialFiles',
  'materialPages',
  'examStyles',
  'pageReadings',
];

/** Deletes the change-log rows of these entities (their `entity` is readable even when sealed). */
async function dropChanges(tx: IDBPTransaction<unknown, string[], 'versionchange'>, entities: Set<string>) {
  let cursor = await tx.objectStore('changes').openCursor();
  while (cursor) {
    if (entities.has((cursor.value as { entity: string }).entity)) await cursor.delete();
    cursor = await cursor.continue();
  }
}

/** Step 11's fresh start in `meta`: everything but this device's id goes (the keyring too: the device is set up again). */
async function clearMetaButDevice(tx: IDBPTransaction<unknown, string[], 'versionchange'>) {
  let cursor = await tx.objectStore('meta').openCursor();
  while (cursor) {
    if (cursor.key !== 'deviceId') await cursor.delete();
    cursor = await cursor.continue();
  }
}

export async function openHonedDb(name: string = DB_NAME): Promise<HonedDb> {
  const db = await openDB<HonedSchema>(name, DB_VERSION, {
    upgrade(typed, oldVersion, _newVersion, tx) {
      // Steps 1-10 made stores that are gone now (steps 4 and 11), so they talk to the database untyped
      const db = typed as unknown as IDBPDatabase;
      // Step 1 (Nov 18, 2026): the first schema
      if (oldVersion < 1) {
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
      }
      // Step 2 (Nov 18, 2026, #16): records may now be sealed (encrypted, with an `enc` field). No
      // stores change; the version goes up so that an old milestone 2 tab, which would read sealed
      // records as plain ones and write plain ones among them, can no longer open the database.
      // Step 3 (Nov 18, 2026, #24): the lecture stores.
      if (oldVersion < 3) {
        db.createObjectStore('courses', { keyPath: 'id' });
        db.createObjectStore('exams', { keyPath: 'id' }).createIndex('byCourse', 'courseId');
        db.createObjectStore('slideDecks', { keyPath: 'id' }).createIndex('byCourse', 'courseId');
        db.createObjectStore('deckFiles', { keyPath: 'id' });
        db.createObjectStore('deckPages', { keyPath: 'id' });
        db.createObjectStore('lectures', { keyPath: 'id' }).createIndex('byCourse', 'courseId');
        const sections = db.createObjectStore('sections', { keyPath: 'id' });
        sections.createIndex('byCourse', 'courseId');
        sections.createIndex('byLecture', 'lectureId');
        sections.createIndex('byDeck', 'deckId');
      }
      // Step 4 (Nov 18, 2026, #26): flashcards are out (docs/DESIGN.md). Their stores go, and so do
      // their rows in the change log: milestone 2's data was only ever test cards.
      if (oldVersion < 4) {
        for (const name of FLASHCARD_STORES) db.deleteObjectStore(name);
        void dropChanges(tx as unknown as IDBPTransaction<unknown, string[], 'versionchange'>, FLASHCARD_ENTITIES);
      }
      // Step 5 (Nov 18, 2026, #40): each section's question bank, and the quizzes taken on it
      if (oldVersion < 5) {
        for (const name of ['questions', 'quizAttempts']) {
          const store = db.createObjectStore(name, { keyPath: 'id' });
          store.createIndex('byCourse', 'courseId');
          store.createIndex('bySection', 'sectionId');
        }
      }
      // Step 6 (Nov 18, 2026, #47): study sessions done (the planner's history), and settings
      if (oldVersion < 6) {
        const sessions = db.createObjectStore('studySessions', { keyPath: 'id' });
        sessions.createIndex('byCourse', 'courseId');
        sessions.createIndex('bySection', 'sectionId');
        db.createObjectStore('settings', { keyPath: 'id' });
      }
      // Step 7 (Nov 18, 2026, #56): notes and highlights on a deck's slides
      if (oldVersion < 7) {
        const annotations = db.createObjectStore('annotations', { keyPath: 'id' });
        annotations.createIndex('byCourse', 'courseId');
        annotations.createIndex('byDeck', 'deckId');
      }
      // Step 8 (Nov 20, 2026, #105): sync looks change-log rows up by the change's id (have we got it?) and
      // by the record's id (which change of it is the latest?). Both fields are already readable.
      if (oldVersion < 8) {
        const changes = tx.objectStore('changes') as unknown as IDBObjectStore;
        changes.createIndex('byId', 'id');
        changes.createIndex('byEntity', 'entityId');
      }
      // Step 9 (Nov 22, 2026, #120): each class's other documents (materials: the record, its file, its text) and
      // its exam style (notes and the AI's guide; one per class, under examStyleId)
      if (oldVersion < 9) {
        db.createObjectStore('materials', { keyPath: 'id' }).createIndex('byCourse', 'courseId');
        db.createObjectStore('materialFiles', { keyPath: 'id' });
        db.createObjectStore('materialPages', { keyPath: 'id' });
        db.createObjectStore('examStyles', { keyPath: 'id' });
      }
      // Step 10 (Nov 26, 2026, #168): what the AI read on a deck's pictures, one record per page
      if (oldVersion < 10) {
        const readings = db.createObjectStore('pageReadings', { keyPath: 'id' });
        readings.createIndex('byCourse', 'courseId');
        readings.createIndex('byDeck', 'deckId');
      }
      // Step 11 (Dec 12, 2026, #202): the black box rebuild's fresh start (docs/DESIGN.md). No migration: every
      // store of the prototype goes, the change log and the keyring are cleared (the device is set up again; its id
      // stays), and the stores in src/types/box.ts are made, with the readable fields in docs/SECURITY.md.
      if (oldVersion < 11) {
        for (const name of PROTOTYPE_STORES) if (db.objectStoreNames.contains(name)) db.deleteObjectStore(name);
        const vtx = tx as unknown as IDBPTransaction<unknown, string[], 'versionchange'>;
        void vtx.objectStore('changes').clear();
        void clearMetaButDevice(vtx);
        db.createObjectStore('courses', { keyPath: 'id' });
        db.createObjectStore('files', { keyPath: 'id' }).createIndex('byCourse', 'courseId');
        db.createObjectStore('fileData', { keyPath: 'id' });
        db.createObjectStore('filePages', { keyPath: 'id' });
        const readings = db.createObjectStore('pageReadings', { keyPath: 'id' });
        readings.createIndex('byCourse', 'courseId');
        readings.createIndex('byFile', 'fileId');
        db.createObjectStore('topicMaps', { keyPath: 'id' }).createIndex('byCourse', 'courseId');
        db.createObjectStore('questions', { keyPath: 'id' }).createIndex('byCourse', 'courseId');
        db.createObjectStore('attempts', { keyPath: 'id' }).createIndex('byCourse', 'courseId');
        db.createObjectStore('usage', { keyPath: 'id' });
      }
    },
  });
  // Another tab opened a newer version of the app: close, so its upgrade isn't blocked. This tab
  // then needs a reload, which the service worker's update brings anyway.
  db.addEventListener('versionchange', () => db.close());
  return db;
}
