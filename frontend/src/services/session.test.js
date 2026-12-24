// The API client together with the session: what happens when a token runs out.
import { AxiosError } from 'axios';
import toast from 'react-hot-toast';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useAuthStore } from '@context/useAuthStore';
import api, { mapServerErrorsToForm } from '@services/axiosInstance';
import { STORAGE_KEYS } from '@utils/constants';

vi.mock('react-hot-toast', () => ({ default: { error: vi.fn(), success: vi.fn() } }));

const USER = { id: 1, role: 'customer', full_name: 'Rahim' };
const auth = () => useAuthStore.getState();

/** Answers requests instead of the network: `routes[path](config)` → [status, data]. */
const serve = (routes) => {
  const calls = [];
  api.defaults.adapter = async (config) => {
    calls.push(config.url);
    const answer = await routes[config.url](config);
    if (!answer) throw new AxiosError('Network Error', 'ERR_NETWORK', config);
    const [status, data, error = null] = answer;
    const response = { status, headers: {}, config, data: { success: !error, data, error } };
    if (status < 400) return response;
    throw new AxiosError('failed', undefined, config, null, response);
  };
  return calls;
};

/** An endpoint that only knows the token `new`. */
const orders = ({ headers }) =>
  headers.Authorization === 'Bearer new' ? [200, ['order']] : [401, null, { message: 'expired' }];

beforeEach(() => {
  auth().setAuth({ user: USER, access: 'old' });
  vi.clearAllMocks();
});

describe('when the access token has run out', () => {
  it('gets a new one and asks again', async () => {
    const calls = serve({
      '/orders/': orders,
      '/auth/token/refresh/': () => [200, { access: 'new', user: { ...USER, role: 'vendor' } }],
    });
    const { data } = await api.get('/orders/');
    expect(data.data).toEqual(['order']);
    expect(calls).toEqual(['/orders/', '/auth/token/refresh/', '/orders/']);
    expect(localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN)).toBe('new');
    expect(auth().role).toBe('vendor');
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('refreshes once for several requests', async () => {
    const calls = serve({
      '/orders/': orders,
      '/auth/token/refresh/': () => [200, { access: 'new', user: USER }],
    });
    await Promise.all([api.get('/orders/'), api.get('/orders/'), api.get('/orders/')]);
    expect(calls.filter((url) => url.includes('refresh'))).toHaveLength(1);
  });

  it('uses the token that another tab got in the meantime', async () => {
    const calls = serve({ '/orders/': orders });
    localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, 'new');
    await api.get('/orders/');
    expect(calls).toEqual(['/orders/', '/orders/']);
  });

  it('does not refresh when a new token came while the request was under way', async () => {
    const calls = serve({
      '/orders/': (config) => {
        const answer = orders(config);
        auth().setToken('new');
        return answer;
      },
    });
    await api.get('/orders/');
    expect(calls).toEqual(['/orders/', '/orders/']);
  });

  it('signs out when the session is over, and shows public pages to the visitor', async () => {
    serve({
      '/products/': ({ headers }) =>
        headers.Authorization ? [401, null, { message: 'expired' }] : [200, ['product']],
      '/auth/token/refresh/': () => [401, null, { message: 'invalid' }],
    });
    const { data } = await api.get('/products/');
    expect(data.data).toEqual(['product']);
    expect(auth().isAuthenticated).toBe(false);
    expect(localStorage.getItem(STORAGE_KEYS.USER)).toBeNull();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('sign in again'), {
      id: 'session',
    });
  });

  it.each([
    ['the connection drops', () => null],
    ['the server fails', () => [502, null, { message: 'bad gateway' }]],
  ])('stays signed in when %s', async (_, refresh) => {
    serve({ '/orders/': orders, '/auth/token/refresh/': refresh });
    await expect(api.get('/orders/')).rejects.toThrow();
    expect(auth().isAuthenticated).toBe(true);
  });
});

it('leaves a wrong password alone', async () => {
  const calls = serve({ '/auth/login/': () => [401, null, { message: 'Invalid email or password.' }] });
  await expect(auth().login({ email: 'a', password: 'b', role: 'customer' })).rejects.toThrow();
  expect(calls).toEqual(['/auth/login/']);
  expect(auth().error).toBe('Invalid email or password.');
});

it('forgets the user even if signing out fails', async () => {
  serve({ '/auth/logout/': () => null });
  await auth().logout();
  expect(auth()).toMatchObject({ isAuthenticated: false, user: null, accessToken: null });
});

describe('errors of the API', () => {
  const failing = { '/x/': () => [400, null, { message: 'No.', fields: { name: ['Too short.'] } }] };

  it('are shown once and passed on to the form', async () => {
    serve(failing);
    const error = await api.post('/x/').catch((caught) => caught);
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('No.', { id: 'No.' });

    const setError = vi.fn();
    mapServerErrorsToForm(error, setError);
    expect(setError).toHaveBeenCalledExactlyOnceWith('name', {
      type: 'server',
      message: 'Too short.',
    });
  });

  it('stay quiet when the page asks for that', async () => {
    serve(failing);
    await expect(api.post('/x/', {}, { suppressToast: true })).rejects.toThrow();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('leave it to the page to say that something does not exist', async () => {
    serve({ '/x/': () => [404, null, { message: 'Not found.' }] });
    await expect(api.get('/x/')).rejects.toThrow();
    expect(toast.error).not.toHaveBeenCalled();
    await expect(api.post('/x/')).rejects.toThrow();
    expect(toast.error).toHaveBeenCalledOnce();
  });
});
