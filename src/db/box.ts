// The black box's side of StudyStore (#202; the contract is src/types/box.ts, `BoxStore`): classes, uploaded files and
// their pages, page readings, each class's topic map, practice questions, attempts and usage records. Built on the
// store's helpers (store.ts), so the same rules hold: sealed per docs/SECURITY.md ("After the black box rebuild") once
// set up, refused while locked, writes inside `exclusive()` (read, compute, seal, then write), every write in the change
// log so sync carries it. A file's bytes and pages aren't in the log: sync moves them as files (#108).
import {
  pageReadingId,
  topicMapId,
  type Attempt,
  type AttemptAnswer,
  type BoxStore,
  type ClassFile,
  type Course,
  type FilePage,
  type Level,
  type MapMode,
  type OptionIndex,
  type PageReading,
  type PageRef,
  type PracticeQuestion,
  type QuestionFlag,
  type RetiredTopic,
  type Topic,
  type TopicMap,
  type UsageKind,
  type UsageRecord,
} from '../types/box';
import type { EncryptedRecord } from '../types/crypto';
import type { ChangeRecord, FileData, FilePages, HonedDb, RecordStore } from './schema';
import { StoreError } from './store';

export const MAX_PDF_BYTES = 100 * 1024 * 1024;
export const MAX_PDF_PAGES = 2000;
export const COURSE_NAME_MAX = 100;
export const FILE_TITLE_MAX = 200;
export const TOPIC_NAME_MAX = 120;
export const TOPIC_SUMMARY_MAX = 600;
export const TOPICS_MAX = 2000;
export const QUESTION_MAX = 1000;
export const OPTION_MAX = 500;
export const EXPLANATION_MAX = 2000;
export const QUESTIONS_PER_CALL = 200;
export const ANSWERS_MAX = 500;
const DAY_MS = 86_400_000;

type Row = Record<string, unknown>;

/** What box.ts needs from the store (all defined in makeStore). */
export interface StoreContext {
  db: HonedDb;
  clock: () => Date;
  newId: () => string;
  seal(name: RecordStore, plain: Row): Promise<Row>;
  open<T>(name: RecordStore, stored: unknown): Promise<T>;
  openAll<T>(name: RecordStore, rows: unknown[]): Promise<T[]>;
  change(entity: ChangeRecord['entity'], op: ChangeRecord['op'], entityId: string, data: ChangeRecord['data']): Promise<Row>;
  exclusive<T>(fn: () => Promise<T>): Promise<T>;
  requireOpen(): void;
  /** Where a file's sealed bytes or pages come from when they aren't on this device (#108: the sync server), or null. */
  fileSource?: () => FileSource | null;
  /** Called when a file's bytes came from elsewhere, so they're never sent back up (#108). */
  filesHere?: (fileId: string) => Promise<void>;
}

/** Fetches a file's sealed PDF or pages from elsewhere (the sync server), or null if it has none. */
export type FileSource = (fileId: string, kind: 'pdf' | 'pages') => Promise<EncryptedRecord | null>;

/** Writes rows, deletes and change-log rows in one transaction (sealing was done before, outside it). */
export async function writeRows(db: HonedDb, puts: { store: RecordStore; row: Row }[], deletes: { store: RecordStore; id: string }[], logs: Row[]) {
  const names = [...new Set<RecordStore>(['changes', ...puts.map((p) => p.store), ...deletes.map((d) => d.store)])];
  const tx = db.transaction(names, 'readwrite');
  for (const { store, row } of puts) await tx.objectStore(store).put(row as never);
  for (const { store, id } of deletes) await tx.objectStore(store).delete(id);
  for (const row of logs) await tx.objectStore('changes').add(row as never);
  await tx.done;
}

/** Every PDF starts with "%PDF-". */
export function isPdf(data: Uint8Array): boolean {
  return data.length >= 5 && data[0] === 0x25 && data[1] === 0x50 && data[2] === 0x44 && data[3] === 0x46 && data[4] === 0x2d;
}

/** How two questions are compared for repeats: case, spacing and end punctuation don't count. */
export function questionKey(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').replace(/[\s?.!:]+$/, '').trim();
}

// --- Validation (messages are shown to the user as they are) ---

