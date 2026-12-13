// The learner model (#205): grades, levels, stages and replay through the topic lineage. Times are fixed; nothing
// reads the clock or the machine's time zone.
import { describe, expect, it } from 'vitest';
import type { Attempt, AttemptAnswer, Level, RetiredTopic, Topic, TopicMap } from '../types/box';
import { createEmptyCard, Rating } from 'ts-fsrs';
import { gradeTopic, nextLevel, recallAt, replay, scheduler } from './learner';

const DAY = 86_400_000;
const T0 = Date.parse('2026-12-01T18:00:00.000Z');
const at = (days: number) => new Date(T0 + days * DAY);

const choice = (topicId: string, level: Level, right: boolean, n = 0): AttemptAnswer => ({ form: 'choice', questionId: `q-${topicId}-${level}-${n}-${right}`, topicId, level, chosen: right ? 0 : 1, right, ms: 1000 });
const short = (topicId: string, mark: number, outOf = 2): AttemptAnswer => ({ form: 'short', questionId: `s-${topicId}-${mark}`, topicId, level: 3, typed: 'x', mark, outOf, feedback: '', ms: 1000 });

let attemptCount = 0;
function attempt(days: number, answers: AttemptAnswer[]): Attempt {
  const finishedAt = at(days).toISOString();
  return { id: `a${++attemptCount}`, courseId: 'c1', profile: 'quiz', examTopicIds: null, seed: 1, startedAt: finishedAt, finishedAt, answers, right: 0, asked: answers.length, score: 0, createdAt: finishedAt };
}

const topic = (id: string, position: number, extra: Partial<Topic> = {}): Topic => ({ id, name: id, summary: id, position, positionHint: '', difficulty: 0.5, sources: [{ fileId: 'f', page: 1 }], mergedFrom: [], splitFrom: null, ...extra });
const map = (topics: Topic[], retired: RetiredTopic[] = []): TopicMap => ({ id: 'topics-c1', courseId: 'c1', version: 1, mode: 'full', topics, retired, fileIds: ['f'], madeAt: at(0).toISOString() });
const retire = (id: string, replacedBy: string[], days: number): RetiredTopic => ({ id, name: id, replacedBy, retiredAt: at(days).toISOString() });

const allRight = (id: string, level: Level = 1, count = 2) => Array.from({ length: count }, (_, n) => choice(id, level, true, n));
const stateOf = (m: TopicMap, attempts: Attempt[], days: number, id: string) => replay(m, attempts, at(days)).find((s) => s.topicId === id)!;

describe('the grade a quiz gives a topic', () => {
  it('all right is Good; above its level, or at first contact, Easy; mostly right Hard; mostly wrong Again', () => {
    expect(gradeTopic([choice('t', 1, true), choice('t', 1, true)], 1, false)).toBe('good');
    expect(gradeTopic([choice('t', 2, true)], 1, false)).toBe('easy');
    expect(gradeTopic([choice('t', 1, true)], 1, true)).toBe('easy');
    expect(gradeTopic([choice('t', 3, true), choice('t', 1, false)], 3, false)).toBe('hard'); // 3 of 4 by weight
    expect(gradeTopic([choice('t', 1, true), choice('t', 3, false)], 1, false)).toBe('again'); // 1 of 4 by weight
    expect(gradeTopic([short('t', 2)], 3, false)).toBe('good'); // full marks
    expect(gradeTopic([short('t', 1)], 3, false)).toBe('again'); // half: below mostly right
  });

  it('is weighted by level: one wrong easy question among hard right ones is still mostly right', () => {
    // Unweighted, 2 of 3 right; by weight, 3+3 of 7
    expect(gradeTopic([choice('t', 3, true), choice('t', 3, true), choice('t', 1, false)], 3, false)).toBe('hard');
    expect(gradeTopic([choice('t', 1, true), choice('t', 1, true), choice('t', 3, false)], 1, false)).toBe('again');
  });
});

