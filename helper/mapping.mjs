// Mapping a class's files into topics (#203; docs/DESIGN.md "The black box", section 1 "Topic map"). The `map` job:
// what it accepts, the fixed prompt, and how the reply becomes the class's next topic map (src/types/box.ts
// TopicMapInput), with stable ids and lineage. Nothing here runs anything.
//
// Claude never sees or copies real ids: files go as F1, F2… and existing topics as T1, T2…, and Claude names a new
// topic N1, N2…. The reply is translated back here, and new topics get their UUIDs here, so the device gets a map it
// can check and save as it stands.
//
// The two modes (DESIGN, section 1):
//   incremental: DATA.files holds only the new upload. Claude adds topics and merges existing ones; it can't split
//                or drop one, because it doesn't see the pages an existing topic came from.
//   full:        DATA.files holds all of the class's files. Claude may also rename, re-summarise, split and drop.
// Either way an existing topic the reply leaves out is kept where it was (a forgetful reply never loses progress),
// and a topic left with no pages in the class's files (its file was deleted) is dropped: retired with no replacement.
import { randomUUID } from 'node:crypto';
import { buildPrompt, InputError, ReplyError, replyObject } from './jobs.mjs';

export const MAP_LIMITS = {
  files: 100,
  pages: 2_000, // all files together
  pageText: 20_000, // characters per page as sent; shortened below before Claude sees it
  title: 200,
  topics: 400, // existing topics sent
  name: 120,
  summary: 600,
  hint: 60,
  /** Characters of page text Claude reads, all pages together (about 75,000 tokens). */
  budget: 300_000,
  /** Each page gets an equal share of the budget, within these. */
  minPerPage: 200,
  maxPerPage: 1_500,
};

/** Mapping needs judgement about lineage, and it's one request per upload: Sonnet (DESIGN "AI", models by difficulty). */
export const MAP_MODEL = 'claude-sonnet-5-5';
/** A whole class read at once takes longer than a quiz request. */
export const MAP_TIMEOUT_MS = 300_000;

const ID = /^[\w-]{1,64}$/;

const fail = (message) => {
  throw new InputError(message);
};
const bad = (message) => {
  throw new ReplyError(message);
};

function text(value, name, max, { empty = false } = {}) {
  if (typeof value !== 'string') fail(`${name} must be text.`);
  if (!empty && value.trim() === '') fail(`${name} can’t be empty.`);
  if (value.length > max) fail(`${name} is too long (at most ${max} characters).`);
  return value;
}

function id(value, name) {
  if (typeof value !== 'string' || !ID.test(value)) fail(`${name} must be an id (letters, digits, - and _).`);
  return value;
}

function sources(value, name) {
  if (!Array.isArray(value) || value.length === 0) fail(`${name} must list at least one page.`);
  return value.map((s, i) => {
    if (typeof s !== 'object' || s === null) fail(`${name}[${i}] must be a page.`);
    if (!Number.isInteger(s.page) || s.page < 1) fail(`${name}[${i}].page must be a page number.`);
    return { fileId: id(s.fileId, `${name}[${i}].fileId`), page: s.page };
  });
}

