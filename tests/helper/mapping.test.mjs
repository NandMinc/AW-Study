// Mapping a class into topics (#203, helper/mapping.mjs): what a map request may hold, what Claude reads, and how its
// reply becomes the next topic map: ids kept for the same topics, merges and splits recorded as lineage, a forgetful
// reply never losing a topic, and deleted files' topics dropped. Pure: nothing runs Claude here.
import { describe, expect, it } from 'vitest';
import { InputError, ReplyError } from '../../helper/jobs.mjs';
import { checkMap, condense, MAP_LIMITS, mapPrompt, validateMap } from '../../helper/mapping.mjs';

const FILE_A = 'file-aaaa';
const FILE_B = 'file-bbbb';
const pagesOf = (n, word) => Array.from({ length: n }, (_, i) => ({ page: i + 1, text: `${word} page ${i + 1}` }));
const fileA = { id: FILE_A, title: 'Week 1 Acids and bases', pages: pagesOf(10, 'acids') };
const fileB = { id: FILE_B, title: 'Week 2 Resonance', pages: pagesOf(8, 'resonance') };

const topic = (id, position, sources, more = {}) => ({
  id,
  name: `Topic ${id}`,
  summary: `What ${id} covers.`,
  position,
  positionHint: 'Week 1',
  difficulty: 0.4,
  sources,
  ...more,
});
const refs = (fileId, ...pages) => pages.map((page) => ({ fileId, page }));
// Two topics already found in file A
const EXISTING = [topic('t-acid', 0, refs(FILE_A, 1, 2, 3, 4)), topic('t-buffer', 1, refs(FILE_A, 5, 6, 7, 8))];

let n = 0;
const newId = () => `new-${++n}`;
const reply = (value) => JSON.stringify(value);
const fresh = (key, file, pages, more = {}) => ({ key, name: `New ${key}`, summary: `About ${key}.`, hint: 'Week 2', difficulty: 0.6, sources: [{ file, pages }], ...more });

function incremental(existing = EXISTING, present = [FILE_A, FILE_B]) {
  return validateMap({ mode: 'incremental', files: [fileB], present, existing });
}
function full(existing = EXISTING, files = [fileA, fileB]) {
  return validateMap({ mode: 'full', files, existing });
}

describe('a map request', () => {
  it('is checked: mode, files, pages, present, existing topics', () => {
    const ok = incremental();
    expect(ok.files[0].id).toBe(FILE_B);
    expect(ok.existing.map((t) => t.id)).toEqual(['t-acid', 't-buffer']);
    const refuse = (body) => expect(() => validateMap(body)).toThrow(InputError);
    refuse({ mode: 'sometimes', files: [fileA] });
    refuse({ mode: 'full', files: [] });
    refuse({ mode: 'full', files: [{ ...fileA, pages: [{ page: 1, text: 'a' }, { page: 1, text: 'b' }] }] });
    refuse({ mode: 'full', files: [{ ...fileA, id: 'not an id!' }] });
    refuse({ mode: 'incremental', files: [fileB], present: [FILE_A] }); // the file sent must be present
    refuse({ mode: 'full', files: [fileB], present: [FILE_A, FILE_B] }); // a full re-map sends every file
    refuse({ mode: 'full', files: [fileA], existing: [EXISTING[0], EXISTING[0]] });
    refuse({ mode: 'full', files: [fileA], existing: [{ ...EXISTING[0], difficulty: 2 }] });
    refuse({ mode: 'full', files: [fileA], existing: [{ ...EXISTING[0], sources: [] }] });
    const many = Array.from({ length: 3 }, (_, i) => ({ id: `f${i}`, title: 'x', pages: pagesOf(MAP_LIMITS.pages / 2, 'x') }));
    refuse({ mode: 'full', files: many });
  });

  it('puts existing topics in course order', () => {
    const input = validateMap({ mode: 'full', files: [fileA], existing: [EXISTING[1], EXISTING[0]] });
    expect(input.existing.map((t) => t.id)).toEqual(['t-acid', 't-buffer']);
  });
});