describe('the level beside FSRS', () => {
  it('rises after a run of right answers at or above it, and falls one for a wrong one at or below it', () => {
    expect(nextLevel(1, 0, allRight('t', 1, 3))).toEqual({ level: 2, run: 0 });
    expect(nextLevel(1, 0, allRight('t', 1, 2))).toEqual({ level: 1, run: 2 });
    expect(nextLevel(1, 2, allRight('t', 1, 1))).toEqual({ level: 2, run: 0 }); // the run carries across quizzes
    expect(nextLevel(2, 0, allRight('t', 1, 3))).toEqual({ level: 2, run: 0 }); // easier questions don't count
    expect(nextLevel(3, 0, allRight('t', 3, 5)).level).toBe(3); // never above 3
    expect(nextLevel(2, 2, [choice('t', 2, false)])).toEqual({ level: 1, run: 0 });
    expect(nextLevel(3, 0, [choice('t', 3, false), choice('t', 2, false)])).toEqual({ level: 2, run: 0 }); // one level a quiz
    expect(nextLevel(1, 0, [choice('t', 1, false)])).toEqual({ level: 1, run: 0 }); // never below 1
    expect(nextLevel(2, 2, [choice('t', 3, false)])).toEqual({ level: 2, run: 0 }); // above it: only the run ends
  });
});

describe('recall', () => {
  it('is FSRS’s forgetting curve: the library’s value at whole days, and falling within a day too', () => {
    let card = createEmptyCard(at(0));
    card = scheduler.next(card, at(0), Rating.Good).card;
    card = scheduler.next(card, at(3), Rating.Again).card;
    for (const days of [3, 4, 5, 10, 30]) expect(recallAt(card, at(days))).toBeCloseTo(scheduler.retrievability(card, at(days)), 6);
    expect(recallAt(card, at(3))).toBe(1);
    expect(recallAt(card, at(3.5))).toBeLessThan(0.95); // a lapse this morning already shows by the evening
    expect(recallAt(createEmptyCard(at(0)), at(1))).toBe(0);
  });
});

describe('replaying the attempts', () => {
  const m = map([topic('t2', 1), topic('t1', 0)]);

  it('with no answers every topic is not started; topics come back in course order', () => {
    expect(replay(m, [], at(0)).map((s) => [s.topicId, s.stage, s.card, s.recall])).toEqual([
      ['t1', 'not-started', null, null],
      ['t2', 'not-started', null, null],
    ]);
  });

  it('a probe answered wrong is new learning at level 1; right first time is fast-tracked', () => {
    const wrong = stateOf(m, [attempt(0, [choice('t1', 1, false), choice('t1', 1, false)])], 0, 't1');
    expect(wrong).toMatchObject({ stage: 'new', level: 1, attempts: 1, introducedAt: at(0).toISOString() });
    const right = stateOf(m, [attempt(0, allRight('t1'))], 0, 't1');
    expect(right).toMatchObject({ stage: 'learning', level: 2, attempts: 1 });
    expect(Date.parse(right.card!.due)).toBeGreaterThan(Date.parse(wrong.card!.due)); // and Easy schedules it further out
  });

  it('one FSRS review per topic per quiz, however many of its questions it asked', () => {
    const s = stateOf(m, [attempt(0, [choice('t1', 1, false)]), attempt(1, [...allRight('t1', 1, 4), choice('t2', 1, false)])], 1, 't1');
    expect(s.card!.reps).toBe(2);
    expect(s.attempts).toBe(2);
    expect(s.lastSeenAt).toBe(at(1).toISOString());
    expect(s.card!.elapsedDays).toBe(1);
  });

  it('a low score brings the topic back sooner and lowers its level', () => {
    const start = [attempt(0, allRight('t1'))]; // fast-tracked to level 2
    const good = stateOf(m, [...start, attempt(3, allRight('t1', 2))], 3, 't1');
    const bad = stateOf(m, [...start, attempt(3, [choice('t1', 2, false), choice('t1', 2, false)])], 3, 't1');
    expect(Date.parse(bad.card!.due)).toBeLessThan(Date.parse(good.card!.due));
    expect(bad.level).toBe(1);
    expect(bad.card!.lapses).toBe(1);
  });

  it('recall fades with time, and a topic is known only at level 3 while recall is high', () => {
    const history = [attempt(0, allRight('t1', 1)), attempt(2, allRight('t1', 2, 3)), attempt(6, allRight('t1', 3, 3))];
    const soon = stateOf(m, history, 6, 't1');
    expect(soon.level).toBe(3);
    expect(soon.recall!).toBeGreaterThan(0.95);
    expect(soon.stage).toBe('known');
    const later = stateOf(m, history, 200, 't1');
    expect(later.recall!).toBeLessThan(soon.recall!);
    expect(later.stage).toBe('learning');
  });

  it('is rebuilt exactly: the same answers in any order of the list give the same state', () => {
    const history = [attempt(0, [choice('t1', 1, true), choice('t2', 1, false)]), attempt(2, [choice('t1', 2, false), ...allRight('t2')]), attempt(5, allRight('t1', 1, 3))];
    const once = replay(m, history, at(7));
    expect(replay(m, [...history].reverse(), at(7))).toEqual(once);
    expect(replay(m, history, at(7))).toEqual(once);
  });
});

