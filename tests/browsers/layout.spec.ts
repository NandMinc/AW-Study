// Layout checks from real-phone findings (#84), on desktop, Android and iPhone.
import { expect, test, type Page } from './fixtures';
import { addClass, classRow, watchProblems } from './class-helpers';
import { openUnlocked } from './lock-helpers';

/** Nothing on the page is wider than the window: no sideways scrolling. */
const scrollsSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

// Like a real file name from Nathan's iPhone (Nov 19): a long hash with no spaces to break at
const LONG = '60b12469c48ab3fc4e0cc9da0c170de8_lecture02_s05_intro';

test('a long class name wraps in the class list instead of pushing the page sideways', async ({ page }) => {
  const problems = await watchProblems(page);
  await openUnlocked(page);
  await addClass(page, LONG);
  expect(await scrollsSideways(page)).toBe(false);
  const box = (await classRow(page, LONG).boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(await problems()).toEqual([]);
});

test('the Classes page title stands apart from the class names', async ({ page }) => {
  await openUnlocked(page);
  await addClass(page, 'math');
  const size = (selector: string) => page.locator(selector).first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  const title = await size('#classes-title');
  const name = await size('h3.class-name');
  expect(title).toBeGreaterThanOrEqual(name * 1.25);
  const gap = await page.evaluate(() => {
    const t = document.querySelector('#classes-title')!.getBoundingClientRect();
    const n = document.querySelector('h3.class-name')!.getBoundingClientRect();
    return n.top - t.bottom;
  });
  expect(gap).toBeGreaterThanOrEqual(16);
});
