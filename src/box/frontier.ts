// The frontier (DESIGN "The black box", section 4; #205): "new" means newly introduced to the student, not newly
// uploaded. Topics come in by course position, a few at a time, only while the student is coping, and never more than
// the daily cap. Pure: the caller passes the states (learner.ts), `now` and the student's time zone.
import { studyDay } from '../lib/studyDay';
import type { TopicMap, TopicState } from '../types/box';
import { LOOKAHEAD, NEW_PER_DAY, NEW_PER_QUIZ, RECALL_THRESHOLD } from './rules';

export interface Frontier {
  /** Not-started topics to bring in now, in course order: the next quiz probes them. */
  introduce: string[];
  /** The next not-started topics in course order (those introduced now first): their practice sets are written ahead. */
  lookahead: string[];
  /** Why no more came in, for the debug view. */
  why: 'introducing' | 'all-started' | 'daily-cap' | 'not-coping';
  /** The active topics' average recall now, or null when none is active. */
  averageRecall: number | null;
}

/**
 * Where the frontier stands. New topics come in, at most NEW_PER_QUIZ at once, while the active topics' average recall
 * is at least RECALL_THRESHOLD (always when none is active yet), and only up to NEW_PER_DAY introduced per study day
 * (days start at 4 a.m. in `timeZone`). A topic with no questions yet is still named: assembly skips what it can't ask.
 */
export function frontier(map: TopicMap, states: TopicState[], now: Date, timeZone: string): Frontier {
  const stateOf = new Map(states.map((s) => [s.topicId, s]));
  const inOrder = [...map.topics].sort((a, b) => a.position - b.position);
  const waiting = inOrder.filter((t) => (stateOf.get(t.id)?.stage ?? 'not-started') === 'not-started').map((t) => t.id);
  const active = states.filter((s) => s.stage !== 'not-started' && s.recall !== null);
  const averageRecall = active.length === 0 ? null : active.reduce((n, s) => n + s.recall!, 0) / active.length;
  const today = studyDay(now, timeZone);
  const introducedToday = active.filter((s) => s.introducedAt !== null && studyDay(new Date(s.introducedAt), timeZone) === today).length;
  const room = Math.max(0, Math.min(NEW_PER_QUIZ, NEW_PER_DAY - introducedToday));

  let why: Frontier['why'] = 'introducing';
  if (waiting.length === 0) why = 'all-started';
  else if (averageRecall !== null && averageRecall < RECALL_THRESHOLD) why = 'not-coping';
  else if (room === 0) why = 'daily-cap';
  const introduce = why === 'introducing' ? waiting.slice(0, room) : [];
  return { introduce, lookahead: waiting.slice(0, LOOKAHEAD), why, averageRecall };
}
