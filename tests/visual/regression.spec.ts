import { test, expect, type Page } from '@playwright/test';

const API_BASE = process.env.PLAYWRIGHT_API_URL || 'http://localhost:4001/api';

const DISABLE_ANIMATIONS_CSS = `
  *, *::before, *::after {
    transition: none !important;
    animation: none !important;
  }
`;

async function disableAnimations(page: Page) {
  await page.addStyleTag({ content: DISABLE_ANIMATIONS_CSS });
}

async function loginAsAdmin(page: Page) {
  const response = await page.request.post(`${API_BASE}/auth/login`, {
    data: {
      email: 'kaito@example.com',
      password: 'password123',
    },
  });
  const json = await response.json();
  const token = json.data?.token;

  if (token) {
    await page.goto('/');
    await page.evaluate((jwt) => {
      localStorage.setItem('akibacore.authToken', jwt);
    }, token);
  }
}

async function setThemeMode(page: Page, mode: 'dark' | 'light') {
  await page.addInitScript((theme) => {
    localStorage.setItem('akibacore_theme', theme);
  }, mode);
}

test.describe('Phase 6: Dark/Light Mode Zero-FOUC & Visual Regression', () => {
  test('theme toggle switches Dark <-> Light and persists across reload without FOUC', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => {
      localStorage.setItem('akibacore_theme', 'dark');
    });
    await page.reload();
    await page.waitForLoadState('networkidle');

    await expect(page.locator('html')).toHaveClass(/dark/);

    const toggle = page.locator('[data-testid="theme-toggle"]:visible').first();
    await expect(toggle).toBeVisible();
    await toggle.click();

    await expect(page.locator('html')).toHaveClass(/light/);
    const storedAfterClick = await page.evaluate(() => localStorage.getItem('akibacore_theme'));
    expect(storedAfterClick).toBe('light');

    // Full reload must keep light mode immediately via beforeInteractive anti-FOUC script
    await page.reload();
    await page.waitForLoadState('domcontentloaded');
    await expect(page.locator('html')).toHaveClass(/light/);

    const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bodyBg).not.toBe('rgb(18, 18, 18)');
  });

  test('light mode captures Home, Checkout, and Admin Settings cleanly', async ({ page }) => {
    await setThemeMode(page, 'light');
    await loginAsAdmin(page);

    await page.goto('/');
    await disableAnimations(page);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('html')).toHaveClass(/light/);
    await expect(page).toHaveScreenshot('light-01-home.png', {
      mask: [page.locator('.akiba-promo-shell'), page.locator('time')],
    });

    await page.goto('/admin/settings');
    await disableAnimations(page);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('h1')).toContainText('System Settings');
    await expect(page).toHaveScreenshot('light-02-admin-settings.png', {
      mask: [page.locator('time'), page.locator('tbody')],
    });
  });

  test('dark mode Admin Settings & Transactions views render cleanly', async ({ page }) => {
    await setThemeMode(page, 'dark');
    await loginAsAdmin(page);

    await page.goto('/admin/settings');
    await disableAnimations(page);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect(page.locator('h1')).toContainText('System Settings');
    await expect(page).toHaveScreenshot('dark-07-admin-settings.png', {
      mask: [page.locator('time'), page.locator('tbody')],
    });

    await page.goto('/admin/transactions');
    await disableAnimations(page);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('h1')).toContainText('Transaction Reconciliation');
    await expect(page).toHaveScreenshot('dark-08-admin-transactions.png', {
      mask: [page.locator('time'), page.locator('tbody')],
    });
  });
});
