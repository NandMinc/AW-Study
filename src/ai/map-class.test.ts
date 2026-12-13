// Mapping a class from the app (#203, src/ai/map-class.ts) against a real in-memory store and the fake AI: what's sent
// in each mode, ids kept across uploads, the map saved, usage kept, and nothing asked when nothing is new.
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { openStudyStore, type StudyStore } from '../db/store';
import { fakePdf, testPages } from '../db/test-helpers';
import type { Course, TopicMapInput } from '../types/box';
import { AiError } from './backend';
import { FakeAiBackend } from './fake';
import { buildMapRequest, dropDeleted, getMapMode, MAP_MODE_KEY, mapClass, pageText, setMapMode } from './map-class';

const NOW = () => new Date('2026-12-12T21:00:00Z');
let n = 0;
let store: StudyStore;
let ai: FakeAiBackend;
let course: Course;

beforeEach(async () => {
  // A clock that moves a second each time it's read: two uploads in the same millisecond would tie on createdAt, and
  // the store breaks that tie by random id (#221), which would make upload order (course order's tie-break) random
  let tick = Date.parse('2026-12-12T09:00:00Z');
  store = await openStudyStore({ name: `map-class-${++n}`, deps: { clock: () => new Date((tick += 1_000)) } });
  ai = new FakeAiBackend();
  course = await store.createCourse({ name: 'Chemistry' });
});

const upload = (fileName: string, pages = 3) => store.addFile({ courseId: course.id, title: '', fileName, data: fakePdf(fileName), pages: testPages(pages, (p) => `${fileName} page ${p} text`) });
const mapCalls = () => ai.calls.filter((c) => c.job === 'mapTopics').map((c) => (c as Extract<typeof c, { job: 'mapTopics' }>).request);

describe('mapping a class', () => {
  it('maps the first upload, saves the map and keeps what it cost', async () => {
    const week1 = await upload('Week 1.pdf');
    const outcome = await mapClass(store, ai, course.id, { mode: 'incremental', now: NOW });
    expect(outcome).toMatchObject({ mapped: { version: 1, mode: 'incremental', fileIds: [week1.id] } });
    const map = await store.getTopicMap(course.id);
    expect(map?.topics.map((t) => t.name)).toEqual(['Topic from Week 1']);
    expect(await store.listUsage(course.id)).toEqual([
      expect.objectContaining({ courseId: course.id, kind: 'map-topics', model: 'claude-sonnet-5-5', mode: 'incremental', tokensIn: 1_000, at: NOW().toISOString() }),
    ]);
  });

  it('incremental: sends only the new upload, with the existing topics, and keeps their ids', async () => {
    const week1 = await upload('Week 1.pdf');
    await mapClass(store, ai, course.id, { mode: 'incremental' });
    const first = (await store.getTopicMap(course.id))!.topics[0]!;
    const week2 = await upload('Week 2.pdf');
    await mapClass(store, ai, course.id, { mode: 'incremental' });
    const request = mapCalls()[1]!;
    expect(request.files.map((f) => f.id)).toEqual([week2.id]);
    expect(request.present).toEqual([week1.id, week2.id]);
    expect(request.existing.map((t) => t.id)).toEqual([first.id]);
    const map = (await store.getTopicMap(course.id))!;
    expect(map.version).toBe(2);
    expect(map.topics.map((t) => t.id)[0]).toBe(first.id);
    expect(map.topics).toHaveLength(2);
  });

  it('full: sends every file', async () => {
    const week1 = await upload('Week 1.pdf');
    await mapClass(store, ai, course.id, { mode: 'incremental', now: () => new Date('2026-12-12T20:00:00Z') });
    const week2 = await upload('Week 2.pdf');
    await mapClass(store, ai, course.id, { mode: 'full', now: NOW });
    expect(mapCalls()[1]!.files.map((f) => f.id)).toEqual([week1.id, week2.id]);
    expect((await store.getTopicMap(course.id))!.mode).toBe('full');
    expect((await store.listUsage(course.id)).map((u) => u.mode)).toEqual(['full', 'incremental']); // newest first
  });

  it('asks nothing when every file is already mapped (incremental), or when the class has no files', async () => {
    expect(await mapClass(store, ai, course.id, { mode: 'full' })).toEqual({ nothing: true });
    await upload('Week 1.pdf');
    await mapClass(store, ai, course.id, { mode: 'incremental' });
    expect(await mapClass(store, ai, course.id, { mode: 'incremental' })).toEqual({ nothing: true });
    expect(mapCalls()).toHaveLength(1);
  });

  it('sends the files named, when given', async () => {
    await upload('Week 1.pdf');
    const week2 = await upload('Week 2.pdf');
    const request = await buildMapRequest(store, course.id, 'incremental', [week2.id]);
    expect(request?.files.map((f) => f.id)).toEqual([week2.id]);
  });

  it('adds what a page’s pictures hold to its text, but not decoration', async () => {
    const week1 = await upload('Week 1.pdf', 2);
    const reading = { fileId: week1.id, figures: [{ label: 'Figure 2', description: 'An acetate ion.' }], kinds: ['chemistry' as const], model: 'claude-haiku-5-5' };
    await store.savePageReading({ ...reading, page: 1, fingerprint: { text: 't1', look: 'l1' }, pictureText: 'CH3COO−', decorativeOnly: false });
    await store.savePageReading({ ...reading, page: 2, fingerprint: { text: 't2', look: 'l2' }, pictureText: 'a logo', decorativeOnly: true });
    const request = (await buildMapRequest(store, course.id, 'full'))!;
    expect(request.files[0]!.pages[0]!.text).toBe("Week 1.pdf page 1 text\n[Text in the page's pictures]\nCH3COO−\n[Figure 2] An acetate ion.");
    expect(request.files[0]!.pages[1]!.text).toBe('Week 1.pdf page 2 text');
    expect(pageText({ page: 1, text: 'x'.repeat(30_000), sort: 'text', fingerprint: { text: '', look: '' } })).toHaveLength(20_000);
  });

  it('leaves the map as it was when the AI fails', async () => {
    await upload('Week 1.pdf');
    ai.failWith = 'limit';
    await expect(mapClass(store, ai, course.id, { mode: 'incremental' })).rejects.toThrow(AiError);
    expect(await store.getTopicMap(course.id)).toBeNull();
  });

  it('keeps the cost even when the store refuses the map', async () => {
    await upload('Week 1.pdf');
    const bad: TopicMapInput = { mode: 'full', topics: [], retired: [], fileIds: ['not-a-file'] };
    ai.mapTopics = async () => ({ map: bad, usage: [{ kind: 'map-topics', model: 'claude-sonnet-5-5', tokensIn: 5, tokensOut: 1, ms: 1, calls: 1 }] });
    await expect(mapClass(store, ai, course.id, { mode: 'full' })).rejects.toThrow();
    expect(await store.getTopicMap(course.id)).toBeNull();
    expect(await store.listUsage(course.id)).toHaveLength(1);
  });
});

