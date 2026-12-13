// Which screen to show, from the URL's hash: #/ (the class list, the home page; #/tour opens the first-run tour on
// it, from Settings), #/settings, a class's files
// (#/class/<id>), its quiz (#/class/<id>/quiz, #209) and Give exam (#/class/<id>/exam, #210). The prototype's other addresses (removed in #202) show
// "Page not found" with a way back.
// The hash keeps everything on one page (the service worker serves it offline) while the back button and reloads
// still work. No router library.
import { useEffect, useState } from 'react';

export type Route =
  | { name: 'classes'; tour?: boolean }
  | { name: 'settings' }
  | { name: 'class'; courseId: string }
  | { name: 'quiz'; courseId: string }
  | { name: 'exam'; courseId: string }
  | { name: 'developer' }
  | { name: 'debug'; courseId: string }
  | { name: 'not-found' };

const ID = '([A-Za-z0-9_-]+)';

const PATTERNS: [RegExp, (m: RegExpExecArray) => Route][] = [
  [/^#?\/?$/, () => ({ name: 'classes' })],
  [/^#\/classes$/, () => ({ name: 'classes' })],
  [/^#\/tour$/, () => ({ name: 'classes', tour: true })],
  [/^#\/settings$/, () => ({ name: 'settings' })],
  [new RegExp(`^#/class/${ID}$`), (m) => ({ name: 'class', courseId: m[1]! })],
  [new RegExp(`^#/class/${ID}/quiz$`), (m) => ({ name: 'quiz', courseId: m[1]! })],
  [new RegExp(`^#/class/${ID}/exam$`), (m) => ({ name: 'exam', courseId: m[1]! })],
  [/^#\/developer$/, () => ({ name: 'developer' })],
  [new RegExp(`^#/developer/${ID}$`), (m) => ({ name: 'debug', courseId: m[1]! })],
];

export function parseRoute(hash: string): Route {
  for (const [pattern, make] of PATTERNS) {
    const m = pattern.exec(hash);
    if (m) return make(m);
  }
  return { name: 'not-found' };
}

export function href(route: Exclude<Route, { name: 'not-found' }>): string {
  switch (route.name) {
    case 'classes':
      return route.tour ? '#/tour' : '#/';
    case 'settings':
      return '#/settings';
    case 'class':
      return `#/class/${route.courseId}`;
    case 'quiz':
      return `#/class/${route.courseId}/quiz`;
    case 'exam':
      return `#/class/${route.courseId}/exam`;
    case 'developer':
      return '#/developer';
    case 'debug':
      return `#/developer/${route.courseId}`;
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
