import { expect, test } from '@playwright/test';
import { signIn, waitForFloor } from './helpers';

test('a new member signs in, sets up and lands on their floor', async ({ page }) => {
  await signIn(page, 'you@northgate.test');
  await expect(page.getByRole('heading', { name: 'Welcome, Alex' })).toBeVisible();
  await page.getByText('Support', { exact: true }).click();
  await page.getByText('At the office').click();
  await page.getByRole('button', { name: 'Walk in' }).click();
  // the welcome toast shows for about four seconds once the floor loads; watch for it while the
  // floor finishes loading, so a slow runner can't miss it
  const welcomed = expect(page.getByText(/You're in\. Your desk is by the Support team/)).toBeVisible({
    timeout: 45_000,
  });
  await waitForFloor(page);
  await welcomed;
  // seeded colleagues come from the database
  const mei = page.getByRole('button', { name: /Mei Lin.*SRE/ });
  await expect(mei).toBeVisible();
  // she is not connected, so the list says offline and does not claim she is focusing
  await expect(mei).toContainText('Offline');
  await expect(mei).not.toContainText('Focusing');
});

test('a status change is saved and survives a reload', async ({ page }) => {
  await signIn(page, 'noah@northgate.test');
  await waitForFloor(page);
  await page.getByRole('radio', { name: 'Focusing' }).click();
  await expect(page.getByText('Focus mode is on.')).toBeVisible();
  // the live connection saves it; wait until the server reports it before reloading
  await expect
    .poll(async () => {
      const me = await (await page.request.get('/api/v1/me')).json();
      const floor = await (await page.request.get(`/api/v1/orgs/${me.orgs[0].id}/floor`)).json();
      return floor.people.find((p: { id: string }) => p.id === floor.meId).status;
    })
    .toBe('focus');
  await page.reload();
  await waitForFloor(page);
  await expect(page.getByRole('radio', { name: 'Focusing' })).toHaveAttribute('aria-checked', 'true');
});

test('signing out returns to the sign-in screen', async ({ page, context }) => {
  await signIn(page, 'priya@northgate.test');
  await waitForFloor(page);
  await context.clearCookies();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Come on in' })).toBeVisible();
});
