// The shared contract for the black box rebuild (#199, #201; docs/DESIGN.md "The black box"): classes, uploaded
// files and their pages, the topic map, practice questions, quiz and exam attempts, the derived learner state, quiz
// plans, Ask Claude chats and usage records, and `BoxStore`, the store methods the rest of the rebuild codes against.
// Change them only in their own small PR, announced in the task issues (#202-#211).
//
// These live beside the prototype's contracts (lecture.ts, quiz.ts, plan.ts, reading.ts, style.ts, annotation.ts)
// until task 3 (#202) deletes those and the code built on them; import from here for anything new. Names repeat
// (`Course`, `PageReading`) on purpose: they're the same ideas, reshaped, and each file imports from one module.
//
// Plain JSON except a file's bytes (Uint8Array), which only addFile and getFileData carry. Times are ISO 8601 strings
// in UTC. Ids are crypto.randomUUID() strings unless a function below gives them. "Course" is the code's word for a
// class (`class` is a keyword).

// --- Classes ---

/** A class. The name is all it needs (DESIGN open question: class setup fields; default name only). */
export interface Course {
  id: string;
  name: string; // 1-100 characters
  createdAt: string;
  updatedAt: string;
}

export type CourseInput = Pick<Course, 'name'>;

// --- Uploaded files and their pages ---

/** An upload: a PDF of slides, a handout, a past exam. Its bytes and pages are stored apart, so lists never decrypt them. */
export interface ClassFile {
  id: string;
  courseId: string;
  title: string; // 1-200 characters; starts as the file name without its extension
  fileName: string;
  pageCount: number; // 1-2,000
  byteSize: number; // at most 100 MB
  createdAt: string;
  updatedAt: string;
}

/** How a page was sorted on the device (src/reading/sort.ts): text only, pictures to read, or blank. */
export type PageSort = 'text' | 'pictures' | 'blank';

/** One page of a file, as sorted on the device when it was added. */
export interface FilePage {
  page: number; // from 1
  text: string; // as PDF.js gives it, trimmed
  sort: PageSort;
  /** Exact fingerprints of the page's text and drawing (src/reading/sort.ts): the same page is never read twice. */
  fingerprint: { text: string; look: string };
}

export interface ClassFileInput {
  courseId: string;
  title: string;
  fileName: string;
  data: Uint8Array; // the PDF
  pages: FilePage[]; // one per page, in order, numbered from 1
}

/** A page of one of a class's files: what a topic or a question comes from. */
export interface PageRef {
  fileId: string;
  page: number; // from 1, within the file
}

/** A diagram, chart, table, structure or photo on a page, as the AI described it. */
export interface ReadingFigure {
  label: string; // its caption or number ("Figure 2.4"), or a short name
  description: string; // what it shows and means, in 1 to 4 sentences
}

/** What a page's pictures hold (helper/reading.mjs KINDS). Hard kinds get a Sonnet re-read near the frontier. */
export type ReadingKind = 'text' | 'diagram' | 'photo' | 'table' | 'chemistry' | 'graph' | 'maths' | 'circuit' | 'code';

/** What the AI read on a picture page. A newer reading of the same page replaces the older (Sonnet's replaces Haiku's). */
export interface PageReading {
  id: string; // pageReadingId(fileId, page)
  courseId: string;
  fileId: string;
  page: number;
  fingerprint: { text: string; look: string }; // the page's when it was read
  pictureText: string; // words in its pictures that aren't in its text ('' for none)
  figures: ReadingFigure[];
  kinds: ReadingKind[];
  decorativeOnly: boolean; // the pictures are only decoration: nothing to add
  model: string;
  readAt: string;
}

export type PageReadingInput = Omit<PageReading, 'id' | 'courseId' | 'readAt'>;

/** Ids are prefixed: sync finds a record's latest change by id alone, so kinds of records must never share ids (#120). */
export const pageReadingId = (fileId: string, page: number) => `reading-${fileId}-${page}`;

// --- Topics ---

/**
 * A topic the AI found in a class's files. Its id is stable: the student's progress hangs on it, so mapping again
 * reuses it for the same topic. When topics merge or split, the new ones record where they came from (lineage), and
 * the old ids are retired, never reused (DESIGN "The black box", section 1).
 */
