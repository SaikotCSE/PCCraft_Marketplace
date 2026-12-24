// routePaths — canonical URL paths for the app.
//
// Centralizing these in one file means we never have to grep for
// "/login" or "/products/:slug" across the codebase. Every <Link to>,
// navigate(), and auth-redirect uses a constant from here.
//
// Path segments that contain dynamic params are exported as TEMPLATE
// STRINGS (e.g. PRODUCT_DETAIL = '/products/:slug') so the React Router
// v7 `path` prop accepts them verbatim. To build a concrete URL, use
// the matching helper below.

export const ROUTE_PATHS = Object.freeze({
  // ----- public -----
  HOME: '/',
  LOGIN: '/login',
  REGISTER: '/register',
  REGISTER_CUSTOMER: '/register/customer',
  REGISTER_VENDOR: '/register/vendor',
  VENDOR_PENDING: '/vendor/pending',
  FORGOT_PASSWORD: '/forgot-password',
  RESET_PASSWORD: '/reset-password',
  PRODUCTS: '/products',
  PRODUCT_DETAIL: '/products/:slug',
  CATEGORIES: '/categories',
  BRANDS: '/brands',
  SEARCH: '/search',
  COMPARE: '/compare',
  PC_BUILDER: '/pc-builder',
  MY_BUILDS: '/builds',
  SHARED_BUILD: '/builds/share/:token',

  // ----- cart + wishlist (anonymous-readable) -----
  CART: '/cart',
  WISHLIST: '/wishlist',

  // ----- authenticated customer -----
  CHECKOUT: '/checkout',
  ORDERS: '/orders',
  ORDER_DETAIL: '/orders/:orderNumber',
  ORDER_INVOICE: '/orders/:orderNumber/invoice',
  RETURNS: '/returns',
  RETURN_DETAIL: '/returns/:returnId',
  PROFILE: '/profile',

  // ----- vendor -----
  VENDOR_DASHBOARD: '/vendor',
  VENDOR_PRODUCTS: '/vendor/products',
  VENDOR_PRODUCT_NEW: '/vendor/products/new',
  VENDOR_PRODUCT_EDIT: '/vendor/products/:slug/edit',
  VENDOR_ORDERS: '/vendor/orders',
  VENDOR_RETURNS: '/vendor/returns',
  VENDOR_REVIEWS: '/vendor/reviews',
  VENDOR_PROFILE: '/vendor/profile',
  // Module 10 — "My Store" surface; storefront + branding settings.
  VENDOR_STORE: '/vendor/store',
  VENDOR_PUBLIC: '/vendors/:storeSlug',

  // ----- admin -----
  ADMIN_DASHBOARD: '/admin',
  ADMIN_VENDORS: '/admin/vendors',
  ADMIN_USERS: '/admin/users',
  ADMIN_ORDERS: '/admin/orders',
  ADMIN_RETURNS: '/admin/returns',
  ADMIN_REVIEWS: '/admin/reviews',
  ADMIN_PRODUCTS: '/admin/products',
  ADMIN_BRANDS: '/admin/brands',
  ADMIN_BRAND_NEW: '/admin/brands/new',
  ADMIN_BRAND_EDIT: '/admin/brands/:slug/edit',
  ADMIN_CATEGORIES: '/admin/categories',
  ADMIN_CATEGORY_NEW: '/admin/categories/new',
  ADMIN_CATEGORY_EDIT: '/admin/categories/:slug/edit',

  // ----- information pages -----
  TERMS: '/legal/terms',
  PRIVACY: '/legal/privacy',
  HELP: '/help',

  // ----- fallbacks -----
  NOT_FOUND: '*',
  NOT_FOUND_LITERAL: '/not-found',
});

/** Build a concrete URL from a template by substituting :params. */
export const buildPath = (template, params = {}) =>
  Object.entries(params).reduce(
    (acc, [key, value]) => acc.replace(`:${key}`, encodeURIComponent(String(value))),
    template
  );