/** Checks a map request; gives it with the existing topics in course order. Throws InputError. */
export function validateMap(body) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) fail('The request must be a JSON object.');
  const mode = body.mode;
  if (mode !== 'full' && mode !== 'incremental') fail('mode must be "full" or "incremental".');
  if (!Array.isArray(body.files) || body.files.length === 0) fail('files must list at least one file.');
  if (body.files.length > MAP_LIMITS.files) fail(`files: at most ${MAP_LIMITS.files}.`);
  let pageCount = 0;
  const fileIds = new Set();
  const files = body.files.map((f, i) => {
    if (typeof f !== 'object' || f === null) fail(`files[${i}] must be a file.`);
    const fileId = id(f.id, `files[${i}].id`);
    if (fileIds.has(fileId)) fail(`files: ${fileId} is there twice.`);
    fileIds.add(fileId);
    if (!Array.isArray(f.pages) || f.pages.length === 0) fail(`files[${i}].pages must list its pages.`);
    pageCount += f.pages.length;
    if (pageCount > MAP_LIMITS.pages) fail(`files: at most ${MAP_LIMITS.pages} pages in all.`);
    const seen = new Set();
    const pages = f.pages.map((p, j) => {
      if (typeof p !== 'object' || p === null) fail(`files[${i}].pages[${j}] must be a page.`);
      if (!Number.isInteger(p.page) || p.page < 1 || p.page > 10_000) fail(`files[${i}].pages[${j}].page must be a page number.`);
      if (seen.has(p.page)) fail(`files[${i}]: page ${p.page} is there twice.`);
      seen.add(p.page);
      return { page: p.page, text: text(p.text, `files[${i}].pages[${j}].text`, MAP_LIMITS.pageText, { empty: true }) };
    });
    return { id: fileId, title: text(f.title, `files[${i}].title`, MAP_LIMITS.title), pages };
  });
  // Every file the class has now: an existing topic's pages in any other file are gone (the file was deleted)
  const present = body.present === undefined || body.present === null ? [...fileIds] : body.present;
  if (!Array.isArray(present) || present.length > 2 * MAP_LIMITS.files) fail('present must list the class’s files.');
  const presentIds = present.map((p, i) => id(p, `present[${i}]`));
  for (const f of fileIds) if (!presentIds.includes(f)) fail(`present must include every file sent (${f} is missing).`);
  if (mode === 'full' && presentIds.length !== fileIds.size) fail('A full re-map sends every one of the class’s files.');

  const existing = body.existing ?? [];
  if (!Array.isArray(existing) || existing.length > MAP_LIMITS.topics) fail(`existing: at most ${MAP_LIMITS.topics} topics.`);
  const topicIds = new Set();
  const topics = existing.map((t, i) => {
    if (typeof t !== 'object' || t === null) fail(`existing[${i}] must be a topic.`);
    const topicId = id(t.id, `existing[${i}].id`);
    if (topicIds.has(topicId)) fail(`existing: ${topicId} is there twice.`);
    topicIds.add(topicId);
    if (!Number.isInteger(t.position)) fail(`existing[${i}].position must be a whole number.`);
    if (typeof t.difficulty !== 'number' || !(t.difficulty >= 0 && t.difficulty <= 1)) fail(`existing[${i}].difficulty must be from 0 to 1.`);
    return {
      id: topicId,
      name: text(t.name, `existing[${i}].name`, MAP_LIMITS.name),
      summary: text(t.summary, `existing[${i}].summary`, MAP_LIMITS.summary),
      position: t.position,
      positionHint: text(t.positionHint ?? '', `existing[${i}].positionHint`, MAP_LIMITS.hint, { empty: true }),
      difficulty: t.difficulty,
      sources: sources(t.sources, `existing[${i}].sources`),
    };
  });
  topics.sort((a, b) => a.position - b.position);
  return { mode, files, present: presentIds, existing: topics };
}

/** A page's text as Claude reads it: spaces collapsed, cut to its share of the budget. Empty pages are left out. */
export function condense(files, budget = MAP_LIMITS.budget) {
  const total = files.reduce((n, f) => n + f.pages.filter((p) => p.text.trim()).length, 0);
  const share = Math.max(MAP_LIMITS.minPerPage, Math.min(MAP_LIMITS.maxPerPage, Math.floor(budget / Math.max(1, total))));
  return files.map((f) => ({
    ...f,
    pages: f.pages
      .map((p) => ({ page: p.page, text: p.text.replace(/\s+/g, ' ').trim() }))
      .filter((p) => p.text)
      .map((p) => ({ page: p.page, text: p.text.length > share ? `${p.text.slice(0, share)}…` : p.text })),
  }));
}

/** "3-5, 9" from [3, 4, 5, 9]. */
function ranges(pages) {
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < sorted.length; i++) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    out.push(i === j ? `${sorted[i]}` : `${sorted[i]}-${sorted[j]}`);
    i = j;
  }
  return out.join(', ');
}

/** The keys Claude sees: F1… for the files sent, T1… for the existing topics in course order. */
function keysFor(input) {
  const fileKey = new Map(input.files.map((f, i) => [f.id, `F${i + 1}`]));
  const topicKey = new Map(input.existing.map((t, i) => [t.id, `T${i + 1}`]));
  return { fileKey, topicKey };
}

