// AI in the app: every AI job goes through `AiBackend` (CLAUDE.md, "AI"). The real one,
// HttpAiBackend, calls our AI helper at /ai/ on this same site (helper/, #27), behind Cloudflare
// Access. Tests and development use FakeAiBackend (./fake.ts), so nothing is spent or sent.
//
// What leaves the device: only each job's inputs below (page text, a question, an answer, the chat about a question;
// for the exam style guide, #121, the class's name, the student's notes about the exam and its materials' text), and
// only to /ai/ on our own site (CLAUDE.md, "Privacy and security").
import type { ChatTurn, Level, MapMode, OptionIndex, ReadingKind, Topic, TopicMapInput } from '../types/box';
import type { HelperUsage } from './usage';

/** One slide's text, with its number in the deck (from 1). */
export interface SlideText {
  page: number;
  text: string;
}

/** A multiple-choice question, as made by the AI and checked on the device. */
export interface McQuestion {
  form: 'choice';
  level: Level; // #121: 2 when the AI gave none (as before #121)
  question: string;
  options: [string, string, string, string];
  answer: 0 | 1 | 2 | 3; // index of the right option
  page: number; // the slide it comes from
  explanation: string;
}

/** A short-answer question for the bank (#121), always level 3, marked later (gradeMany) against its points. */
export interface ShortMadeQuestion {
  form: 'short';
  level: 3;
  question: string;
  points: string[]; // 1-3, what a full answer says
  page: number;
  explanation: string; // a one-sentence model answer
}

/** What makeQuestions gives: each fits the store's QuestionInput as it is. */
export type MadeQuestion = McQuestion | ShortMadeQuestion;

/** The questions written, and what writing them cost (#208). */
export interface MadeQuestionsResult {
  questions: MadeQuestion[];
  usage: HelperUsage[];
}

/** How many of each to write (#121): multiple choice at levels 1, 2 and 3, and short answers. Adds up to `count`. */
export interface QuestionMix {
  choice: [number, number, number];
  short: number;
}

/** The models the helper lets a request choose (helper/app.mjs MODELS), to compare them. */
export const AI_MODELS = [
  { id: 'claude-haiku-5-5', name: 'Haiku' },
  { id: 'claude-sonnet-5-5', name: 'Sonnet' },
  { id: 'claude-opus-5-5', name: 'Opus' },
] as const;
export type AiModel = (typeof AI_MODELS)[number]['id'];

export interface MakeQuestionsRequest {
  pages: SlideText[];
  count: number;
  /** Questions already in the bank, so new ones don't repeat them. */
  avoid?: string[];
  /** A model to use instead of the helper's own (comparing models). */
  model?: AiModel;
  /** How many of each level and form (#121). Without it: `count` multiple-choice questions, each given a level. */
  mix?: QuestionMix;
}

/** A quiz's short answers marked in one request (#121): one section's slides, and each answer with its slide. */
export interface GradeManyRequest {
  slides: SlideText[];
  items: { question: string; points: string[]; answer: string; page: number }[]; // 1-20
}

/** Short-answer questions for exam practice (#87): the slides to ask about and how many. */
export interface WrittenRequest {
  pages: SlideText[];
  count: number; // 1-10
}

/** A short-answer question as the AI writes it: graded later (gradeAnswer) against its points. */
export interface WrittenQuestion {
  question: string;
  points: string[]; // 1-6, what a full answer says
  page: number; // one of the slides sent
}

export interface GradeRequest {
  question: string;
  /** What a full answer says, one point each. */
  points: string[];
  answer: string;
  slides: SlideText[];
}

export interface Grade {
  mark: number; // points the answer got, 0 to outOf
  outOf: number;
  feedback: string;
}

/** A quiz's short answers marked (gradeMany): one grade per item, in order, and what marking them cost (#208). */
export interface GradeManyResult {
  grades: Grade[];
  usage: HelperUsage[];
}

