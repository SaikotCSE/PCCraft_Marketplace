// useVendorProductActions — put a product of the vendor on or off sale, or delete it.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';

import { vendorService } from '@services/vendorService';
import { PRODUCT_STATUS } from '@utils/constants';

/** Products an admin has hidden stay off sale until an admin shows them again. */
export const canToggleSale = (product) => product.status !== PRODUCT_STATUS.HIDDEN;
export const isOnSale = (product) => product.status === PRODUCT_STATUS.ACTIVE;

export function useVendorProductActions() {
  const queryClient = useQueryClient();
  const refresh = () => {
    for (const key of ['vendor-products', 'vendor-product', 'products', 'product']) {
      queryClient.invalidateQueries({ queryKey: [key] });
    }
  };

  const toggleSale = useMutation({
    mutationFn: (product) =>
      vendorService.updateProduct(product.slug, {
        status: isOnSale(product) ? PRODUCT_STATUS.PAUSED : PRODUCT_STATUS.ACTIVE,
      }),
    onSuccess: (product) => {
      toast.success(isOnSale(product) ? `${product.name} is on sale` : `${product.name} is paused`);
      refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (product) => vendorService.deleteProduct(product.slug),
    onSuccess: () => {
      toast.success('Product deleted');
      refresh();
    },
  });
  return { toggleSale, remove };
}

export default useVendorProductActions;