const invalid = (message: string) => new StoreError('invalid', message);
const isIso = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) && !Number.isNaN(Date.parse(v));
const isLevel = (v: unknown): v is Level => v === 1 || v === 2 || v === 3;
const isOption = (v: unknown): v is OptionIndex => v === 0 || v === 1 || v === 2 || v === 3;
const SORTS = new Set(['text', 'pictures', 'blank']);
const KINDS = new Set(['text', 'diagram', 'photo', 'table', 'chemistry', 'graph', 'maths', 'circuit', 'code']);
const MODES = new Set<MapMode>(['full', 'incremental']);
const FLAGS = new Set<QuestionFlag>(['wrong-answer', 'duplicate', 'off-topic', 'other']);
const USAGE_KINDS = new Set<UsageKind>(['read', 'map-topics', 'practice-set', 'refill', 'mark', 'ask']);

function text(value: unknown, max: number, what: string, { empty = false } = {}): string {
  if (typeof value !== 'string') throw invalid(`${what} is missing.`);
  const clean = value.trim();
  if (!clean && !empty) throw invalid(`${what} can’t be empty.`);
  if (clean.length > max) throw invalid(`${what} can be at most ${max.toLocaleString('en')} characters.`);
  return clean;
}

const id = (value: unknown, what: string): string => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(value)) throw invalid(`${what} isn’t a valid id.`);
  return value;
};

const wholeNumber = (value: unknown, min: number, max: number, what: string): number => {
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) throw invalid(`${what} must be a whole number from ${min} to ${max}.`);
  return value as number;
};

const millis = (value: unknown) => (Number.isFinite(value) && (value as number) >= 0 ? Math.min(Math.round(value as number), DAY_MS) : 0);

