// Practice sets (#204; docs/DESIGN.md "The black box", sections 2 and 5): which topics need questions, the request that
// writes them, and turning what comes back into the store's practice questions. Shared by both ways of writing them:
// now, while the app is open (writePracticeNow), and in the background for an account (./work.ts).
//
// A topic's pages can come from several files, so they go to the AI numbered 1, 2, 3… in the order of the topic's
// sources, and come back as page references through that same list (kept in the request, or in the job's sealed note).
//
// Which topics: a topic's first set is written when it comes within the frontier's lookahead (src/box/frontier.ts,
// LOOKAHEAD: the next not-started topics in course order, those coming in now first), so sets are written only as far
// ahead as the student has got, never a whole term at once. Topics chosen for an exam that have no questions yet come
// first (`priority`, #210). A refill follows a quiz: a level with fewer unseen questions than PRACTICE.refillBelow gets
// more, as variants of questions already seen. Nothing is retired here, so a topic never loses a level it had (the
// coverage rule).
//
// "Needed by" (the helper's queue order, soonest first, and when it skips waiting for the next batch): now for an exam's
// topic or one the frontier brings in now (the next quiz probes it); a refill by its topic's next review (FSRS's due
// date, now if that's past); null for the rest of the lookahead (the next batch is soon enough).
import { questionKey } from '../db/box';
import { frontier } from '../box/frontier';
import { replay } from '../box/learner';
import { deviceTimeZone } from '../lib/studyDay';
import { PRACTICE } from '../box/rules';
import { drawPagePng } from '../reading/scan';
import type { Attempt, BoxStore, FilePage, Level, PageReading, PageRef, PracticeQuestion, PracticeQuestionInput, ReadingKind, Topic, TopicMap } from '../types/box';
import { openPdf } from '../viewer/pdf';
import type { AiBackend, MadeQuestion, MakeQuestionsRequest, QuestionMix, SlideText } from './backend';
import { pageText } from './map-class';
import { usageRecords, type HelperUsage } from './usage';

/** What one topic needs written. */
export interface PracticeNeed {
  topicId: string;
  reason: 'first' | 'refill';
  mix: QuestionMix;
  /** For a refill: by level, the seen questions the new ones are variants of, oldest first. */
  variantOf: Record<Level, string[]>;
  /** When the questions are needed (an ISO time), or null when the next batch is soon enough. */
  neededBy: string | null;
}

/** When practice is looked at: now, the student's time zone (the frontier's daily cap), and topics wanted first. */
export interface PracticeWhen {
  now: Date;
  timeZone: string;
  /** Topics to write first, soonest (an exam's chosen topics with no questions yet, #210). */
  priority?: string[];
}

const LEVELS: Level[] = [1, 2, 3];
const noVariants = (): Record<Level, string[]> => ({ 1: [], 2: [], 3: [] });
/** Questions a quiz may still ask: not retired, not flagged in the quality check. */
const live = (q: PracticeQuestion) => q.retiredAt === null && q.flag === null;
const total = (mix: QuestionMix) => mix.choice[0] + mix.choice[1] + mix.choice[2] + mix.short;

/**
 * Which topics need questions written, and how many of each level: first sets (priority topics, then the frontier's
 * lookahead), then refills.
 */
export function practiceNeeds(map: TopicMap | null, questions: PracticeQuestion[], attempts: Attempt[], when: PracticeWhen): PracticeNeed[] {
  if (!map) return [];
  const now = when.now.toISOString();
  const byTopic = new Map<string, PracticeQuestion[]>();
  for (const q of questions.filter(live)) byTopic.set(q.topicId, [...(byTopic.get(q.topicId) ?? []), q]);
  const seen = new Set(attempts.flatMap((a) => a.answers.map((x) => x.questionId)));
  const topics = [...map.topics].sort((a, b) => a.position - b.position);

  const states = replay(map, attempts, when.now);
  const f = frontier(map, states, when.now, when.timeZone);
  const inMap = new Set(map.topics.map((t) => t.id));
  const soon = new Set([...(when.priority ?? []), ...f.introduce]);
  const first: PracticeNeed[] = [...new Set([...(when.priority ?? []).filter((id) => inMap.has(id)), ...f.lookahead])]
    .filter((id) => !byTopic.has(id))
    .map((id) => ({ topicId: id, reason: 'first', mix: { choice: [...PRACTICE.choice], short: PRACTICE.short }, variantOf: noVariants(), neededBy: soon.has(id) ? now : null }));

  const dueOf = new Map(states.map((s) => [s.topicId, s.card?.due ?? null]));

  const refill: PracticeNeed[] = [];
  for (const t of topics) {
    const qs = byTopic.get(t.id);
    if (!qs) continue;
    const choice: [number, number, number] = [0, 0, 0];
    const variantOf = noVariants();
    for (const level of LEVELS) {
      const at = qs.filter((q) => q.level === level);
      const unseen = at.filter((q) => !seen.has(q.id)).length;
      if (unseen >= PRACTICE.refillBelow) continue;
      // Back up to the level's starting count (level 3's short answer included), as multiple choice
      const target = PRACTICE.choice[level - 1]! + (level === 3 ? PRACTICE.short : 0);
      choice[level - 1] = Math.max(target - unseen, PRACTICE.refillBelow - unseen);
      variantOf[level] = at.filter((q) => seen.has(q.id)).map((q) => q.id);
    }
    const due = dueOf.get(t.id) ?? null;
    if (choice.some((n) => n > 0)) refill.push({ topicId: t.id, reason: 'refill', mix: { choice, short: 0 }, variantOf, neededBy: due === null ? null : due < now ? now : due });
  }
  return [...first, ...refill];
}