export const paths = {
  home: () => ROUTE_PATHS.HOME,
  login: () => ROUTE_PATHS.LOGIN,
  register: () => ROUTE_PATHS.REGISTER,
  registerVendor: () => ROUTE_PATHS.REGISTER_VENDOR,
  forgotPassword: () => ROUTE_PATHS.FORGOT_PASSWORD,
  resetPassword: () => ROUTE_PATHS.RESET_PASSWORD,

  products: () => ROUTE_PATHS.PRODUCTS,
  productDetail: (slug) => buildPath(ROUTE_PATHS.PRODUCT_DETAIL, { slug }),

  categories: () => ROUTE_PATHS.CATEGORIES,

  brands: () => ROUTE_PATHS.BRANDS,

  search: () => ROUTE_PATHS.SEARCH,
  /** Side by side; without slugs, what was picked in this browser. */
  compare: (slugs = []) =>
    slugs.length > 0 ? `${ROUTE_PATHS.COMPARE}?ids=${slugs.join(',')}` : ROUTE_PATHS.COMPARE,
  pcBuilder: () => ROUTE_PATHS.PC_BUILDER,
  myBuilds: () => ROUTE_PATHS.MY_BUILDS,
  sharedBuild: (token) => buildPath(ROUTE_PATHS.SHARED_BUILD, { token }),
  cart: () => ROUTE_PATHS.CART,
  wishlist: () => ROUTE_PATHS.WISHLIST,

  checkout: () => ROUTE_PATHS.CHECKOUT,
  orders: () => ROUTE_PATHS.ORDERS,
  orderDetail: (orderNumber) => buildPath(ROUTE_PATHS.ORDER_DETAIL, { orderNumber }),
  orderInvoice: (orderNumber) => buildPath(ROUTE_PATHS.ORDER_INVOICE, { orderNumber }),
  returns: () => ROUTE_PATHS.RETURNS,
  returnDetail: (returnId) => buildPath(ROUTE_PATHS.RETURN_DETAIL, { returnId }),
  profile: () => ROUTE_PATHS.PROFILE,

  vendorDashboard: () => ROUTE_PATHS.VENDOR_DASHBOARD,
  vendorProducts: () => ROUTE_PATHS.VENDOR_PRODUCTS,
  vendorProductNew: () => ROUTE_PATHS.VENDOR_PRODUCT_NEW,
  vendorProductEdit: (slug) => buildPath(ROUTE_PATHS.VENDOR_PRODUCT_EDIT, { slug }),
  vendorOrders: () => ROUTE_PATHS.VENDOR_ORDERS,
  vendorReturns: () => ROUTE_PATHS.VENDOR_RETURNS,
  vendorReviews: () => ROUTE_PATHS.VENDOR_REVIEWS,
  vendorProfile: () => ROUTE_PATHS.VENDOR_PROFILE,
  vendorStore: () => ROUTE_PATHS.VENDOR_STORE,
  vendorPublic: (storeSlug) => buildPath(ROUTE_PATHS.VENDOR_PUBLIC, { storeSlug }),

  adminDashboard: () => ROUTE_PATHS.ADMIN_DASHBOARD,
  adminVendors: () => ROUTE_PATHS.ADMIN_VENDORS,
  adminUsers: () => ROUTE_PATHS.ADMIN_USERS,
  adminOrders: () => ROUTE_PATHS.ADMIN_ORDERS,
  adminReturns: () => ROUTE_PATHS.ADMIN_RETURNS,
  adminReviews: () => ROUTE_PATHS.ADMIN_REVIEWS,
  adminProducts: () => ROUTE_PATHS.ADMIN_PRODUCTS,
  adminBrands: () => ROUTE_PATHS.ADMIN_BRANDS,
  adminBrandNew: () => ROUTE_PATHS.ADMIN_BRAND_NEW,
  adminBrandEdit: (slug) => buildPath(ROUTE_PATHS.ADMIN_BRAND_EDIT, { slug }),
  adminCategories: () => ROUTE_PATHS.ADMIN_CATEGORIES,
  adminCategoryNew: () => ROUTE_PATHS.ADMIN_CATEGORY_NEW,
  adminCategoryEdit: (slug) => buildPath(ROUTE_PATHS.ADMIN_CATEGORY_EDIT, { slug }),

  terms: () => ROUTE_PATHS.TERMS,
  privacy: () => ROUTE_PATHS.PRIVACY,
  help: () => ROUTE_PATHS.HELP,

  notFound: () => ROUTE_PATHS.NOT_FOUND_LITERAL,
};

