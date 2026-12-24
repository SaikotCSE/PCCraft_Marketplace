/**
 * PCCraft Marketplace — frontend constants.
 *
 * These enums are mirrored from the backend's `apps.accounts.models.UserRole`
 * and other TextChoices fields. Never hardcode status/role strings anywhere
 * else in the codebase — import from here instead.
 */

export const ROLES = Object.freeze({
  CUSTOMER: 'customer',
  VENDOR: 'vendor',
  ADMIN: 'admin',
});

export const ROLE_LABELS = Object.freeze({
  [ROLES.CUSTOMER]: 'Customer',
  [ROLES.VENDOR]: 'Vendor',
  [ROLES.ADMIN]: 'Administrator',
});

export const VENDOR_APPROVAL_STATUSES = Object.freeze({
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  INFO_REQUESTED: 'INFO_REQUESTED',
});

// Mirrors `OrderStatus` in apps/orders/models.py.
export const ORDER_STATUSES = Object.freeze({
  PENDING_PAYMENT: 'PENDING_PAYMENT',
  CONFIRMED: 'CONFIRMED',
  PROCESSING: 'PROCESSING',
  SHIPPED: 'SHIPPED',
  OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY',
  DELIVERED: 'DELIVERED',
  CANCELLED: 'CANCELLED',
  RETURN_REQUESTED: 'RETURN_REQUESTED',
  RETURNED: 'RETURNED',
});

// Mirrors `ReturnReason` in apps/orders/models.py.
export const RETURN_REASON_LABELS = Object.freeze({
  DAMAGED: 'Damaged in transit',
  NOT_AS_DESCRIBED: 'Not as described',
  WRONG_ITEM: 'Wrong item received',
  DEFECTIVE: 'Defective / not working',
  MISSING_PARTS: 'Missing parts or accessories',
});

export const RETURN_STATUSES = Object.freeze({
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  SHIPPED_BACK: 'SHIPPED_BACK',
  RECEIVED: 'RECEIVED',
  REFUND_INITIATED: 'REFUND_INITIATED',
  REFUNDED: 'REFUNDED',
});

// Mirrors apps.orders.services.MAX_RETURN_EVIDENCE in the backend.
export const MAX_RETURN_EVIDENCE = 4;

export const PRODUCT_CONDITION = Object.freeze({
  NEW: 'NEW',
  REFURBISHED: 'REFURBISHED',
  USED: 'USED',
});

export const STOCK_STATUS = Object.freeze({
  IN_STOCK: 'IN_STOCK',
  LOW_STOCK: 'LOW_STOCK',
  OUT_OF_STOCK: 'OUT_OF_STOCK',
});

// Mirror FLAT_SHIPPING_FEE and VAT_RATE in apps.orders.services. The cart
// shows an estimate with them; the order itself is priced by the server.
export const FLAT_SHIPPING_FEE = 60;
export const VAT_RATE = 0.05;

// Sort orders that both `/products/` and `/search/` understand.
export const PRODUCT_SORTS = Object.freeze([
  { value: '-created_at', label: 'Newest' },
  { value: 'price', label: 'Price: low to high' },
  { value: '-price', label: 'Price: high to low' },
  { value: '-discount_percent', label: 'Biggest discount' },
  { value: '-avg_rating', label: 'Top rated' },
  { value: '-popularity', label: 'Best selling' },
]);

export const SEARCH_SORTS = Object.freeze([
  { value: 'relevance', label: 'Best match' },
  ...PRODUCT_SORTS,
]);

export const PAGINATION_DEFAULTS = Object.freeze({
  PAGE_SIZE: 20,
  MAX_PAGE_SIZE: 100,
});

// Mirrors ProductService.MAX_PRODUCT_IMAGES in the backend.
export const MAX_PRODUCT_IMAGES = 8;

// Mirrors Product.ProductStatus in the backend.
export const PRODUCT_STATUS = Object.freeze({
  DRAFT: 'DRAFT',
  ACTIVE: 'ACTIVE',
  PAUSED: 'PAUSED',
  ARCHIVED: 'ARCHIVED',
  HIDDEN: 'HIDDEN',
});

// Mirrors VendorProfile.BusinessType in the backend.
export const BUSINESS_TYPE_LABELS = Object.freeze({
  SOLE_PROP: 'Sole proprietorship',
  PARTNERSHIP: 'Partnership',
  PVT_LTD: 'Private limited',
  OTHER: 'Other',
});

// localStorage keys — keep these here so the rest of the app doesn't sprinkle
// magic strings.
export const STORAGE_KEYS = Object.freeze({
  SESSION_KEY: 'pccraft.session_key',
  ACCESS_TOKEN: 'pccraft.access_token',
  USER: 'pccraft.user',
  CART_BACKUP: 'pccraft.cart_backup',
  WISHLIST_BACKUP: 'pccraft.wishlist_backup',
  RECENT_SEARCHES: 'pccraft.recent_searches',
  COMPARE: 'pccraft.compare',
  SHOP_LAYOUT: 'pccraft.shop_layout',
});
