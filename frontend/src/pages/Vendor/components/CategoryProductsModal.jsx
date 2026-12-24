// CategoryProductsModal — the vendor's products in one category, with a
// shortcut to add another one to it.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Package, Plus } from 'lucide-react';

import EmptyState from '@components/common/EmptyState';
import Modal from '@components/common/Modal';
import { useVendorProductActions } from '@hooks/useVendorProductActions';
import { paths } from '@routes/routePaths';

import DeleteProductDialog from './DeleteProductDialog';
import ProductTile from './ProductTile';

/** `products`: those of this category that match the page's filters. */
const CategoryProductsModal = ({ category, products, onClose }) => {
  const { toggleSale, remove } = useVendorProductActions();
  const [deleting, setDeleting] = useState(null);

  return (
    <>
      <Modal
        // One dialog at a time: Escape and outside clicks belong to the question.
        open={!deleting}
        onClose={onClose}
        size="2xl"
        title={category.name}
        footer={
          <Link
            to={`${paths.vendorProductNew()}?category=${encodeURIComponent(category.slug)}`}
            className="inline-flex items-center gap-2 rounded-lg bg-accent-500 px-4 py-2 text-sm font-semibold text-white hover:bg-accent-600"
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> Add a product here
          </Link>
        }
      >
        {products.length === 0 ? (
          <EmptyState
            icon={Package}
            title={
              category.productCount > 0
                ? 'No products here match your filters'
                : 'No products in this category yet'
            }
          />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {products.map((product) => (
              <li key={product.id}>
                <ProductTile
                  product={product}
                  onToggleSale={() => toggleSale.mutate(product)}
                  onDelete={() => setDeleting(product)}
                  disabled={toggleSale.isPending || remove.isPending}
                />
              </li>
            ))}
          </ul>
        )}
      </Modal>
      <DeleteProductDialog
        product={deleting}
        remove={remove}
        onClose={() => setDeleting(null)}
      />
    </>
  );
};

export default CategoryProductsModal;
