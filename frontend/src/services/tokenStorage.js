// tokenStorage — the session as localStorage keeps it, shared by all tabs.
//
// Any script on the page can read localStorage. So it holds only the access
// token, which runs out after 15 minutes, and the user record. The refresh
// token, good for a week, is in an HttpOnly cookie that the browser sends to
// the auth endpoints by itself (backend: apps/accounts/session_cookie.py).
import { STORAGE_KEYS } from '@/utils/constants';

// Storage can be blocked or full; the session then lasts as long as the tab.
const attempt = (action) => {
  try {
    return action();
  } catch {
    return null;
  }
};
const get = (key) => attempt(() => localStorage.getItem(key));
const set = (key, value) =>
  attempt(() => (value ? localStorage.setItem(key, value) : localStorage.removeItem(key)));

// Earlier versions kept the refresh token here.
set('pccraft.refresh_token', null);

export const tokenStorage = {
  readToken: () => get(STORAGE_KEYS.ACCESS_TOKEN),
  writeToken: (token) => set(STORAGE_KEYS.ACCESS_TOKEN, token),

  readUser: () => attempt(() => JSON.parse(get(STORAGE_KEYS.USER))),
  writeUser: (user) => set(STORAGE_KEYS.USER, user && JSON.stringify(user)),

  clear() {
    this.writeToken(null);
    this.writeUser(null);
  },
};

export default tokenStorage;
