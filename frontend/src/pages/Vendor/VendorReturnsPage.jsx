// VendorReturnsPage — approve or reject returns, and confirm their arrival.
import ReturnsQueue from '@components/returns/ReturnsQueue';
import { usePageTitle } from '@hooks/usePageTitle';
import { returnService } from '@services/returnService';
import { RETURN_STATUSES } from '@utils/constants';

const NOTE = 'Note for the customer (optional)';

const ACTIONS = {
  [RETURN_STATUSES.PENDING]: [
    {
      label: 'Approve',
      field: NOTE,
      done: 'Return approved.',
      run: (id, text) => returnService.reviewReturn(id, { action: 'approve', vendor_notes: text }),
    },
    {
      label: 'Reject',
      danger: true,
      field: 'Why do you reject it? The customer will see this.',
      minLength: 5,
      done: 'Return rejected.',
      run: (id, text) => returnService.reviewReturn(id, { action: 'reject', reason: text }),
    },
  ],
  [RETURN_STATUSES.SHIPPED_BACK]: [
    {
      label: 'Mark received',
      field: NOTE,
      done: 'Marked as received.',
      run: (id, text) => returnService.markReceived(id, { vendor_notes: text }),
    },
  ],
};

const VendorReturnsPage = () => {
  usePageTitle('Returns · Vendor · PCCraft');
  return (
    <ReturnsQueue
      title="Return requests"
      subtitle="Approve or reject returns of your products, and confirm when they arrive."
      queryKey="vendor-returns"
      fetchPage={returnService.listVendorReturns}
      actions={ACTIONS}
    />
  );
};

export default VendorReturnsPage;
