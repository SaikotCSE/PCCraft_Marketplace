// useArchiveActions — archive, restore and permanently delete brands and
// categories, and refresh every list that shows them.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';

import { adminService } from '@services/adminService';

const KINDS = {
  brand: {
    noun: 'Brand',
    queryKeys: [['admin', 'brands'], ['admin', 'brand'], ['brands-list']],
    archive: adminService.deleteBrand,
    restore: adminService.restoreBrand,
    erase: adminService.hardDeleteBrand,
  },
  category: {
    noun: 'Category',
    queryKeys: [['admin', 'categories'], ['admin', 'category'], ['categories-tree']],
    archive: adminService.deleteCategory,
    restore: adminService.restoreCategory,
    erase: adminService.hardDeleteCategory,
  },
};

/** @param {'brand' | 'category'} kind  The mutations take a slug. */
export function useArchiveActions(kind) {
  const queryClient = useQueryClient();
  const { noun, queryKeys, archive, restore, erase } = KINDS[kind];

  const refresh = () =>
    queryKeys.forEach((queryKey) => queryClient.invalidateQueries({ queryKey }));
  const action = (mutationFn, done) => ({
    mutationFn,
    onSuccess: () => {
      toast.success(`${noun} ${done}`);
      refresh();
    },
  });

  return {
    refresh,
    archive: useMutation(action(archive, 'archived')),
    restore: useMutation(action(restore, 'restored')),
    erase: useMutation(action(erase, 'permanently deleted')),
  };
}

export default useArchiveActions;
