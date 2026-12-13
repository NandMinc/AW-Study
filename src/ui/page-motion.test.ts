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

  it('into a class and its quiz goes forward, back out goes back', () => {
    const cls: Route = { name: 'class', courseId: 'c1' };
    const quiz: Route = { name: 'quiz', courseId: 'c1' };
    expect(pageMotion(classes, cls)).toBe('forward');
    expect(pageMotion(classes, quiz)).toBe('forward');
    expect(pageMotion(cls, quiz)).toBe('forward');
    expect(pageMotion(quiz, cls)).toBe('back');
    expect(pageMotion(cls, { name: 'exam', courseId: 'c1' })).toBe('forward');
    expect(pageMotion(quiz, classes)).toBe('back');
    expect(pageMotion(cls, settings)).toBe('fade');
    // Another class is another screen
    expect(pageMotion(cls, { name: 'class', courseId: 'c2' })).toBe('fade');
  });

  it('into the developer panel from Settings, and a class’s debug view from it, goes forward (#211)', () => {
    const developer: Route = { name: 'developer' };
    const debug: Route = { name: 'debug', courseId: 'c1' };
    expect(pageMotion(settings, developer)).toBe('forward');
    expect(pageMotion(developer, debug)).toBe('forward');
    expect(pageMotion(debug, developer)).toBe('back');
    expect(pageMotion(developer, settings)).toBe('back');
    expect(pageMotion(debug, { name: 'class', courseId: 'c1' })).toBe('fade');
  });

  it('anything else fades; the same screen doesn’t move', () => {
    expect(pageMotion(classes, missing)).toBe('fade');
    expect(pageMotion(classes, classes)).toBeNull();
    expect(pageKey(settings)).toBe('settings');
    expect(pageMotion(classes, { name: 'classes', tour: true })).toBeNull();
  });
});