/** Where somebody with this role starts after signing in. */
export const homeForRole = (role) =>
  ({
    vendor: ROUTE_PATHS.VENDOR_DASHBOARD,
    admin: ROUTE_PATHS.ADMIN_DASHBOARD,
  })[role] || ROUTE_PATHS.HOME;

/**
 * The page a `?next=` parameter asks for, or null. Only paths on this site:
 * anything else would let a link to our login page lead somewhere foreign.
 */
export const safeNextPath = (search) => {
  const next = new URLSearchParams(search).get('next');
  const base = window.location.origin;
  if (!next?.startsWith('/') || !URL.canParse(next, base)) return null;
  // Let the browser's own parser decide: it drops tabs and reads a backslash as "/".
  const { origin, pathname, search: query, hash } = new URL(next, base);
  const ours = origin === base && !pathname.startsWith('//');
  return ours ? pathname + query + hash : null;
};

// Nested `ROUTES` is the convenient short-hand used by pages:
//   ROUTES.HOME, ROUTES.VENDOR.DASHBOARD, ROUTES.AUTH.FORGOT_PASSWORD
// All keys are read-only snapshots of the same paths above, so the
// router wiring and the in-page navigation never drift.
export const ROUTES = Object.freeze({
  HOME: ROUTE_PATHS.HOME,
  BUILDER: Object.freeze({
    INDEX: ROUTE_PATHS.PC_BUILDER,
    MY_BUILDS: ROUTE_PATHS.MY_BUILDS,
    SHARED_BUILD: ROUTE_PATHS.SHARED_BUILD,
  }),
  AUTH: Object.freeze({
    LOGIN: ROUTE_PATHS.LOGIN,
    REGISTER: ROUTE_PATHS.REGISTER,
    REGISTER_CUSTOMER: ROUTE_PATHS.REGISTER_CUSTOMER,
    REGISTER_VENDOR: ROUTE_PATHS.REGISTER_VENDOR,
    FORGOT_PASSWORD: ROUTE_PATHS.FORGOT_PASSWORD,
    RESET_PASSWORD: ROUTE_PATHS.RESET_PASSWORD,
  }),
  VENDOR: Object.freeze({
    DASHBOARD: ROUTE_PATHS.VENDOR_DASHBOARD,
    PRODUCTS: ROUTE_PATHS.VENDOR_PRODUCTS,
    ORDERS: ROUTE_PATHS.VENDOR_ORDERS,
    RETURNS: ROUTE_PATHS.VENDOR_RETURNS,
    REVIEWS: ROUTE_PATHS.VENDOR_REVIEWS,
    PROFILE: ROUTE_PATHS.VENDOR_PROFILE,
    STORE: ROUTE_PATHS.VENDOR_STORE,
    PENDING: ROUTE_PATHS.VENDOR_PENDING,
  }),
  ADMIN: Object.freeze({
    DASHBOARD: ROUTE_PATHS.ADMIN_DASHBOARD,
    VENDORS: ROUTE_PATHS.ADMIN_VENDORS,
    USERS: ROUTE_PATHS.ADMIN_USERS,
    ORDERS: ROUTE_PATHS.ADMIN_ORDERS,
    RETURNS: ROUTE_PATHS.ADMIN_RETURNS,
    REVIEWS: ROUTE_PATHS.ADMIN_REVIEWS,
    PRODUCTS: ROUTE_PATHS.ADMIN_PRODUCTS,
    BRANDS: ROUTE_PATHS.ADMIN_BRANDS,
    BRAND_NEW: ROUTE_PATHS.ADMIN_BRAND_NEW,
    BRAND_EDIT: ROUTE_PATHS.ADMIN_BRAND_EDIT,
    CATEGORIES: ROUTE_PATHS.ADMIN_CATEGORIES,
    CATEGORY_NEW: ROUTE_PATHS.ADMIN_CATEGORY_NEW,
    CATEGORY_EDIT: ROUTE_PATHS.ADMIN_CATEGORY_EDIT,
  }),
  LEGAL: Object.freeze({
    TERMS: ROUTE_PATHS.TERMS,
    PRIVACY: ROUTE_PATHS.PRIVACY,
  }),
});

export default ROUTE_PATHS;