describe('what Claude reads', () => {
  it('shortens pages to share the budget, and leaves empty pages out', () => {
    const long = { id: 'f', title: 'Long', pages: [{ page: 1, text: 'x '.repeat(5_000) }, { page: 2, text: '   ' }, { page: 3, text: 'short' }] };
    const [f] = condense([long], 1_000);
    expect(f.pages.map((p) => p.page)).toEqual([1, 3]);
    expect(f.pages[0].text.length).toBe(500 + 1); // half the budget each, and an ellipsis
    expect(f.pages[1].text).toBe('short');
    // Never less than the floor, however many pages
    const [g] = condense([long], 10);
    expect(g.pages[0].text.length).toBe(MAP_LIMITS.minPerPage + 1);
  });

  it('never shows real ids: files and topics go by key, the material inside the data block', () => {
    const prompt = mapPrompt(incremental(), 'nonce');
    expect(prompt).not.toContain(FILE_A);
    expect(prompt).not.toContain(FILE_B);
    expect(prompt).not.toContain('"t-acid"'); // (its name, "Topic t-acid", is in there: names are material)
    const data = JSON.parse(prompt.split('<<<DATA nonce>>>\n')[1].split('\n<<<END DATA nonce>>>')[0]);
    expect(data.files).toEqual([{ key: 'F1', title: fileB.title, pages: fileB.pages }]);
    // Incremental: an existing topic's pages are in files Claude can't see, so they're only counted
    expect(data.existing[0]).toMatchObject({ key: 'T1', name: 'Topic t-acid', pages: '', otherPages: 4 });
    expect(prompt).toContain('only the files just added');
    expect(prompt).not.toContain('splitFrom');
  });

  it('in a full re-map, shows where each existing topic came from, and allows splits and drops', () => {
    const prompt = mapPrompt(full(), 'nonce');
    const data = JSON.parse(prompt.split('<<<DATA nonce>>>\n')[1].split('\n<<<END DATA nonce>>>')[0]);
    expect(data.existing[1]).toMatchObject({ key: 'T2', pages: 'F1 5-8', otherPages: 0 });
    expect(prompt).toContain('splitFrom');
    expect(prompt).toContain('"dropped"');
  });
});

