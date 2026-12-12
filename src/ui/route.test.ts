import { describe, expect, it } from 'vitest';
import { href, parseRoute, type Route } from './route';

describe('parseRoute', () => {
  it('reads every screen: the class list is home', () => {
    expect(parseRoute('')).toEqual({ name: 'classes' });
    expect(parseRoute('#/')).toEqual({ name: 'classes' });
    expect(parseRoute('#/classes')).toEqual({ name: 'classes' });
    expect(parseRoute('#/settings')).toEqual({ name: 'settings' });
  });

  it('treats the prototype’s addresses (removed in #202) and anything else as not found', () => {
    for (const hash of ['#/tour', '#/play', '#/classes/new', '#/class/c1', '#/class/c1/quiz/s1', '#/class/c1/slides/d1/2-4', '#/practice/e1', '#/settings/x', '#/nope']) {
      expect(parseRoute(hash), hash).toEqual({ name: 'not-found' });
    }
  });
});

describe('href', () => {
  it('round-trips every route', () => {
    const routes: Exclude<Route, { name: 'not-found' }>[] = [{ name: 'classes' }, { name: 'settings' }];
    for (const route of routes) expect(parseRoute(href(route))).toEqual(route);
  });
});
