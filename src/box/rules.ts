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