describe('replaying through the lineage', () => {
  it('a merge takes the weaker of its sources’ states, and old ids answered later count for the merged topic', () => {
    const strong = [attempt(0, allRight('a')), attempt(2, allRight('a', 2, 3))];
    const weak = [attempt(1, [choice('b', 1, false), choice('b', 1, false)])];
    const before = map([topic('a', 0), topic('b', 1)]);
    const b = stateOf(before, [...strong, ...weak], 3, 'b');

    const after = map([topic('c', 0, { mergedFrom: ['a', 'b'] })], [retire('a', ['c'], 3), retire('b', ['c'], 3)]);
    const c = stateOf(after, [...strong, ...weak], 3, 'c');
    expect(c.card).toEqual(b.card);
    expect(c.level).toBe(b.level);
    expect(c.introducedAt).toBe(at(0).toISOString()); // the earliest of the sources

    // A quiz answered under "a" after the merge (synced late) counts for c
    const late = stateOf(after, [...strong, ...weak, attempt(4, [choice('a', 1, false)])], 4, 'c');
    expect(late.card!.reps).toBe(c.card!.reps + 1);
  });

  it('a topic merged into one that already exists: the weaker of the two', () => {
    const history = [attempt(0, [choice('a', 1, false), choice('a', 1, false)]), attempt(0.5, allRight('b'))];
    const m = map([topic('b', 0)], [retire('a', ['b'], 1)]);
    const weakA = stateOf(map([topic('a', 0), topic('b', 1)]), history, 1, 'a');
    expect(stateOf(m, history, 1, 'b').card).toEqual(weakA.card);
    // And when the one already there is the weaker, it keeps its own
    const other = [attempt(0, allRight('a')), attempt(0.5, [choice('b', 1, false), choice('b', 1, false)])];
    const weakB = stateOf(map([topic('a', 0), topic('b', 1)]), other, 1, 'b');
    expect(stateOf(m, other, 1, 'b').card).toEqual(weakB.card);
  });

  it('a split gives each new topic a copy of the parent’s state', () => {
    const history = [attempt(0, allRight('p')), attempt(2, [choice('p', 2, true), choice('p', 2, false)])];
    const parent = stateOf(map([topic('p', 0)]), history, 3, 'p');
    const m = map([topic('q', 0, { splitFrom: 'p' }), topic('r', 1, { splitFrom: 'p' })], [retire('p', ['q', 'r'], 3)]);
    const [q, r] = replay(m, history, at(3));
    expect(q!.card).toEqual(parent.card);
    expect(r!.card).toEqual(parent.card);
    expect(q!.level).toBe(parent.level);
    // From there each goes its own way
    const more = replay(m, [...history, attempt(4, allRight('q', 2, 3))], at(4));
    expect(more[0]!.card!.reps).toBe(3);
    expect(more[1]!.card!.reps).toBe(2);
  });

  it('a chain of retirements resolves to today’s topics', () => {
    const history = [attempt(0, allRight('a')), attempt(3, [choice('a', 1, false)])]; // the second answered under "a" after both mappings
    const m = map([topic('c', 0)], [retire('a', ['b'], 1), retire('b', ['c'], 2)]);
    expect(stateOf(m, history, 3, 'c').card!.reps).toBe(2);
  });

  it('a dropped topic takes its answers with it; an id the map never had is ignored', () => {
    const history = [attempt(0, allRight('gone')), attempt(1, allRight('x')), attempt(2, allRight('stranger'))];
    const m = map([topic('x', 0)], [retire('gone', [], 1)]);
    expect(replay(m, history, at(2)).map((s) => [s.topicId, s.attempts])).toEqual([['x', 1]]);
  });

  it('a source that was never started passes nothing on', () => {
    const history = [attempt(0, allRight('a'))];
    const m = map([topic('c', 0, { mergedFrom: ['a', 'b'] })], [retire('a', ['c'], 1), retire('b', ['c'], 1)]);
    const a = stateOf(map([topic('a', 0), topic('b', 1)]), history, 1, 'a');
    expect(stateOf(m, history, 1, 'c').card).toEqual(a.card);
  });
});
