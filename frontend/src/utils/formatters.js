/**
 * PCCraft Marketplace — pure formatting helpers.
 * All money goes through `formatPrice` so locale stays consistent (BD Taka).
 */

const BD_LOCALE = 'en-BD';
const BD_CURRENCY = 'BDT';

/**
 * Format a numeric amount as Bangladeshi Taka.
 * @param {number|string} amount  Decimal-friendly value.
 * @param {object} [opts]         Intl options overrides.
 * @returns {string}              e.g. "৳ 1,25,000.00"
 */
export function formatPrice(amount, opts = {}) {
  if (amount === null || amount === undefined || amount === '') return '৳\u00a00.00';
  const value = typeof amount === 'string' ? parseFloat(amount) : amount;
  if (!Number.isFinite(value)) return '৳\u00a00.00';

  const formatter = new Intl.NumberFormat(BD_LOCALE, {
    style: 'currency',
    currency: BD_CURRENCY,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    ...opts,
  });

  // Intl writes "BDT" in en-BD. The space must not break the line.
  return formatter.format(value).replace(/^BDT\s?/, '৳\u00a0');
}

/**
 * ISO date string → "Jun 27, 2026"
 */
export function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleDateString(BD_LOCALE, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

/**
 * ISO datetime → "Jun 27, 2026 · 17:24"
 */
export function formatDateTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${formatDate(iso)} · ${d.toLocaleTimeString(BD_LOCALE, { hour: '2-digit', minute: '2-digit' })}`;
}

/**
 * Cart line total — coerce whatever shape the backend or a stale
 * local cart provides into a single line-total number.
 *
 * Cart-line items expose `item_total` (CartItemSerializer.item_total),
 * NOT `line_total` — the latter only lives on order line items.
 * Older call-sites fell back to `line_total ?? unit_price*quantity`,
 * which silently produced ৳0.00 for any cart loaded from the API.
 *
 * Precedence:
 *   1. item.item_total               (canonical cart shape)
 *   2. item.line_total               (order shape / older payloads)
 *   3. item.subtotal                 (legacy local-cart shape)
 *   4. item.product.effective_price  (most common product price field)
 *      × item.quantity
 *   5. item.product.base_price × quantity
 *   6. item.unit_price × quantity    (last-resort)
 *
 * @param {object} item  Cart line item (raw API or local-only).
 * @returns {number}     Line total in ৳.
 */
export function cartLineTotal(item) {
  if (!item || typeof item !== 'object') return 0;
  const product = item.product || {};
  const quantity = Number(item.quantity ?? 1);
  const explicit = item.item_total ?? item.line_total ?? item.subtotal;
  if (explicit != null && explicit !== '') {
    const n = Number(explicit);
    if (Number.isFinite(n)) return n;
  }
  const unit =
    Number(
      product.effective_price ??
        product.discounted_price ??
        product.base_price ??
        item.unit_price ??
        0,
    ) || 0;
  return unit * quantity;
}

/**
 * Sum a list of cart line items to a single subtotal.
 * @param {Array} items
 * @returns {number}
 */
export function cartSubtotal(items) {
  if (!Array.isArray(items)) return 0;
  return items.reduce((sum, i) => sum + cartLineTotal(i), 0);
}

/**
 * Order number normaliser — pads shorter numbers for visual consistency.
 */
export function formatOrderNumber(orderNumber) {
  if (!orderNumber) return '';
  return String(orderNumber).toUpperCase();
}

/**
 * Truncate text to a max length, adding an ellipsis if truncated.
 */
export function truncate(text, maxLength = 60) {
  if (!text) return '';
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 1).trimEnd()}…`;
}

/** First letters of the first two words of a name: 'Rahim Uddin' → 'RU'. */
export function initialsOf(name = '') {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');
}