/** One of a topic's pages, as it's sent: its reference, its text with its pictures' readings, its fingerprint. */
export interface PracticePage {
  ref: PageRef;
  text: string;
  fingerprint: { text: string; look: string };
  /** A page whose pictures want a strong read before questions are written (needsStrongRead), and its own text. */
  hard: boolean;
  plain: string;
}

/** What a page's pictures hold that Haiku isn't enough for (helper/reading.mjs HARD_KINDS, the model test #155). */
export const HARD_KINDS: readonly ReadingKind[] = ['chemistry', 'graph', 'maths', 'circuit'];
export const STRONG_MODEL = 'claude-sonnet-5-5';

/**
 * Whether a page's pictures should be read (again) before its questions are written (DESIGN section 5): a picture page
 * not read yet, or one Haiku read that holds hard content. Sonnet's readings, decoration and text pages need nothing.
 */
export function needsStrongRead(page: FilePage, reading?: PageReading): boolean {
  if (page.sort !== 'pictures') return false;
  if (!reading) return true;
  return reading.model !== STRONG_MODEL && !reading.decorativeOnly && reading.kinds.some((k) => HARD_KINDS.includes(k));
}

/** Draws the hard pages as pictures, by index into `pages`. A page that can't be drawn (no PDF here) is left out. */
export async function drawHardPages(store: BoxStore, pages: PracticePage[]): Promise<Map<number, Uint8Array>> {
  const out = new Map<number, Uint8Array>();
  const byFile = new Map<string, number[]>();
  pages.forEach((p, i) => p.hard && byFile.set(p.ref.fileId, [...(byFile.get(p.ref.fileId) ?? []), i]));
  for (const [fileId, indexes] of byFile) {
    let pdf: Awaited<ReturnType<typeof openPdf>> | null = null;
    try {
      pdf = await openPdf(await store.getFileData(fileId));
      for (const i of indexes) {
        try {
          out.set(i, await drawPagePng(pdf.doc, pages[i]!.ref.page));
        } catch {
          // This page couldn't be drawn: it goes with what was read before
        }
      }
    } catch {
      // The PDF isn't on this device (or won't open): its pages go with what was read before
    } finally {
      await pdf?.close();
    }
  }
  return out;
}

/** The pages as they go once the hard ones are drawn: a drawn page carries only its own text (the AI reads the rest). */
export function withPictures(pages: PracticePage[], images: Map<number, Uint8Array>): PracticePage[] {
  return pages.map((p, i) => (images.has(i) ? { ...p, text: p.plain } : p));
}

/** The helper's limits on the text a job's pages carry (helper/jobs.mjs LIMITS): characters a page and in all. */
export const PAGE_TEXT = 8_000;
export const TOTAL_TEXT = 120_000;

/** A topic's pages in the order of its sources (at most PRACTICE.maxPages, within the helper's text limits). */
export function topicPages(store: BoxStore, topic: Topic): Promise<PracticePage[]> {
  return sourcePages(store, topic.sources.slice(0, PRACTICE.maxPages), { pageText: PAGE_TEXT, totalText: TOTAL_TEXT });
}

/**
 * These pages with their text and pictures' readings, in order, until the text would pass `totalText` (each page cut
 * at `pageText`). A page that's gone (its file deleted) is left out. Also what Ask Claude sends (./ask.ts, #207).
 */
