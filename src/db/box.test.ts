// The black box's store rules (src/db/box.ts, #202) against an in-memory IndexedDB, with a fixed clock and counting
// ids. Every test runs plain (before setup) and encrypted: the rules hold either way. What's sealed and what stays
// readable is tested in encryption.test.ts.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AttemptInput, ClassFile, Course, PracticeQuestionInput, Topic, TopicMapInput } from '../types/box';
import { openStudyStore, type StoreDeps, type StudyStore } from './store';
import { fakePdf, newDataKey, testKeyring, testPages } from './test-helpers';

const T0 = new Date('2026-12-12T18:00:00Z');
let counter = 0;
let store: StudyStore;

function fakeDeps(): Partial<StoreDeps> {
  let id = 0;
  return { newId: () => `id-${++id}`, clock: () => T0 };
}

const topic = (id: string, position: number, fileId: string, extra: Partial<Topic> = {}): Topic => ({
  id,
  name: `Topic ${id}`,
  summary: `About ${id}.`,
  position,
  positionHint: '',
  difficulty: 0.5,
  sources: [{ fileId, page: 1 }],
  mergedFrom: [],
  splitFrom: null,
  ...extra,
});

const choice = (topicId: string, level: 1 | 2 | 3, question: string, fileId: string, extra: Record<string, unknown> = {}): PracticeQuestionInput =>
  ({ form: 'choice', topicId, level, question, options: ['a', 'b', 'c', 'd'], answer: 2, explanation: '', sources: [{ fileId, page: 1 }], variantOf: null, ...extra }) as PracticeQuestionInput;

const short = (topicId: string, question: string, fileId: string, extra: Record<string, unknown> = {}): PracticeQuestionInput =>
  ({ form: 'short', topicId, level: 3, question, points: ['one', 'two'], explanation: '', sources: [{ fileId, page: 1 }], variantOf: null, ...extra }) as PracticeQuestionInput;

/** A class with a 3-page file and a map of topics t1 and t2. */
async function setUpClass(): Promise<{ course: Course; file: ClassFile }> {
  const course = await store.createCourse({ name: 'Chemistry' });
  const file = await store.addFile({ courseId: course.id, title: '', fileName: 'Week 1.pdf', data: fakePdf(), pages: testPages(3) });
  await store.saveTopicMap(course.id, { mode: 'full', topics: [topic('t1', 0, file.id), topic('t2', 1, file.id)], retired: [], fileIds: [file.id] });
  return { course, file };
}

const attempt = (courseId: string, answers: AttemptInput['answers'], extra: Partial<AttemptInput> = {}): AttemptInput => ({
  courseId,
  profile: 'quiz',
  examTopicIds: null,
  seed: 7,
  startedAt: '2026-12-12T18:00:00.000Z',
  finishedAt: '2026-12-12T18:05:00.000Z',
  answers,
  ...extra,
});