const COMMON = [
  'You keep the list of topics a student must learn for one class, worked out from the class\'s files in DATA.files (each has a key such as "F1", a title, and its pages, each with a page number and its text, sometimes shortened).',
  'A topic is one idea, method or body of knowledge that a handful of quiz questions can test. Most cover 2 to 15 pages; keep topics of similar size, so a 50-page lecture usually holds 3 to 8. Don\'t make topics of pages that teach nothing: title, agenda or contents, learning objectives, section dividers, summary or recap, "questions?", references or credits.',
  'List the topics in the order the course teaches them. Work that out from the files\' titles first ("Week 4", "Lecture 7", "Chapter 2"), then the order inside each file, and use the order of DATA.files only to break ties. Give each topic "hint": the words its place came from (such as "Week 4"), or "" if it came from order alone.',
  'Give each topic "difficulty": from 0 (easiest) to 1 (hardest), for a student of this course.',
  'Give each topic "sources": the pages it comes from, as [{"file": "F1", "pages": [3, 4, 5]}], only pages of DATA.files.',
  'Write "name" as a short title a student recognises (at most 8 words) and "summary" as one or two sentences on what it covers.',
  'DATA.existing lists the topics already found, each with a key such as "T1", in course order. The student\'s progress is attached to them, so reuse an existing topic\'s key whenever a topic is the same one, even if you would name it a little differently. A topic that isn\'t one of them gets a new key: "N1", "N2" and so on.',
  'Merge existing topics only when they are really the same topic: list the topic that stays, with "from": [the keys merged into it], and don\'t list the merged ones.',
];

const INCREMENTAL = [
  'DATA.files holds only the files just added. The existing topics came from files you can\'t see.',
  'List every topic, existing and new, in course order, placing the new ones among the existing ones where they belong.',
  'For an existing topic the new files add nothing to, give only {"key": "T3"}. For one they add to, give {"key": "T3", "sources": [only its pages in the new files]}.',
  'Reply with: {"topics": [{"key": string, "name": string, "summary": string, "hint": string, "difficulty": number, "sources": [{"file": string, "pages": [numbers]}], "from": [keys]}]}. "name", "summary", "hint" and "difficulty" are needed for new topics only; "from" only when merging.',
];

const FULL = [
  'DATA.files holds all of the class\'s files, so you see everything every topic came from. Map the whole class again from them.',
  'List every topic in course order, with all of its sources. You may improve an existing topic\'s name and summary.',
  'Split an existing topic only when it covers too much for one topic: give each part a new key and "splitFrom": the key it came from, and don\'t list the split one. An existing topic that no longer matches anything in the files goes in "dropped".',
  'Reply with: {"topics": [{"key": string, "name": string, "summary": string, "hint": string, "difficulty": number, "sources": [{"file": string, "pages": [numbers]}], "from": [keys], "splitFrom": key}], "dropped": [keys]}. "from" only when merging, "splitFrom" only when splitting.',
];

/** The prompt for a map request (checked by validateMap). */
export function mapPrompt(input, nonce) {
  const { fileKey, topicKey } = keysFor(input);
  const data = {
    files: condense(input.files).map((f) => ({ key: fileKey.get(f.id), title: f.title, pages: f.pages })),
    existing: input.existing.map((t) => ({
      key: topicKey.get(t.id),
      name: t.name,
      summary: t.summary,
      hint: t.positionHint,
      // Where it came from, in the files Claude can see; the others are only counted
      pages: input.files
        .filter((f) => t.sources.some((s) => s.fileId === f.id))
        .map((f) => `${fileKey.get(f.id)} ${ranges(t.sources.filter((s) => s.fileId === f.id).map((s) => s.page))}`)
        .join('; '),
      otherPages: t.sources.filter((s) => !fileKey.has(s.fileId)).length,
    })),
  };
  return buildPrompt([...COMMON, ...(input.mode === 'full' ? FULL : INCREMENTAL)].join('\n'), data, nonce);
}

const sameRef = (a, b) => a.fileId === b.fileId && a.page === b.page;
function addRefs(into, refs) {
  for (const r of refs) if (!into.some((x) => sameRef(x, r))) into.push(r);
  return into;
}

