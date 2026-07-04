// mediaUrl — resolve a backend-relative media path into a URL the
// browser can fetch.
//
// Background:
//   * Django's ImageField/FileField serializes to a path like
//     ``/media/brands/logos/<uuid>/logo.png``.
//   * In dev, the Vite proxy forwards both ``/api/*`` and ``/media/*``
//     to Django so the React app stays same-origin — relative paths
//     ``/media/...`` work as-is and no rewrite is strictly needed.
//   * This helper is a safety net: when ``VITE_DJANGO_PROXY`` is set
//     but the proxy is unavailable (e.g. running the build with
//     ``vite preview`` or a non-proxy static host) it rewrites
//     ``/media/...`` to ``http://<django-origin>/media/...`` so the
//     browser can still load the image cross-port. With the proxy
//     active the same input is returned unchanged — same-origin is
//     preferred because it avoids CORS and mixed-content surprises.
//
// In production nginx/ingress serve ``/api/*`` and ``/media/*`` on the
// same origin as the React app, so a relative URL is already absolute
// and the helper returns it untouched.
//
// Absolute URLs (http://, https://, data:, blob:) pass through unchanged,
// which is important because once a user picks a new logo we store a
// ``blob:`` URL in form state and that must reach the ``<img>`` as-is.

const DJANGO_ORIGIN = (import.meta.env.VITE_DJANGO_PROXY || '').replace(
  /\/+$/,
  '',
);

const isAbsolute = (url) =>
  typeof url === 'string' &&
  (/^https?:\/\//i.test(url) ||
    url.startsWith('blob:') ||
    url.startsWith('data:'));

const isRelativeMedia = (url) =>
  typeof url === 'string' && url.startsWith('/');

export const mediaUrl = (path) => {
  if (!path) return '';
  if (isAbsolute(path)) return path;
  if (isRelativeMedia(path)) {
    // When VITE_DJANGO_PROXY is unset we have no remote origin to lean on,
    // so return the path as-is and let the host server resolve it
    // (production / staging setups).
    if (!DJANGO_ORIGIN) return path;
    return `${DJANGO_ORIGIN}${path}`;
  }
  return path;
};

export default mediaUrl;