describe('the mapping mode (a developer setting on this device)', () => {
  it('is incremental unless set to full', () => {
    const kept = new Map<string, string>();
    const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
    expect(getMapMode(storage)).toBe('incremental');
    setMapMode('full', storage);
    expect(kept.get(MAP_MODE_KEY)).toBe('full');
    expect(getMapMode(storage)).toBe('full');
    kept.set(MAP_MODE_KEY, 'sometimes');
    expect(getMapMode(storage)).toBe('incremental');
    expect(getMapMode(null)).toBe('incremental');
  });
});

describe('after a file is deleted (#218)', () => {
  it('drops its topics on the device, with no AI: retired with no replacement, the other topics untouched', async () => {
    const week1 = await upload('Week 1.pdf');
    const week2 = await upload('Week 2.pdf');
    await mapClass(store, ai, course.id, { mode: 'incremental' });
    const [t1, t2] = (await store.getTopicMap(course.id))!.topics;
    expect(await dropDeleted(store, course.id)).toBeNull(); // nothing deleted: nothing to do
    await store.deleteFile(week1.id);
    const calls = ai.calls.length;
    const outcome = await mapClass(store, ai, course.id, { mode: 'incremental' });
    expect(ai.calls.length).toBe(calls); // nothing new to read, so the AI isn't asked
    expect(outcome).toMatchObject({ mapped: { version: 2, mode: 'incremental', fileIds: [week2.id] } });
    const map = (await store.getTopicMap(course.id))!;
    expect(map.topics).toEqual([t2]);
    expect(map.retired).toEqual([expect.objectContaining({ id: t1!.id, name: t1!.name, replacedBy: [] })]);
  });

  it('a topic with pages in a file that’s left keeps them; the next upload’s mapping never sees the deleted pages', async () => {
    const week1 = await upload('Week 1.pdf');
    const week2 = await upload('Week 2.pdf');
    await mapClass(store, ai, course.id, { mode: 'incremental' });
    // One topic over both files, as a mapping might make it
    const both = (await store.getTopicMap(course.id))!.topics;
    const merged = { ...both[0]!, sources: [...both[0]!.sources, ...both[1]!.sources] };
    await store.saveTopicMap(course.id, { mode: 'full', topics: [merged], retired: [{ id: both[1]!.id, name: both[1]!.name, replacedBy: [merged.id] }], fileIds: [week1.id, week2.id] });
    await store.deleteFile(week1.id);
    await upload('Week 3.pdf');
    await mapClass(store, ai, course.id, { mode: 'incremental' });
    const sent = mapCalls().at(-1)!;
    expect(sent.existing.map((t) => t.id)).toEqual([merged.id]);
    expect(sent.existing[0]!.sources.every((s) => s.fileId === week2.id)).toBe(true);
    expect(sent.present).not.toContain(week1.id);
  });
});
