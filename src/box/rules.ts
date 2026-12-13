// Every tuning number of the black box's device half (CLAUDE.md "The schedule", rule 7; DESIGN "The black box",
// sections 3 and 4). The logic reads them from here only, so they can change without touching it. Tuned by hand
// during the real-phone week (DESIGN "Open questions": tuning).

// --- The FSRS review a quiz gives each topic (one per topic per quiz or exam) ---

/**
 * How right a topic's answers in one quiz were, weighted by level (a short answer counts mark ÷ points), sets its
 * grade: all right is Good (Easy when one was above the topic's level), at least MOSTLY_RIGHT is Hard, less is Again.
 */
export const MOSTLY_RIGHT = 0.6;

/** FSRS's settings: fuzz off, so replaying the attempts gives the same state every time. */
export const FSRS_REQUEST_RETENTION = 0.9;
export const FSRS_MAXIMUM_INTERVAL_DAYS = 365;

// --- Levels and stages ---

/** Right answers in a row, at or above the topic's level, that raise its level by one. */
export const LEVEL_UP_RUN = 3;

/** An answer counts as right when at least this much of it was (a choice is 0 or 1; a short answer mark ÷ points). */
export const RIGHT_ENOUGH = 0.5;

/**
 * Known: the topic has reached level 3 and the student would recall it with at least this chance now. Below either,
 * it's learning (or new, before its second quiz).
 */
export const KNOWN_RECALL = 0.85;

// --- The frontier (DESIGN section 4) ---

/** New topics come in only while the active ones' recall, on average, is at least this. */
export const RECALL_THRESHOLD = 0.8;

/** At most this many topics introduced per study day (the daily cap). */
export const NEW_PER_DAY = 4;

/** At most this many new topics in one quiz. */
export const NEW_PER_QUIZ = 2;

/** Level-1 questions in a probe, a topic's first contact. */
export const PROBE_QUESTIONS = 2;

/** A probe all right at the first contact fast-tracks the topic: it starts at this level, not new. */
export const FAST_TRACK_LEVEL = 2;

/** Not-started topics past the frontier whose practice sets are written ahead (DESIGN section 5). */
export const LOOKAHEAD = 3;

// --- Quiz assembly (DESIGN section 6; #206) ---

/** A quiz's length, in questions, always within these (CLAUDE.md "The schedule", rule 4; DESIGN open question). */
export const QUIZ_MIN = 5;
export const QUIZ_MAX = 25;

/** Give exam's bounds (task 11, #210; DESIGN open question: exam length). */
export const EXAM_MIN = 15;
export const EXAM_MAX = 40;

/**
 * The length the box starts from, before the bounds: QUIZ_BASE_LENGTH, plus PER_DUE_TOPIC for each topic due, plus or
 * minus the adjustments below.
 */
export const QUIZ_BASE_LENGTH = 8;
export const PER_DUE_TOPIC = 1;

/** Past scores: the last RECENT_QUIZZES quizzes' average score (weighted by level). */
export const RECENT_QUIZZES = 3;
/** At or above this average: fewer questions (LENGTH_WHEN_GOOD). */
export const GOOD_RECENT_SCORE = 0.85;
export const LENGTH_WHEN_GOOD = -2;
/** Below this average: more practice (LENGTH_WHEN_POOR). */
export const POOR_RECENT_SCORE = 0.6;
export const LENGTH_WHEN_POOR = 3;

/** Hard material (the quiz's topics' average difficulty at or above this): fewer, slower questions. */
export const HARD_MATERIAL = 0.7;
export const LENGTH_WHEN_HARD = -2;

/** Late at night, from LATE_FROM_HOUR to LATE_UNTIL_HOUR in the student's time zone: a shorter quiz. */
export const LATE_FROM_HOUR = 22;
export const LATE_UNTIL_HOUR = 4;
export const LENGTH_WHEN_LATE = -3;

/** Questions one topic can have in a quiz (probes have PROBE_QUESTIONS; a check on a known topic has one). */
export const PER_TOPIC_MAX = 4;

/** Known topics not due that get a check in one quiz, unless there's nothing else to ask. */
export const CHECKS_PER_QUIZ = 1;

/**
 * The levels a topic's questions are asked at, by its stage: the chance of one level below the topic's level, at it,
 * and one above (clamped to 1-3). A known topic's first question is always level 3: the anchor (#123).
 */
export const LEVEL_SHARES: Record<'new' | 'learning' | 'known', [below: number, at: number, above: number]> = {
  new: [0.2, 0.6, 0.2],
  learning: [0.15, 0.55, 0.3],
  known: [0.1, 0.3, 0.6],
};

/** Ending early: once at least END_EARLY_AFTER of the planned questions are answered (and QUIZ_MIN), with the marked
 * answers so far at least END_EARLY_SCORE right, weighted by level. */
export const END_EARLY_AFTER = 0.6;
export const END_EARLY_SCORE = 0.9;

/** Growing: at the last planned question, a score below EXTEND_BELOW adds EXTEND_BY questions (up to QUIZ_MAX). */
export const EXTEND_BELOW = 0.6;
export const EXTEND_BY = 3;

// --- Give exam (DESIGN section 7; #210) ---

/** Questions an exam aims for per chosen topic, before EXAM_MIN and EXAM_MAX. At most EXAM_MAX topics can be chosen. */
export const EXAM_PER_TOPIC = 3;

/** An exam's levels, whatever each topic's stage: mostly exam-style. Level 1, 2 and 3. */
export const EXAM_LEVEL_SHARES: [number, number, number] = [0.1, 0.2, 0.7];

/**
 * How an exam shares its questions out: every chosen topic gets one, the rest go by weight, 1 + EXAM_RECALL_WEIGHT ×
 * (1 − recall) + EXAM_LEVEL_WEIGHT × (3 − level) ÷ 2, so the topics known least get the most. A topic not started yet
 * counts as recall 0.
 */
export const EXAM_RECALL_WEIGHT = 2;
export const EXAM_LEVEL_WEIGHT = 1;

// --- Practice sets and refills (DESIGN section 5; #204) ---

export const PRACTICE = {
  /** Multiple-choice questions a topic's set starts with, at levels 1, 2 and 3. */
  choice: [4, 4, 3] as [number, number, number],
  /** Short answers in a topic's first set (level 3, marked by the AI). */
  short: 1,
  /** A level with fewer unseen questions than this gets more after a quiz (DESIGN open question "Refill threshold"). */
  refillBelow: 3,
  /** Pages of a topic sent to write its questions (the helper takes at most 60 a request). */
  maxPages: 40,
  /** Existing questions sent so new ones don't repeat them (the helper takes at most 200). */
  avoid: 200,
};
