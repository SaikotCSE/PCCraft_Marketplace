import { beforeEach, describe, expect, it, vi } from 'vitest';

import { cartService } from '@services/cartService';
import { useAuthStore } from './useAuthStore';
import { useCartStore } from './useCartStore';

vi.mock('@services/cartService', () => ({
  cartService: { fetch: vi.fn(), addItem: vi.fn(), updateQty: vi.fn(), removeItem: vi.fn(), clear: vi.fn() },
}));

const cart = () => useCartStore.getState();
const signIn = (role) => useAuthStore.setState({ isAuthenticated: Boolean(role), role, user: { role } });
const cpu = { id: 1, name: 'CPU', effective_price: '100.00', stock_quantity: 3 };
const fan = { id: 2, name: 'Fan', effective_price: '10.00', stock_quantity: 9 };
const serverRow = (product, quantity) => ({
  id: 100 + product.id,
  product,
  quantity,
  item_total: String(product.effective_price * quantity),
});

beforeEach(() => {
  signIn(null);
  useCartStore.setState({ items: [], error: null });
  vi.clearAllMocks();
});

describe('a visitor', () => {
  it('collects products in the browser', async () => {
    await cart().addItem(cpu);
    await cart().addItem(cpu);
    await cart().addItem(fan);
    expect(cart().items.map(({ product, quantity }) => [product.id, quantity])).toEqual([[1, 2], [2, 1]]);
    // 210 plus 5 % VAT plus shipping
    expect(cart().totals).toMatchObject({ subtotal: 210, tax: 10.5, item_count: 3, total: 280.5 });
    expect(cartService.addItem).not.toHaveBeenCalled();
  });

  it('gets no more than there is in stock', async () => {
    await cart().addItem(cpu, 8);
    expect(cart().items[0].quantity).toBe(3);
  });

  it('can change and remove a row', async () => {
    await cart().addItem(cpu);
    await cart().updateQty('local-1', 2);
    expect(cart().totals.subtotal).toBe(200);
    await cart().updateQty('local-1', 0);
    expect(cart().items).toEqual([]);
    expect(cart().totals.total).toBe(0);
  });
});

describe('a customer', () => {
  it('finds what they collected before signing in', async () => {
    await cart().addItem(cpu, 2);
    await cart().addItem(fan);
    signIn('customer');
    cartService.addItem.mockResolvedValueOnce().mockRejectedValueOnce({ response: { status: 400 } });
    cartService.fetch.mockResolvedValue({ items: [serverRow(cpu, 2)], subtotal: '200.00' });
    await cart().fetch();
    expect(cartService.addItem.mock.calls.map(([body]) => body)).toEqual([
      { product_id: 1, quantity: 2 },
      { product_id: 2, quantity: 1 },
    ]);
    // The fan is sold out, so it is not kept either.
    expect(cart().items.map((row) => row.id)).toEqual([101]);
  });

  it('keeps the rows for later when the connection drops', async () => {
    await cart().addItem(cpu);
    signIn('customer');
    cartService.addItem.mockRejectedValue(new Error('Network Error'));
    await expect(cart().fetch()).rejects.toThrow('Network Error');
    expect(cart().items.map((row) => row.id)).toEqual(['local-1']);
  });

  it('sees a change at once, and the old cart again if it fails', async () => {
    signIn('customer');
    useCartStore.setState({ items: [serverRow(cpu, 1)] });
    let fail;
    cartService.updateQty.mockReturnValue(new Promise((_, reject) => (fail = reject)));
    const change = cart().updateQty(101, 3);
    expect(cart().totals.subtotal).toBe(300);
    fail(new Error('refused'));
    await expect(change).rejects.toThrow('refused');
    expect(cart().totals.subtotal).toBe(100);
  });

  it('hears which parts of a build could not be added', async () => {
    signIn('customer');
    cartService.addItem.mockResolvedValueOnce().mockRejectedValueOnce(new Error('sold out'));
    cartService.fetch.mockResolvedValue({ items: [serverRow(cpu, 1)], subtotal: '100.00' });
    expect(await cart().addAll([cpu, fan])).toEqual([fan]);
    expect(cartService.addItem.mock.calls[0][0]).toEqual({ product_id: cpu.id, quantity: 1 });
  });

  it('can add an earlier order again, with its quantities', async () => {
    signIn('customer');
    cartService.addItem.mockResolvedValue();
    cartService.fetch.mockResolvedValue({ items: [serverRow(cpu, 3)], subtotal: '300.00' });
    expect(await cart().addAll([cpu], () => 3)).toEqual([]);
    expect(cartService.addItem.mock.calls[0][0]).toEqual({ product_id: cpu.id, quantity: 3 });
  });

  it('leaves nothing behind after signing out', () => {
    useCartStore.setState({ items: [serverRow(cpu, 1)] });
    cart().forgetServerRows();
    expect(cart().items).toEqual([]);
  });
});

it('is not for vendors and admins', async () => {
  signIn('vendor');
  await expect(cart().addItem(cpu)).rejects.toThrow('Only customer accounts can shop');
});
