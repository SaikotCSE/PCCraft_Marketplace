import { expect } from '@playwright/test';

/** The accounts that `seed_data` creates; each test takes a customer of its own. */
export const customer = (number) => ({
  role: 'customer',
  email: `customer${number}@pccraft.com`,
  password: 'Customer@12345',
});
export const vendor = {
  role: 'vendor',
  email: 'contact@technovabd.com',
  password: 'Vendor@12345',
};
export const admin = { role: 'admin', email: 'admin@pccraft.com', password: 'Admin@12345' };

/** Signs in without the form, which has a test of its own. */
export async function signIn(page, account) {
  const reply = await page.request.post('/api/v1/auth/login/', { data: account });
  expect(reply.ok(), `sign in as ${account.email}`).toBeTruthy();
  const { data } = await reply.json();
  await page.addInitScript(({ access, user }) => {
    // Only once: later pages have newer tokens.
    if (sessionStorage.getItem('signed-in')) return;
    sessionStorage.setItem('signed-in', 'yes');
    localStorage.setItem('pccraft.access_token', access);
    localStorage.setItem('pccraft.user', JSON.stringify(user));
  }, data);
  return data;
}

/** The open dialog; the cart drawer stays in the page while it is closed. */
export const dialog = (page) => page.locator('[role=dialog]:not([inert])');
