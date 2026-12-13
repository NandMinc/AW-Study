// The first run (#136, rewritten for the black box in #209) through the real screens, in desktop Chrome, an Android
// phone and an iPhone (WebKit): the tour after setup, then Getting started on the class list ticking itself as a class
// and its files are added. The third step (a first quiz) needs questions on the device, which come from #203 and #204;
// its tick is tested with the rules in src/ui/getting-started.test.ts. Unlike every other browser test, these start
// with no "tour seen" or "skipped" on the device (playwright.config.ts).
import { makePdf } from '../../src/viewer/test-pdf';
import { navBar, watchProblems } from './class-helpers';
import { expect, test, type Page } from './fixtures';
import { openUnlocked, reloadUnlocked } from './lock-helpers';

test.use({ serviceWorkers: 'block', storageState: { cookies: [], origins: [] } });

const tour = (page: Page) => page.getByTestId('tour');
const checklist = (page: Page) => page.getByTestId('getting-started');
const ticks = (page: Page) => checklist(page).getByRole('img', { name: 'Done' });

test('a new user: the tour, then Getting started, each step leading on and ticking itself', async ({ page }) => {
  const problems = await watchProblems(page);
  // Adding the file starts the class's AI work (src/ui/ai-work.ts): answered here with nothing usable, so none is spent
  await page.route('**/ai/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await openUnlocked(page);

  // The tour opens by itself after setup: three cards, Next and Back
  await expect(tour(page).getByTestId('tour-position')).toHaveText('1 of 3');
  await expect(tour(page).getByRole('heading', { name: 'Your classes' })).toBeVisible();
  await expect(tour(page).getByRole('button', { name: 'Next' })).toBeFocused();
  await tour(page).getByRole('button', { name: 'Next' }).click();
  await expect(tour(page).getByRole('heading', { name: 'Its files' })).toBeVisible();
  await tour(page).getByRole('button', { name: 'Back' }).click();
  await expect(tour(page).getByTestId('tour-position')).toHaveText('1 of 3');
  await tour(page).getByRole('button', { name: 'Next' }).click();
  await tour(page).getByRole('button', { name: 'Next' }).click();
  await expect(tour(page).getByRole('heading', { name: 'Quizzes' })).toBeVisible();
  await tour(page).getByRole('button', { name: 'Let’s go' }).click();
  await expect(tour(page)).toBeHidden();

  // Getting started: nothing done; step 1 opens the class form
  await expect(page.getByTestId('start-step')).toHaveCount(3);
  await expect(ticks(page)).toHaveCount(0);
  await checklist(page).getByRole('button', { name: 'Add a class' }).click();
  const form = page.getByRole('form', { name: 'New class' });
  await form.getByLabel('Class name').fill('BIO 110');
  await form.getByRole('button', { name: 'Add class' }).click();
  await expect(ticks(page)).toHaveCount(1);

  // Step 2 goes to the class, to add its files
  await checklist(page).getByRole('link', { name: 'Add files' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'BIO 110' })).toBeVisible();
  await page.getByLabel('Add files').setInputFiles({ name: 'Cells.pdf', mimeType: 'application/pdf', buffer: Buffer.from(makePdf([{ title: 'Cells', body: 'The cell membrane.' }])) });
  await expect(page.getByTestId('file-row')).toHaveCount(1);
  await page.getByRole('link', { name: '← Classes' }).click();
  await expect(ticks(page)).toHaveCount(2);

  // Seen once: not again
  await reloadUnlocked(page);
  await expect(page.getByRole('heading', { level: 2, name: 'Classes' })).toBeVisible();
  await expect(checklist(page)).toBeVisible();
  await expect(tour(page)).toBeHidden();
  expect(await problems()).toEqual([]);
});

test('Skip hides Getting started for good; Escape closes the tour; Settings opens it again', async ({ page }) => {
  const problems = await watchProblems(page);
  await openUnlocked(page);
  await expect(tour(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tour(page)).toBeHidden();

  await checklist(page).getByRole('button', { name: 'Skip this' }).click();
  await expect(checklist(page)).toBeHidden();
  await reloadUnlocked(page);
  await expect(page.getByRole('heading', { level: 2, name: 'Classes' })).toBeVisible();
  await expect(checklist(page)).toBeHidden();
  await expect(tour(page)).toBeHidden();

  // Settings: "How … works" opens the tour on the class list; closing it comes back to the plain list
  await navBar(page).getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('link', { name: /works$/ }).click();
  await expect(page).toHaveURL(/#\/tour$/);
  await expect(tour(page).getByRole('heading', { name: 'Your classes' })).toBeVisible();
  await tour(page).getByRole('button', { name: 'Close' }).click();
  await expect(tour(page)).toBeHidden();
  await expect(page).toHaveURL(/#\/$/);
  expect(await problems()).toEqual([]);
});
