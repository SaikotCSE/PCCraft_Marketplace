import { expect, test } from '@playwright/test';

import { dialog } from './helpers';

const choose = async (page, slot, part) => {
  await page.getByRole('button', { name: new RegExp(`Select ${slot}`) }).click();
  await dialog(page).getByRole('button', { name: part }).first().click();
  await expect(dialog(page)).toHaveCount(0);
};

test('the builder tells which parts fit together', async ({ page }) => {
  await page.goto('/pc-builder');
  const main = page.getByRole('main');

  await choose(page, 'Processor', /Intel Core/);
  await choose(page, 'Motherboard', /X670|B650/);
  await expect(main).toContainText('1 compatibility issue needs fixing');

  // The build is still there after a reload, and the right board fixes it.
  await page.reload();
  await expect(main).toContainText('Intel Core');
  await expect(main).toContainText('1 compatibility issue needs fixing');
  await page.getByRole('button', { name: /^Change .*Motherboard|^Replace .*Motherboard/ }).click();
  await dialog(page).getByRole('button', { name: /Z790/ }).first().click();
  await expect(main).toContainText(/fully compatible/i);
});
