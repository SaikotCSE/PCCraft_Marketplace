// ProductTile — one of the vendor's products, with edit, pause and delete.
import { Link } from 'react-router-dom';
import { Pause, Pencil, Play, Trash2 } from 'lucide-react';

import StatusBadge from '@components/common/StatusBadge';
import PriceDisplay from '@components/products/PriceDisplay';
import ProductImage from '@components/products/ProductImage';
import StockBadge from '@components/products/StockBadge';
import { canToggleSale, isOnSale } from '@hooks/useVendorProductActions';
import { paths } from '@routes/routePaths';

const BUTTON =
  'flex flex-1 items-center justify-center gap-1 py-2 text-xs font-medium text-text-secondary hover:bg-surface-100 disabled:opacity-50';

const ProductTile = ({ product, onToggleSale, onDelete, disabled }) => (
  <div className="flex h-full flex-col overflow-hidden rounded-xl border border-surface-200 bg-white shadow-sm transition hover:border-accent-300 hover:shadow-md">
    <div className="relative aspect-[4/3] bg-surface-100">
      <ProductImage src={product.primary_image} category={product.category} />
      {!isOnSale(product) && (
        <StatusBadge status={product.status} size="sm" className="absolute left-2 top-2" />
      )}
    </div>
    <div className="flex flex-1 flex-col gap-2 p-3">
      <Link
        to={paths.vendorProductEdit(product.slug)}
        className="line-clamp-2 text-sm font-medium text-text-primary hover:text-accent-600"
      >
        {product.name}
      </Link>
      <div className="mt-auto space-y-1.5">
        <PriceDisplay product={product} size="sm" />
        <StockBadge product={product} />
      </div>
    </div>
    <div className="flex divide-x divide-surface-200 border-t border-surface-200">
      <Link to={paths.vendorProductEdit(product.slug)} className={BUTTON}>
        <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
      </Link>
      {canToggleSale(product) && (
        <button type="button" onClick={onToggleSale} disabled={disabled} className={BUTTON}>
          {isOnSale(product) ? (
            <>
              <Pause className="h-3.5 w-3.5" aria-hidden="true" /> Pause
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5" aria-hidden="true" /> Sell
            </>
          )}
        </button>
      )}
      <button
        type="button"
        onClick={onDelete}
        disabled={disabled}
        aria-label={`Delete ${product.name}`}
        className={`${BUTTON} hover:text-danger-700`}
      >
        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  </div>
);

export default ProductTile;
