// The first run (#136, rewritten for the black box in #209): a short tour of the main ideas, then a Getting started
// checklist on the class list that ticks itself from the data (a class, its files, a first quiz). Pure, with tests.
// Whether the tour was seen and whether the checklist was skipped are device settings, not the user's data (like the
// theme, src/ui/theme.ts): localStorage, outside the encrypted store, never synced. The keys are new with the
// rebuild, so someone who saw the prototype's tour sees this one.
import { APP_NAME } from '../brand';

/** How far along a new user is, from the store. */
export interface StartProgress {
  classes: number;
  /** Classes with at least one file. */
  withFiles: number;
  /** Any quiz finished, ever. */
  quizzed: boolean;
  /** Where "add its files" goes: the first class without files, else the first class. */
  courseId: string | null;
}

export type StepId = 'class' | 'files' | 'quiz';

export function startSteps(p: StartProgress): { id: StepId; done: boolean }[] {
  return [
    { id: 'class', done: p.classes > 0 },
    { id: 'files', done: p.withFiles > 0 },
    { id: 'quiz', done: p.quizzed },
  ];
}

/** The checklist shows until every step is done, or it's skipped. */
export function showChecklist(p: StartProgress, skipped: boolean): boolean {
  return !skipped && startSteps(p).some((s) => !s.done);
}

/** The tour opens by itself once, for someone with no classes yet (not for someone whose classes came by sync or a backup). */
export function tourByItself(p: StartProgress, seen: boolean): boolean {
  return !seen && p.classes === 0;
}

/** The tour's cards: the main ideas, in the order they happen. */
export const TOUR: { title: string; text: string }[] = [
  {
    title: 'Your classes',
    text: 'Add each class you’re taking. A name is all it needs.',
  },
  {
    title: 'Its files',
    text: `Add the class’s files as PDFs: slides, handouts, past exams. One lecture at a time or the whole term at once. Claude reads them in the background and writes practice questions.`,
  },
  {
    title: 'Quizzes',
    text: `Tap a class for a quiz. It starts at once, even offline. ${APP_NAME} picks the questions and how many: what you’re weakest on comes first, and new topics come in a few at a time as you keep up.`,
  },
];

export const TOUR_SEEN_KEY = 'honed:box-tour-seen';
export const CHECKLIST_SKIPPED_KEY = 'honed:box-getting-started-skipped';

export function readFlag(storage: Pick<Storage, 'getItem'> | null, key: string): boolean {
  try {
    return storage?.getItem(key) === '1';
  } catch {
    return false;
  }
}

export function setFlag(storage: Pick<Storage, 'setItem'> | null, key: string): void {
  try {
    storage?.setItem(key, '1');
  } catch {
    // Storage blocked (some private windows): it lasts until the page is closed
  }
}

/** localStorage, or null where it's blocked. */
export function deviceStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
