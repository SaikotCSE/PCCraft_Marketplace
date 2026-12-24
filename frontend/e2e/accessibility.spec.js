import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

import { admin, customer, signIn, vendor } from './helpers';

const pages = {
  visitor: ['/', '/products', '/categories', '/brands', '/pc-builder', '/search?q=ryzen', '/login', '/register/vendor', '/vendors/technova-bd'],
  customer: ['/cart', '/checkout', '/orders', '/profile', '/wishlist', '/builds'],
  vendor: ['/vendor', '/vendor/products', '/vendor/products/new', '/vendor/orders', '/vendor/returns'],
  admin: ['/admin', '/admin/vendors', '/admin/users', '/admin/orders', '/admin/products', '/admin/categories'],
};
const accounts = { customer: customer(4), vendor, admin };

for (const [role, paths] of Object.entries(pages)) {
  test(`pages for a ${role} can be used by everyone`, async ({ page }) => {
    test.setTimeout(90_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    if (accounts[role]) await signIn(page, accounts[role]);

    for (const path of paths) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.waitForLoadState('networkidle');
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
        .analyze();
      const found = violations.map((rule) => [rule.id, ...rule.nodes.map((node) => node.html)]);
      expect.soft(found, path).toEqual([]);
      expect
        .soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${path} scrolls sideways`)
        .toBeLessThanOrEqual(0);
    }
    expect(errors).toEqual([]);
  });
}
