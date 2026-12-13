// The developer panel (#211): hidden until this device turns it on, then the map mode, AI usage totals by mode, and a
// class's debug view: topics with their state, the frontier, a quiz's plan made again, flagging a question, mapping
// again in the other mode. The AI helper is a fake one (no usage spent).
import { addClass, classRow, watchProblems } from './class-helpers';
import { answerAll, fakeHelper, pdf } from './fake-helper';
import { expect, test } from './fixtures';
import { openUnlocked } from './lock-helpers';

test.use({ serviceWorkers: 'block' }); // Playwright's routing doesn't see a service worker's requests

test('hidden until turned on; usage by mode, a class’s topics, frontier and quiz plan, flagging and mapping again', async ({ page }) => {
  const problems = await watchProblems(page);
  const jobs = await fakeHelper(page);
  await openUnlocked(page);

  // A class with a quiz taken
  await addClass(page, 'Biology');
  await classRow(page, 'Biology').getByRole('link', { name: 'Biology', exact: true }).click();
  await page.getByLabel('Add files').setInputFiles([{ name: 'Week 1.pdf', mimeType: 'application/pdf', buffer: pdf(1) }]);
  await page.getByRole('link', { name: 'Start a quiz' }).click();
  await answerAll(page, 'quiz-question', /Next question|See your score/);
  await expect(page.getByTestId('quiz-score')).toBeVisible();

  // Hidden from students: no link in Settings until this device turns it on
  await page.goto('/#/settings');
  await expect(page.getByRole('heading', { level: 3, name: 'Help' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Developer' })).toHaveCount(0);
  await page.goto('/#/developer');
  await page.getByRole('button', { name: 'Turn on developer tools on this device' }).click();

  // Usage: the mapping was incremental (the default), none full yet
  const usage = page.getByTestId('usage');
  await expect(usage.getByRole('row', { name: 'Mapping, incremental' }).getByRole('cell')).toHaveText(['1', '10', '5', /s$/]);
  await expect(usage.getByRole('row', { name: 'Mapping, full' }).getByRole('cell')).toHaveText(['0', '0', '0', '0.0 s']);
  await expect(usage.getByRole('row', { name: 'Class: Biology' })).toBeVisible();

  // The debug view: the topic, its state after the quiz, the frontier
  await page.getByRole('link', { name: 'Debug Biology' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Debug: Biology' })).toBeVisible();
  const row = page.getByTestId('topics').getByRole('row', { name: /Week 1/ });
  await expect(row).not.toContainText('not-started');
  await expect(row.getByRole('cell').nth(5)).not.toHaveText('–'); // next due
  await expect(page.getByTestId('frontier')).toContainText('Lookahead');

  // The quiz's plan, made again from its seed: each pick's reason, matching what was asked
  const attempt = page.getByTestId('attempt');
  await expect(attempt).toHaveCount(1);
  await attempt.locator('summary').click();
  await expect(attempt.getByTestId('plan')).toContainText(/Week 1, level \d: (probe|new|anchor)/);
  await expect(attempt.getByTestId('plan')).not.toContainText('differ');

  // Flag a bad question, then take the flag off
  await page.getByTestId('topic-questions').locator('summary').click();
  const question = page.getByTestId('debug-question').first();
  await question.getByRole('button', { name: 'Wrong answer' }).click();
  await expect(question).toContainText('flagged: wrong-answer');
  await question.getByRole('button', { name: 'Unflag' }).click();
  await expect(question).not.toContainText('flagged');

  // Full re-map from the panel, then counted under its mode
  await page.getByRole('link', { name: '← Developer' }).click();
  await page.getByRole('radio', { name: /Full re-map/ }).check();
  await page.getByRole('link', { name: 'Debug Biology' }).click();
  const before = jobs.filter((j) => j === 'map').length;
  await page.getByRole('button', { name: 'Map again (full)' }).click();
  await expect(page.getByRole('button', { name: 'Map again (full)' })).toBeEnabled();
  expect(jobs.filter((j) => j === 'map').length).toBe(before + 1);
  await page.getByRole('link', { name: '← Developer' }).click();
  await expect(page.getByTestId('usage').getByRole('row', { name: 'Mapping, full' }).getByRole('cell').first()).toHaveText('1');

  // Turned off: gone from Settings again
  await page.getByRole('button', { name: 'Turn off developer tools' }).click();
  await page.goto('/#/settings');
  await expect(page.getByRole('heading', { level: 3, name: 'Help' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Developer' })).toHaveCount(0);
  expect(await problems()).toEqual([]);
});
