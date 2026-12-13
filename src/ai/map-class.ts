// Mapping a class into topics from the app (#203; docs/DESIGN.md "The black box", section 1): build the request from the
// store (each page's text with what its pictures hold added), ask the helper, save the class's next map, and keep a
// usage record (#208). This is the way that runs while the app is open (no account needed); background mapping sends
// the same request as map work.
//
// Which mode is a developer setting (DESIGN "Developer panel"), kept on this device: incremental unless full re-map is
// switched on. Without a map yet, every file is new, so the first mapping sends them all either way.
import type { BoxStore, FilePage, MapMode, PageReading, Topic, TopicMap, TopicMapInput } from '../types/box';
import type { AiBackend, MapTopicsRequest, SlideText } from './backend';
import { usageRecords } from './usage';

export const MAP_MODE_KEY = 'honed.dev.mapMode';
/** The helper's limit on a page's text (helper/mapping.mjs MAP_LIMITS.pageText); it shortens pages further itself. */
export const MAP_PAGE_TEXT = 20_000;

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;
const local = (): Storage | null => (typeof localStorage === 'undefined' ? null : localStorage);

/** This device's mapping mode for development: 'incremental' unless set to 'full'. */
export function getMapMode(storage: Storage | null = local()): MapMode {
  return storage?.getItem(MAP_MODE_KEY) === 'full' ? 'full' : 'incremental';
}

export function setMapMode(mode: MapMode, storage: Storage | null = local()): void {
  storage?.setItem(MAP_MODE_KEY, mode);
}

/** A page's text for mapping: its own text, then what the AI read in its pictures (as the helper does for questions). */
export function pageText(page: FilePage, reading?: PageReading): string {
  const parts = [page.text];
  if (reading && !reading.decorativeOnly) {
    if (reading.pictureText) parts.push(`[Text in the page's pictures]\n${reading.pictureText}`);
    for (const f of reading.figures) parts.push(`[${f.label || 'Figure'}] ${f.description}`);
  }
  return parts
    .filter((p) => p.trim())
    .join('\n')
    .slice(0, MAP_PAGE_TEXT);
}

/**
 * The request for mapping this class now, or null when there's nothing new to read (incremental, every file already
 * mapped). Full sends every file; incremental, the files the current map wasn't made from (or `fileIds`, if given).
 */
export async function buildMapRequest(store: BoxStore, courseId: string, mode: MapMode, fileIds?: string[]): Promise<MapTopicsRequest | null> {
  const files = await store.listFiles(courseId); // oldest first: upload order breaks ties in course order
  const map = await store.getTopicMap(courseId);
  const mapped = new Set(map?.fileIds ?? []);
  const wanted = new Set(fileIds ?? files.filter((f) => !mapped.has(f.id)).map((f) => f.id));
  const send = mode === 'full' ? files : files.filter((f) => wanted.has(f.id));
  if (send.length === 0) return null;
  const sent = await Promise.all(
    send.map(async (f) => {
      const [pages, readings] = await Promise.all([store.getFilePages(f.id), store.listPageReadings(f.id)]);
      const byPage = new Map(readings.map((r) => [r.page, r]));
      const text: SlideText[] = pages.map((p) => ({ page: p.page, text: pageText(p, byPage.get(p.page)) }));
      return { id: f.id, title: f.title, pages: text };
    }),
  );
  return { mode, files: sent, present: files.map((f) => f.id), existing: map?.topics ?? [] };
}

export type MapOutcome = { mapped: TopicMap } | { nothing: true };

/**
 * After a file is deleted (BoxStore.deleteFile, #218): the class's next map, made on the device with no AI, since it
 * only takes pages away. Each topic loses the deleted files' pages; a topic left with none is dropped (retired with no
 * replacement). Saved as an incremental map of the files left. Null when the map has no deleted file in it. Every
 * mapping calls it first, so the AI never sees a topic whose pages are gone.
 */
export async function dropDeleted(store: BoxStore, courseId: string): Promise<TopicMap | null> {
  const map = await store.getTopicMap(courseId);
  if (!map) return null;
  const present = new Set((await store.listFiles(courseId)).map((f) => f.id));
  if (map.fileIds.every((id) => present.has(id))) return null;
  const topics: Topic[] = [];
  const retired: TopicMapInput['retired'] = [];
  for (const t of map.topics) {
    const sources = t.sources.filter((s) => present.has(s.fileId));
    if (sources.length) topics.push({ ...t, sources }); // its lineage stays (#216)
    else retired.push({ id: t.id, name: t.name, replacedBy: [] });
  }
  return store.saveTopicMap(courseId, { mode: 'incremental', topics, retired, fileIds: map.fileIds.filter((id) => present.has(id)) });
}

/**
 * Maps the class now and saves its next map; keeps a usage record for every model the request used. Fails as the AI
 * fails (AiError), or with the store's StoreError if the map doesn't fit the class; the old map stays either way.
 */
export async function mapClass(
  store: BoxStore,
  ai: AiBackend,
  courseId: string,
  options: { mode?: MapMode; fileIds?: string[]; now?: () => Date; signal?: AbortSignal } = {},
): Promise<MapOutcome> {
  const mode = options.mode ?? getMapMode();
  const dropped = await dropDeleted(store, courseId);
  const request = await buildMapRequest(store, courseId, mode, options.fileIds);
  if (!request) return dropped ? { mapped: dropped } : { nothing: true };
  const { map, usage } = await ai.mapTopics(request, options.signal);
  // The cost counts even if the map is then refused: the tokens were spent
  const at = (options.now ?? (() => new Date()))().toISOString();
  for (const record of usageRecords(usage, { courseId, mode, at })) await store.recordUsage(record);
  return { mapped: await store.saveTopicMap(courseId, map) };
}
