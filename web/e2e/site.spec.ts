// What a visitor sees, read from the real testnet glacier. Nothing here signs a transaction.
import { expect, test } from '@playwright/test';

const SUI = /sui\.io|suiscan\.xyz/;

test('landing shows live numbers and leads to the game', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.now')).toContainText('of 160 blocks standing');
  await page.getByRole('link', { name: 'Start mining' }).first().click();
  await expect(page).toHaveURL(/\/mine$/);
});

test('the board draws all 160 blocks and selects one with a click', async ({ page }) => {
  await page.goto('/mine');
  await expect(page.locator('.board.live .t')).toHaveCount(160);
  const block = page.locator('.board.live .t:not(.hole)').nth(20);
  await block.dispatchEvent('click');
  await expect(page.locator('.cursor')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play as a guest' })).toBeEnabled();
});

test('no page breaks the content security policy', async ({ page }) => {
  const problems: string[] = [];
  page.on('console', (m) => m.type() === 'error' && /Content Security Policy|hydrat/i.test(m.text()) && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
  for (const path of ['/', '/mine', '/faucet', '/leaderboard']) {
    await page.goto(path);
    await page.waitForTimeout(2500);
  }
  expect(problems).toEqual([]);
});

test('one dead Sui node goes unnoticed', async ({ page }) => {
  await page.route('https://fullnode.testnet.sui.io/**', (r) => r.abort());
  await page.goto('/mine');
  await expect(page.locator('.board.live .t')).toHaveCount(160, { timeout: 30_000 });
});

test('a full Sui outage is explained', async ({ page }) => {
  await page.route(SUI, (r) => r.abort());
  await page.goto('/mine');
  await expect(page.locator('.outage')).toContainText("Can't reach Sui", { timeout: 30_000 });
});

test('wallet dialog offers Slush, and refuses a bad guest key', async ({ page }) => {
  await page.goto('/mine');
  await page.getByRole('button', { name: 'Connect wallet' }).click();
  await expect(page.getByRole('button', { name: 'Slush' })).toBeVisible();
  await page.getByRole('button', { name: 'Restore a guest key' }).click();
  await page.getByLabel('Paste your guest key').fill('not a key');
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.locator('.restore [role=alert]')).toContainText('not a Sui private key');
});

test('player pages: unknown address is explained, bad address is a 404', async ({ page }) => {
  await page.goto(`/player/0x${'1'.repeat(64)}`);
  await expect(page.getByText('has not struck the ice yet')).toBeVisible();
  expect((await page.goto('/player/0x123'))?.status()).toBe(404);
});

test('security headers are set and the sponsor refuses other sites', async ({ request }) => {
  const h = (await request.get('/')).headers();
  expect(h['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(h['x-frame-options']).toBe('DENY');
  expect(h['strict-transport-security']).toContain('max-age');
  const r = await request.post('/api/sponsor', { headers: { origin: 'https://evil.example' }, data: { kind: 'AAAA', sender: `0x${'1'.repeat(64)}` } });
  expect(r.status()).toBe(403);
});