export interface Topic {
  id: string;
  name: string; // 1-120 characters, shown to the student in Give exam's picker
  summary: string; // 1-600 characters: what it covers, for the AI and the debug view
  /** Where it falls in the term: 0 first, in course order; unique within the map. */
  position: number;
  /** The words its position came from, if any ("Week 4", "Lecture 7"); '' when it came from order alone. */
  positionHint: string;
  difficulty: number; // the AI's estimate, 0 (easiest) to 1 (hardest)
  sources: PageRef[]; // at least one; the pages it comes from
  /** Ids of retired topics merged into this one (empty if none). */
  mergedFrom: string[];
  /** The id of the retired topic this one was split from, or null. */
  splitFrom: string | null;
}

/** A topic that no longer exists: merged into another, or split into several. Kept so old answers still resolve. */
export interface RetiredTopic {
  id: string;
  name: string; // its name when it was retired, for the debug view
  /**
   * The current (or later retired) topics it went into: one for a merge, several for a split. Empty when it was
   * dropped (#218): its pages all left the class's files, or a full re-map found it matched nothing. A dropped topic's
   * old answers resolve to no current topic and stop counting.
   */
  replacedBy: string[];
  retiredAt: string;
}

export type MapMode = 'full' | 'incremental';

/** A class's topic map: one record per class, replaced whole each time the AI maps the class again. */
export interface TopicMap {
  id: string; // topicMapId(courseId)
  courseId: string;
  /** 1 for the first map, one more each time it's saved. */
  version: number;
  mode: MapMode; // how this version was made
  topics: Topic[]; // the current topics, by position
  retired: RetiredTopic[]; // every topic ever retired from this class, oldest first
  fileIds: string[]; // the files this version was made from
  madeAt: string;
}

/** What the AI hands back when it maps a class: the topics as they should now stand, and the ones it retired. */
export interface TopicMapInput {
  mode: MapMode;
  topics: Topic[];
  retired: Omit<RetiredTopic, 'retiredAt'>[]; // only the ones retired by this mapping
  fileIds: string[];
}

export const topicMapId = (courseId: string) => `topics-${courseId}`;

// --- Practice questions ---

/** How hard a question is, and its weight in the score: 1 recognise, 2 apply, 3 exam-style (#117). */
export type Level = 1 | 2 | 3;

export type OptionIndex = 0 | 1 | 2 | 3;

/** Why a question was flagged in the developer panel's quality check. */
export type QuestionFlag = 'wrong-answer' | 'duplicate' | 'off-topic' | 'other';

interface QuestionBase {
  id: string;
  courseId: string;
  topicId: string; // the topic it was written for (resolve through the lineage if that topic was retired)
  level: Level;
  question: string; // 1-1,000 characters; stands on its own (#115)
  explanation: string; // 0-2,000 characters
  sources: PageRef[]; // at least one: what Ask Claude reads
  /** The question this one is a variant of (a refill), or null. */
  variantOf: string | null;
  createdAt: string;
  /** Set when it's retired: only once a replacement for the same topic and level exists (the coverage rule). */
  retiredAt: string | null;
  /** Set from the developer panel's quality check. A flagged question is never asked again. */
  flag: QuestionFlag | null;
}

/** Multiple choice, marked on the device. */
export interface ChoiceQuestion extends QuestionBase {
  form: 'choice';
  options: [string, string, string, string]; // four different, 1-500 characters each
  answer: OptionIndex;
}

/** A short answer: level 3, at most about two sentences, marked by the AI against its points at the end. */
export interface ShortQuestion extends QuestionBase {
  form: 'short';
  level: 3;
  points: string[]; // 1-3, what a full answer says, 1-500 characters each
}

export type PracticeQuestion = ChoiceQuestion | ShortQuestion;

/** A question as the AI hands it over (a practice set or a refill): the store adds the rest. */
export type PracticeQuestionInput =
  | (Pick<ChoiceQuestion, 'topicId' | 'level' | 'question' | 'explanation' | 'sources' | 'variantOf' | 'options' | 'answer'> & { form: 'choice' })
  | (Pick<ShortQuestion, 'topicId' | 'level' | 'question' | 'explanation' | 'sources' | 'variantOf' | 'points'> & { form: 'short' });

// --- Quiz and exam attempts (the history) ---

/** A quiz the box made, or an exam the student gave themselves (Give exam). */
export type Profile = 'quiz' | 'exam';

