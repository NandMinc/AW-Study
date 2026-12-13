// Studying end to end (#209, #210): files added, the class mapped and its practice sets written through the AI helper
// (answered here by a fake one, so no usage is spent and nothing leaves the test), then a quiz with Ask Claude and its
// short answers marked at the end, and Give exam, including writing questions for a topic that had none. Without an
// account the work runs in the app, in the background (src/ui/ai-work.ts).
import { addClass, classRow, watchProblems } from './class-helpers';
import { answerAll, fakeHelper, pdf } from './fake-helper';
import { expect, test } from './fixtures';
import { openUnlocked } from './lock-helpers';

test.use({ serviceWorkers: 'block' }); // Playwright's routing doesn't see a service worker's requests

test('a class is read and mapped after an upload, then quizzed, with Ask Claude and short answers marked', async ({ page }) => {
  const problems = await watchProblems(page);
  // Week 2's first set fails at first, so the class is ready on Week 1 alone; after the quiz it's written
  const refuse = { set: (pages: string) => pages.includes('Week 2') } as { set: ((pages: string) => boolean) | null };
  const jobs = await fakeHelper(page, refuse);
  await openUnlocked(page);
  await addClass(page, 'Biology');
  await classRow(page, 'Biology').getByRole('link', { name: 'Biology', exact: true }).click();
  expect(jobs).toEqual([]); // opening screens sends nothing

  await page.getByLabel('Add files').setInputFiles([
    { name: 'Week 1.pdf', mimeType: 'application/pdf', buffer: pdf(1) },
    { name: 'Week 2.pdf', mimeType: 'application/pdf', buffer: pdf(2) },
  ]);
  // Mapped, its first practice set written, and the class ready without leaving the screen
  await expect(page.getByRole('link', { name: 'Start a quiz' })).toBeVisible();
  await expect(page.getByTestId('work-problem')).toBeVisible();
  expect(jobs[0]).toBe('map');
  expect(jobs).toContain('questions');

  refuse.set = null;
  await page.getByRole('link', { name: 'Start a quiz' }).click();
  const question = page.getByTestId('quiz-question');
  await expect(question).toBeVisible();
  const box = question.locator('textarea');
  if (await box.isVisible()) {
    await box.fill('It lowers activation energy.');
    await page.getByRole('button', { name: /Next question|See your score/ }).click();
  }
  // A choice answered: its feedback, then a chat about it
  await page.getByTestId('quiz-question').getByRole('button', { name: /Right \d+/ }).click();
  await expect(page.getByTestId('quiz-feedback')).toContainText('Right.');
  await page.getByRole('button', { name: 'Ask Claude about this question' }).click();
  const chat = page.getByRole('region', { name: 'Ask Claude' });
  await chat.getByLabel('Your question').fill('Why is that the answer?');
  await chat.getByRole('button', { name: 'Send' }).click();
  await expect(chat.getByRole('list', { name: 'Chat' })).toContainText('It lowers the energy needed');
  await page.getByRole('button', { name: /Next question|See your score/ }).click();

  await answerAll(page, 'quiz-question', /Next question|See your score/);
  await expect(page.getByTestId('quiz-score')).toContainText('right (100%)');
  // Ending the quiz wrote what the class needs next: Week 2's first set, so Give exam can now pick it
  await page.getByRole('link', { name: 'Back to Biology' }).click();
  await expect(page.getByTestId('work-problem')).toHaveCount(0);
  await page.getByRole('link', { name: 'Give exam' }).click();
  await expect(page.getByRole('checkbox', { name: 'Week 2' })).toBeEnabled();
  // Everything sent went to the helper, for a job the student's actions started
  expect([...new Set(jobs)].sort()).toEqual(['chat', 'map', 'questions', 'read', ...(jobs.includes('grade-many') ? ['grade-many'] : [])].sort());
  expect(await problems()).toEqual([]);
});

test('Give exam writes questions for a topic that had none when asked, then gives the exam on both', async ({ page }) => {
  const problems = await watchProblems(page);
  const refuse = { set: (pages: string) => pages.includes('Week 2') } as { set: ((pages: string) => boolean) | null };
  const jobs = await fakeHelper(page, refuse);
  await openUnlocked(page);
  await addClass(page, 'Chemistry');
  await classRow(page, 'Chemistry').getByRole('link', { name: 'Chemistry', exact: true }).click();
  await page.getByLabel('Add files').setInputFiles([
    { name: 'Week 1.pdf', mimeType: 'application/pdf', buffer: pdf(1) },
    { name: 'Week 2.pdf', mimeType: 'application/pdf', buffer: pdf(2) },
  ]);
  // Week 2's set couldn't be written: the class is ready on Week 1, and says what went wrong
  await expect(page.getByRole('link', { name: 'Give exam' })).toBeVisible();
  await expect(page.getByTestId('work-problem')).toContainText('Claude couldn’t read this class’s files');

  await page.getByRole('link', { name: 'Give exam' }).click();
  const picker = page.getByRole('form', { name: 'Choose the topics' });
  const week2 = picker.getByRole('checkbox', { name: 'Week 2' });
  await expect(week2).toBeDisabled();
  refuse.set = null;
  await picker.getByRole('button', { name: 'Write questions for the topic without any' }).click();
  await expect(week2).toBeEnabled();
  await week2.check();
  await expect(picker.getByRole('checkbox', { name: 'All topics' })).toBeChecked();
  await picker.getByRole('button', { name: 'Start the exam' }).click();

  await answerAll(page, 'exam-question', /Next question|Finish the exam/);
  await expect(page.getByTestId('quiz-score')).toContainText('right (100%)');
  expect(jobs.filter((j) => !['map', 'read', 'questions', 'grade-many'].includes(j))).toEqual([]);
  expect(await problems()).toEqual([]);
});
