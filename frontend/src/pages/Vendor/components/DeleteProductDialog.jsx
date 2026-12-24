// DeleteProductDialog — asks before a vendor's product is deleted.
import ConfirmDialog from '@components/common/ConfirmDialog';

const DeleteProductDialog = ({ product, remove, onClose }) => (
  <ConfirmDialog
    open={Boolean(product)}
    onClose={onClose}
    onConfirm={() => remove.mutate(product, { onSettled: onClose })}
    loading={remove.isPending}
    title="Delete this product?"
    description={`“${product?.name}” leaves your store. Past orders keep it. To take it off sale for a while, pause it instead.`}
    confirmLabel="Delete"
  />
);

export default DeleteProductDialog;