export function boxMethods(ctx: StoreContext): BoxStore {
  const { db, seal, open, openAll, change, exclusive, requireOpen } = ctx;
  const iso = () => ctx.clock().toISOString();

  const getCourseOrThrow = async (courseId: string): Promise<Course> => {
    const row = typeof courseId === 'string' ? await db.get('courses', courseId) : undefined;
    if (!row) throw new StoreError('not-found', 'That class no longer exists.');
    return open<Course>('courses', row);
  };
  const getFileOrThrow = async (fileId: string): Promise<ClassFile> => {
    const row = typeof fileId === 'string' ? await db.get('files', fileId) : undefined;
    if (!row) throw new StoreError('not-found', 'That file no longer exists.');
    return open<ClassFile>('files', row);
  };
  const filesOf = async (courseId: string) => openAll<ClassFile>('files', await db.getAllFromIndex('files', 'byCourse', courseId));
  const questionsOf = async (courseId: string) => openAll<PracticeQuestion>('questions', await db.getAllFromIndex('questions', 'byCourse', courseId));
  const mapOf = async (courseId: string): Promise<TopicMap | null> => {
    const row = await db.get('topicMaps', topicMapId(courseId));
    return row ? open<TopicMap>('topicMaps', row) : null;
  };

  /** A page reference that points at a page of one of these files. */
  const checkRef = (ref: PageRef, pagesOf: Map<string, number>, what: string): PageRef => {
    if (typeof ref !== 'object' || ref === null) throw invalid(`${what} is missing a page.`);
    const pages = pagesOf.get(ref.fileId);
    if (pages === undefined) throw invalid(`${what} cites a file that isn’t in this class.`);
    if (!Number.isInteger(ref.page) || ref.page < 1 || ref.page > pages) throw invalid(`${what} cites page ${String(ref.page)}, which the file doesn’t have.`);
    return { fileId: ref.fileId, page: ref.page };
  };
  const checkRefs = (refs: unknown, pagesOf: Map<string, number>, what: string): PageRef[] => {
    if (!Array.isArray(refs) || refs.length === 0) throw invalid(`${what} needs at least one source page.`);
    if (refs.length > 200) throw invalid(`${what} cites too many pages.`);
    return refs.map((r) => checkRef(r as PageRef, pagesOf, what));
  };
  const pagesByFile = (files: ClassFile[]) => new Map(files.map((f) => [f.id, f.pageCount]));

  /** A file's PDF or pages isn't here: gone, or the file came from another device (#105) and its bytes haven't. */
  const missingFile = async (fileId: string) =>
    (await db.get('files', fileId)) === undefined
      ? new StoreError('not-found', 'That file no longer exists.')
      : ctx.fileSource?.()
        ? new StoreError('not-found', 'This file was added on another device and hasn’t reached the server yet. Open the app on that device (with sync on), then try again.')
        : new StoreError('not-found', 'This file was added on another device. Turn on sync (Settings) to bring it here.');

  /** A file's bytes or pages from elsewhere (#108): fetched sealed, opened here (another key's is refused), then kept. */
  const fromElsewhere = async <T>(fileId: string, kind: 'pdf' | 'pages'): Promise<T | null> => {
    const source = ctx.fileSource?.();
    if (!source || (await db.get('files', fileId)) === undefined) return null;
    const enc = await source(fileId, kind);
    if (!enc) return null;
    const store = kind === 'pdf' ? 'fileData' : 'filePages';
    const row = { id: fileId, enc };
    let opened: T;
    try {
      opened = await open<T>(store, row);
    } catch {
      throw new StoreError('invalid', 'The file from the server can’t be opened with this device’s key.');
    }
    await db.put(store, row as never);
    if (kind === 'pdf') await ctx.filesHere?.(fileId);
    return opened;
  };

  /** Every record of a class (or of one file) to delete, with the change-log deletes that go with them. */
  const deletions = async (filter: { courseId?: string; fileId?: string }) => {
    const deletes: { store: RecordStore; id: string }[] = [];
    const logs: Row[] = [];
    const drop = async (store: RecordStore, entity: ChangeRecord['entity'] | null, ids: string[]) => {
      for (const i of ids) {
        deletes.push({ store, id: i });
        if (entity) logs.push(await change(entity, 'delete', i, null));
      }
    };
    const fileIds = filter.fileId ? [filter.fileId] : ((await db.getAllKeysFromIndex('files', 'byCourse', filter.courseId!)) as string[]);
    await drop('files', 'file', fileIds);
    await drop('fileData', null, fileIds);
    await drop('filePages', null, fileIds);
    for (const f of fileIds) await drop('pageReadings', 'pageReading', (await db.getAllKeysFromIndex('pageReadings', 'byFile', f)) as string[]);
    if (filter.courseId) {
      const c = filter.courseId;
      if ((await db.get('topicMaps', topicMapId(c))) !== undefined) await drop('topicMaps', 'topicMap', [topicMapId(c)]);
      await drop('questions', 'question', (await db.getAllKeysFromIndex('questions', 'byCourse', c)) as string[]);
      await drop('attempts', 'attempt', (await db.getAllKeysFromIndex('attempts', 'byCourse', c)) as string[]);
      // Usage keeps only its id readable, so it's opened to find the class's
      const usage = await openAll<UsageRecord>('usage', await db.getAll('usage'));
      await drop('usage', 'usage', usage.filter((u) => u.courseId === c).map((u) => u.id));
    }
    return { deletes, logs };
  };

  const putOne = async <T extends { id: string }>(store: RecordStore, entity: ChangeRecord['entity'], record: T) => {
    const [row, log] = await Promise.all([seal(store, { ...record } as unknown as Row), change(entity, 'put', record.id, record as unknown as ChangeRecord['data'])]);
    await writeRows(db, [{ store, row }], [], [log]);
    return record;
  };

  /** A topic from the AI, checked against the class's files. */
  const checkTopic = (t: Topic, pagesOf: Map<string, number>, n: number): Topic => {
    const what = `Topic ${n}`;
    if (typeof t !== 'object' || t === null) throw invalid(`${what} is missing.`);
    if (!Array.isArray(t.mergedFrom)) throw invalid(`${what}’s merges aren’t a list.`);
    if (t.splitFrom !== null && typeof t.splitFrom !== 'string') throw invalid(`${what}’s split isn’t valid.`);
    if (typeof t.difficulty !== 'number' || !(t.difficulty >= 0 && t.difficulty <= 1)) throw invalid(`${what}’s difficulty must be from 0 to 1.`);
    return {
      id: id(t.id, what),
      name: text(t.name, TOPIC_NAME_MAX, `${what}’s name`),
      summary: text(t.summary, TOPIC_SUMMARY_MAX, `${what}’s summary`),
      position: wholeNumber(t.position, 0, TOPICS_MAX * 10, `${what}’s position`),
      positionHint: text(t.positionHint ?? '', 60, `${what}’s position hint`, { empty: true }),
      difficulty: t.difficulty,
      sources: checkRefs(t.sources, pagesOf, what),
      mergedFrom: t.mergedFrom.map((m) => id(m, `${what}’s merge`)),
      splitFrom: t.splitFrom === null ? null : id(t.splitFrom, `${what}’s split`),
    };
  };

  /** A question from the AI, checked for this class. */
  const checkQuestion = (q: PracticeQuestion | Row, topics: Set<string>, pagesOf: Map<string, number>, existing: Set<string>, n: number) => {
    const what = `Question ${n}`;
    const input = q as Row;
    if (typeof q !== 'object' || q === null) throw invalid(`${what} is missing.`);
    const topicId = typeof input.topicId === 'string' && topics.has(input.topicId) ? input.topicId : null;
    if (!topicId) throw invalid(`${what} is for a topic this class doesn’t have.`);
    if (!isLevel(input.level)) throw invalid(`${what}’s level must be 1, 2 or 3.`);
    const variantOf = input.variantOf ?? null;
    if (variantOf !== null && (typeof variantOf !== 'string' || !existing.has(variantOf))) throw invalid(`${what} is a variant of a question that isn’t here.`);
    const common = {
      topicId,
      question: text(input.question, QUESTION_MAX, `${what}’s text`),
      explanation: text(input.explanation ?? '', EXPLANATION_MAX, `${what}’s explanation`, { empty: true }),
      sources: checkRefs(input.sources, pagesOf, what),
      variantOf: variantOf as string | null,
    };
    if (input.form === 'choice') {
      if (!Array.isArray(input.options) || input.options.length !== 4) throw invalid(`${what} needs exactly four options.`);
      const options = input.options.map((o, i) => text(o, OPTION_MAX, `${what}’s option ${i + 1}`)) as [string, string, string, string];
      if (new Set(options.map((o) => o.toLowerCase())).size !== 4) throw invalid(`${what}’s four options must all be different.`);
      if (!isOption(input.answer)) throw invalid(`${what}’s answer must be one of its four options.`);
      return { ...common, form: 'choice' as const, level: input.level, options, answer: input.answer };
    }
    if (input.form === 'short') {
      if (input.level !== 3) throw invalid(`${what} is a short answer, so it must be level 3.`);
      if (!Array.isArray(input.points) || input.points.length < 1 || input.points.length > 3) throw invalid(`${what} needs 1 to 3 points a full answer makes.`);
      const points = input.points.map((p, i) => text(p, OPTION_MAX, `${what}’s point ${i + 1}`));
      return { ...common, form: 'short' as const, level: 3 as const, points };
    }
    throw invalid(`${what} must be multiple choice or a short answer.`);
  };

  return {
    // --- Classes ---

    async listCourses() {
      requireOpen();
      return (await openAll<Course>('courses', await db.getAll('courses'))).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    },

    async getCourse(courseId) {
      requireOpen();
      const row = await db.get('courses', courseId);
      return row ? open<Course>('courses', row) : null;
    },

    createCourse: (input) =>
      exclusive(async () => {
        requireOpen();
        const now = iso();
        return putOne('courses', 'course', { id: ctx.newId(), name: text(input?.name, COURSE_NAME_MAX, 'A class name'), createdAt: now, updatedAt: now } satisfies Course);
      }),

    renameCourse: (courseId, name) =>
      exclusive(async () => {
        requireOpen();
        const course = await getCourseOrThrow(courseId);
        return putOne('courses', 'course', { ...course, name: text(name, COURSE_NAME_MAX, 'A class name'), updatedAt: iso() });
      }),

    deleteCourse: (courseId) =>
      exclusive(async () => {
        requireOpen();
        await getCourseOrThrow(courseId);
        const { deletes, logs } = await deletions({ courseId });
        deletes.push({ store: 'courses', id: courseId });
        logs.push(await change('course', 'delete', courseId, null));
        await writeRows(db, [], deletes, logs);
      }),

    // --- Files ---

    async listFiles(courseId) {
      requireOpen();
      return (await filesOf(courseId)).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    },

    addFile: (input) =>
      exclusive(async () => {
        requireOpen();
        const course = await getCourseOrThrow(input?.courseId);
        if (!(input.data instanceof Uint8Array) || input.data.length === 0) throw invalid('That file is empty.');
        if (input.data.length > MAX_PDF_BYTES) throw invalid('That PDF is over 100 MB.');
        if (!isPdf(input.data)) throw invalid('That file isn’t a PDF.');
        if (!Array.isArray(input.pages) || input.pages.length === 0) throw invalid('That PDF has no pages.');
        if (input.pages.length > MAX_PDF_PAGES) throw invalid(`PDFs can have at most ${MAX_PDF_PAGES} pages.`);
        const pages: FilePage[] = input.pages.map((p, i) => {
          if (typeof p !== 'object' || p === null || p.page !== i + 1) throw invalid('The file’s pages are out of order.');
          if (typeof p.text !== 'string' || !SORTS.has(p.sort)) throw invalid(`Page ${i + 1} isn’t valid.`);
          if (typeof p.fingerprint?.text !== 'string' || typeof p.fingerprint?.look !== 'string') throw invalid(`Page ${i + 1} has no fingerprint.`);
          return { page: p.page, text: p.text.trim(), sort: p.sort, fingerprint: { text: p.fingerprint.text, look: p.fingerprint.look } };
        });
        const fileName = String(input.fileName ?? '').slice(0, 255);
        const title = text(input.title?.trim() || fileName.replace(/\.pdf$/i, ''), FILE_TITLE_MAX, 'A file title');
        // Upload order is course order's tie-break (#221): a file is always later than the class's newest, even when
        // a whole term is added within one millisecond
        const newest = Math.max(0, ...(await filesOf(course.id)).map((f) => Date.parse(f.createdAt)));
        const now = new Date(Math.max(ctx.clock().getTime(), newest + 1)).toISOString();
        const file: ClassFile = { id: ctx.newId(), courseId: course.id, title, fileName, pageCount: pages.length, byteSize: input.data.length, createdAt: now, updatedAt: now };
        const [fileRow, dataRow, pagesRow, log] = await Promise.all([
          seal('files', { ...file }),
          seal('fileData', { id: file.id, data: input.data } satisfies FileData as unknown as Row),
          seal('filePages', { id: file.id, pages } satisfies FilePages as unknown as Row),
          change('file', 'put', file.id, file),
        ]);
        await writeRows(
          db,
          [
            { store: 'files', row: fileRow },
            { store: 'fileData', row: dataRow },
            { store: 'filePages', row: pagesRow },
          ],
          [],
          [log],
        );
        return file;
      }),

    renameFile: (fileId, title) =>
      exclusive(async () => {
        requireOpen();
        const file = await getFileOrThrow(fileId);
        return putOne('files', 'file', { ...file, title: text(title, FILE_TITLE_MAX, 'A file title'), updatedAt: iso() });
      }),

    deleteFile: (fileId) =>
      exclusive(async () => {
        requireOpen();
        await getFileOrThrow(fileId);
        const { deletes, logs } = await deletions({ fileId });
        await writeRows(db, [], deletes, logs);
      }),

    async getFileData(fileId) {
      requireOpen();
      const row = await db.get('fileData', fileId);
      if (!row) {
        const got = await fromElsewhere<FileData>(fileId, 'pdf');
        if (got) return got.data;
        throw await missingFile(fileId);
      }
      return (await open<FileData>('fileData', row)).data;
    },

    async getFilePages(fileId) {
      requireOpen();
      const row = await db.get('filePages', fileId);
      if (!row) {
        const got = await fromElsewhere<FilePages>(fileId, 'pages');
        if (got) return got.pages;
        throw await missingFile(fileId);
      }
      return (await open<FilePages>('filePages', row)).pages;
    },

    // --- Readings ---

    async listPageReadings(fileId) {
      requireOpen();
      return (await openAll<PageReading>('pageReadings', await db.getAllFromIndex('pageReadings', 'byFile', fileId))).sort((a, b) => a.page - b.page);
    },

    savePageReading: (input) =>
      exclusive(async () => {
        requireOpen();
        const file = await getFileOrThrow(input?.fileId);
        const page = wholeNumber(input.page, 1, file.pageCount, 'The page');
        if (typeof input.fingerprint?.text !== 'string' || typeof input.fingerprint?.look !== 'string') throw invalid('The reading has no fingerprint.');
        if (!Array.isArray(input.figures) || input.figures.length > 50) throw invalid('The reading’s figures aren’t valid.');
        if (!Array.isArray(input.kinds) || !input.kinds.every((k) => KINDS.has(k))) throw invalid('The reading’s kinds aren’t valid.');
        if (typeof input.decorativeOnly !== 'boolean') throw invalid('The reading doesn’t say whether it’s decoration.');
        const reading: PageReading = {
          id: pageReadingId(file.id, page),
          courseId: file.courseId,
          fileId: file.id,
          page,
          fingerprint: { text: input.fingerprint.text, look: input.fingerprint.look },
          pictureText: text(input.pictureText ?? '', 20_000, 'The words in the pictures', { empty: true }),
          figures: input.figures.map((f, i) => ({ label: text(f?.label, 200, `Figure ${i + 1}’s label`), description: text(f?.description, 2_000, `Figure ${i + 1}’s description`) })),
          kinds: [...new Set(input.kinds)],
          decorativeOnly: input.decorativeOnly,
          model: text(input.model, 100, 'The model'),
          readAt: iso(),
        };
        return putOne('pageReadings', 'pageReading', reading);
      }),

    // --- The topic map ---

    async getTopicMap(courseId) {
      requireOpen();
      return mapOf(courseId);
    },

    saveTopicMap: (courseId, input) =>
      exclusive(async () => {
        requireOpen();
        const course = await getCourseOrThrow(courseId);
        if (typeof input !== 'object' || input === null) throw invalid('The topic map is missing.');
        if (!MODES.has(input.mode)) throw invalid('The topic map’s mode must be full or incremental.');
        if (!Array.isArray(input.topics) || input.topics.length > TOPICS_MAX) throw invalid(`A class can have at most ${TOPICS_MAX} topics.`);
        if (!Array.isArray(input.retired) || !Array.isArray(input.fileIds)) throw invalid('The topic map is incomplete.');
        const files = await filesOf(course.id);
        const pagesOf = pagesByFile(files);
        const topics = input.topics.map((t, i) => checkTopic(t, pagesOf, i + 1));
        const fileIds = [...new Set(input.fileIds)];
        if (!fileIds.every((f) => pagesOf.has(f))) throw invalid('The topic map names a file that isn’t in this class.');

        const previous = await mapOf(course.id);
        const wasCurrent = new Set(previous?.topics.map((t) => t.id) ?? []);
        const wasRetired = new Set(previous?.retired.map((r) => r.id) ?? []);
        const current = new Set<string>();
        const positions = new Set<number>();
        for (const t of topics) {
          if (current.has(t.id)) throw invalid(`Two topics have the id ${t.id}.`);
          if (positions.has(t.position)) throw invalid('Two topics have the same place in the course.');
          if (wasRetired.has(t.id)) throw invalid(`Topic ${t.id} was retired, and a retired id is never used again.`);
          current.add(t.id);
          positions.add(t.position);
        }
        const retiredNow = new Map<string, Omit<RetiredTopic, 'retiredAt'>>();
        for (const [i, r] of input.retired.entries()) {
          const what = `Retired topic ${i + 1}`;
          if (typeof r !== 'object' || r === null) throw invalid(`${what} is missing.`);
          const rid = id(r.id, what);
          if (!wasCurrent.has(rid)) throw invalid(`${what} wasn’t a topic of this class.`);
          if (current.has(rid)) throw invalid(`${what} is still a current topic.`);
          if (retiredNow.has(rid)) throw invalid(`${what} is retired twice.`);
          retiredNow.set(rid, { id: rid, name: text(r.name, TOPIC_NAME_MAX, `${what}’s name`), replacedBy: Array.isArray(r.replacedBy) ? r.replacedBy.map((x) => id(x, what)) : [] });
        }
        for (const old of wasCurrent) {
          if (!current.has(old) && !retiredNow.has(old)) throw invalid(`Topic ${old} disappeared without being retired: its answers would be lost.`);
        }
        const known = (x: string) => current.has(x) || wasRetired.has(x) || retiredNow.has(x);
        // A topic retired with nothing in its place is dropped (#218): only once none of its pages are left in the
        // class's files (a deleted file), or by a full re-map that found it matched nothing
        const before = new Map(previous?.topics.map((t) => [t.id, t]) ?? []);
        const stillThere = (s: PageRef) => (pagesOf.get(s.fileId) ?? 0) >= s.page;
        for (const r of retiredNow.values()) {
          if (r.replacedBy.length === 0 && input.mode !== 'full' && before.get(r.id)!.sources.some(stillThere)) {
            throw invalid(`Retired topic ${r.id} still has pages in this class’s files: say what replaced it.`);
          }
          if (!r.replacedBy.every(known)) throw invalid(`Retired topic ${r.id} was replaced by a topic that doesn’t exist.`);
        }
        // Lineage names retired topics: retired by this mapping, or by an earlier one (a topic keeps its lineage)
        const retired = (x: string) => retiredNow.has(x) || wasRetired.has(x);
        for (const t of topics) {
          if (!t.mergedFrom.every(retired)) throw invalid(`Topic ${t.id} merges a topic that isn’t retired.`);
          if (t.splitFrom !== null && !retired(t.splitFrom)) throw invalid(`Topic ${t.id} splits from a topic that isn’t retired.`);
        }

        const now = iso();
        const map: TopicMap = {
          id: topicMapId(course.id),
          courseId: course.id,
          version: (previous?.version ?? 0) + 1,
          mode: input.mode,
          topics: [...topics].sort((a, b) => a.position - b.position),
          retired: [...(previous?.retired ?? []), ...[...retiredNow.values()].map((r) => ({ ...r, retiredAt: now }))],
          fileIds,
          madeAt: now,
        };
        return putOne('topicMaps', 'topicMap', map);
      }),

    // --- Practice questions ---

    async listQuestions(courseId) {
      requireOpen();
      return (await questionsOf(courseId)).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    },

    addQuestions: (courseId, inputs) =>
      exclusive(async () => {
        requireOpen();
        const course = await getCourseOrThrow(courseId);
        if (!Array.isArray(inputs) || inputs.length === 0) throw invalid('No questions to add.');
        if (inputs.length > QUESTIONS_PER_CALL) throw invalid(`At most ${QUESTIONS_PER_CALL} questions at a time.`);
        const map = await mapOf(course.id);
        const topics = new Set(map?.topics.map((t) => t.id) ?? []);
        const pagesOf = pagesByFile(await filesOf(course.id));
        const existing = await questionsOf(course.id);
        const ids = new Set(existing.map((q) => q.id));
        const seen = new Set(existing.map((q) => questionKey(q.question)));
        // A millisecond apart, so a batch lists in the order it was made
        const start = ctx.clock().getTime();
        const made: PracticeQuestion[] = inputs.map((input, i) => {
          const q = checkQuestion(input as unknown as Row, topics, pagesOf, ids, i + 1);
          const key = questionKey(q.question);
          if (seen.has(key)) throw invalid(`Question ${i + 1} is already in this class’s practice set.`);
          seen.add(key);
          return { ...q, id: ctx.newId(), courseId: course.id, createdAt: new Date(start + i).toISOString(), retiredAt: null, flag: null } as PracticeQuestion;
        });
        const [rows, logs] = await Promise.all([
          Promise.all(made.map((q) => seal('questions', { ...q } as unknown as Row))),
          Promise.all(made.map((q) => change('question', 'put', q.id, q))),
        ]);
        await writeRows(db, rows.map((row) => ({ store: 'questions' as const, row })), [], logs);
        return made;
      }),

    retireQuestion: (questionId) =>
      exclusive(async () => {
        requireOpen();
        const row = await db.get('questions', questionId);
        if (!row) throw new StoreError('not-found', 'That question no longer exists.');
        const q = await open<PracticeQuestion>('questions', row);
        if (q.retiredAt !== null) return q;
        const others = (await questionsOf(q.courseId)).filter((o) => o.id !== q.id && o.topicId === q.topicId && o.level === q.level && o.retiredAt === null && o.flag === null);
        if (others.length === 0) throw invalid('That’s the last question at its level for its topic: write its replacement first.');
        return putOne('questions', 'question', { ...q, retiredAt: iso() });
      }),

    flagQuestion: (questionId, flag) =>
      exclusive(async () => {
        requireOpen();
        const row = await db.get('questions', questionId);
        if (!row) throw new StoreError('not-found', 'That question no longer exists.');
        if (flag !== null && !FLAGS.has(flag)) throw invalid('Say what’s wrong with the question.');
        return putOne('questions', 'question', { ...(await open<PracticeQuestion>('questions', row)), flag });
      }),

    // --- Attempts ---

    recordAttempt: (input) =>
      exclusive(async () => {
        requireOpen();
        const course = await getCourseOrThrow(input?.courseId);
        if (input.profile !== 'quiz' && input.profile !== 'exam') throw invalid('An attempt is a quiz or an exam.');
        if (!isIso(input.startedAt) || !isIso(input.finishedAt) || input.finishedAt < input.startedAt) throw invalid('The quiz’s start and end times aren’t valid.');
        if (!Number.isInteger(input.seed)) throw invalid('The quiz’s seed isn’t valid.');
        const map = await mapOf(course.id);
        const topics = new Set(map?.topics.map((t) => t.id) ?? []);
        let examTopicIds: string[] | null = null;
        if (input.profile === 'exam') {
          if (!Array.isArray(input.examTopicIds) || input.examTopicIds.length === 0) throw invalid('An exam needs the topics it covers.');
          if (!input.examTopicIds.every((t) => topics.has(t))) throw invalid('An exam covers a topic this class doesn’t have.');
          examTopicIds = [...new Set(input.examTopicIds)];
        } else if (input.examTopicIds !== null) throw invalid('Only an exam names the topics it covers.');
        if (!Array.isArray(input.answers) || input.answers.length === 0) throw invalid('A quiz needs at least one answer.');
        if (input.answers.length > ANSWERS_MAX) throw invalid(`A quiz can have at most ${ANSWERS_MAX} answers.`);
        const questions = new Map((await questionsOf(course.id)).map((q) => [q.id, q]));
        const asked = new Set<string>();
        const answers: AttemptAnswer[] = input.answers.map((a, i) => {
          const q = questions.get(a?.questionId);
          if (!q) throw invalid(`Answer ${i + 1} is to a question that isn’t in this class.`);
          if (asked.has(q.id)) throw invalid('A question can only be answered once in a quiz.');
          asked.add(q.id);
          if (a.form !== q.form) throw invalid(`Answer ${i + 1} doesn’t match its question.`);
          if (q.form === 'choice' && a.form === 'choice') {
            if (!isOption(a.chosen)) throw invalid(`Answer ${i + 1} must be one of the four options.`);
            // The store marks it: never a "right" from the screen
            return { form: 'choice', questionId: q.id, topicId: q.topicId, level: q.level, chosen: a.chosen, right: a.chosen === q.answer, ms: millis(a.ms) };
          }
          if (q.form === 'short' && a.form === 'short') {
            const mark = wholeNumber(a.mark, 0, q.points.length, `Answer ${i + 1}’s mark`);
            return {
              form: 'short',
              questionId: q.id,
              topicId: q.topicId,
              level: 3,
              typed: text(a.typed ?? '', 1_000, `Answer ${i + 1}`, { empty: true }),
              mark,
              outOf: q.points.length,
              feedback: text(a.feedback ?? '', 400, `Answer ${i + 1}’s feedback`, { empty: true }),
              ms: millis(a.ms),
            };
          }
          throw invalid(`Answer ${i + 1} doesn’t match its question.`);
        });
        const howRight = (a: AttemptAnswer) => (a.form === 'choice' ? (a.right ? 1 : 0) : a.mark / a.outOf);
        const right = Math.round(answers.reduce((n, a) => n + howRight(a), 0) * 100) / 100;
        const weight = answers.reduce((n, a) => n + a.level, 0);
        const attempt: Attempt = {
          id: ctx.newId(),
          courseId: course.id,
          profile: input.profile,
          examTopicIds,
          seed: input.seed,
          startedAt: input.startedAt,
          finishedAt: input.finishedAt,
          answers,
          right,
          asked: answers.length,
          score: answers.reduce((n, a) => n + a.level * howRight(a), 0) / weight,
          createdAt: iso(),
        };
        return putOne('attempts', 'attempt', attempt);
      }),

    async listAttempts(courseId) {
      requireOpen();
      return (await openAll<Attempt>('attempts', await db.getAllFromIndex('attempts', 'byCourse', courseId))).sort(
        (a, b) => a.finishedAt.localeCompare(b.finishedAt) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
      );
    },

    // --- Usage ---

    recordUsage: (input) =>
      exclusive(async () => {
        requireOpen();
        if (!USAGE_KINDS.has(input?.kind)) throw invalid('Unknown AI job.');
        if (input.mode !== null && !MODES.has(input.mode)) throw invalid('Unknown topic map mode.');
        if (!isIso(input.at)) throw invalid('The usage record’s time isn’t valid.');
        const record: UsageRecord = {
          id: ctx.newId(),
          courseId: input.courseId === null ? null : id(input.courseId, 'The class'),
          kind: input.kind,
          model: text(input.model, 100, 'The model'),
          mode: input.mode,
          tokensIn: wholeNumber(input.tokensIn, 0, 1e9, 'Tokens in'),
          tokensOut: wholeNumber(input.tokensOut, 0, 1e9, 'Tokens out'),
          ms: millis(input.ms),
          at: input.at,
        };
        return putOne('usage', 'usage', record);
      }),

    async listUsage(courseId) {
      requireOpen();
      const all = await openAll<UsageRecord>('usage', await db.getAll('usage'));
      return all.filter((u) => courseId === undefined || u.courseId === courseId).sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
    },
  };
}
