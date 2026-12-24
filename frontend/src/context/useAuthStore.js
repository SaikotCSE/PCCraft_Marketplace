// useAuthStore — Zustand store for the authenticated user + access token.
//
// Contract with axiosInstance:
//   - axiosInstance reads the access token with `getState()` and calls
//     `refreshSession` when the API answers 401.
//
// Persistence:
//   - The access token and the user record live in localStorage (the latter
//     so the navbar can render a name before /profile loads). Without a
//     token the user is anonymous.
//   - The refresh token is in a cookie that no script can read; the browser
//     sends it along with `refreshSession` and `logout`.
import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';

import { authService } from '@services/authService';
import { tokenStorage } from '@services/tokenStorage';
import { STORAGE_KEYS } from '@utils/constants';

const SESSION_KEYS = [STORAGE_KEYS.ACCESS_TOKEN, STORAGE_KEYS.USER];

let pendingRefresh = null;

/** Run `task` while no other tab refreshes; older browsers just run it. */
const withRefreshLock = async (task) =>
  navigator.locks ? navigator.locks.request('pccraft.refresh', task) : task();

export const useAuthStore = create(
  subscribeWithSelector((set, get) => ({
    // ----- state -----
    user: tokenStorage.readUser(),
    accessToken: tokenStorage.readToken(),
    isAuthenticated: Boolean(tokenStorage.readToken()),
    // `role` is intentionally a computed alias for `user.role` — not a
    // separate field. Storing it independently used to let it go stale
    // (e.g. localStorage said `customer` while the server had promoted
    // the user to `vendor`), which caused silent "That page isn't
    // available for vendor accounts" toasts even when the dropdown
    // rendered the vendor menu. Keep the field so existing selectors
    // keep working, but always reflect `user.role` exactly.
    role: tokenStorage.readUser()?.role || null,
    isLoading: false,
    error: null,

    // ----- computed (selectors) -----
    isCustomer: () => get().user?.role === 'customer',
    isVendor: () => get().user?.role === 'vendor',
    isAdmin: () => get().user?.role === 'admin',
    isVerified: () => Boolean(get().user?.is_verified),

    // ----- mutators -----
    /** Persist a new session. Called by login and email verification. */
    setAuth: ({ user, access }) => {
      tokenStorage.writeToken(access);
      tokenStorage.writeUser(user);
      set({
        user,
        accessToken: access,
        isAuthenticated: Boolean(access),
        // Always derive from the user blob so role can never go stale
        // relative to the server-authoritative user record.
        role: user?.role ?? null,
        error: null,
      });
    },

    /**
     * Update only the user record (e.g. after /profile fetch).
     *
     * IMPORTANT: this **merges** fields into the existing user record
     * instead of wholesale-replacing it. A vendor profile response, for
     * example, only carries store/business fields — replacing the in-
     * memory user with that blob would silently drop `role`,
     * `is_verified`, `email`, etc. and trip every protected-route gate.
     * Anything the server sends overrides the previous value; anything
     * the server omits is preserved from `prev.user`. `tokenStorage`
     * stores the same merged blob so a page reload sees the same view.
     */
    setUser: (user) => {
      set((prev) => {
        const prevUser = prev.user || {};
        const incoming = user || {};
        const merged = { ...prevUser, ...incoming };
        tokenStorage.writeUser(merged);
        return {
          user: merged,
          // Keep `role` in lockstep with `user.role`. Same fallback
          // policy as before: trust the server, fall back to prev,
          // last-ditch null.
          role: merged.role ?? prev.role ?? null,
        };
      });
    },

    /** Use a new access token for the same user. */
    setToken: (access) => {
      tokenStorage.writeToken(access);
      set({ accessToken: access, isAuthenticated: Boolean(access) });
    },

    /** Wipe token + user. Used on logout and unrecoverable refresh failure. */
    clearAuth: () => {
      tokenStorage.clear();
      set({
        user: null,
        accessToken: null,
        isAuthenticated: false,
        role: null,
        error: null,
      });
    },

    setError: (error) => set({ error }),

    // ----- async actions (called from components) -----
    login: async (credentials) => {
      set({ isLoading: true, error: null });
      try {
        const data = await authService.login(credentials);
        // envelope shape: { data: { user, access, refresh } }
        const payload = data?.data || data;
        get().setAuth(payload);
        return payload.user;
      } catch (err) {
        const message = err.response?.data?.error?.message || err.message || 'Login failed';
        set({ error: message });
        throw err;
      } finally {
        set({ isLoading: false });
      }
    },

    register: async (role, form) => {
      set({ isLoading: true, error: null });
      try {
        const fn =
          role === 'vendor' ? authService.registerVendor : authService.registerCustomer;
        const data = await fn(form);
        const payload = data?.data || data;
        if (payload?.access) {
          get().setAuth(payload);
          return payload.user;
        }
        return payload; // registration without auto-login (e.g. vendor pending)
      } catch (err) {
        const message = err.response?.data?.error?.message || err.message || 'Registration failed';
        set({ error: message });
        throw err;
      } finally {
        set({ isLoading: false });
      }
    },

    logout: async () => {
      // authService.logout is best-effort — never throws — so a flaky
      // backend can't keep the user stuck on a spinner.
      await authService.logout();
      get().clearAuth();
    },

    /**
     * Get a new access token, and the current user record with it. Returns
     * the token, or null when that failed.
     *
     * Each refresh replaces the session cookie, so two must never run at the
     * same time: callers in this tab share one request, and a lock keeps
     * other tabs waiting. Whoever gets the lock second finds the new token
     * in storage and uses that.
     * @param {string} [stale]  the token that didn't work
     */
    refreshSession: (stale = get().accessToken) => {
      pendingRefresh ??= withRefreshLock(async () => {
        const stored = tokenStorage.readToken();
        if (stored && stored !== stale) {
          get().syncFromStorage();
          return stored;
        }
        try {
          const { access, user } = await authService.refreshSession();
          get().setToken(access);
          get().setUser(user);
          return access;
        } catch (err) {
          // Only a refusal ends the session. Being offline or a server
          // error says nothing about the token.
          if ([400, 401, 403].includes(err.response?.status)) get().clearAuth();
          return null;
        }
      }).finally(() => {
        pendingRefresh = null;
      });
      return pendingRefresh;
    },

    /** Take over what another tab stored: a new token, a login or a logout. */
    syncFromStorage: () => {
      const accessToken = tokenStorage.readToken();
      const user = tokenStorage.readUser();
      set({
        user,
        accessToken,
        isAuthenticated: Boolean(accessToken),
        role: user?.role ?? null,
      });
    },

    changePassword: async (payload) => {
      const data = await authService.changePassword(payload);
      get().setToken(data.access);
      return data;
    },

    refreshProfile: async () => {
      try {
        const data = await authService.fetchProfile();
        const user = data?.data || data;
        get().setUser(user);
        return user;
      } catch {
        // The request already reported its own error.
        return null;
      }
    },

    /**
     * PATCH /auth/profile/ with the supplied partial fields. Server
     * returns the full updated user record; we mirror it into local
     * state so the navbar reflects changes immediately.
     */
    updateProfile: async (patch) => {
      try {
        const data = await authService.updateProfile(patch);
        const updated = data?.data || data;
        get().setUser(updated);
        return updated;
      } catch (err) {
        const apiError = err.response?.data?.error;
        const message = apiError?.message || 'Profile update failed.';
        set({ error: message });
        throw err;
      }
    },

    /**
     * POST /auth/verify-email/ — submit the 6-digit code, get a session back
     * and authenticate the user in-place. The component calling this is
     * responsible for advancing the UI to the "DONE" step.
     * @param {{ email: string, code: string }} payload
     * @returns {Promise<object>} the verified user
     */
    verifyOtp: async (payload) => {
      set({ isLoading: true, error: null });
      try {
        const data = await authService.verifyOtp(payload);
        const body = data?.data || data;
        if (body?.access) get().setAuth(body);
        return body?.user || null;
      } catch (err) {
        const apiError = err.response?.data?.error;
        const message = apiError?.message || 'Verification failed.';
        set({ error: message });
        throw err;
      } finally {
        set({ isLoading: false });
      }
    },

    /**
     * POST /auth/resend-otp/ — fire-and-forget resend. The endpoint
     * always returns 200 with a generic message, so this rarely throws.
     * @param {{ email: string }} payload
     * @returns {Promise<{message: string}>}
     */
    resendOtp: async (payload) => {
      set({ isLoading: true, error: null });
      try {
        const data = await authService.resendOtp(payload);
        return data?.data || data;
      } catch (err) {
        const apiError = err.response?.data?.error;
        const message = apiError?.message || 'Could not resend code.';
        set({ error: message });
        throw err;
      } finally {
        set({ isLoading: false });
      }
    },
  }))
);

// Keep every open tab in the same session.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === null || SESSION_KEYS.includes(event.key)) {
      useAuthStore.getState().syncFromStorage();
    }
  });
}

export default useAuthStore;
