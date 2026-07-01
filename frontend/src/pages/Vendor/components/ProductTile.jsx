// ProductTile — shared vendor product card reused by the shelf list,
// the new CategoryTileGrid popups, and the standalone vendor product
// tables. Pure presentational component: receives a product and a
// callbacks bag (onEdit / onDelete / onToggleActive) so the same tile
// can render in any owner context.
//
// Renders a Newegg-style cell: square image, name, price + stock
// stack, plus a small actions popover that surfaces edit and delete
// (and an inline "Activate / Deactivate" toggle).
import { useState } from 'react';
import { Pencil, Trash2, MoreVertical, Power, ImageOff } from 'lucide-react';

import StockBadge from '@/components/products/StockBadge';
import PriceDisplay from '@/components/products/PriceDisplay';

const PLACEHOLDER =
  'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 3"><rect width="4" height="3" fill="%23e5e7eb"/></svg>';

export default function ProductTile({
  product,
  onEdit,
  onDelete,
  onToggleActive,
  disabled = false,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const isActive = (product.status || '').toUpperCase() === 'ACTIVE';

  const handleEdit = () => {
    setMenuOpen(false);
    onEdit?.(product);
  };
  const handleDelete = () => {
    setMenuOpen(false);
    onDelete?.(product);
  };
  const handleToggle = () => {
    setMenuOpen(false);
    onToggleActive?.(product);
  };

  return (
    <div className="group relative flex h-full flex-col overflow-hidden rounded-xl border border-surface-200 bg-white shadow-sm transition hover:border-accent-300 hover:shadow-md">
      {/* Image — single primary, falls back to placeholder.
          Uses aspect-square so the grid stays even regardless of
          product photo ratios. */}
      <div className="relative aspect-square w-full overflow-hidden bg-surface-100">
        {product.primary_image || product.image || product.thumbnail ? (
          <img
            src={product.primary_image || product.image || product.thumbnail}
            alt={product.name}
            className="h-full w-full object-cover transition group-hover:scale-[1.02]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-text-secondary">
            <ImageOff className="h-8 w-8" aria-hidden="true" />
          </div>
        )}

        {/* Hover overlay + actions */}
        <div className="absolute right-2 top-2">
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label="Product actions"
              disabled={disabled}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-text-primary shadow-sm backdrop-blur hover:bg-white disabled:opacity-50"
            >
              <MoreVertical className="h-3.5 w-3.5" />
            </button>
            {menuOpen ? (
              <div
                role="menu"
                className="absolute right-0 z-20 mt-1 w-32 overflow-hidden rounded-lg border border-surface-200 bg-white py-1 text-xs shadow-lg"
                onMouseLeave={() => setMenuOpen(false)}
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleEdit}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-surface-100"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </button>
                {onToggleActive ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleToggle}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-surface-100"
                  >
                    <Power className="h-3.5 w-3.5" />
                    {isActive ? 'Deactivate' : 'Activate'}
                  </button>
                ) : null}
                {onDelete ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleDelete}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-danger hover:bg-danger/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        {/* Status pill anchored to top-left */}
        <div className="absolute left-2 top-2">
          <StockBadge product={product} compact />
        </div>
      </div>

      {/* Body */}
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <h3
          className="line-clamp-2 text-sm font-medium text-text-primary"
          title={product.name}
        >
          {product.name}
        </h3>
        <div className="mt-auto">
          <PriceDisplay product={product} />
        </div>
      </div>
    </div>
  );
}

export { PLACEHOLDER };