describe('an incremental reply', () => {
  it('keeps existing ids, adds new topics with new ids where Claude placed them, and adds new pages', () => {
    const input = incremental();
    const map = checkMap(reply({ topics: [{ key: 'T1' }, fresh('N1', 'F1', [1, 2, 3]), { key: 'T2', sources: [{ file: 'F1', pages: [7, 8] }] }] }), input, newId);
    expect(map.mode).toBe('incremental');
    expect(map.topics.map((t) => [t.id, t.position])).toEqual([
      ['t-acid', 0],
      [expect.stringMatching(/^new-/), 1],
      ['t-buffer', 2],
    ]);
    expect(map.topics[0]).toMatchObject({ name: 'Topic t-acid', sources: refs(FILE_A, 1, 2, 3, 4), mergedFrom: [], splitFrom: null });
    expect(map.topics[1]).toMatchObject({ name: 'New N1', positionHint: 'Week 2', difficulty: 0.6, sources: refs(FILE_B, 1, 2, 3) });
    expect(map.topics[2].sources).toEqual([...refs(FILE_A, 5, 6, 7, 8), ...refs(FILE_B, 7, 8)]);
    expect(map.retired).toEqual([]);
    expect(map.fileIds).toEqual([FILE_A, FILE_B]);
  });

  it('keeps an existing topic Claude forgot, after the one before it', () => {
    const three = [...EXISTING, topic('t-ph', 2, refs(FILE_A, 9, 10))];
    const map = checkMap(reply({ topics: [{ key: 'T1' }, { key: 'T3' }, fresh('N1', 'F1', [1])] }), incremental(three), newId);
    expect(map.topics.map((t) => t.id)).toEqual(['t-acid', 't-buffer', 't-ph', expect.stringMatching(/^new-/)]);
    // Forgot the first: it goes first
    const first = checkMap(reply({ topics: [fresh('N1', 'F1', [1]), { key: 'T2' }] }), incremental(), newId);
    expect(first.topics.map((t) => t.id)).toEqual(['t-acid', expect.stringMatching(/^new-/), 't-buffer']);
  });

  it('records a merge: the topic that stays lists the merged one, which is retired into it with its pages', () => {
    const map = checkMap(reply({ topics: [{ key: 'T1', from: ['T2'] }, fresh('N1', 'F1', [1])] }), incremental(), newId);
    expect(map.topics[0]).toMatchObject({ id: 't-acid', mergedFrom: ['t-buffer'], sources: refs(FILE_A, 1, 2, 3, 4, 5, 6, 7, 8) });
    expect(map.retired).toEqual([{ id: 't-buffer', name: 'Topic t-buffer', replacedBy: ['t-acid'] }]);
  });

  it('records a merge into a new topic: both old ones retired into it', () => {
    const map = checkMap(reply({ topics: [fresh('N1', 'F1', [1], { from: ['T1', 'T2'] })] }), incremental(), newId);
    const [merged] = map.topics;
    expect(merged.mergedFrom).toEqual(['t-acid', 't-buffer']);
    expect(map.retired.map((r) => [r.id, r.replacedBy])).toEqual([
      ['t-acid', [merged.id]],
      ['t-buffer', [merged.id]],
    ]);
  });

  it('ignores splits and drops: they need the pages an existing topic came from', () => {
    const map = checkMap(reply({ topics: [fresh('N1', 'F1', [1], { splitFrom: 'T1' }), { key: 'T2' }], dropped: ['T2'] }), incremental(), newId);
    expect(map.topics.map((t) => t.id)).toEqual(['t-acid', expect.stringMatching(/^new-/), 't-buffer']);
    expect(map.topics[1].splitFrom).toBeNull();
    expect(map.retired).toEqual([]);
  });

  it('drops a topic whose pages were all in a deleted file: retired with no replacement', () => {
    const fileC = 'file-cccc';
    const existing = [...EXISTING, topic('t-gone', 2, refs(fileC, 1, 2))];
    const map = checkMap(reply({ topics: [{ key: 'T1' }, { key: 'T2' }, { key: 'T3' }, fresh('N1', 'F1', [1])] }), incremental(existing), newId);
    expect(map.topics.map((t) => t.id)).not.toContain('t-gone');
    expect(map.retired).toEqual([{ id: 't-gone', name: 'Topic t-gone', replacedBy: [] }]);
    // A topic with some pages left keeps them and stays
    const mixed = [topic('t-mixed', 0, [...refs(fileC, 1), ...refs(FILE_A, 1)])];
    const kept = checkMap(reply({ topics: [{ key: 'T1' }] }), incremental(mixed), newId);
    expect(kept.topics[0]).toMatchObject({ id: 't-mixed', sources: refs(FILE_A, 1) });
  });

  it('leaves out pages that weren’t sent, and keeps lengths and difficulty in bounds', () => {
    const map = checkMap(
      reply({ topics: [{ key: 'T1' }, { key: 'T2' }, fresh('N1', 'F1', [2, 99, 'x'], { name: 'n'.repeat(500), difficulty: 7 })] }),
      incremental(),
      newId,
    );
    expect(map.topics[2]).toMatchObject({ sources: refs(FILE_B, 2), difficulty: 1 });
    expect(map.topics[2].name).toHaveLength(MAP_LIMITS.name);
  });

  it('refuses replies it can’t trust (the helper asks again)', () => {
    const input = incremental();
    const refuse = (value) => expect(() => checkMap(typeof value === 'string' ? value : reply(value), input, newId)).toThrow(ReplyError);
    refuse('no json here');
    refuse({ topics: [] });
    refuse({ topics: [{ key: 'T1' }, { key: 'T1' }] }); // twice
    refuse({ topics: [{ key: 'T9' }] }); // not an existing topic
    refuse({ topics: [{ key: 'N1', name: 'No summary', sources: [{ file: 'F1', pages: [1] }] }] });
    refuse({ topics: [fresh('N1', 'F1', [99])] }); // new, but no page that was sent
    refuse({ topics: [fresh('N1', 'F9', [1])] }); // a file that wasn't sent
    refuse({ topics: [{ key: 'T1', from: ['T2'] }, { key: 'T2' }] }); // listed and merged
    refuse({ topics: [{ key: 'T1', from: ['T2'] }, fresh('N1', 'F1', [1], { from: ['T2'] })] }); // merged twice
    refuse({ topics: [{ key: 'T1', from: ['T1'] }] }); // into itself
  });
});