describe.each(['before setup (plain)', 'encrypted'] as const)('the black box store, %s', (mode) => {
  beforeEach(async () => {
    store = await openStudyStore({ name: `box-${++counter}`, deps: fakeDeps() });
    if (mode === 'encrypted') {
      const key = await newDataKey();
      await store.setUp(await testKeyring(key), key);
    }
  });

  afterEach(() => store.close());

  describe('classes', () => {
    it('lists by name, renames, and refuses an empty or too-long name', async () => {
      await store.createCourse({ name: '  Physics ' });
      const bio = await store.createCourse({ name: 'Biology' });
      expect((await store.listCourses()).map((c) => c.name)).toEqual(['Biology', 'Physics']);
      await store.renameCourse(bio.id, 'Zoology');
      expect((await store.listCourses()).map((c) => c.name)).toEqual(['Physics', 'Zoology']);
      await expect(store.createCourse({ name: '   ' })).rejects.toMatchObject({ code: 'invalid' });
      await expect(store.createCourse({ name: 'x'.repeat(101) })).rejects.toMatchObject({ code: 'invalid' });
      await expect(store.renameCourse('nope', 'X')).rejects.toMatchObject({ code: 'not-found' });
    });

    it('deleting a class deletes everything of it, and nothing of another class', async () => {
      const { course, file } = await setUpClass();
      const [q] = await store.addQuestions(course.id, [choice('t1', 1, 'Which?', file.id)]);
      await store.savePageReading({ fileId: file.id, page: 2, fingerprint: { text: 't2', look: 'l2' }, pictureText: '', figures: [], kinds: ['diagram'], decorativeOnly: false, model: 'haiku' });
      await store.recordAttempt(attempt(course.id, [{ form: 'choice', questionId: q!.id, chosen: 2, ms: 1000 }]));
      await store.recordUsage({ courseId: course.id, kind: 'read', model: 'haiku', mode: null, tokensIn: 10, tokensOut: 5, ms: 100, at: T0.toISOString() });
      const other = await store.createCourse({ name: 'Other' });
      const otherFile = await store.addFile({ courseId: other.id, title: 'O', fileName: 'o.pdf', data: fakePdf(), pages: testPages(1) });
      await store.recordUsage({ courseId: other.id, kind: 'read', model: 'haiku', mode: null, tokensIn: 1, tokensOut: 1, ms: 1, at: T0.toISOString() });
      const before = (await store.changesSince(0)).length;

      await store.deleteCourse(course.id);
      expect(await store.getCourse(course.id)).toBeNull();
      expect(await store.listFiles(course.id)).toEqual([]);
      await expect(store.getFileData(file.id)).rejects.toMatchObject({ code: 'not-found' });
      await expect(store.getFilePages(file.id)).rejects.toMatchObject({ code: 'not-found' });
      expect(await store.listPageReadings(file.id)).toEqual([]);
      expect(await store.getTopicMap(course.id)).toBeNull();
      expect(await store.listQuestions(course.id)).toEqual([]);
      expect(await store.listAttempts(course.id)).toEqual([]);
      expect(await store.listUsage(course.id)).toEqual([]);
      // Each deleted record is in the change log, so other devices delete it too
      const deletes = (await store.changesSince(0)).slice(before).map((c) => `${c.entity}:${c.op}`);
      expect(deletes.sort()).toEqual(['attempt:delete', 'course:delete', 'file:delete', 'pageReading:delete', 'question:delete', 'topicMap:delete', 'usage:delete']);
      // The other class is untouched
      expect(await store.listFiles(other.id)).toHaveLength(1);
      expect(await store.getFileData(otherFile.id)).toBeInstanceOf(Uint8Array);
      expect(await store.listUsage()).toHaveLength(1);
    });
  });

  describe('files', () => {
    it('keeps a PDF’s bytes and pages; its title defaults to the file name', async () => {
      const course = await store.createCourse({ name: 'C' });
      const data = fakePdf('hello', 5_000);
      const pages = testPages(2);
      const file = await store.addFile({ courseId: course.id, title: ' ', fileName: 'Week 3.PDF', data, pages });
      expect(file).toMatchObject({ title: 'Week 3', fileName: 'Week 3.PDF', pageCount: 2, byteSize: 5_000 });
      expect(await store.getFileData(file.id)).toEqual(data);
      expect(await store.getFilePages(file.id)).toEqual(pages);
      expect((await store.renameFile(file.id, 'Bonds')).title).toBe('Bonds');
    });

    it('lists files in the order they were added, even when the clock doesn’t move (#221)', async () => {
      // Ids that count down, so a tie broken by id would list them backwards
      let next = 100;
      const own = await openStudyStore({ name: `box-order-${++counter}`, deps: { newId: () => `id-${--next}`, clock: () => T0 } });
      try {
        const course = await own.createCourse({ name: 'C' });
        const added: string[] = [];
        for (const title of ['one', 'two', 'three', 'four']) {
          added.push((await own.addFile({ courseId: course.id, title, fileName: `${title}.pdf`, data: fakePdf(), pages: testPages(1) })).id);
        }
        expect((await own.listFiles(course.id)).map((f) => f.id)).toEqual(added);
        expect((await own.listFiles(course.id)).map((f) => Date.parse(f.createdAt) - T0.getTime())).toEqual([0, 1, 2, 3]);
      } finally {
        own.close();
      }
    });

    it('refuses what isn’t a PDF, has no pages, pages out of order, or a page without a fingerprint', async () => {
      const course = await store.createCourse({ name: 'C' });
      const base = { courseId: course.id, title: 'T', fileName: 't.pdf', data: fakePdf(), pages: testPages(2) };
      await expect(store.addFile({ ...base, data: new TextEncoder().encode('not a pdf') })).rejects.toMatchObject({ code: 'invalid' });
      await expect(store.addFile({ ...base, data: new Uint8Array() })).rejects.toMatchObject({ code: 'invalid' });
      await expect(store.addFile({ ...base, pages: [] })).rejects.toMatchObject({ code: 'invalid' });
      await expect(store.addFile({ ...base, pages: testPages(2).reverse() })).rejects.toMatchObject({ code: 'invalid', message: expect.stringMatching(/out of order/) });
      const noPrint = testPages(1).map((p) => ({ ...p, fingerprint: undefined })) as never;
      await expect(store.addFile({ ...base, pages: noPrint })).rejects.toMatchObject({ code: 'invalid' });
      await expect(store.addFile({ ...base, courseId: 'nope' })).rejects.toMatchObject({ code: 'not-found' });
      expect(await store.listFiles(course.id)).toEqual([]);
    });

    it('deleting a file deletes its bytes, pages and readings, and nothing else', async () => {
      const { course, file } = await setUpClass();
      const other = await store.addFile({ courseId: course.id, title: 'Two', fileName: '2.pdf', data: fakePdf(), pages: testPages(1) });
      await store.savePageReading({ fileId: file.id, page: 1, fingerprint: { text: 't1', look: 'l1' }, pictureText: 'x', figures: [], kinds: ['text'], decorativeOnly: false, model: 'haiku' });
      await store.deleteFile(file.id);
      expect((await store.listFiles(course.id)).map((f) => f.id)).toEqual([other.id]);
      await expect(store.getFileData(file.id)).rejects.toMatchObject({ code: 'not-found', message: 'That file no longer exists.' });
      expect(await store.listPageReadings(file.id)).toEqual([]);
      expect(await store.getTopicMap(course.id)).not.toBeNull();
    });
  });

  describe('page readings', () => {
    it('one per page: a newer reading replaces the older; the page must exist', async () => {
      const { file } = await setUpClass();
      const reading = { fileId: file.id, page: 2, fingerprint: { text: 't2', look: 'l2' }, pictureText: '', figures: [{ label: 'Fig 1', description: 'A cell.' }], kinds: ['diagram' as const], decorativeOnly: false, model: 'haiku' };
      await store.savePageReading(reading);
      await store.savePageReading({ ...reading, model: 'sonnet' });
      expect((await store.listPageReadings(file.id)).map((r) => `${r.page}:${r.model}`)).toEqual(['2:sonnet']);
      await expect(store.savePageReading({ ...reading, page: 4 })).rejects.toMatchObject({ code: 'invalid' });
      await expect(store.savePageReading({ ...reading, kinds: ['smell' as never] })).rejects.toMatchObject({ code: 'invalid' });
    });
  });

  describe('the topic map', () => {
    it('counts versions, sorts topics by position, and keeps retired topics with what replaced them', async () => {
      const { course, file } = await setUpClass();
      const map = await store.saveTopicMap(course.id, {
        mode: 'incremental',
        topics: [topic('t3', 2, file.id, { mergedFrom: ['t1', 't2'] }), topic('t4', 0, file.id)],
        retired: [
          { id: 't1', name: 'Topic t1', replacedBy: ['t3'] },
          { id: 't2', name: 'Topic t2', replacedBy: ['t3'] },
        ],
        fileIds: [file.id],
      });
      expect(map.version).toBe(2);
      expect(map.topics.map((t) => t.id)).toEqual(['t4', 't3']);
      expect(map.retired).toEqual([
        { id: 't1', name: 'Topic t1', replacedBy: ['t3'], retiredAt: T0.toISOString() },
        { id: 't2', name: 'Topic t2', replacedBy: ['t3'], retiredAt: T0.toISOString() },
      ]);
      // A later mapping keeps the earlier retirements, and t3 keeps its lineage
      const again = await store.saveTopicMap(course.id, { mode: 'full', topics: map.topics, retired: [], fileIds: [file.id] });
      expect(again.version).toBe(3);
      expect(again.retired.map((r) => r.id)).toEqual(['t1', 't2']);
    });

    it('drops a topic (nothing in its place, #218) once its pages are gone, or in a full re-map', async () => {
      const { course, file } = await setUpClass(); // t1 and t2, from page 1 of Week 1
      const other = await store.addFile({ courseId: course.id, title: '', fileName: 'Week 2.pdf', data: fakePdf(), pages: testPages(2) });
      await store.saveTopicMap(course.id, {
        mode: 'incremental',
        topics: [topic('t1', 0, file.id), topic('t2', 1, file.id), topic('t3', 2, other.id, { sources: [{ fileId: other.id, page: 2 }] })],
        retired: [],
        fileIds: [file.id, other.id],
      });
      const drop = (mode: 'full' | 'incremental', id: string, keep: Topic[]) => store.saveTopicMap(course.id, { mode, topics: keep, retired: [{ id, name: `Topic ${id}`, replacedBy: [] }], fileIds: [file.id] });
      // While its file is there, an incremental mapping can't just drop it
      await expect(drop('incremental', 't3', [topic('t1', 0, file.id), topic('t2', 1, file.id)])).rejects.toMatchObject({ code: 'invalid' });
      // Its file deleted: dropped
      await store.deleteFile(other.id);
      const map = await drop('incremental', 't3', [topic('t1', 0, file.id), topic('t2', 1, file.id)]);
      expect(map.retired).toEqual([{ id: 't3', name: 'Topic t3', replacedBy: [], retiredAt: T0.toISOString() }]);
      // A full re-map may drop one whose pages are still there (it matched nothing)
      const full = await drop('full', 't2', [topic('t1', 0, file.id)]);
      expect(full.retired.map((r) => [r.id, r.replacedBy])).toEqual([['t3', []], ['t2', []]]);
      // A dropped id is never used again
      await expect(store.saveTopicMap(course.id, { mode: 'full', topics: [topic('t1', 0, file.id), topic('t2', 1, file.id)], retired: [], fileIds: [file.id] })).rejects.toMatchObject({ code: 'invalid' });
    });

    it('refuses a map that would lose or reuse a topic, or whose lineage doesn’t add up', async () => {
      const { course, file } = await setUpClass();
      const save = (input: Partial<TopicMapInput>) => store.saveTopicMap(course.id, { mode: 'full', topics: [topic('t1', 0, file.id), topic('t2', 1, file.id)], retired: [], fileIds: [file.id], ...input });
      const refused = async (input: Partial<TopicMapInput>, message: RegExp) => expect(save(input)).rejects.toMatchObject({ code: 'invalid', message: expect.stringMatching(message) });

      await refused({ topics: [topic('t1', 0, file.id), topic('t1', 1, file.id)] }, /Two topics have the id t1/);
      await refused({ topics: [topic('t1', 0, file.id), topic('t2', 0, file.id)] }, /same place/);
      await refused({ topics: [topic('t1', 0, file.id)] }, /t2 disappeared without being retired/);
      await refused({ mode: 'incremental', topics: [topic('t1', 0, file.id)], retired: [{ id: 't2', name: 'T2', replacedBy: [] }] }, /still has pages in this class’s files/);
      await refused({ topics: [topic('t1', 0, file.id)], retired: [{ id: 't2', name: 'T2', replacedBy: ['t9'] }] }, /doesn’t exist/);
      await refused({ retired: [{ id: 't2', name: 'T2', replacedBy: ['t1'] }] }, /still a current topic/);
      await refused({ topics: [topic('t1', 0, file.id), topic('t2', 1, file.id), topic('t5', 2, file.id)], retired: [{ id: 't9', name: 'T9', replacedBy: ['t1'] }] }, /wasn’t a topic/);
      await refused({ topics: [topic('t1', 0, file.id), topic('t2', 1, file.id), topic('t5', 2, file.id, { mergedFrom: ['t1'] })] }, /merges a topic that isn’t retired/);
      await refused({ topics: [topic('t1', 0, file.id), topic('t2', 1, file.id), topic('t5', 2, file.id, { splitFrom: 't2' })] }, /splits from a topic that isn’t retired/);
      await refused({ topics: [topic('t1', 0, file.id, { sources: [{ fileId: file.id, page: 4 }] }), topic('t2', 1, file.id)] }, /page 4/);
      await refused({ topics: [topic('t1', 0, file.id, { sources: [{ fileId: 'elsewhere', page: 1 }] }), topic('t2', 1, file.id)] }, /isn’t in this class/);
      await refused({ fileIds: ['elsewhere'] }, /isn’t in this class/);
      expect((await store.getTopicMap(course.id))!.version).toBe(1);

      // A split retires t2 into t5 and t6; t2 is never current again
      await save({ topics: [topic('t1', 0, file.id), topic('t5', 1, file.id, { splitFrom: 't2' }), topic('t6', 2, file.id, { splitFrom: 't2' })], retired: [{ id: 't2', name: 'T2', replacedBy: ['t5', 't6'] }] });
      await expect(store.saveTopicMap(course.id, { mode: 'full', topics: [topic('t1', 0, file.id), topic('t5', 1, file.id), topic('t6', 2, file.id), topic('t2', 3, file.id)], retired: [], fileIds: [file.id] })).rejects.toMatchObject({
        code: 'invalid',
        message: expect.stringMatching(/never used again/),
      });
    });
  });

  describe('practice questions', () => {
    it('adds checked questions in order, and refuses a batch with any bad one (none of it is kept)', async () => {
      const { course, file } = await setUpClass();
      const made = await store.addQuestions(course.id, [choice('t1', 1, 'First?', file.id), short('t2', 'Explain bonds.', file.id)]);
      expect(made.map((q) => [q.form, q.level, q.retiredAt, q.flag])).toEqual([
        ['choice', 1, null, null],
        ['short', 3, null, null],
      ]);
      expect((await store.listQuestions(course.id)).map((q) => q.question)).toEqual(['First?', 'Explain bonds.']);

      const refused = async (q: PracticeQuestionInput, message: RegExp) =>
        expect(store.addQuestions(course.id, [choice('t1', 2, 'A fine one?', file.id), q])).rejects.toMatchObject({ code: 'invalid', message: expect.stringMatching(message) });
      await refused(choice('t9', 1, 'Q?', file.id), /topic this class doesn’t have/);
      await refused(choice('t1', 4 as never, 'Q?', file.id), /level must be 1, 2 or 3/);
      await refused(choice('t1', 1, 'Q?', file.id, { options: ['a', 'b', 'c'] }), /exactly four options/);
      await refused(choice('t1', 1, 'Q?', file.id, { options: ['a', 'B', 'b', 'c'] }), /must all be different/);
      await refused(choice('t1', 1, 'Q?', file.id, { answer: 4 }), /one of its four options/);
      await refused(short('t1', 'Q?', file.id, { level: 2 }), /must be level 3/);
      await refused(short('t1', 'Q?', file.id, { points: [] }), /1 to 3 points/);
      await refused(short('t1', 'Q?', file.id, { points: ['a', 'b', 'c', 'd'] }), /1 to 3 points/);
      await refused(choice('t1', 1, 'Q?', file.id, { sources: [{ fileId: file.id, page: 9 }] }), /page 9/);
      await refused(choice('t1', 1, 'Q?', file.id, { variantOf: 'nope' }), /variant of a question that isn’t here/);
      await refused(choice('t1', 1, '  first ', file.id), /already in this class’s practice set/);
      await refused(choice('t1', 1, 'A FINE one', file.id), /already in this class’s practice set/); // repeated within the batch
      expect(await store.listQuestions(course.id)).toHaveLength(2);
      // A variant of one that's there is fine
      const [variant] = await store.addQuestions(course.id, [choice('t1', 1, 'First, again?', file.id, { variantOf: made[0]!.id })]);
      expect(variant!.variantOf).toBe(made[0]!.id);
    });

    it('refuses questions before the class has a map', async () => {
      const course = await store.createCourse({ name: 'C' });
      const file = await store.addFile({ courseId: course.id, title: 'T', fileName: 't.pdf', data: fakePdf(), pages: testPages(1) });
      await expect(store.addQuestions(course.id, [choice('t1', 1, 'Q?', file.id)])).rejects.toMatchObject({ code: 'invalid' });
    });

    it('a question retires only while another current, unflagged one covers its topic and level', async () => {
      const { course, file } = await setUpClass();
      const [a, b, other] = await store.addQuestions(course.id, [choice('t1', 1, 'A?', file.id), choice('t1', 1, 'B?', file.id), choice('t1', 2, 'C?', file.id)]);
      await expect(store.retireQuestion(other!.id)).rejects.toMatchObject({ code: 'invalid', message: expect.stringMatching(/last question at its level/) });
      // A flagged one doesn't count as cover
      await store.flagQuestion(b!.id, 'wrong-answer');
      await expect(store.retireQuestion(a!.id)).rejects.toMatchObject({ code: 'invalid' });
      await store.flagQuestion(b!.id, null);
      expect((await store.retireQuestion(a!.id)).retiredAt).toBe(T0.toISOString());
      // A retired one doesn't either
      await expect(store.retireQuestion(b!.id)).rejects.toMatchObject({ code: 'invalid' });
      // Retiring again changes nothing; an unknown flag is refused
      expect((await store.retireQuestion(a!.id)).retiredAt).toBe(T0.toISOString());
      await expect(store.flagQuestion(b!.id, 'boring' as never)).rejects.toMatchObject({ code: 'invalid' });
    });
  });

  describe('attempts', () => {
    it('the store marks multiple choice itself, and the score weighs each answer by its level', async () => {
      const { course, file } = await setUpClass();
      const [l1, l2, s3] = await store.addQuestions(course.id, [choice('t1', 1, 'One?', file.id), choice('t2', 2, 'Two?', file.id), short('t1', 'Three.', file.id)]);
      const a = await store.recordAttempt(
        attempt(course.id, [
          { form: 'choice', questionId: l1!.id, chosen: 2, ms: 4_000 }, // right (answer 2)
          { form: 'choice', questionId: l2!.id, chosen: 0, ms: -5 }, // wrong
          { form: 'short', questionId: s3!.id, typed: 'Something', mark: 1, feedback: 'Half there.', ms: 9e9 }, // 1 of 2
        ]),
      );
      expect(a.answers.map((x) => (x.form === 'choice' ? x.right : `${x.mark}/${x.outOf}`))).toEqual([true, false, '1/2']);
      expect(a.answers.map((x) => [x.topicId, x.level])).toEqual([
        ['t1', 1],
        ['t2', 2],
        ['t1', 3],
      ]);
      expect(a.answers.map((x) => x.ms)).toEqual([4_000, 0, 86_400_000]); // nonsense times made safe
      expect(a.right).toBe(1.5);
      expect(a.asked).toBe(3);
      expect(a.score).toBeCloseTo((1 * 1 + 2 * 0 + 3 * 0.5) / 6, 10);
      // A "right" from the screen is ignored
      const b = await store.recordAttempt(attempt(course.id, [{ form: 'choice', questionId: l2!.id, chosen: 0, ms: 1, right: true } as never]));
      expect(b.answers[0]).toMatchObject({ right: false });
      expect(b.score).toBe(0);
    });

    it('refuses answers that don’t fit their questions, and exam topics outside the class', async () => {
      const { course, file } = await setUpClass();
      const [c, s] = await store.addQuestions(course.id, [choice('t1', 1, 'One?', file.id), short('t1', 'Two.', file.id)]);
      const refused = async (input: AttemptInput, message: RegExp) => expect(store.recordAttempt(input)).rejects.toMatchObject({ code: 'invalid', message: expect.stringMatching(message) });
      const ok = { form: 'choice' as const, questionId: c!.id, chosen: 1 as const, ms: 1 };
      await refused(attempt(course.id, []), /at least one answer/);
      await refused(attempt(course.id, [{ ...ok, questionId: 'nope' }]), /isn’t in this class/);
      await refused(attempt(course.id, [ok, ok]), /only be answered once/);
      await refused(attempt(course.id, [{ ...ok, chosen: 4 as never }]), /one of the four options/);
      await refused(attempt(course.id, [{ ...ok, questionId: s!.id }]), /doesn’t match its question/);
      await refused(attempt(course.id, [{ form: 'short', questionId: s!.id, typed: '', mark: 3, feedback: '', ms: 1 }]), /from 0 to 2/);
      await refused(attempt(course.id, [{ form: 'short', questionId: s!.id, typed: '', mark: 0.5, feedback: '', ms: 1 }]), /whole number/);
      await refused(attempt(course.id, [ok], { profile: 'exam', examTopicIds: null }), /topics it covers/);
      await refused(attempt(course.id, [ok], { profile: 'exam', examTopicIds: ['t9'] }), /doesn’t have/);
      await refused(attempt(course.id, [ok], { examTopicIds: ['t1'] }), /Only an exam/);
      await refused(attempt(course.id, [ok], { finishedAt: '2026-12-12T17:00:00.000Z' }), /start and end/);
      await refused(attempt(course.id, [ok], { profile: 'test' as never }), /quiz or an exam/);
      expect(await store.listAttempts(course.id)).toEqual([]);

      const exam = await store.recordAttempt(attempt(course.id, [ok], { profile: 'exam', examTopicIds: ['t2', 't1', 't2'] }));
      expect(exam.examTopicIds).toEqual(['t2', 't1']);
    });

    it('lists oldest first by when they finished', async () => {
      const { course, file } = await setUpClass();
      const [q] = await store.addQuestions(course.id, [choice('t1', 1, 'One?', file.id)]);
      const answer = [{ form: 'choice' as const, questionId: q!.id, chosen: 2 as const, ms: 1 }];
      await store.recordAttempt(attempt(course.id, answer, { seed: 2, finishedAt: '2026-12-12T19:00:00.000Z' }));
      await store.recordAttempt(attempt(course.id, answer, { seed: 1, finishedAt: '2026-12-12T18:30:00.000Z' }));
      expect((await store.listAttempts(course.id)).map((a) => a.seed)).toEqual([1, 2]);
    });
  });

  describe('usage', () => {
    it('lists newest first, all or one class’s, and refuses an unknown job or a bad count', async () => {
      const usage = (at: string, courseId: string | null) => ({ courseId, kind: 'practice-set' as const, model: 'sonnet', mode: null, tokensIn: 100, tokensOut: 50, ms: 2_000, at });
      await store.recordUsage(usage('2026-12-12T10:00:00.000Z', 'c1'));
      await store.recordUsage(usage('2026-12-12T12:00:00.000Z', null));
      await store.recordUsage(usage('2026-12-12T11:00:00.000Z', 'c2'));
      expect((await store.listUsage()).map((u) => u.at.slice(11, 13))).toEqual(['12', '11', '10']);
      expect((await store.listUsage('c1')).map((u) => u.courseId)).toEqual(['c1']);
      await expect(store.recordUsage({ ...usage(T0.toISOString(), null), kind: 'chat' as never })).rejects.toMatchObject({ code: 'invalid' });
      await expect(store.recordUsage({ ...usage(T0.toISOString(), null), tokensIn: -1 })).rejects.toMatchObject({ code: 'invalid' });
      await expect(store.recordUsage({ ...usage('yesterday', null) })).rejects.toMatchObject({ code: 'invalid' });
    });
  });
});