/**
 * Turns Claude's reply into the class's next map (src/types/box.ts TopicMapInput): { mode, topics, retired, fileIds }.
 * Throws ReplyError when the reply can't be used (the helper asks once more).
 * @param {string} reply
 * @param {ReturnType<typeof validateMap>} input
 * @param {() => string} [newId]  (tests)
 */
export function checkMap(reply, input, newId = randomUUID) {
  const value = replyObject(reply);
  if (!Array.isArray(value.topics) || value.topics.length === 0) bad('No topics.');
  const full = input.mode === 'full';
  const { fileKey, topicKey } = keysFor(input);
  const fileOf = new Map([...fileKey].map(([fileId, k]) => [k, fileId]));
  const pagesOf = new Map(input.files.map((f) => [f.id, new Set(f.pages.map((p) => p.page))]));
  const existingOf = new Map(input.existing.map((t) => [topicKey.get(t.id), t]));
  const present = new Set(input.present);

  const refsIn = (list, which) => {
    if (list === undefined || list === null) return [];
    if (!Array.isArray(list)) bad(`${which}: sources must be a list.`);
    const out = [];
    for (const s of list) {
      if (typeof s !== 'object' || s === null || !Array.isArray(s.pages)) bad(`${which}: a source needs "file" and "pages".`);
      const fileId = fileOf.get(s.file);
      if (!fileId) bad(`${which}: names a file that wasn't given.`);
      // A page that wasn't sent is left out rather than failing the whole map
      for (const page of s.pages) if (Number.isInteger(page) && pagesOf.get(fileId).has(page)) addRefs(out, [{ fileId, page }]);
    }
    return out;
  };
  const words = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, max) : null);
  const difficultyOf = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : null);
  const keysIn = (v, which) => {
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v) || !v.every((k) => typeof k === 'string')) bad(`${which} must be a list of keys.`);
    return v;
  };

  // 1. Read each entry
  const entries = [];
  const listed = new Set();
  for (const [i, t] of value.topics.entries()) {
    const which = `Topic ${i + 1}`;
    if (typeof t !== 'object' || t === null || typeof t.key !== 'string' || !t.key) bad(`${which} has no key.`);
    if (listed.has(t.key)) bad(`${which}: ${t.key} is listed twice.`);
    listed.add(t.key);
    const old = existingOf.get(t.key) ?? null;
    if (!old && /^T\d+$/.test(t.key)) bad(`${which}: ${t.key} isn't an existing topic.`);
    const from = keysIn(t.from, `${which}'s "from"`);
    for (const k of from) if (!existingOf.has(k) || k === t.key) bad(`${which} merges ${k}, which isn't another existing topic.`);
    // Splitting needs the pages an existing topic came from, which an incremental map doesn't send
    let splitFrom = full && typeof t.splitFrom === 'string' && t.splitFrom ? t.splitFrom : null;
    if (splitFrom !== null && !existingOf.has(splitFrom)) bad(`${which} is split from ${splitFrom}, which isn't an existing topic.`);
    if (old) splitFrom = null;
    const entry = {
      key: t.key,
      old,
      name: words(t.name, MAP_LIMITS.name),
      summary: words(t.summary, MAP_LIMITS.summary),
      hint: typeof t.hint === 'string' ? t.hint.trim().slice(0, MAP_LIMITS.hint) : null,
      difficulty: difficultyOf(t.difficulty),
      given: refsIn(t.sources, which),
      from,
      splitFrom,
    };
    if (!old && (!entry.name || !entry.summary)) bad(`${which} is new but has no name or summary.`);
    entries.push(entry);
  }

  // 2. What happened to each existing topic
  const mergedInto = new Map(); // existing key -> the entry it went into
  for (const e of entries) {
    for (const k of e.from) {
      if (listed.has(k)) bad(`${k} is both listed and merged.`);
      if (mergedInto.has(k)) bad(`${k} is merged into two topics.`);
      mergedInto.set(k, e);
    }
  }
  const splitInto = new Map(); // existing key -> its parts
  for (const e of entries) {
    if (e.splitFrom === null) continue;
    if (listed.has(e.splitFrom)) {
      e.splitFrom = null; // the topic stays as it was; this is simply a new one
      continue;
    }
    if (mergedInto.has(e.splitFrom)) bad(`${e.splitFrom} is both merged and split.`);
    splitInto.set(e.splitFrom, [...(splitInto.get(e.splitFrom) ?? []), e]);
  }
  const dropped = new Set();
  if (full) {
    for (const k of keysIn(value.dropped, '"dropped"')) {
      if (!existingOf.has(k) || listed.has(k) || mergedInto.has(k) || splitInto.has(k)) bad(`"dropped" names ${k}, which is still in use.`);
      dropped.add(k);
    }
  }

  // 3. Existing topics the reply forgot are kept, after the nearest earlier existing topic that's still listed
  for (const [index, old] of input.existing.entries()) {
    const k = topicKey.get(old.id);
    if (listed.has(k) || mergedInto.has(k) || splitInto.has(k) || dropped.has(k)) continue;
    const entry = { key: k, old, name: null, summary: null, hint: null, difficulty: null, given: [], from: [], splitFrom: null };
    let at = 0;
    for (let j = index - 1; j >= 0; j--) {
      const before = entries.findIndex((e) => e.old === input.existing[j]);
      if (before >= 0) {
        at = before + 1;
        break;
      }
    }
    entries.splice(at, 0, entry);
    listed.add(k);
  }

  // 4. Each topic's pages, keeping only pages of files the class still has
  const keep = (refs) => refs.filter((r) => present.has(r.fileId));
  for (const e of entries) {
    const merged = e.from.map((k) => existingOf.get(k));
    if (full) {
      // Every file was sent, so what Claude gave is the whole story; a topic it gave no pages keeps its old ones
      e.sources = e.given.length ? e.given : keep(e.old?.sources ?? []);
      if (!e.given.length) for (const m of merged) addRefs(e.sources, keep(m.sources));
    } else {
      e.sources = addRefs(keep(e.old?.sources ?? []), e.given);
      for (const m of merged) addRefs(e.sources, keep(m.sources));
    }
    if (e.sources.length === 0 && !e.old) bad(`${e.key} is new but has no pages from the files.`);
  }
  // A split's parts all need pages; a part without any takes its parent's
  for (const [k, parts] of splitInto) for (const p of parts) if (!p.sources.length) p.sources = keep(existingOf.get(k).sources);

  // 5. Ids, lineage and the retired list
  const retired = [];
  const idOf = new Map();
  for (const e of entries) idOf.set(e, e.old ? e.old.id : newId());
  const current = [];
  for (const e of entries) {
    // An existing topic left with no pages in the class's files (its file was deleted) is dropped
    if (e.sources.length === 0) {
      dropped.add(e.key);
      continue;
    }
    current.push(e);
  }
  if (current.length === 0) bad('No topics left with pages in the class’s files.');
  for (const [k, e] of mergedInto) retired.push({ id: existingOf.get(k).id, name: existingOf.get(k).name, replacedBy: [idOf.get(e)] });
  for (const [k, parts] of splitInto) retired.push({ id: existingOf.get(k).id, name: existingOf.get(k).name, replacedBy: parts.map((p) => idOf.get(p)) });
  for (const k of dropped) retired.push({ id: existingOf.get(k).id, name: existingOf.get(k).name, replacedBy: [] });

  const topics = current.map((e, position) => ({
    id: idOf.get(e),
    name: e.name ?? e.old.name,
    summary: e.summary ?? e.old.summary,
    position,
    positionHint: e.hint ?? e.old?.positionHint ?? '',
    difficulty: e.difficulty ?? e.old?.difficulty ?? 0.5,
    sources: e.sources,
    mergedFrom: e.from.map((k) => existingOf.get(k).id),
    splitFrom: e.splitFrom === null ? null : existingOf.get(e.splitFrom).id,
  }));
  return { mode: input.mode, topics, retired, fileIds: [...input.present] };
}

/** The `map` job, in the shape of helper/jobs.mjs JOBS, with its own model and time limit. */
export const MAP_JOB = {
  model: MAP_MODEL,
  timeoutMs: MAP_TIMEOUT_MS,
  validate: validateMap,
  prompt: (input) => mapPrompt(input),
  check: (text, input) => checkMap(text, input),
};
