// The class screens (#209): the class list, a class with its files, adding PDFs (read and sorted on the device) and
// the quiz screen before a class has questions. Questions come from topic mapping and practice sets (#203, #204):
// the quiz itself is tested in src/ui/quiz-run.test.ts and, end to end, once those are in. Nothing here may reach
// the AI helper: opening a screen or adding a file sends nothing yet.
import { makePdf } from '../../src/viewer/test-pdf';
import { addClass, classRow, watchProblems } from './class-helpers';
import { expect, test, type Page } from './fixtures';
import { openUnlocked, reloadUnlocked } from './lock-helpers';

const pdf = (pages: number) => Buffer.from(makePdf(Array.from({ length: pages }, (_, i) => ({ title: `Week 1 slide ${i + 1}`, body: `Enzymes lower activation energy, point ${i + 1}.` }))));

async function countAi(page: Page): Promise<() => number> {
  let calls = 0;
  await page.route('**/ai/**', (route) => {
    calls++;
    return route.fulfill({ status: 500, body: '{}' });
  });
  return () => calls;
}

test('a class asks for files, takes PDFs, lists them, and says when its quiz is on its way', async ({ page }) => {
  const problems = await watchProblems(page);
  const aiCalls = await countAi(page);
  await openUnlocked(page);
  await addClass(page, 'Biology');
  await expect(classRow(page, 'Biology').getByTestId('class-status')).toHaveText('Add a file to start');

  // Without files, a tap opens the class, not a quiz
  await classRow(page, 'Biology').getByRole('link', { name: 'Biology', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Biology' })).toBeVisible();
  await expect(page.getByTestId('no-files')).toBeVisible();

  // Two PDFs at once, and a file that isn't one
  await page.getByLabel('Add files').setInputFiles([
    { name: 'Week 1.pdf', mimeType: 'application/pdf', buffer: pdf(3) },
    { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('plain text') },
    { name: 'Week 2.pdf', mimeType: 'application/pdf', buffer: pdf(1) },
  ]);
  const files = page.getByTestId('file-row');
  await expect(files).toHaveCount(2);
  await expect(files.nth(0)).toContainText('Week 1');
  await expect(files.nth(0)).toContainText('3 pages');
  await expect(files.nth(1)).toContainText('Week 2');
  await expect(files.nth(1)).toContainText('1 page');
  await expect(page.getByRole('alert')).toContainText('“notes.txt” isn’t a PDF');
  await expect(page.getByTestId('preparing')).toBeVisible();

  // Deleting a file asks first
  await files.nth(1).getByRole('button', { name: 'Delete Week 2' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(files).toHaveCount(1);

  // Back on the list: still being prepared, and a tap still opens the class
  await page.getByRole('link', { name: '← Classes' }).click();
  await expect(classRow(page, 'Biology').getByTestId('class-status')).toContainText('Still being prepared');
  await expect(classRow(page, 'Biology')).toHaveAttribute('data-ready', 'preparing');
  await expect(classRow(page, 'Biology').getByRole('link', { name: 'Biology: give exam' })).toHaveCount(0);

  // The quiz's address before there are questions: says so, with the way to the files
  const id = await currentClassId(page, 'Biology');
  await page.goto(`/#/class/${id}/quiz`);
  await expect(page.getByTestId('quiz-not-ready')).toContainText('still reading');
  // Give exam too (#210), and the list offers it only once there are questions
  await page.goto(`/#/class/${id}/exam`);
  await expect(page.getByTestId('exam-not-ready')).toContainText('still reading');
  await page.goto(`/#/class/${id}/quiz`);

  // Files survive a reload (stored, sealed)
  await page.getByRole('link', { name: 'See its files' }).click();
  await reloadUnlocked(page);
  await expect(page.getByRole('heading', { level: 2, name: 'Biology' })).toBeVisible();
  await expect(page.getByTestId('file-row')).toHaveCount(1);

  expect(aiCalls()).toBe(0);
  expect(await problems()).toEqual([]);
});

test('deleting a class asks first and goes back to the list', async ({ page }) => {
  await openUnlocked(page);
  await addClass(page, 'History');
  await classRow(page, 'History').getByRole('link', { name: 'History: files' }).click();
  await page.getByRole('button', { name: 'Delete this class' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'History' })).toBeVisible();
  await page.getByRole('button', { name: 'Delete this class' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Classes' })).toBeVisible();
  await expect(classRow(page, 'History')).toHaveCount(0);
});

test('a class or quiz that doesn’t exist says so, with a way back', async ({ page }) => {
  await openUnlocked(page, '/#/class/nope');
  await expect(page.getByRole('heading', { level: 2, name: 'Class not found' })).toBeVisible();
  await page.goto('/#/class/nope/quiz');
  await expect(page.getByRole('heading', { level: 2, name: 'Class not found' })).toBeVisible();
  await page.goto('/#/class/nope/exam');
  await expect(page.getByRole('heading', { level: 2, name: 'Class not found' })).toBeVisible();
  await page.getByRole('link', { name: '← Classes' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Classes' })).toBeVisible();
});

/** The class's id, from its Files link. */
async function currentClassId(page: Page, name: string): Promise<string> {
  const link = await classRow(page, name).getByRole('link', { name: `${name}: files` }).getAttribute('href');
  return link!.replace('#/class/', '');
}