/**
 * Ask Claude about a question (#207; DESIGN "The black box", section 8), as sent to the helper's chat job: exactly these
 * fields (helper/chat.mjs refuses any other). The question as stored, the student's answer, the text and readings of
 * its source pages (numbered from 1 in the order of its sources), and the chat so far, ending with the student's turn.
 */
export type ChatRequest = {
  question: string;
  explanation: string;
  sources: SlideText[]; // 1-10
  turns: Pick<ChatTurn, 'from' | 'text'>[]; // 1-20, taking turns from the student's
} & (
  | { form: 'choice'; options: [string, string, string, string]; answer: OptionIndex; chosen: OptionIndex }
  | { form: 'short'; points: string[]; typed: string; mark?: number; outOf?: number; feedback?: string }
);

/** Claude's reply, and what the turn cost (#208). */
export interface ChatResult {
  text: string;
  usage: HelperUsage[];
}

/** A page read now (#175): its picture (PNG) and text in, what the AI read on it out. */
export interface ReadPageRequest {
  text: string;
  image: Uint8Array;
}
export interface PageReadingResult {
  model: string;
  reading: { pictureText: string; figures: { label: string; description: string }[]; kinds: ReadingKind[]; decorativeOnly: boolean };
  /** What reading it cost (#208). */
  usage: HelperUsage[];
}

/**
 * Mapping a class into topics (#203, helper/mapping.mjs): its files' page text (pictures' readings added), its
 * existing topics, and which files it has now. Full sends every file; incremental, only the new ones.
 */
export interface MapTopicsRequest {
  mode: MapMode;
  files: { id: string; title: string; pages: SlideText[] }[];
  /** Every file the class has now (an existing topic's pages in any other file are gone). */
  present: string[];
  existing: Topic[];
}

/** The class's next map, ready for the store's saveTopicMap, and what the request cost (#208). */
export interface MapTopicsResult {
  map: TopicMapInput;
  usage: HelperUsage[];
}

/** Who the helper sees you as and today's use (its GET /ai/whoami), for Settings. Uses no AI. */
export interface AiStatus {
  email: string;
  usedToday: number;
  dailyLimit: number;
}

export interface AiBackend {
  /** Whether you're signed in for AI; fails like the jobs do ('signed-out', 'not-allowed', 'offline'...). */
  status(signal?: AbortSignal): Promise<AiStatus>;
  makeQuestions(request: MakeQuestionsRequest, signal?: AbortSignal): Promise<MadeQuestionsResult>;
  /** Short-answer questions for exam practice (#87), checked on the device like the others. */
  makeWrittenQuestions(request: WrittenRequest, signal?: AbortSignal): Promise<WrittenQuestion[]>;
  gradeAnswer(request: GradeRequest, signal?: AbortSignal): Promise<Grade>;
  /** A quiz's short answers in one request (#121): one Grade per item, in order, or an error (never a guess). */
  gradeMany(request: GradeManyRequest, signal?: AbortSignal): Promise<GradeManyResult>;
  /** Ask Claude (#207): one turn of the chat about a question. Never touches the learner model: it's only a reply. */
  chat(request: ChatRequest, signal?: AbortSignal): Promise<ChatResult>;
  /** Reads one page now (#175): a page the batch hasn't read yet. */
  readPage(request: ReadPageRequest, signal?: AbortSignal): Promise<PageReadingResult>;
  /** Maps a class into topics now (#203), while the app is open; the store checks the map when it's saved. */
  mapTopics(request: MapTopicsRequest, signal?: AbortSignal): Promise<MapTopicsResult>;
}

export type AiErrorCode =
  | 'signed-out' // the Cloudflare Access sign-in has lapsed: open signInUrl() and try again
  | 'not-allowed' // signed in, but this account isn't set up for AI
  | 'limit' // today's limit reached, or another request still running
  | 'invalid' // the request was refused as badly formed or too large (a bug, or too much text)
  | 'unavailable' // the helper or the AI failed, or gave an unusable answer
  | 'offline' // no connection
  | 'cancelled';

export class AiError extends Error {
  constructor(
    readonly code: AiErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'AiError';
  }
}
