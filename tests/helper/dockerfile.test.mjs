// The helper's image copies its files by name (helper/Dockerfile), and the unit tests import them from the repo, so a new
// file missing from the COPY line passed every test while the real image couldn't start (#203, and nearly again in #208).
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const helper = fileURLToPath(new URL('../../helper/', import.meta.url));

describe('the helper image', () => {
  it('copies every module in helper/', () => {
    const copy = readFileSync(`${helper}Dockerfile`, 'utf8').split('\n').find((l) => l.startsWith('COPY ')) ?? '';
    const copied = new Set(copy.split(/\s+/).slice(1, -1));
    const modules = readdirSync(helper).filter((f) => f.endsWith('.mjs'));
    expect(modules.length).toBeGreaterThan(5);
    expect(modules.filter((m) => !copied.has(m))).toEqual([]);
  });
});
