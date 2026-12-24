import { expect, test } from '@playwright/test';

import { customer, dialog, signIn, vendor } from './helpers';

test('an order goes from the shop to the doorstep', async ({ page, browser }) => {
  test.setTimeout(90_000);

  // A visitor picks something and is asked to sign in at the checkout.
  await page.goto('/vendors/technova-bd?in_stock=true&category=ssd');
  const card = page.getByRole('main').getByRole('article').first();
  const product = await card.getByRole('heading').innerText();
  await card.getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.getByRole('button', { name: 'Open cart' })).toContainText('1');

  await page.goto('/checkout');
  await expect(page).toHaveURL(/\/login\?next=/);
  const buyer = customer(3);
  await page.getByRole('button', { name: /^Customer/ }).click();
  await page.getByLabel(/^Email/).fill(buyer.email);
  await page.getByLabel(/^Password/).fill(buyer.password);
  await page.getByRole('main').locator('form button[type=submit]').click();

  // The cart came along, and cash on delivery needs no more than two clicks.
  await expect(page).toHaveURL(/\/checkout/);
  await expect(page.getByRole('main')).toContainText(product);
  await page.getByRole('button', { name: 'Continue to payment' }).click();
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page.getByText('Order placed!')).toBeVisible();
  await page.getByRole('link', { name: 'View order' }).click();
  await expect(page).toHaveURL(/\/orders\/PCM-/);
  const order = page.url().split('/').at(-1);

  // The vendor sends it.
  const shop = await (await browser.newContext()).newPage();
  await signIn(shop, vendor);
  await shop.goto('/vendor/orders');
  const row = shop.getByRole('row').filter({ hasText: order });
  await row.getByRole('button', { name: 'Start processing' }).click();
  await row.getByRole('button', { name: 'Mark shipped' }).click();
  await dialog(shop).getByRole('textbox').fill('SUNDARBAN-778');
  await dialog(shop).getByRole('button', { name: /shipped/i }).click();
  await row.getByRole('button', { name: 'Mark delivered' }).click();
  await expect(row).toContainText('Delivered');
  await shop.context().close();

  // The customer sees where it is.
  await page.reload();
  await expect(page.getByRole('main')).toContainText('SUNDARBAN-778');
  await expect(page.getByRole('main')).toContainText('Delivered');
  await expect(page.getByRole('button', { name: 'Request return' })).toBeVisible();

  // ... keeps the invoice, and orders the same again.
  await page.getByRole('link', { name: 'View invoice' }).click();
  await expect(page.getByRole('heading', { name: 'Invoice', level: 1 })).toBeVisible();
  await expect(page.getByRole('main')).toContainText(order);
  await page.goBack();
  await page.getByRole('button', { name: 'Buy again' }).click();
  await expect(page).toHaveURL(/\/cart$/);
  await expect(page.getByRole('main')).toContainText(product);
});

test('filters narrow the shop down and stay in the address', async ({ page }) => {
  await page.goto('/products');
  const filters = page.getByRole('complementary', { name: 'Filters' });
  const count = page.getByRole('region', { name: 'Products' }).getByRole('status').first();

  const settled = () => expect(page.locator('[aria-busy=true]')).toHaveCount(0);

  await filters.getByRole('link', { name: /^Motherboard/ }).click();
  await expect(page).toHaveURL(/category=motherboard/);
  const sockets = filters.getByRole('group', { name: 'Socket' });
  await expect(sockets).toBeVisible();
  await settled();
  const all = await count.innerText();

  await sockets.getByLabel(/AM5/).check();
  await expect(page).toHaveURL(/spec__socket=AM5/);
  await expect(count).not.toHaveText(all);
  const fewer = await count.innerText();

  await page.reload();
  await expect(count).toHaveText(fewer);
  await page.goBack();
  await expect(count).toHaveText(all);
});

test('the search helps with the typing', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('ryzn');
  await expect(page.getByRole('option').first()).toContainText('Ryzen');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Results for “ryzen”');
  await expect(page.getByRole('main').getByRole('article').first()).toContainText('Ryzen');
});
