// CategoryProductsModal — popup shown when a vendor taps a category
// tile in the new grid. Lists every product in the selected category
// that this vendor owns, with inline edit / activate-deactivate /
// delete actions, plus a primary CTA that deep-links into the
// product form pre-filled with `?category=<slug>` so the new product
// lands in the same category automatically.
//
// Filters the cached `['vendor-products']` query client-side, which
// keeps the popup snappy (no extra round-trip) and stays in sync with
// any mutations the parent page runs (we invalidate that key on
// mutation success).
import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { Loader2, Plus, Package } from 'lucide-react';

import Modal from '@/components/common/Modal';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import ProductTile from './ProductTile';
import { vendorService } from '@/services/vendorService';
import { paths } from '@/routes/routePaths';

export default function CategoryProductsModal({
  open,
  onClose,
  category,
  products = [],
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [pendingDelete, setPendingDelete] = useState(null);

  // Re-derive when the parent query mutates. `useMemo` keeps referential
  // stability so ProductTile menus don't reset between renders.
  const inCategory = useMemo(() => {
    if (!category) return [];
    const slug = category.slug;
    const id = category.id;
    return (products || []).filter((p) => {
      // Backend may return either a category slug string or a nested
      // object depending on serializer. Handle both shapes.
      const pCat = p.category;
      if (typeof pCat === 'string') return pCat === slug || pCat === id;
      if (pCat && typeof pCat === 'object') {
        return pCat.slug === slug || pCat.id === id;
      }
      return false;
    });
  }, [category, products]);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['vendor-products'] });
  };

  const deleteMutation = useMutation({
    mutationFn: (slug) => vendorService.deleteProduct(slug),
    onSuccess: () => {
      toast.success('Product deleted.');
      setPendingDelete(null);
      refresh();
    },
    onError: (err) => {
      toast.error(err?.response?.data?.message || 'Delete failed.');
    },
  });

  const toggleMutation = useMutation({
    mutationFn: (product) => {
      const isActive = (product.status || '').toUpperCase() === 'ACTIVE';
      return vendorService.updateProduct(product.slug, {
        status: isActive ? 'INACTIVE' : 'ACTIVE',
      });
    },
    onSuccess: (next) => {
      toast.success(`Marked “${next.name || next.slug}” as ${next.status}.`);
      refresh();
    },
    onError: (err) => {
      toast.error(err?.response?.data?.message || 'Update failed.');
    },
  });

  const handleEdit = (product) => {
    onClose?.();
    navigate(paths.vendorProductEdit(product.slug));
  };

  const handleAddProduct = () => {
    onClose?.();
    navigate(`${paths.vendorProductNew()}?category=${encodeURIComponent(category.slug)}`);
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        size="2xl"
        title={
          <div className="flex items-center gap-3">
            {category?.image || category?.icon ? (
              <img
                src={category.image || category.icon}
                alt={category?.name}
                className="h-8 w-8 rounded-md object-cover ring-1 ring-surface-200"
              />
            ) : (
              <div className="flex h-8 w-8 items-center justify-center rounded-md bg-accent-500/10 text-accent-600">
                <Package className="h-4 w-4" />
              </div>
            )}
            <div className="min-w-0">
              <h2 className="truncate font-heading text-base font-semibold text-text-primary">
                {category?.name || 'Category'}
              </h2>
              <p className="text-xs font-normal text-text-secondary">
                {inCategory.length}{' '}
                {inCategory.length === 1 ? 'product' : 'products'} in this
                category
              </p>
            </div>
          </div>
        }
        footer={
          <div className="flex items-center justify-end">
            <span className="text-xs text-text-secondary">
              Click any tile to edit, or use the menu for more actions.
            </span>
          </div>
        }
      >
        <div className="px-5 py-4">
          {inCategory.length === 0 ? (
            <div className="relative overflow-hidden rounded-2xl border border-dashed border-surface-300 bg-gradient-to-b from-surface-50 to-white px-6 py-12 text-center">
              <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent-500/40 to-transparent" />
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-500/10 text-accent-600 ring-1 ring-accent-500/15">
                <Package className="h-6 w-6" />
              </div>
              <h3 className="font-heading text-base font-semibold text-text-primary">
                No products in this category yet
              </h3>
              <p className="mx-auto mt-1.5 max-w-sm text-sm text-text-secondary">
                Add your first product and it will be auto-categorised under
                “<span className="font-medium text-text-primary">{category?.name}</span>”
                and listed in your store immediately.
              </p>
              <button
                type="button"
                onClick={handleAddProduct}
                className="mt-5 inline-flex items-center gap-2 rounded-lg bg-accent-500 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-accent-600 focus:outline-none focus:ring-2 focus:ring-accent-400/50"
              >
                <Plus className="h-4 w-4" />
                Add product to “{category?.name}”
              </button>
            </div>
          ) : (
            <ul
              className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
              data-testid="category-products-grid"
            >
              {inCategory.map((p) => (
                <li key={p.id || p.slug} className="h-full">
                  <ProductTile
                    product={p}
                    onEdit={handleEdit}
                    onDelete={(prod) => setPendingDelete(prod)}
                    onToggleActive={(prod) => toggleMutation.mutate(prod)}
                    disabled={deleteMutation.isPending || toggleMutation.isPending}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete this product?"
        description={
          pendingDelete
            ? `“${pendingDelete.name}” will be permanently removed from your store. This cannot be undone.`
            : ''
        }
        confirmLabel={deleteMutation.isPending ? 'Deleting…' : 'Delete'}
        onConfirm={() => deleteMutation.mutate(pendingDelete.slug)}
        onCancel={() => setPendingDelete(null)}
        destructive
      />

      {/* Hidden loader used as a hook anchor for the toggle mutation
          so it stays mounted across the modal lifecycle. */}
      {toggleMutation.isPending ? (
        <span className="sr-only" aria-live="polite">
          <Loader2 className="h-3 w-3 animate-spin" /> Updating status…
        </span>
      ) : null}
    </>
  );
}