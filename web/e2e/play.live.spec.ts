// A real guest on testnet: join, strike, and see it on the leaderboard page. Needs a site with a gas sponsor.
import { expect, test } from '@playwright/test';

test.skip(!process.env.BASE_URL && !process.env.THAW_SPONSOR_KEY, 'needs a gas sponsor');

test('a new guest joins, strikes, backs up the key and has a player page', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/mine');
  await page.getByRole('button', { name: 'Play as a guest' }).click();
  const strikes = page.locator('.mine dd').first();
  await expect(strikes).toHaveText('0', { timeout: 30_000 });
  await expect(page.locator('.toast a')).toHaveAttribute('href', /suiscan\.xyz\/testnet\/tx\//);
  await page.getByRole('button', { name: /^Strike for/ }).click();
  await expect(strikes).toHaveText('1', { timeout: 30_000 });

  await page.locator('.nav .me').click();
  await page.getByRole('button', { name: 'Back up key' }).click();
  await expect(page.locator('.secret')).toHaveText(/^suiprivkey1/);
  await page.getByRole('link', { name: 'Your stats' }).click();
  await expect(page.locator('.stats')).toContainText('Strikes', { timeout: 40_000 });
  await expect(page.locator('.moves li').first()).toBeVisible();
});
