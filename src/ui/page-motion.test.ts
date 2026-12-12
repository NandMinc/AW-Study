import { describe, expect, it } from 'vitest';
import { pageKey, pageMotion } from './page-motion';
import type { Route } from './route';

const classes: Route = { name: 'classes' };
const settings: Route = { name: 'settings' };
const missing: Route = { name: 'not-found' };

describe('pageMotion', () => {
  it('between the main pages, by the nav bar’s order', () => {
    expect(pageMotion(classes, settings)).toBe('forward');
    expect(pageMotion(settings, classes)).toBe('back');
  });

  it('anything else fades; the same screen doesn’t move', () => {
    expect(pageMotion(classes, missing)).toBe('fade');
    expect(pageMotion(classes, classes)).toBeNull();
    expect(pageKey(settings)).toBe('settings');
  });
});