describe('a full re-map', () => {
  it('takes Claude’s pages and names as the whole story, keeping ids', () => {
    const map = checkMap(
      reply({ topics: [{ key: 'T1', name: 'Acids, renamed', sources: [{ file: 'F1', pages: [1, 2] }] }, { key: 'T2' }, fresh('N1', 'F2', [1, 2])] }),
      full(),
      newId,
    );
    expect(map.mode).toBe('full');
    expect(map.topics[0]).toMatchObject({ id: 't-acid', name: 'Acids, renamed', summary: 'What t-acid covers.', sources: refs(FILE_A, 1, 2) });
    expect(map.topics[1]).toMatchObject({ id: 't-buffer', sources: refs(FILE_A, 5, 6, 7, 8) }); // no pages given: keeps its own
    expect(map.topics[2].sources).toEqual(refs(FILE_B, 1, 2));
  });

  it('records a split: each part records its parent, which is retired into all of them', () => {
    const map = checkMap(
      reply({ topics: [fresh('N1', 'F1', [1, 2], { splitFrom: 'T1' }), fresh('N2', 'F1', [3, 4], { splitFrom: 'T1' }), { key: 'T2' }] }),
      full(),
      newId,
    );
    const [a, b] = map.topics;
    expect([a.splitFrom, b.splitFrom]).toEqual(['t-acid', 't-acid']);
    expect(map.topics.map((t) => t.id)).not.toContain('t-acid');
    expect(map.retired).toEqual([{ id: 't-acid', name: 'Topic t-acid', replacedBy: [a.id, b.id] }]);
  });

  it('treats a "split" from a topic that stays as a plain new topic', () => {
    const map = checkMap(reply({ topics: [{ key: 'T1' }, fresh('N1', 'F1', [3], { splitFrom: 'T1' }), { key: 'T2' }] }), full(), newId);
    expect(map.topics[1].splitFrom).toBeNull();
    expect(map.retired).toEqual([]);
  });

  it('drops what Claude says no longer matches the files', () => {
    const map = checkMap(reply({ topics: [{ key: 'T1' }], dropped: ['T2'] }), full(), newId);
    expect(map.topics.map((t) => t.id)).toEqual(['t-acid']);
    expect(map.retired).toEqual([{ id: 't-buffer', name: 'Topic t-buffer', replacedBy: [] }]);
    expect(() => checkMap(reply({ topics: [{ key: 'T1' }], dropped: ['T1'] }), full(), newId)).toThrow(ReplyError);
    expect(() => checkMap(reply({ topics: [fresh('N1', 'F1', [1], { splitFrom: 'T1' })], dropped: ['T1'] }), full(), newId)).toThrow(ReplyError);
  });

  it('maps a class for the first time: every topic new, in Claude’s order', () => {
    const map = checkMap(reply({ topics: [fresh('N1', 'F1', [1, 2]), fresh('N2', 'F2', [1])] }), full([]), newId);
    expect(map.topics.map((t) => t.position)).toEqual([0, 1]);
    expect(new Set(map.topics.map((t) => t.id)).size).toBe(2);
    expect(map.retired).toEqual([]);
  });

  it('gives every new topic a fresh UUID, never an existing topic’s id', () => {
    const ids = new Set();
    for (let i = 0; i < 20; i++) {
      for (const t of checkMap(reply({ topics: [{ key: 'T1' }, { key: 'T2' }, fresh('N1', 'F1', [1]), fresh('N2', 'F2', [1])] }), full()).topics) {
        if (t.id.startsWith('t-')) continue;
        expect(t.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
        ids.add(t.id);
      }
    }
    expect(ids.size).toBe(40);
  });
});

describe('the map round (background, through the queue)', async () => {
  const { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const { runClaude } = await import('../../helper/claude.mjs');
  const { mapRound } = await import('../../helper/rounds.mjs');
  const FAKE = fileURLToPath(new URL('./fake-claude.mjs', import.meta.url));

  function setup(replies) {
    const dir = mkdtempSync(join(tmpdir(), 'honed-map-'));
    writeFileSync(join(dir, 'replies.json'), JSON.stringify(replies));
    const logs = [];
    const round = mapRound({ people: [{ label: 'person2', token: 'tok' }], run: runClaude, timeoutMs: 10_000, command: [process.execPath, FAKE], extraEnv: { FAKE_DIR: dir }, log: (l) => logs.push(l) });
    const calls = () => (existsSync(join(dir, 'calls.jsonl')) ? readFileSync(join(dir, 'calls.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
    return { round, calls, logs, done: () => rmSync(dir, { recursive: true, force: true }) };
  }

  it('asks Sonnet, gives the next map, and logs counts only', async () => {
    const s = setup([{ result: reply({ topics: [{ key: 'T1' }, { key: 'T2' }, fresh('N1', 'F1', [1])] }) }]);
    const out = await s.round.run({ map: incremental(), person: 'person2' });
    expect(out.done).toBe(true);
    expect(out.output.map.topics.map((t) => t.id).slice(0, 2)).toEqual(['t-acid', 't-buffer']);
    const [call] = s.calls();
    expect(call.argv[call.argv.indexOf('--model') + 1]).toBe('claude-sonnet-5-5');
    expect(s.logs).toEqual([expect.objectContaining({ work: 'map topics', person: 'person2', mode: 'incremental' })]);
    expect(JSON.stringify(s.logs)).not.toContain('Topic t-acid');
    s.done();
  });

  it('asks once more for an unusable answer, then fails the round (the queue tries again later)', async () => {
    const s = setup([{ result: 'no json' }, { result: reply({ topics: [] }) }]);
    await expect(s.round.run({ map: incremental(), person: 'person2' })).rejects.toThrow(/couldn't be mapped/);
    expect(s.calls()).toHaveLength(2);
    s.done();
  });
});
