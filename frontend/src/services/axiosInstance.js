/**
 * PCCraft Marketplace — axios instance with JWT interceptors.
 *
 * Per spec §1.5 / Module 0 step 7:
 *   • baseURL is `import.meta.env.VITE_API_BASE_URL` (default `/api/v1`).
 *   • Request interceptor attaches `Authorization: Bearer <token>` from the
 *     auth store and `X-Session-Key: <session_key>` for anonymous tracking.
 *   • Response interceptor catches 401, has the auth store refresh the
 *     session, and retries the original request once.
 *
 * Every backend endpoint returns the APIResponse envelope
 *   { success, data, meta, error }
 * so callers can `await api.get(...).then((r) => r.data.data)`.
 *
 * Avoids infinite refresh loops on the auth endpoints themselves — 401
 * on /auth/login/ is a *legitimate* bad-credentials response and must
 * bubble up untouched.
 */

import axios from 'axios';
import toast from 'react-hot-toast';

import { useAuthStore } from '@context/useAuthStore';
import { getSessionKey } from '@utils/sessionKey';

const baseURL = import.meta.env.VITE_API_BASE_URL || '/api/v1';

export const api = axios.create({
  baseURL,
  timeout: 30_000,
  withCredentials: false,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

// ── Request interceptor ──────────────────────────────────────────────
api.interceptors.request.use(
  (config) => {
    // Read directly from the store rather than passing the token through
    // every call site — keeps services clean.
    const { accessToken } = useAuthStore.getState();
    if (accessToken) {
      config.headers.Authorization = `Bearer ${accessToken}`;
    }

    const sessionKey = getSessionKey();
    if (sessionKey) {
      config.headers['X-Session-Key'] = sessionKey;
    }

    // Drop the default `Content-Type: application/json` when the body is a
    // FormData instance. The browser's fetch/XHR will then set the correct
    // `multipart/form-data; boundary=…` header on its own. Without this,
    // every multipart upload would leave DRF's parser routing the request
    // to JSONParser (which can't read files) instead of MultiPartParser —
    // producing "The submitted data was not a file" on the backend.
    if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
      if (typeof config.headers.delete === 'function') {
        config.headers.delete('Content-Type');
      } else {
        // AxiosHeaders (v1) and plain object headers both support .delete
        // in v1.18; fall back to deleting the property for older shapes.
        delete config.headers['Content-Type'];
        delete config.headers['content-type'];
      }
    }

    return config;
  },
  (error) => Promise.reject(error),
);

// ── Response interceptor ─────────────────────────────────────────────
/** True for paths whose 401 is a real answer, not an expired session. */
const isAuthPath = (url = '') =>
  url.includes('/auth/login/') ||
  url.includes('/auth/register/') ||
  url.includes('/auth/logout/') ||
  url.includes('/auth/token/refresh/') ||
  url.includes('/auth/password/');

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config || {};
    const status = error.response?.status;

    // No response at all (network down, CORS preflight fail, etc.)
    if (!error.response) {
      if (!original.suppressToast && !axios.isCancel(error)) {
        // One id, so a page with ten failing requests shows one toast.
        toast.error('Network error — please check your connection.', { id: 'network' });
        error.reported = true;
      }
      return Promise.reject(error);
    }

    // 401 on a protected endpoint → refresh the session and retry once.
    if (status === 401 && !original._retry && !isAuthPath(original.url)) {
      original._retry = true;
      const { isAuthenticated, refreshSession } = useAuthStore.getState();
      if (isAuthenticated) {
        const token = await refreshSession(original.headers.Authorization?.replace('Bearer ', ''));
        if (!token && !useAuthStore.getState().isAuthenticated) {
          // Pages that need a login redirect by themselves (ProtectedRoute).
          toast.error('Session expired — please sign in again.', { id: 'session' });
        }
        // Without a token this is an anonymous retry, which public pages
        // answer. The request interceptor sets the header.
        original.suppressToast = original.suppressToast || !token;
        delete original.headers?.Authorization;
        return api(original);
      }
    }

    // Surface backend error messages when available.
    const envelope = error.response.data;
    // Normalize per-field validation errors onto error.fields so forms can
    // call `setError(field, { message })` directly (spec Module 12 §3).
    if (envelope?.error?.fields && typeof envelope.error.fields === 'object') {
      error.fields = envelope.error.fields;
    }
    // Background/foreground sync calls (e.g. anonymous cart → server
    // merge on sign-in) set `config.suppressToast = true` so their
    // expected-validation failures don't spam the user with toasts.
    // The promise still rejects so call-site catch blocks can react.
    // Pages explain by themselves that what they show doesn't exist.
    const isMissingPage = status === 404 && original.method === 'get';
    const suppress = original.suppressToast === true || isMissingPage;
    if (!suppress) {
      // Anything without our envelope is an HTML error page or a proxy.
      const message =
        envelope?.error?.message || 'Something went wrong. Please try again in a moment.';
      toast.error(message, { id: message });
      error.reported = true;
    }

    return Promise.reject(error);
  },
);

/**
 * Helper for forms: walk the server's `error.fields` map and call
 * ``setError(field, { type: 'server', message })`` for each entry.
 * Falls back to a single ``root`` error if no field map exists.
 *
 * Usage inside a useMutation ``onError``:
 *   onError: (err) => mapServerErrorsToForm(err, setError)
 */
export const mapServerErrorsToForm = (error, setError) => {
  if (typeof setError !== 'function') return;
  if (error?.fields && typeof error.fields === 'object') {
    for (const [field, messages] of Object.entries(error.fields)) {
      const message = Array.isArray(messages) ? messages[0] : messages;
      if (message) {
        setError(field, { type: 'server', message: String(message) });
      }
    }
    return;
  }
  const message =
    error?.response?.data?.error?.message ||
    error?.message ||
    'Unexpected error — please try again.';
  setError('root', { type: 'server', message });
};

export default api;
