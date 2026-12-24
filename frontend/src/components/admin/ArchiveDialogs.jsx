// ArchiveDialogs — "archive?" and "delete permanently?" for a brand or category.
import ConfirmDialog from '@components/common/ConfirmDialog';

/**
 * @param {{ kind: 'brand'|'category',
 *   actions: ReturnType<typeof import('@hooks/useArchiveActions').useArchiveActions>,
 *   target: null | { action: 'archive'|'erase', item: { name: string, slug: string } },
 *   onClose: () => void, onDone?: () => void }} props
 */
const ArchiveDialogs = ({ kind, actions, target, onClose, onDone }) => {
  const erase = target?.action === 'erase';
  const mutation = erase ? actions.erase : actions.archive;
  return (
    <ConfirmDialog
      open={Boolean(target)}
      onClose={onClose}
      onConfirm={() =>
        mutation.mutate(target.item.slug, { onSuccess: onDone, onSettled: onClose })
      }
      loading={mutation.isPending}
      title={erase ? `Delete this ${kind} permanently?` : `Archive this ${kind}?`}
      description={
        erase
          ? `“${target?.item.name}” and its images are removed from the database. This cannot be undone.`
          : `“${target?.item.name}” disappears from the shop. You can restore it later.`
      }
      body={
        // Only a category can be archived while products still use it.
        target?.item.product_count > 0 && (erase || kind === 'brand') && (
          <p className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">
            Products that use this {kind}: {target.item.product_count}. Until they are moved, this
            will be refused.
          </p>
        )
      }
      confirmLabel={erase ? 'Delete permanently' : 'Archive'}
    />
  );
};

export default ArchiveDialogs;