export async function sourcePages(store: BoxStore, refs: PageRef[], limits: { pageText: number; totalText: number }): Promise<PracticePage[]> {
  const out: PracticePage[] = [];
  const files = new Map<string, { pages: Map<number, FilePage>; readings: Map<number, PageReading> }>();
  let used = 0;
  for (const ref of refs) {
    let file = files.get(ref.fileId);
    if (!file) {
      try {
        const [pages, readings] = await Promise.all([store.getFilePages(ref.fileId), store.listPageReadings(ref.fileId)]);
        file = { pages: new Map(pages.map((p) => [p.page, p])), readings: new Map(readings.map((r) => [r.page, r])) };
      } catch {
        file = { pages: new Map(), readings: new Map() }; // the file was deleted: its pages are gone
      }
      files.set(ref.fileId, file);
    }
    const page = file.pages.get(ref.page);
    if (!page) continue;
    const reading = file.readings.get(ref.page);
    const text = pageText(page, reading).slice(0, limits.pageText);
    if (used + text.length > limits.totalText) break;
    used += text.length;
    out.push({ ref, text, fingerprint: page.fingerprint, hard: needsStrongRead(page, reading), plain: page.text.slice(0, limits.pageText) });
  }
  return out;
}

/** The questions request for a need: the pages numbered 1… in order, and the topic's questions to avoid repeating. */
export function practiceRequest(pages: PracticePage[], need: PracticeNeed, existing: PracticeQuestion[]): MakeQuestionsRequest {
  const slides: SlideText[] = pages.map((p, i) => ({ page: i + 1, text: p.text }));
  const avoid = existing.filter((q) => q.topicId === need.topicId).map((q) => q.question).slice(-PRACTICE.avoid);
  return { pages: slides, count: total(need.mix), mix: need.mix, avoid };
}

/**
 * What came back, as the store's practice questions: each page number back to its reference, the topic and, for a
 * refill, the question it's a variant of (paired by level, oldest first). Repeats of the class's questions, or of each
 * other, are left out (the store refuses a batch with one).
 */
export function toQuestionInputs(made: (MadeQuestion & { model?: string })[], topicId: string, refs: PageRef[], variantOf: Record<Level, string[]>, existing: PracticeQuestion[]): PracticeQuestionInput[] {
  const seen = new Set(existing.map((q) => questionKey(q.question)));
  const pairs: Record<Level, string[]> = { 1: [...variantOf[1]], 2: [...variantOf[2]], 3: [...variantOf[3]] };
  const out: PracticeQuestionInput[] = [];
  for (const q of made) {
    const ref = refs[q.page - 1];
    const key = questionKey(q.question);
    if (!ref || seen.has(key)) continue;
    seen.add(key);
    const common = { topicId, level: q.level, question: q.question, explanation: q.explanation, sources: [ref], variantOf: pairs[q.level].shift() ?? null };
    out.push(q.form === 'short' ? { ...common, form: 'short', level: 3, points: q.points } : { ...common, form: 'choice', options: q.options, answer: q.answer });
  }
  return out;
}

/**
 * Writes the practice sets the class needs now, while the app is open (no account needed), one topic at a time.
 * Gives how many questions were added. Fails as the AI fails (AiError); what was added before that stays.
 */
export async function writePracticeNow(store: BoxStore, ai: AiBackend, courseId: string, options: { now?: () => Date; timeZone?: string; priority?: string[]; signal?: AbortSignal } = {}): Promise<number> {
  const now = options.now ?? (() => new Date());
  const map = await store.getTopicMap(courseId);
  let added = 0;
  const when = { now: now(), timeZone: options.timeZone ?? deviceTimeZone(), priority: options.priority };
  for (const need of practiceNeeds(map, await store.listQuestions(courseId), await store.listAttempts(courseId), when)) {
    const topic = map!.topics.find((t) => t.id === need.topicId)!;
    let pages = await topicPages(store, topic);
    if (!pages.length) continue;
    // Its hard pages read first (Haiku, then Sonnet when it holds hard content), and kept, so they're read once
    if (pages.some((p) => p.hard)) {
      const images = await drawHardPages(store, pages);
      for (const [i, image] of images) {
        const p = pages[i]!;
        const read = await ai.readPage({ text: p.plain, image }, options.signal);
        await keepUsage(store, read.usage, { courseId, at: now().toISOString() });
        await store.savePageReading({ fileId: p.ref.fileId, page: p.ref.page, fingerprint: p.fingerprint, ...read.reading, model: read.model });
      }
      if (images.size) pages = await topicPages(store, topic);
    }
    const existing = await store.listQuestions(courseId);
    const made = await ai.makeQuestions(practiceRequest(pages, need, existing), options.signal);
    await keepUsage(store, made.usage, { courseId, refill: need.reason === 'refill', at: now().toISOString() });
    const inputs = toQuestionInputs(made.questions, topic.id, pages.map((p) => p.ref), need.variantOf, existing);
    if (inputs.length) added += (await store.addQuestions(courseId, inputs)).length;
  }
  return added;
}

/** Every AI request leaves a usage record (#208), kept before its answer is used: it cost the same either way. */
async function keepUsage(store: BoxStore, usage: HelperUsage[], context: { courseId: string; refill?: boolean; at: string }) {
  for (const record of usageRecords(usage, context)) await store.recordUsage(record);
}