export interface ChoiceAnswer {
  form: 'choice';
  questionId: string;
  topicId: string; // the question's topic when it was asked
  level: Level; // the question's level when it was asked: its weight in the score
  chosen: OptionIndex; // index into the options as stored
  right: boolean; // worked out by the store, never taken from the screen
  ms: number;
}

export interface ShortAnswer {
  form: 'short';
  questionId: string;
  topicId: string;
  level: 3;
  typed: string; // 0-1,000 characters
  mark: number; // the AI's mark, a whole number from 0 to outOf
  outOf: number; // the question's points when it was asked
  feedback: string; // 0-400 characters
  ms: number;
}

export type AttemptAnswer = ChoiceAnswer | ShortAnswer;

/**
 * One quiz or exam, saved when it ends (or when the student stops: every answer given counts). Only ever added, never
 * changed: replaying attempts in order rebuilds every topic's state (DESIGN "Learner model"). A short answer the AI
 * couldn't mark is left out, never given a made-up mark.
 */
export interface Attempt {
  id: string;
  courseId: string;
  profile: Profile;
  /** For an exam, the topics the student chose; null for a quiz. */
  examTopicIds: string[] | null;
  /** The seed its plan was made with, so the debug view can show the plan again. */
  seed: number;
  startedAt: string;
  finishedAt: string;
  answers: AttemptAnswer[]; // in the order asked; each question at most once; at least one
  /** Not weighted, for "7 of 10 right": right choices plus each short answer's mark ÷ outOf, to 2 places. */
  right: number;
  asked: number; // answers.length
  /** Weighted by level, 0 to 1: Σ level × how right ÷ Σ level (#117). */
  score: number;
  createdAt: string;
}

export interface AttemptInput {
  courseId: string;
  profile: Profile;
  examTopicIds: string[] | null;
  seed: number;
  startedAt: string;
  finishedAt: string;
  answers: (
    | { form: 'choice'; questionId: string; chosen: OptionIndex; ms: number }
    | { form: 'short'; questionId: string; typed: string; mark: number; feedback: string; ms: number }
  )[];
}

// --- The learner state (derived on the device, never stored as the truth) ---

/** The FSRS card fields (`ts-fsrs`'s Card, as plain JSON) for one topic. */
export interface FsrsCard {
  due: string;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  state: 'new' | 'learning' | 'review' | 'relearning';
  lastReview: string | null;
}

/** Where a topic stands: behind the frontier, or active and how well known. */
export type Stage = 'not-started' | 'new' | 'learning' | 'known';

/** One topic's state, worked out by replaying the attempts through FSRS (task 6, #205). */
export interface TopicState {
  topicId: string;
  stage: Stage;
  card: FsrsCard | null; // null while not started
  level: Level; // the level it has reached
  /** FSRS's chance the student would recall it now, 0 to 1; null while not started. */
  recall: number | null;
  introducedAt: string | null; // its first question asked
  lastSeenAt: string | null;
  attempts: number; // quizzes and exams that asked about it
}

// --- Quiz plans (made on the device, never stored) ---

/** Why assembly picked a question: shown in the debug view. */
export type PickReason = 'due' | 'weak' | 'new' | 'probe' | 'check' | 'anchor' | 'exam-weight';

export interface PlanItem {
  questionId: string;
  topicId: string;
  level: Level;
  reason: PickReason;
}

/** Why the box ended a quiz early or made it longer, and when. */
export interface PlanChange {
  afterQuestion: number; // how many questions had been answered
  change: 'ended' | 'extended';
  by: number; // questions added (0 when ended)
  why: string; // a short sentence for the debug view
}

/** A quiz or exam as assembled (task 7, #206; Give exam, task 11, #210). The same inputs and seed give the same plan. */
export interface QuizPlan {
  courseId: string;
  profile: Profile;
  examTopicIds: string[] | null;
  seed: number;
  bounds: { min: number; max: number };
  items: PlanItem[];
  changes: PlanChange[];
}

// --- Ask Claude about this question (in memory; DESIGN default: dropped when the quiz closes) ---

export interface ChatTurn {
  from: 'student' | 'claude';
  text: string; // 1-4,000 characters
  at: string;
}

export interface QuestionChat {
  questionId: string;
  turns: ChatTurn[];
}

// --- Usage (for the developer panel) ---

/** The AI jobs, as the usage records name them. */
export type UsageKind = 'read' | 'map-topics' | 'practice-set' | 'refill' | 'mark' | 'ask';

