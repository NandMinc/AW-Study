// Which screen to show, from the URL's hash: #/ (the class list, the home page) and #/settings. The black box rebuild
// (#202) removed the prototype's screens (Tasks, a class's page, the slides, quizzes, Play, exam practice); the new
// screens (#209) add their routes here. An old address shows "Page not found" with a way back.
// The hash keeps everything on one page (the service worker serves it offline) while the back button and reloads
// still work. No router library.
import { useEffect, useState } from 'react';

export type Route = { name: 'classes' } | { name: 'settings' } | { name: 'not-found' };

const PATTERNS: [RegExp, () => Route][] = [
  [/^#?\/?$/, () => ({ name: 'classes' })],
  [/^#\/classes$/, () => ({ name: 'classes' })],
  [/^#\/settings$/, () => ({ name: 'settings' })],
];

export function parseRoute(hash: string): Route {
  for (const [pattern, make] of PATTERNS) if (pattern.test(hash)) return make();
  return { name: 'not-found' };
}

export function href(route: Exclude<Route, { name: 'not-found' }>): string {
  switch (route.name) {
    case 'classes':
      return '#/';
    case 'settings':
      return '#/settings';
  }
}

export function go(route: Exclude<Route, { name: 'not-found' }>): void {
  window.location.hash = href(route);
}

/** The current route, updated when the hash changes. */
export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    const update = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  return route;
}
