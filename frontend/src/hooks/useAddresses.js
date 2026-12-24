// useAddresses — the customer's address book, shared by checkout and profile.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { orderService } from '@services/orderService';

const KEY = ['addresses'];

export function useAddresses() {
  const queryClient = useQueryClient();
  // Making one address the default changes another, so read the list again.
  const options = { onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }) };

  const { data: addresses = [], isPending, isError, refetch } = useQuery({
    queryKey: KEY,
    queryFn: () => orderService.listAddresses(),
  });
  const save = useMutation({
    mutationFn: ({ id, values }) =>
      id ? orderService.updateAddress(id, values) : orderService.createAddress(values),
    ...options,
  });
  const remove = useMutation({ mutationFn: orderService.deleteAddress, ...options });
  const setDefault = useMutation({ mutationFn: orderService.setDefaultAddress, ...options });

  return { addresses, isPending, isError, refetch, save, remove, setDefault };
}

export default useAddresses;