/** One AI job's cost, kept on the device. The helper's own log never holds these class ids. */
export interface UsageRecord {
  id: string;
  courseId: string | null;
  kind: UsageKind;
  model: string;
  mode: MapMode | null; // for map-topics only
  tokensIn: number;
  tokensOut: number;
  ms: number;
  at: string;
}

export type UsageInput = Omit<UsageRecord, 'id'>;

// --- The store ---

/**
 * The store methods for the black box. Part of StudyStore (src/db/store.ts) once task 3 (#202) builds it, with its
 * rules: 'locked' while locked, 'invalid' (with a user-ready message) or 'not-found' as appropriate; every record
 * sealed per docs/SECURITY.md; every write in the change log, so sync carries it. Deleting a class deletes its files,
 * pages, readings, topic map, questions, attempts and usage records.
 */
export interface BoxStore {
  // Classes
  listCourses(): Promise<Course[]>; // by name
  getCourse(id: string): Promise<Course | null>;
  createCourse(input: CourseInput): Promise<Course>;
  renameCourse(id: string, name: string): Promise<Course>;
  deleteCourse(id: string): Promise<void>;

  // Files
  listFiles(courseId: string): Promise<ClassFile[]>; // oldest first: upload order is course order's tie-break
  /** 'invalid' for a file that isn't a PDF, an empty one, over 100 MB or 2,000 pages, or pages out of order. */
  addFile(input: ClassFileInput): Promise<ClassFile>;
  renameFile(id: string, title: string): Promise<ClassFile>;
  /**
   * Deletes the file, its pages and readings. Questions and topics that came from it stay until the next mapping, which
   * the device starts afterwards (incremental is enough): it drops the topics left with no pages (#218).
   */
  deleteFile(id: string): Promise<void>;
  getFileData(id: string): Promise<Uint8Array>;
  getFilePages(id: string): Promise<FilePage[]>;

  // Readings
  listPageReadings(fileId: string): Promise<PageReading[]>; // by page
  /** Replaces any older reading of that page. 'invalid' if malformed or the page isn't in the file. */
  savePageReading(input: PageReadingInput): Promise<PageReading>;

  // The topic map
  /** The class's map, or null before its first mapping. */
  getTopicMap(courseId: string): Promise<TopicMap | null>;
  /**
   * Saves a new version of the class's map. 'invalid' unless: ids are unique; every topic that was current is still
   * current or retired by this input; a retired id is never current again; `replacedBy` names current or retired
   * topics; `mergedFrom` and `splitFrom` name retired topics (retired by this input or an earlier one: a topic keeps its
   * lineage); positions are unique; every source is a page of one of the class's files. A topic retired with an empty
   * `replacedBy` (dropped, #218) is accepted only when none of its pages are in the class's files any more, or the
   * input's mode is 'full'.
   */
  saveTopicMap(courseId: string, input: TopicMapInput): Promise<TopicMap>;

  // Practice questions
  /** The class's questions, retired and flagged ones included (assembly skips them), oldest first. */
  listQuestions(courseId: string): Promise<PracticeQuestion[]>;
  /**
   * Adds questions, all or none. 'invalid' if any is malformed (four different options with the answer among them; a
   * short one at level 3 with 1-3 points), names a topic the class's map doesn't have, cites a page that doesn't
   * exist, or repeats a question already there.
   */
  addQuestions(courseId: string, questions: PracticeQuestionInput[]): Promise<PracticeQuestion[]>;
  /** Retires a question. 'invalid' if no other current, unflagged question has its topic and level (the coverage rule). */
  retireQuestion(id: string): Promise<PracticeQuestion>;
  flagQuestion(id: string, flag: QuestionFlag | null): Promise<PracticeQuestion>;

  // Attempts
  /**
   * Saves a finished quiz or exam, marking each choice against the stored question and recording each answer's topic
   * and level. 'invalid' for no answers, a question that isn't the class's, one answered twice, or a short answer's
   * mark that isn't a whole number from 0 to its points.
   */
  recordAttempt(input: AttemptInput): Promise<Attempt>;
  /** The class's attempts, oldest first (the order they're replayed in). */
  listAttempts(courseId: string): Promise<Attempt[]>;

  // Usage
  recordUsage(input: UsageInput): Promise<UsageRecord>;
  /** Every usage record, or one class's, newest first. */
  listUsage(courseId?: string): Promise<UsageRecord[]>;
}
