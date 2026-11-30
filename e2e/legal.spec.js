const { test, expect } = require('@playwright/test');

test.describe('legal pages', () => {
  test('/terms and /privacy are real pages that link to each other', async ({ page }) => {
    await page.goto('/terms');
    await expect(page.getByRole('heading', { level: 1, name: 'Terms of Service' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '5. Nuts (virtual currency)' })).toBeVisible();
    await expect(page.getByText(/at least 18 years old/)).toBeVisible();
    await page.getByRole('main').getByRole('link', { name: 'Privacy Policy' }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeVisible();
    await expect(page).toHaveTitle(/Privacy Policy/);
  });

  test('landing footer links to the legal pages', async ({ page }) => {
    await page.addInitScript(() => {
      sessionStorage.setItem('wc_age', '1');
      sessionStorage.setItem('wc_bot', '1');
    });
    await page.goto('/');
    const footer = page.locator('footer.mm-landing-footer');
    await expect(footer.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', '/terms');
    await expect(footer.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy');
  });
});
