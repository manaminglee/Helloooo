const { test, expect } = require('@playwright/test');

const VIDEO = 'Video chat: Meet a stranger face to face';
const gate = () => {
  sessionStorage.setItem('wc_age', '1');
  sessionStorage.setItem('wc_bot', '1');
  try { localStorage.setItem('mm_pwa_dismissed', '1'); } catch { /* ignore */ }
};

async function openSettings(page) {
  const menu = page.getByRole('button', { name: 'Open menu' }).first();
  if (await menu.isVisible().catch(() => false)) {
    await menu.click();
    await page.getByRole('dialog', { name: 'Menu' }).getByRole('button', { name: /^Settings/ }).click();
  } else {
    await page.getByRole('button', { name: /settings/i }).first().click();
  }
  return page.getByRole('dialog', { name: 'Settings' });
}

test.describe('theme', () => {
  test('dark is the default and light persists across reloads', async ({ page }) => {
    await page.addInitScript(gate);
    await page.goto('/');
    await page.getByRole('button', { name: VIDEO }).waitFor();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    const settings = await openSettings(page);
    await settings.getByRole('radio', { name: /Light/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(settings.getByRole('radio', { name: /Light/ })).toHaveAttribute('aria-checked', 'true');
    const bg = await page.evaluate(() => getComputedStyle(document.querySelector('.mm-landing')).backgroundColor);
    expect(bg).toBe('rgb(247, 246, 242)');

    await page.reload();
    await page.getByRole('button', { name: VIDEO }).waitFor();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    expect(await page.evaluate(() => localStorage.getItem('hl_theme'))).toBe('light');
  });

  test('Auto follows prefers-color-scheme', async ({ browser }) => {
    const ctx = await browser.newContext({ colorScheme: 'light' });
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      sessionStorage.setItem('wc_age', '1');
      sessionStorage.setItem('wc_bot', '1');
      localStorage.setItem('hl_theme', 'system');
    });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await ctx.close();
  });
});
