/**
 * authService — thin axios wrappers for the PCCraft auth endpoints.
 *
 * All endpoints live under `/api/v1/auth/` per `backend/apps/accounts/urls.py`
 * and the master spec §Module 1. Business logic stays in the calling
 * component / hook; this module only handles URL shape, payload assembly,
 * and envelope unwrapping.
 *
 * The backend wraps every response in `{success, data, meta, error}` —
 * `unwrap` peels that envelope so callers receive the `data` payload.
 */

import api from '@services/axiosInstance';
import { unwrap } from '@services/envelope';

// These set, use or remove the session cookie. The option matters only when
// the API has another origin than the site.
const WITH_COOKIE = { withCredentials: true };

export const authService = {
  // ─── Authentication ──────────────────────────────────────────────
  /**
   * Authenticate against the role-aware login endpoint.
   * @param {{ email: string, password: string, role: 'customer'|'vendor'|'admin' }} payload
   * @returns {Promise<{access: string, user: object}>}
   */
  login(payload) {
    // The login page shows the error next to the form.
    return api
      .post('/auth/login/', payload, { ...WITH_COOKIE, suppressToast: true })
      .then(unwrap);
  },

  /**
   * Get a new access token; the session cookie says for whom.
   * @returns {Promise<{access: string, user: object}>}
   */
  refreshSession() {
    return api
      .post('/auth/token/refresh/', {}, { ...WITH_COOKIE, suppressToast: true })
      .then(unwrap);
  },

  /**
   * End the session and remove its cookie. Never throws, so a flaky backend
   * can't keep the user stuck in a "trying to log out" loop.
   */
  async logout() {
    try {
      return await api
        .post('/auth/logout/', {}, { ...WITH_COOKIE, suppressToast: true })
        .then(unwrap);
    } catch {
      // Swallow here so the caller doesn't need a try/catch.
      return undefined;
    }
  },

  // ─── Registration ────────────────────────────────────────────────
  /**
   * Customer self-registration — JSON body, returns {user, message}.
   * @param {{
   *   full_name: string,
   *   email: string,
   *   phone: string,
   *   password: string,
   *   confirm_password: string,
   *   date_of_birth?: string,
   *   gender?: 'MALE'|'FEMALE'|'PREFER_NOT_TO_SAY',
   *   accept_terms: boolean,
   * }} payload
   */
  registerCustomer(payload) {
    return api.post('/auth/register/customer/', payload).then(unwrap);
  },

  /**
   * Vendor application — multipart form because it carries two PDFs.
   *
   * IMPORTANT: do NOT set `Content-Type: multipart/form-data` here.
   * Forcing the header strips the boundary, and the server sees a body
   * that can't be parsed. The browser / XHR appends the right
   * `multipart/form-data; boundary=…` automatically when we leave the
   * header alone and pass a real `FormData` instance.
   * @param {FormData} formData
   */
  registerVendor(formData) {
    return api.post('/auth/register/vendor/', formData).then(unwrap);
  },

  /**
   * Vendor resubmission of trade-license / NID after INFO_REQUESTED.
   *
   * Same gotcha as `registerVendor` — see comment there about why we
   * leave the Content-Type header unset.
   * @param {FormData} formData — must contain at least one of `trade_license_doc`, `nid_doc`.
   */
  uploadVendorDocuments(formData) {
    return api.patch('/auth/vendor/documents/', formData).then(unwrap);
  },

  // ─── Profile ─────────────────────────────────────────────────────
  /**
   * GET /auth/profile/ → customer or vendor payload (server routes by role).
   * @returns {Promise<object>}
   */
  fetchProfile() {
    return api.get('/auth/profile/').then(unwrap);
  },

  /**
   * PATCH /auth/profile/ — body shape depends on role; customer fields
   * are passed as plain JSON (avatar is uploaded separately if needed).
   * @param {object} patch
   */
  updateProfile(patch) {
    return api.patch('/auth/profile/', patch).then(unwrap);
  },

  // ─── Email verification (OTP) ────────────────────────────────────
  /**
   * Submit the 6-digit verification code sent to `email` during signup.
   * On success this signs in like `login`, so the caller can reuse
   * `useAuthStore.setAuth`.
   * @param {{ email: string, code: string }} payload
   * @returns {Promise<{access: string, user: object}>}
   */
  verifyOtp(payload) {
    return api.post('/auth/verify-email/', payload, WITH_COOKIE).then(unwrap);
  },

  /**
   * Re-send the verification code. The endpoint always returns the
   * generic 200 envelope so callers don't have to handle "not_found"
   * vs "already_verified" specially.
   * @param {{ email: string }} payload
   * @returns {Promise<{message: string}>}
   */
  resendOtp(payload) {
    return api.post('/auth/resend-otp/', payload).then(unwrap);
  },

  // ─── Password reset ──────────────────────────────────────────────
  /** Emails a 6-digit code. Answers the same for unknown addresses. */
  requestPasswordReset(email) {
    return api.post('/auth/password/reset/', { email }).then(unwrap);
  },

  /**
   * @param {{ email: string, code: string, new_password: string, confirm_new_password: string }} payload
   */
  confirmPasswordReset(payload) {
    return api.post('/auth/password/reset/confirm/', payload).then(unwrap);
  },

  // ─── Change password (authenticated) ─────────────────────────────
  /**
   * Change the password of the currently logged-in user.
   * Every session ends, this one included, so the answer carries a new one.
   * @param {{ current_password: string, new_password: string, confirm_new_password: string }} payload
   * @returns {Promise<{message: string, access: string}>}
   */
  changePassword(payload) {
    return api.post('/auth/change-password/', payload, WITH_COOKIE).then(unwrap);
  },
};

export default authService;