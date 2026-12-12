// StudyStore's own rules against an in-memory IndexedDB (fake-indexeddb), with a fixed clock and
// counting ids: the device id, the change log, and writes one at a time. The black box's records themselves are
// tested in box.test.ts; encryption in encryption.test.ts.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CourseInput } from '../types/box';
import { openStudyStore, type StoreDeps, type StudyStore } from './store';
import { fakePdf, newDataKey, testKeyring, testPages } from './test-helpers';

const T0 = new Date('2026-11-18T18:00:00Z');
const course = (name: string): CourseInput => ({ name });

let name: string;
let store: StudyStore;
let counter = 0;

function fakeDeps(): Partial<StoreDeps> {
  let id = 0;
  return { newId: () => `id-${++id}`, clock: () => T0 };
}

// Every test runs twice: before encryption is set up (plain records) and encrypted (sealed
// records). The store must behave the same either way.
describe.each(['before setup (plain)', 'encrypted'] as const)('store, %s', (mode) => {
  beforeEach(async () => {
    name = `test-${++counter}`; // a fresh database per test
    store = await openStudyStore({ name, deps: fakeDeps() });
    if (mode === 'encrypted') {
      const key = await newDataKey();
      await store.setUp(await testKeyring(key), key);
    }
  });

  afterEach(() => store.close());

  describe('device id', () => {
    it('is made once and kept when the database is opened again', async () => {
      const first = store.deviceId();
      store.close();
      store = await openStudyStore({ name, deps: { newId: () => 'a-different-id' } });
      expect(store.deviceId()).toBe(first);
    });
  });

  describe('change log', () => {
    it('records every write in order, with the device, the time and whole records for puts', async () => {
      const c = await store.createCourse(course('CHEM 101'));
      const f = await store.addFile({ courseId: c.id, title: 'W1', fileName: 'w1.pdf', data: fakePdf(), pages: testPages(2) });
      await store.renameFile(f.id, 'Week 1');
      await store.renameCourse(c.id, 'CHEM 102');
      await store.deleteFile(f.id);
      await store.createCourse(course('BIO 110'));
      const log = await store.changesSince(0);
      expect(log.map((e) => `${e.entity}:${e.op}`)).toEqual(['course:put', 'file:put', 'file:put', 'course:put', 'file:delete', 'course:put']);
      expect(log.every((e) => e.deviceId === store.deviceId())).toBe(true);
      // The clock is frozen at T0: change times start there and still move forward, a millisecond each (#120),
      // so another device can always tell which of this device's changes came last
      expect(log.map((e) => Date.parse(e.at) - T0.getTime())).toEqual([0, 1, 2, 3, 4, 5]);
      expect(log[0]!.data).toEqual(c);
      expect(log[4]!.data).toBeNull(); // a delete logs no record
      expect(await store.latestChange()).toBe(log.at(-1)!.seq);
      expect((await store.changesSince(log[3]!.seq!)).map((e) => e.op)).toEqual(['delete', 'put']);
    });

    it('a refused write leaves no trace', async () => {
      await expect(store.createCourse(course(' '))).rejects.toMatchObject({ code: 'invalid' });
      await expect(store.renameCourse('nope', 'x')).rejects.toMatchObject({ code: 'not-found' });
      expect(await store.changesSince(0)).toEqual([]);
      expect(await store.latestChange()).toBe(0);
    });
  });

  describe('writes', () => {
    it('run one at a time: many at once all land, each logged once', async () => {
      const made = await Promise.all(Array.from({ length: 20 }, (_, i) => store.createCourse(course(`Class ${String(i).padStart(2, '0')}`))));
      expect(new Set(made.map((c) => c.id)).size).toBe(20);
      expect((await store.listCourses()).map((c) => c.name)).toEqual(made.map((c) => c.name));
      const log = await store.changesSince(0);
      expect(log.map((e) => e.entityId)).toEqual(made.map((c) => c.id)); // in the order they were asked for
    });

    it('two edits of one class at once both apply, the later one last', async () => {
      const c = await store.createCourse(course('A'));
      await Promise.all([store.renameCourse(c.id, 'B'), store.renameCourse(c.id, 'C')]);
      expect((await store.getCourse(c.id))!.name).toBe('C');
      expect((await store.changesSince(0)).filter((e) => e.op === 'put')).toHaveLength(3);
    });
  });
});
