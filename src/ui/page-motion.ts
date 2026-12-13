// Page transitions (#149): which way a new screen slides in, from where you were and where you're going.
// Between the main pages, by the nav bar's order; deeper into a class (its files, then its quiz) goes forward and
// back out goes back (#209); anything else fades. Pure: App.tsx keeps the last route and applies it.
import type { Route } from './route';

export type PageMotion = 'forward' | 'back' | 'fade';

const MAIN_ORDER = ['classes', 'settings'] as const;

/** One screen: a change of route within it isn't a new page. */
export function pageKey(route: Route): string {
  return 'courseId' in route ? `${route.name}:${route.courseId}` : route.name; // #/tour is the class list too
}

/** How deep a screen is: the class list, then a class, then its quiz. */
const DEPTH: Partial<Record<Route['name'], number>> = { classes: 0, class: 1, quiz: 2, exam: 2 };
/** The developer panel opens from Settings, and a class's debug view from the panel (#211). */
const DEV_DEPTH: Partial<Record<Route['name'], number>> = { settings: 0, developer: 1, debug: 2 };

/** How the screen for `to` comes in after `from`, or null when it's the same screen. */
export function pageMotion(from: Route, to: Route): PageMotion | null {
  if (pageKey(from) === pageKey(to)) return null;
  const a = MAIN_ORDER.indexOf(from.name as (typeof MAIN_ORDER)[number]);
  const b = MAIN_ORDER.indexOf(to.name as (typeof MAIN_ORDER)[number]);
  if (a >= 0 && b >= 0) return b > a ? 'forward' : 'back';
  for (const depth of [DEPTH, DEV_DEPTH]) {
    const da = depth[from.name];
    const db = depth[to.name];
    if (da !== undefined && db !== undefined && da !== db) return db > da ? 'forward' : 'back';
  }
  return 'fade';
}
