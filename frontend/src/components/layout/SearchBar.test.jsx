import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';

import { searchService } from '@services/searchService';
import SearchBar from './SearchBar';

vi.mock('@services/searchService', () => ({ searchService: { suggestions: vi.fn() } }));

const RECENT = 'pccraft.recent_searches';
const ryzen = { id: 1, name: 'AMD Ryzen 5 7600', slug: 'ryzen-5', category: 'cpu', price: '32000.00' };
const Address = () => {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
};
const address = () => document.querySelector('output').textContent;
const field = () => screen.getByRole('combobox');
const options = () => screen.queryAllByRole('option').map((option) => option.textContent);
const chosen = () => document.getElementById(field().getAttribute('aria-activedescendant'))?.textContent;

const show = () => {
  window.HTMLElement.prototype.scrollIntoView = () => {};
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <SearchBar />
        <button type="button">Elsewhere</button>
        <Address />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return userEvent.setup();
};

beforeEach(() => {
  searchService.suggestions.mockResolvedValue({
    products: [ryzen],
    categories: [{ id: 7, name: 'CPU', slug: 'cpu' }],
  });
});

it('searches for what was typed when nothing is chosen', async () => {
  const user = show();
  await user.type(field(), ' ryzen & co {Enter}');
  expect(address()).toBe('/search?q=ryzen%20%26%20co');
  expect(JSON.parse(localStorage.getItem(RECENT))).toEqual(['ryzen & co']);
});

it('moves through the suggestions with the arrow keys and opens one with Enter', async () => {
  const user = show();
  await user.type(field(), 'ryzen');
  await waitFor(() => expect(options()).toHaveLength(2));
  expect(chosen()).toBeUndefined();

  await user.keyboard('{ArrowDown}');
  expect(chosen()).toContain('AMD Ryzen 5 7600');
  await user.keyboard('{ArrowDown}');
  expect(chosen()).toBe('CPU');
  await user.keyboard('{ArrowDown}');
  expect(chosen()).toBeUndefined();
  await user.keyboard('{ArrowUp}{ArrowUp}{Enter}');
  expect(address()).toBe('/products/ryzen-5');
  expect(field().value).toBe('');
});

it('offers recent searches in the empty field, and forgets them on demand', async () => {
  localStorage.setItem(RECENT, JSON.stringify(['rtx 4070', 'ssd']));
  const user = show();
  await user.click(field());
  expect(options()).toEqual(['rtx 4070', 'ssd']);

  await user.click(screen.getAllByTitle('Remove')[0]);
  expect(options()).toEqual(['ssd']);
  await user.click(screen.getByRole('button', { name: 'Clear recent searches' }));
  expect(options()).toEqual([]);
  expect(localStorage.getItem(RECENT)).toBe('[]');
});

it('closes on Escape without losing the words, and when the focus leaves', async () => {
  localStorage.setItem(RECENT, JSON.stringify(['ryzen 7']));
  const user = show();
  await user.type(field(), 'ryz');
  expect(options()).toContain('ryzen 7');
  await user.keyboard('{Escape}');
  expect(options()).toEqual([]);
  expect(field().value).toBe('ryz');

  await user.click(field());
  expect(options()).toContain('ryzen 7');
  await user.click(screen.getByText('Elsewhere'));
  expect(options()).toEqual([]);
});

it('says when there are no suggestions', async () => {
  searchService.suggestions.mockResolvedValue({ products: [], categories: [] });
  const user = show();
  await user.type(field(), 'zzzz');
  expect(await screen.findByText(/No suggestions for/)).toBeTruthy();
});
