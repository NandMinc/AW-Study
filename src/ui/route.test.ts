import { describe, expect, it } from 'vitest';
import { href, parseRoute, type Route } from './route';

describe('parseRoute', () => {
  it('reads every screen: the class list is home', () => {
    expect(parseRoute('')).toEqual({ name: 'classes' });
    expect(parseRoute('#/')).toEqual({ name: 'classes' });
    expect(parseRoute('#/classes')).toEqual({ name: 'classes' });
    expect(parseRoute('#/settings')).toEqual({ name: 'settings' });
    expect(parseRoute('#/tour')).toEqual({ name: 'classes', tour: true });
    expect(parseRoute('#/class/c-1_A')).toEqual({ name: 'class', courseId: 'c-1_A' });
    expect(parseRoute('#/class/c1/quiz')).toEqual({ name: 'quiz', courseId: 'c1' });
    expect(parseRoute('#/class/c1/exam')).toEqual({ name: 'exam', courseId: 'c1' });
  });

  it('treats the prototype’s addresses (removed in #202) and anything else as not found', () => {
    for (const hash of ['#/tour/x', '#/play', '#/classes/new', '#/class/', '#/class/c1/', '#/class/a%20b', '#/class/c1/quiz/s1', '#/class/c1/slides/d1/2-4', '#/practice/e1', '#/settings/x', '#/nope']) {
      expect(parseRoute(hash), hash).toEqual({ name: 'not-found' });
    }
  });
});

describe('href', () => {
  it('round-trips every route', () => {
    const routes: Exclude<Route, { name: 'not-found' }>[] = [{ name: 'classes' }, { name: 'classes', tour: true }, { name: 'settings' }, { name: 'class', courseId: 'c1' }, { name: 'quiz', courseId: 'c1' }, { name: 'exam', courseId: 'c1' }, { name: 'developer' }, { name: 'debug', courseId: 'c1' }];
    for (const route of routes) expect(parseRoute(href(route))).toEqual(route);
  });
});
