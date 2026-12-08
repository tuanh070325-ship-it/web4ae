import { test, expect, Page } from '@playwright/test';

const DISABLE_ANIMATIONS_CSS = `
  *, *::before, *::after {
    transition: none !important;
    animation: none !important;
  }
`;

async function setupPage(page: Page) {
  // Inject CSS to disable animations
  await page.addStyleTag({ content: DISABLE_ANIMATIONS_CSS });
}

async function loginAsAdmin(page: Page) {
  // Request login API
  const response = await page.request.post('http://localhost:4001/api/auth/login', {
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

test.describe('Baseline Visual Regression - Dark Mode', () => {
  test('01_home_page', async ({ page }) => {
    await page.goto('/');
    await setupPage(page);
    await page.waitForLoadState('networkidle');
    await expect(page).toHaveScreenshot('01-home.png', {
      mask: [page.locator('.akiba-promo-shell'), page.locator('time')],
    });
  });

  test('02_shop_page', async ({ page }) => {
    await page.goto('/shop');
    await setupPage(page);
    await page.waitForLoadState('networkidle');
    await expect(page).toHaveScreenshot('02-shop.png');
  });

  test('03_product_detail_page', async ({ page }) => {
    await page.goto('/product/chainsaw-man-vol-1');
    await setupPage(page);
    await page.waitForLoadState('networkidle');
    await expect(page).toHaveScreenshot('03-product-detail.png');
  });

  test('04_cart_page', async ({ page }) => {
    await loginAsAdmin(page);
    await page.goto('/cart');
    await setupPage(page);
    await page.waitForLoadState('networkidle');
    await expect(page).toHaveScreenshot('04-cart.png');
  });

  test('05_checkout_page', async ({ page }) => {
    await loginAsAdmin(page);
    await page.goto('/checkout');
    await setupPage(page);
    await page.waitForLoadState('networkidle');
    await expect(page).toHaveScreenshot('05-checkout.png');
  });

  test('06_admin_dashboard_page', async ({ page }) => {
    await loginAsAdmin(page);
    await page.goto('/admin');
    await setupPage(page);
    await page.waitForLoadState('networkidle');
    await expect(page).toHaveScreenshot('06-admin-dashboard.png', {
      mask: [page.locator('time'), page.locator('.timestamp')],
    });
  });
});