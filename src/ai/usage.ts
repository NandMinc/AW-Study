// Usage counts on the device (#208; DESIGN "Developer panel"): the helper's `usage` list, checked; turned into usage
// records for the store (src/types/box.ts UsageInput), one per job kind and model; and totalled for the developer panel
// (task 12), per class, per map mode, per kind and per model. Pure: nothing here stores or sends anything.
import type { MapMode, UsageInput, UsageKind, UsageRecord } from '../types/box';

/** One entry of the helper's `usage` list (helper/usage.mjs): a job kind and model's totals for one request or job. */
export interface HelperUsage {
  kind: UsageKind;
  model: string;
  tokensIn: number;
  tokensOut: number;
  ms: number;
  calls: number;
}

const KINDS: readonly UsageKind[] = ['read', 'map-topics', 'practice-set', 'refill', 'mark', 'ask'];
const count = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 1e9;

/**
 * The `usage` list from a helper reply or a sealed result, keeping only well-formed entries (counts are for the
 * developer panel: a bad one is left out, never a reason to refuse the answer it came with). Missing: [].
 */
export function readUsage(value: unknown): HelperUsage[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 20).flatMap((u): HelperUsage[] => {
    if (typeof u !== 'object' || u === null) return [];
    const { kind, model, tokensIn, tokensOut, ms, calls } = u as Record<string, unknown>;
    if (!KINDS.includes(kind as UsageKind) || typeof model !== 'string' || !/^[\w.-]{1,64}$/.test(model)) return [];
    if (!count(tokensIn) || !count(tokensOut) || !count(ms) || !count(calls)) return [];
    return [{ kind: kind as UsageKind, model, tokensIn, tokensOut, ms, calls }];
  });
}

/**
 * The usage records to store for one request or job: one per entry, with the class and (mapping only) the mode. The
 * helper calls all question writing `practice-set`; for a refill (`refill: true`) the device, which knows, says `refill`.
 */
export function usageRecords(usage: HelperUsage[], context: { courseId: string | null; mode?: MapMode | null; refill?: boolean; at: string }): UsageInput[] {
  return usage.map((u) => ({
    courseId: context.courseId,
    kind: context.refill && u.kind === 'practice-set' ? 'refill' : u.kind,
    model: u.model,
    mode: u.kind === 'map-topics' ? (context.mode ?? null) : null,
    tokensIn: u.tokensIn,
    tokensOut: u.tokensOut,
    ms: u.ms,
    at: context.at,
  }));
}

export interface UsageTotals {
  jobs: number; // records counted
  tokensIn: number;
  tokensOut: number;
  ms: number;
}

export interface UsageSummary {
  all: UsageTotals;
  /** By class id; jobs for no class (a page read now, say) under ''. */
  byCourse: Record<string, UsageTotals>;
  /** Topic mapping only, by how the map was made: is full re-map worth what it costs? */
  byMode: Record<MapMode, UsageTotals>;
  byKind: Partial<Record<UsageKind, UsageTotals>>;
  byModel: Record<string, UsageTotals>;
}

const zero = (): UsageTotals => ({ jobs: 0, tokensIn: 0, tokensOut: 0, ms: 0 });
function add(into: UsageTotals, r: UsageRecord) {
  into.jobs += 1;
  into.tokensIn += r.tokensIn;
  into.tokensOut += r.tokensOut;
  into.ms += r.ms;
}

/** Totals for the developer panel, optionally only records since `since` (an ISO time). */
export function summariseUsage(records: UsageRecord[], since?: string): UsageSummary {
  const out: UsageSummary = { all: zero(), byCourse: {}, byMode: { full: zero(), incremental: zero() }, byKind: {}, byModel: {} };
  for (const r of records) {
    if (since !== undefined && r.at < since) continue;
    add(out.all, r);
    add((out.byCourse[r.courseId ?? ''] ??= zero()), r);
    if (r.kind === 'map-topics' && r.mode) add(out.byMode[r.mode], r);
    add((out.byKind[r.kind] ??= zero()), r);
    add((out.byModel[r.model] ??= zero()), r);
  }
  return out;
}
