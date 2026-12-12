// Page transitions (#149): which way a new screen slides in, from where you were and where you're going.
// Between the main pages, by the nav bar's order; anything else fades. Pure: App.tsx keeps the last route and
// applies it. The new screens (#209) add their depths here.
import type { Route } from './route';

export type PageMotion = 'forward' | 'back' | 'fade';

const MAIN_ORDER = ['classes', 'settings'] as const;

/** One screen: a change of route within it isn't a new page. */
export function pageKey(route: Route): string {
  return route.name;
}

/** How the screen for `to` comes in after `from`, or null when it's the same screen. */
export function pageMotion(from: Route, to: Route): PageMotion | null {
  if (pageKey(from) === pageKey(to)) return null;
  const a = MAIN_ORDER.indexOf(from.name as (typeof MAIN_ORDER)[number]);
  const b = MAIN_ORDER.indexOf(to.name as (typeof MAIN_ORDER)[number]);
  if (a >= 0 && b >= 0) return b > a ? 'forward' : 'back';
  return 'fade';
}
