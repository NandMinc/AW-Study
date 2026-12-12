// Practice sets (#204; docs/DESIGN.md "The black box", sections 2 and 5): which topics need questions, the request that
// writes them, and turning what comes back into the store's practice questions. Shared by both ways of writing them:
// now, while the app is open (writePracticeNow), and in the background for an account (./work.ts).
//
// A topic's pages can come from several files, so they go to the AI numbered 1, 2, 3… in the order of the topic's
// sources, and come back as page references through that same list (kept in the request, or in the job's sealed note).
//
// Which topics: a topic's first set is written when it comes within the lookahead (PRACTICE.lookahead). Until the
// frontier exists (#205) that's the first topics by course position the student hasn't answered anything on yet, so
// sets are written only as far ahead as the student has got, never a whole term at once. A refill follows a quiz: a
// level with fewer unseen questions than PRACTICE.refillBelow gets more, as variants of questions already seen. Nothing
// is retired here, so a topic never loses a level it had (the coverage rule).
import { questionKey } from '../db/box';
import { PRACTICE } from '../box/rules';
import type { Attempt, BoxStore, Level, PageRef, PracticeQuestion, PracticeQuestionInput, Topic, TopicMap } from '../types/box';
import type { AiBackend, MadeQuestion, MakeQuestionsRequest, QuestionMix, SlideText } from './backend';
import { pageText } from './map-class';

/** What one topic needs written. */
export interface PracticeNeed {
  topicId: string;
  reason: 'first' | 'refill';
  mix: QuestionMix;
  /** For a refill: by level, the seen questions the new ones are variants of, oldest first. */
  variantOf: Record<Level, string[]>;
}

const LEVELS: Level[] = [1, 2, 3];
const noVariants = (): Record<Level, string[]> => ({ 1: [], 2: [], 3: [] });
/** Questions a quiz may still ask: not retired, not flagged in the quality check. */
const live = (q: PracticeQuestion) => q.retiredAt === null && q.flag === null;
const total = (mix: QuestionMix) => mix.choice[0] + mix.choice[1] + mix.choice[2] + mix.short;

/** Which topics need questions written, and how many of each level: first sets in the lookahead, then refills. */
export function practiceNeeds(map: TopicMap | null, questions: PracticeQuestion[], attempts: Attempt[]): PracticeNeed[] {
  if (!map) return [];
  const byTopic = new Map<string, PracticeQuestion[]>();
  for (const q of questions.filter(live)) byTopic.set(q.topicId, [...(byTopic.get(q.topicId) ?? []), q]);
  const seen = new Set(attempts.flatMap((a) => a.answers.map((x) => x.questionId)));
  const topics = [...map.topics].sort((a, b) => a.position - b.position);

  // Stand-in for the frontier (#205): the not-started topics next in course order
  const started = new Set(attempts.flatMap((a) => a.answers.map((x) => x.topicId)));
  const first: PracticeNeed[] = topics
    .filter((t) => !started.has(t.id))
    .slice(0, PRACTICE.lookahead)
    .filter((t) => !byTopic.has(t.id))
    .map((t) => ({ topicId: t.id, reason: 'first', mix: { choice: [...PRACTICE.choice], short: PRACTICE.short }, variantOf: noVariants() }));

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
    if (choice.some((n) => n > 0)) refill.push({ topicId: t.id, reason: 'refill', mix: { choice, short: 0 }, variantOf });
  }
  return [...first, ...refill];
}

/** One of a topic's pages, as it's sent: its reference, its text with its pictures' readings, its fingerprint. */
export interface PracticePage {
  ref: PageRef;
  text: string;
  fingerprint: { text: string; look: string };
}

/** The helper's limits on the questions job (helper/jobs.mjs LIMITS): characters a page and in all. */
const PAGE_TEXT = 8_000;
const TOTAL_TEXT = 120_000;

/** A topic's pages in the order of its sources (at most PRACTICE.maxPages, within the helper's text limits). */
export async function topicPages(store: BoxStore, topic: Topic): Promise<PracticePage[]> {
  const out: PracticePage[] = [];
  const files = new Map<string, { pages: Map<number, Awaited<ReturnType<BoxStore['getFilePages']>>[number]>; readings: Map<number, Awaited<ReturnType<BoxStore['listPageReadings']>>[number]> }>();
  let used = 0;
  for (const ref of topic.sources.slice(0, PRACTICE.maxPages)) {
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
    const text = pageText(page, file.readings.get(ref.page)).slice(0, PAGE_TEXT);
    if (used + text.length > TOTAL_TEXT) break;
    used += text.length;
    out.push({ ref, text, fingerprint: page.fingerprint });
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
export async function writePracticeNow(store: BoxStore, ai: AiBackend, courseId: string, options: { signal?: AbortSignal } = {}): Promise<number> {
  const map = await store.getTopicMap(courseId);
  let added = 0;
  for (const need of practiceNeeds(map, await store.listQuestions(courseId), await store.listAttempts(courseId))) {
    const topic = map!.topics.find((t) => t.id === need.topicId)!;
    const pages = await topicPages(store, topic);
    if (!pages.length) continue;
    const existing = await store.listQuestions(courseId);
    const made = await ai.makeQuestions(practiceRequest(pages, need, existing), options.signal);
    const inputs = toQuestionInputs(made, topic.id, pages.map((p) => p.ref), need.variantOf, existing);
    if (inputs.length) added += (await store.addQuestions(courseId, inputs)).length;
  }
  return added;
}
