import { act, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import { useAuthStore } from '@/context/useAuthStore';
import App from './App';

vi.mock('@/routes/AppRouter', () => ({ default: () => <p>The page</p> }));
vi.mock('@services/cartService', () => ({ cartService: { fetch: async () => ({ items: [] }) } }));
vi.mock('@services/wishlistService', () => ({ wishlistService: { fetch: async () => [] } }));

const token = (seconds) => `h.${btoa(JSON.stringify({ exp: Date.now() / 1000 + seconds }))}.s`;
const signIn = (accessToken) =>
  useAuthStore.setState({
    isAuthenticated: Boolean(accessToken),
    accessToken,
    refreshProfile: vi.fn(async () => {}),
    refreshSession: vi.fn(() => new Promise(() => {})),
  });
const auth = () => useAuthStore.getState();

beforeEach(() => signIn(null));

it('shows the page to a visitor at once', () => {
  render(<App />);
  expect(screen.getByText('The page')).toBeTruthy();
  expect(auth().refreshProfile).not.toHaveBeenCalled();
});

it('shows it at once with a good token, and looks the profile up meanwhile', () => {
  signIn(token(600));
  render(<App />);
  expect(screen.getByText('The page')).toBeTruthy();
  expect(auth().refreshProfile).toHaveBeenCalledOnce();
  expect(auth().refreshSession).not.toHaveBeenCalled();
});

it('waits for a new token when the old one has run out', async () => {
  signIn(token(-5));
  let done;
  auth().refreshSession.mockReturnValue(new Promise((resolve) => (done = resolve)));
  render(<App />);
  expect(screen.queryByText('The page')).toBeNull();
  await act(async () => done());
  expect(screen.getByText('The page')).toBeTruthy();
});
