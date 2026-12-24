# Frontend Service Layer

HTTP boundary between the React app and the Django REST API. Every endpoint
the backend exposes has a corresponding method here.

## Files

| File | Purpose |
|------|---------|
| `axiosInstance.js` | Configured axios client: base URL, access token, refresh, error toasts, `mapServerErrorsToForm` |
| `envelope.js` | `unwrap` and `unwrapPage` for the API's response envelope |
| `tokenStorage.js` | localStorage wrapper for access/refresh tokens |
| `authService.js` | Login, register, logout, refresh, password reset |
| `productService.js` | Product list/detail/trending, product search |
| `categoryService.js` | Category tree + detail |
| `brandService.js` | Brand list + detail |
| `cartService.js` | Cart CRUD (fetch, add, update, remove, clear) |
| `wishlistService.js` | Wishlist fetch/add/remove |
| `orderService.js` | Order list/detail/checkout/cancel |
| `returnService.js` | Return requests, status |
| `reviewService.js` | Product reviews + vendor replies |
| `recommendationService.js` | For-you, trending, co-occurrence, compatibility |
| `compatibilityService.js` | PC build compatibility check, slot lookup, save/load build |
| `searchService.js` | Full-text search + autocomplete suggestions |
| `vendorService.js` | Public vendor profile + vendor self-service |
| `adminService.js` | Admin dashboard, vendor approval, user/order moderation |

## Conventions

- Services return the envelope's `data`, through `unwrap`. Paginated lists go
  through `unwrapPage`, which returns `{ results, pagination }`. Callers never
  see axios internals.
- Path names mirror the backend URL names exactly (e.g. `/cart/items/`).
- `params` objects are forwarded as query strings; do not pre-encode.
- Auth: `axiosInstance` attaches the access token and, on a 401, refreshes the
  session once and repeats the request. It doesn't redirect: when the session
  is over, `ProtectedRoute` sends the user to the login page.
- Errors: the client shows a toast with the API's message and sets
  `error.reported`, so pages must not show a second one (`toastError` checks
  this). Pass `{ suppressToast: true }` where the page shows the error itself.
- Forms: `mapServerErrorsToForm(error, setError)` puts the API's messages next
  to the fields they are about.

## Usage

```js
import { productService } from '@services/productService';

const { results } = await productService.list({ category: 'gpu', page: 2 });
```
