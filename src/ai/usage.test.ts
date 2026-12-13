import { describe, expect, it } from 'vitest';
import type { UsageRecord } from '../types/box';
import { readUsage, summariseUsage, usageRecords, type HelperUsage } from './usage';

const AT = '2026-12-12T20:00:00.000Z';
const entry = (over: Partial<HelperUsage> = {}): HelperUsage => ({ kind: 'read', model: 'claude-haiku-5-5', tokensIn: 100, tokensOut: 10, ms: 900, calls: 1, ...over });

describe('reading the helper’s usage list', () => {
  it('keeps well-formed entries and leaves out the rest, never failing', () => {
    expect(readUsage([entry(), entry({ model: 'claude-sonnet-5-5' })])).toHaveLength(2);
    expect(readUsage(undefined)).toEqual([]);
    expect(readUsage('lots')).toEqual([]);
    expect(
      readUsage([
        entry({ kind: 'dance' as never }),
        entry({ tokensIn: -1 }),
        entry({ ms: 1.5 }),
        entry({ model: 'has space' }),
        { ...entry(), calls: '1' },
        null,
        entry({ kind: 'map-topics' }),
      ]),
    ).toEqual([entry({ kind: 'map-topics' })]);
  });

  it('takes at most 20 entries', () => {
    expect(readUsage(Array.from({ length: 50 }, () => entry()))).toHaveLength(20);
  });
});

describe('usage records', () => {
  it('one per entry, with the class; the mode only for mapping', () => {
    const records = usageRecords([entry(), entry({ kind: 'map-topics', model: 'claude-sonnet-5-5' })], { courseId: 'c1', mode: 'full', at: AT });
    expect(records).toEqual([
      { courseId: 'c1', kind: 'read', model: 'claude-haiku-5-5', mode: null, tokensIn: 100, tokensOut: 10, ms: 900, at: AT },
      { courseId: 'c1', kind: 'map-topics', model: 'claude-sonnet-5-5', mode: 'full', tokensIn: 100, tokensOut: 10, ms: 900, at: AT },
    ]);
    expect(usageRecords([entry({ kind: 'map-topics' })], { courseId: null, at: AT })[0]?.mode).toBeNull();
  });

  it('a refill’s question writing is labelled refill; its page reads stay reads', () => {
    const usage = [entry({ kind: 'practice-set' }), entry({ kind: 'read' })];
    expect(usageRecords(usage, { courseId: 'c1', refill: true, at: AT }).map((r) => r.kind)).toEqual(['refill', 'read']);
    expect(usageRecords(usage, { courseId: 'c1', refill: false, at: AT }).map((r) => r.kind)).toEqual(['practice-set', 'read']);
  });
});

describe('the developer panel’s totals', () => {
  let n = 0;
  const rec = (over: Partial<UsageRecord>): UsageRecord => ({
    id: `u${++n}`,
    courseId: 'c1',
    kind: 'read',
    model: 'claude-haiku-5-5',
    mode: null,
    tokensIn: 1_000,
    tokensOut: 100,
    ms: 2_000,
    at: AT,
    ...over,
  });
  const records = [
    rec({}),
    rec({ courseId: 'c2', kind: 'map-topics', model: 'claude-sonnet-5-5', mode: 'full', tokensIn: 50_000 }),
    rec({ kind: 'map-topics', model: 'claude-sonnet-5-5', mode: 'incremental', tokensIn: 8_000 }),
    rec({ courseId: null, kind: 'ask', model: 'claude-sonnet-5-5', at: '2026-12-01T00:00:00.000Z' }),
  ];

  it('totals all, per class, per mode, per kind and per model', () => {
    const s = summariseUsage(records);
    expect(s.all).toEqual({ jobs: 4, tokensIn: 60_000, tokensOut: 400, ms: 8_000 });
    expect(s.byCourse.c1).toEqual({ jobs: 2, tokensIn: 9_000, tokensOut: 200, ms: 4_000 });
    expect(s.byCourse.c2?.tokensIn).toBe(50_000);
    expect(s.byCourse['']).toMatchObject({ jobs: 1 });
    expect(s.byMode.full).toEqual({ jobs: 1, tokensIn: 50_000, tokensOut: 100, ms: 2_000 });
    expect(s.byMode.incremental.tokensIn).toBe(8_000);
    expect(s.byKind['map-topics']).toMatchObject({ jobs: 2, tokensIn: 58_000 });
    expect(s.byKind.refill).toBeUndefined();
    expect(s.byModel['claude-sonnet-5-5']?.jobs).toBe(3);
  });

  it('counts only records since a time, when asked', () => {
    expect(summariseUsage(records, '2026-12-10T00:00:00.000Z').all.jobs).toBe(3);
    expect(summariseUsage([]).all).toEqual({ jobs: 0, tokensIn: 0, tokensOut: 0, ms: 0 });
  });
});
