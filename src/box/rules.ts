// The black box's tuning numbers, in one place (CLAUDE.md, "The schedule", rule 7; docs/DESIGN.md "Open questions" has
// the defaults). Change a number here, never in the logic. Task 6 (#205) adds the learner model's and the frontier's;
// these are the practice sets' (#204).

export const PRACTICE = {
  /**
   * Not-started topics ahead of the frontier that get their practice sets written (DESIGN open question "Lookahead",
   * default 3). Until the frontier exists (#205), the first topics by course position that have no questions yet.
   */
  lookahead: 3,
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
