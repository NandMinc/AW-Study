// Shared steps for browser tests that work with classes, through the real screens. Until the black box's screens
// (#209), the home page is the stand-in class list (#202): a name per class, add and delete.
import { expect, type Page } from './fixtures';

/** Console errors, page errors and Content-Security-Policy violations, collected from the start. */
export async function watchProblems(page: Page): Promise<() => Promise<string[]>> {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
  await page.addInitScript(() => {
    (window as unknown as { cspViolations: string[] }).cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) =>
      (window as unknown as { cspViolations: string[] }).cspViolations.push(`CSP: ${e.violatedDirective} ${e.blockedURI}`),
    );
  });
  return async () => [...problems, ...(await page.evaluate(() => (window as unknown as { cspViolations: string[] }).cspViolations))];
}

export const classRow = (page: Page, name: string) => page.getByTestId('class-row').filter({ hasText: name });

/** The nav bar at the bottom of the main pages (Classes, Settings). */
export const navBar = (page: Page) => page.getByRole('navigation', { name: 'Pages' });

/** From any main page: to the Classes page (the home page), through the nav bar. */
export async function toClasses(page: Page) {
  await navBar(page).getByRole('link', { name: 'Classes' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Classes', exact: true })).toBeVisible();
}

/** From a main page: adds a class, ending on the Classes page with it listed. */
export async function addClass(page: Page, name: string) {
  if (!(await page.getByRole('button', { name: 'Add a class' }).isVisible())) await toClasses(page);
  await page.getByRole('button', { name: 'Add a class' }).click();
  const form = page.getByRole('form', { name: 'New class' });
  await form.getByLabel('Class name').fill(name);
  await form.getByRole('button', { name: 'Add class' }).click();
  await expect(classRow(page, name)).toBeVisible();
}

/** Adds a class; the list is where it ends anyway (kept for the specs that used to come back from the class page). */
export const addClassAndReturn = addClass;
