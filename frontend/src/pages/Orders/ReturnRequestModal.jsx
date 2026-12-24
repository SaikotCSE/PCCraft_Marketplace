// ReturnRequestModal — ask to return one delivered item.
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';

import FileUpload from '@components/common/FileUpload';
import Modal from '@components/common/Modal';
import { returnService } from '@services/returnService';
import { MAX_RETURN_EVIDENCE, RETURN_REASON_LABELS } from '@utils/constants';
import { toastError } from '@utils/toastError';

const FORM_ID = 'return-request';
const MIN_DESCRIPTION = 20;
const MAX_DESCRIPTION = 2000;

const INPUT =
  'mt-1.5 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-primary focus:border-accent-500 focus:outline-none focus:ring-1 focus:ring-accent-500';

/**
 * @param {object} props
 * @param {object|null} props.item  The order item; the dialog is open while set.
 * @param {(created: object) => void} props.onCreated
 */
const ReturnRequestModal = ({ item, onClose, onCreated }) => {
  const [reason, setReason] = useState('');
  const [description, setDescription] = useState('');
  const [photos, setPhotos] = useState([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setReason('');
    setDescription('');
    setPhotos([]);
  }, [item?.id]);

  const isReady = reason && description.trim().length >= MIN_DESCRIPTION;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isReady || submitting) return;
    setSubmitting(true);
    try {
      const created = await returnService.initiateReturn(item.id, {
        reason,
        description: description.trim(),
        images: photos.map((photo) => photo.file),
      });
      toast.success('Return request submitted.');
      onCreated(created);
    } catch (err) {
      toastError(err, 'Could not submit the request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={Boolean(item)}
      onClose={submitting ? undefined : onClose}
      title="Request a return"
      size="xl"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-text-primary hover:border-accent-500 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            form={FORM_ID}
            disabled={!isReady || submitting}
            className="rounded-md bg-accent-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-accent-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? 'Submitting…' : 'Submit request'}
          </button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={handleSubmit} className="space-y-5">
        <p className="text-sm text-text-secondary">
          Returning <span className="font-medium text-text-primary">{item?.product_name_snapshot}</span>
          {item?.quantity > 1 ? ` (all ${item.quantity})` : ''}
        </p>

        <label className="block text-sm font-medium text-text-primary">
          Reason
          <select
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className={INPUT}
          >
            <option value="">Select a reason…</option>
            {Object.entries(RETURN_REASON_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-sm font-medium text-text-primary">
          What went wrong?
          <textarea
            required
            rows={5}
            maxLength={MAX_DESCRIPTION}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Include any details the vendor needs to assess this return."
            className={INPUT}
          />
          <span className="mt-1 block text-xs font-normal text-text-secondary">
            At least {MIN_DESCRIPTION} characters · {description.trim().length}/{MAX_DESCRIPTION}
          </span>
        </label>

        <div>
          <p className="mb-1.5 text-sm font-medium text-text-primary">Photos (optional)</p>
          <FileUpload value={photos} onChange={setPhotos} max={MAX_RETURN_EVIDENCE} ordered={false} />
        </div>
      </form>
    </Modal>
  );
};

export default ReturnRequestModal;
