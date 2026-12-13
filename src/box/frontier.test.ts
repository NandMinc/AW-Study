// The frontier (#205): topics come in by course position, while the student is coping, up to the daily cap. Times and
// time zones are passed in.
import { describe, expect, it } from 'vitest';
import type { Stage, Topic, TopicMap, TopicState } from '../types/box';
import { frontier } from './frontier';
import { LOOKAHEAD, NEW_PER_DAY, NEW_PER_QUIZ, RECALL_THRESHOLD } from './rules';

const NOW = new Date('2026-12-05T18:00:00.000Z'); // 13:00 in New York
const topic = (id: string, position: number): Topic => ({ id, name: id, summary: id, position, positionHint: '', difficulty: 0.5, sources: [{ fileId: 'f', page: 1 }], mergedFrom: [], splitFrom: null });
const map = (count: number): TopicMap => ({
  id: 'topics-c1',
  courseId: 'c1',
  version: 1,
  mode: 'full',
  // Listed backwards: course position decides, not the list's order
  topics: Array.from({ length: count }, (_, i) => topic(`t${i}`, i)).reverse(),
  retired: [],
  fileIds: ['f'],
  madeAt: NOW.toISOString(),
});
const waiting = (id: string): TopicState => ({ topicId: id, stage: 'not-started', card: null, level: 1, recall: null, introducedAt: null, lastSeenAt: null, attempts: 0 });
const active = (id: string, recall: number, introducedAt: string, stage: Stage = 'learning'): TopicState => ({ ...waiting(id), stage, recall, introducedAt, lastSeenAt: introducedAt, attempts: 1, card: {} as TopicState['card'] });

describe('the frontier', () => {
  it('starts with the first topics in course order, a few at a time, and looks ahead for practice sets', () => {
    const m = map(10);
    const f = frontier(m, m.topics.map((t) => waiting(t.id)), NOW, 'UTC');
    expect(f.introduce).toEqual(['t0', 't1'].slice(0, NEW_PER_QUIZ));
    expect(f.lookahead).toEqual(['t0', 't1', 't2', 't3'].slice(0, LOOKAHEAD));
    expect(f).toMatchObject({ why: 'introducing', averageRecall: null });
  });

  it('moves on while the active topics are recalled well, and holds while they aren’t', () => {
    const m = map(6);
    const yesterday = '2026-12-04T15:00:00.000Z';
    const states = (recall: number) => [active('t0', recall, yesterday), active('t1', recall, yesterday), ...['t2', 't3', 't4', 't5'].map(waiting)];
    expect(frontier(m, states(RECALL_THRESHOLD + 0.05), NOW, 'UTC')).toMatchObject({ introduce: ['t2', 't3'].slice(0, NEW_PER_QUIZ), why: 'introducing' });
    expect(frontier(m, states(RECALL_THRESHOLD - 0.05), NOW, 'UTC')).toMatchObject({ introduce: [], why: 'not-coping', lookahead: ['t2', 't3', 't4'].slice(0, LOOKAHEAD) });
    // On average: one weak topic among strong ones doesn't hold it
    const mixed = [active('t0', 0.95, yesterday), active('t1', 0.95, yesterday), active('t2', RECALL_THRESHOLD - 0.1, yesterday), ...['t3', 't4', 't5'].map(waiting)];
    expect(frontier(m, mixed, NOW, 'UTC').why).toBe('introducing');
  });

  it('stops at the daily cap, counted by study day in the student’s time zone', () => {
    const m = map(NEW_PER_DAY + 3);
    const ids = m.topics.map((t) => t.id).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
    const introducedAt = (iso: string) => ids.map((id, i) => (i < NEW_PER_DAY ? active(id, 0.95, iso) : waiting(id)));
    // All introduced this morning (New York): the cap is reached
    expect(frontier(m, introducedAt('2026-12-05T14:00:00.000Z'), NOW, 'America/New_York')).toMatchObject({ introduce: [], why: 'daily-cap' });
    // At 2 a.m. New York time: still yesterday's study day (days start at 4 a.m.), so today has room
    expect(frontier(m, introducedAt('2026-12-05T07:00:00.000Z'), NOW, 'America/New_York').introduce).toHaveLength(Math.min(NEW_PER_QUIZ, 3));
    // The same moment in Tokyo is already the afternoon of Dec 5: there it counts for today
    expect(frontier(m, introducedAt('2026-12-05T07:00:00.000Z'), new Date('2026-12-05T10:00:00.000Z'), 'Asia/Tokyo').why).toBe('daily-cap');
    // Partly used: only what's left of the cap
    const three = ids.map((id, i) => (i < NEW_PER_DAY - 1 ? active(id, 0.95, '2026-12-05T14:00:00.000Z') : waiting(id)));
    expect(frontier(m, three, NOW, 'America/New_York').introduce).toEqual([ids[NEW_PER_DAY - 1]]);
  });

  it('says so when every topic has started', () => {
    const m = map(2);
    expect(frontier(m, [active('t0', 0.9, '2026-12-01T10:00:00.000Z'), active('t1', 0.9, '2026-12-01T10:00:00.000Z')], NOW, 'UTC')).toMatchObject({ introduce: [], lookahead: [], why: 'all-started' });
  });
});
