// Usage counts for every AI job (#208; DESIGN "Developer panel", CLAUDE.md's AI rules): each Claude Code run's tokens in
// and out, its model and how long it took, totalled per job kind and model, and handed back with the reply (or inside a
// sealed background result) so the device can keep a usage record. Counts only: never content, class names or ids.
//
// Every run is counted, including an answer that came back unusable and was asked for again: it cost tokens all the
// same. A run that failed before Claude Code reported usage (a time-out, a crash) has no counts to add.

/** The usage records' job kinds (src/types/box.ts UsageKind), by helper job. The prototype's jobs map to the nearest. */
export const JOB_KINDS = {
  read: 'read',
  map: 'map-topics',
  questions: 'practice-set',
  written: 'practice-set',
  style: 'practice-set',
  grade: 'mark',
  'grade-many': 'mark',
  explain: 'ask',
  ask: 'ask',
};

/** A meter for one job: add each run, then `summary()` gives one entry per kind and model, in the order first seen. */
export function createMeter() {
  const entries = [];
  return {
    add({ kind, model, tokensIn, tokensOut, ms }) {
      let e = entries.find((x) => x.kind === kind && x.model === model);
      if (!e) entries.push((e = { kind, model, tokensIn: 0, tokensOut: 0, ms: 0, calls: 0 }));
      e.tokensIn += tokensIn;
      e.tokensOut += tokensOut;
      e.ms += ms;
      e.calls += 1;
    },
    summary() {
      return entries.map((e) => ({ ...e }));
    },
  };
}

/**
 * `run` (helper/claude.mjs runClaude, or a test's) with every run counted on `meter` as `kind`. Whatever `onUsage` the
 * caller passes still gets the counts (the rounds log them).
 */
export function metered(run, meter, kind) {
  return async (args) => {
    const started = Date.now();
    return run({
      ...args,
      onUsage: (u) => {
        args.onUsage?.(u);
        meter.add({ kind, model: args.model, tokensIn: u.input, tokensOut: u.output, ms: Date.now() - started });
      },
    });
  };
}
