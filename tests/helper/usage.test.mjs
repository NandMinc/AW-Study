// Usage counts (#208, helper/usage.mjs): the meter's totals per job kind and model, the wrapper that counts every
// Claude Code run, and a background job's counts sealed with its result.
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runClaude } from '../../helper/claude.mjs';
import { createQueue } from '../../helper/queue.mjs';
import { mapRound, readingRound } from '../../helper/rounds.mjs';
import { createMeter, JOB_KINDS, metered } from '../../helper/usage.mjs';
import { validateMap } from '../../helper/mapping.mjs';
import { newDataKey } from '../../src/lib/crypto';
import { newResultsKey, openResult } from '../../src/lib/results-key';

const FAKE = fileURLToPath(new URL('./fake-claude.mjs', import.meta.url));
let dir;
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'honed-usage-'))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('the meter', () => {
  it('totals runs per kind and model, in the order first seen', () => {
    const m = createMeter();
    m.add({ kind: 'read', model: 'haiku', tokensIn: 10, tokensOut: 1, ms: 5 });
    m.add({ kind: 'read', model: 'sonnet', tokensIn: 20, tokensOut: 2, ms: 7 });
    m.add({ kind: 'read', model: 'haiku', tokensIn: 30, tokensOut: 3, ms: 11 });
    expect(m.summary()).toEqual([
      { kind: 'read', model: 'haiku', tokensIn: 40, tokensOut: 4, ms: 16, calls: 2 },
      { kind: 'read', model: 'sonnet', tokensIn: 20, tokensOut: 2, ms: 7, calls: 1 },
    ]);
    // A copy: changing it changes nothing
    m.summary()[0].calls = 99;
    expect(m.summary()[0].calls).toBe(2);
  });

  it('counts through the wrapper, and still tells the caller’s own onUsage', async () => {
    const m = createMeter();
    const told = [];
    const fakeRun = async ({ onUsage }) => (onUsage({ input: 100, output: 9 }), 'answer');
    expect(await metered(fakeRun, m, 'ask')({ model: 'opus', onUsage: (u) => told.push(u) })).toBe('answer');
    expect(told).toEqual([{ input: 100, output: 9 }]);
    expect(m.summary()).toMatchObject([{ kind: 'ask', model: 'opus', tokensIn: 100, tokensOut: 9, calls: 1 }]);
    // A run that never reported usage (it failed first) adds nothing
    await expect(metered(async () => Promise.reject(new Error('timed out')), m, 'ask')({ model: 'opus' })).rejects.toThrow();
    expect(m.summary()[0].calls).toBe(1);
  });

  it('names every job a usage kind the device knows (src/types/box.ts UsageKind)', () => {
    const kinds = ['read', 'map-topics', 'practice-set', 'refill', 'mark', 'ask'];
    expect(Object.values(JOB_KINDS).every((k) => kinds.includes(k))).toBe(true);
  });
});

describe('background work', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 3]);
  const fp = (n) => n.toString(16).padStart(64, '0');
  const reading = (kinds) => ({ result: JSON.stringify({ pictureText: '', figures: [], kinds, decorativeOnly: false, unsure: false, unsureWhy: '' }) });

  it('seals each job’s counts with its result: every round, every model', async () => {
    writeFileSync(join(dir, 'replies.json'), JSON.stringify([reading(['diagram']), reading(['chemistry']), reading(['chemistry'])]));
    const people = [{ label: 'p', token: 'tok' }];
    const opts = { people, run: runClaude, timeoutMs: 10_000, command: [process.execPath, FAKE], extraEnv: { FAKE_DIR: dir } };
    let t = Date.parse('2026-12-12T10:00:00Z');
    const q = createQueue({ rounds: [readingRound(opts)], mapRounds: [mapRound(opts)], delayMs: 1, marginMs: 0, dailyPages: 100, now: () => new Date(t) });
    const { key, upload } = await newResultsKey(await newDataKey());
    const job = { id: 'j1', accountId: 'acc', publicKey: upload.publicKey, neededBy: null, note: null, kind: 'pages', reading: 'full', plan: null };
    q.submit('p', { ...job, pages: [1, 2].map((n) => ({ page: n, fp: fp(n), text: `page ${n}`, image: PNG })) });
    t += 10;
    await q.tick();
    const [r] = q.resultsFor('p');
    const out = JSON.parse(new TextDecoder().decode(await openResult(key, r.accountId, r.id, r.sealed)));
    // Page 1 by Haiku; page 2 by Haiku, then Sonnet (chemistry)
    expect(out.usage).toEqual([
      { kind: 'read', model: 'claude-haiku-5-5', tokensIn: 2 * 2_902, tokensOut: 800, ms: expect.any(Number), calls: 2 },
      { kind: 'read', model: 'claude-sonnet-5-5', tokensIn: 2_902, tokensOut: 400, ms: expect.any(Number), calls: 1 },
    ]);
    expect(existsSync(join(dir, 'calls.jsonl'))).toBe(true);

    // Map work: its own kind
    rmSync(join(dir, 'calls.jsonl'));
    writeFileSync(join(dir, 'replies.json'), JSON.stringify([{ result: JSON.stringify({ topics: [{ key: 'N1', name: 'A', summary: 'B', sources: [{ file: 'F1', pages: [1] }] }] }) }]));
    q.submit('p', { ...job, id: 'm1', kind: 'map', pages: [], map: validateMap({ mode: 'full', files: [{ id: 'f1', title: 'Week 1', pages: [{ page: 1, text: 'x' }] }] }) });
    t += 10;
    await q.tick();
    const m = q.resultsFor('p').find((x) => x.id === 'm1');
    const mapped = JSON.parse(new TextDecoder().decode(await openResult(key, m.accountId, m.id, m.sealed)));
    expect(mapped.usage).toMatchObject([{ kind: 'map-topics', model: 'claude-sonnet-5-5', calls: 1 }]);
  });
});
