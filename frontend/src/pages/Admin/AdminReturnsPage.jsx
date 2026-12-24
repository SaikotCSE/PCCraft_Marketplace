// AdminReturnsPage — pay back returns that arrived at the vendor.
import ReturnsQueue from '@components/returns/ReturnsQueue';
import { usePageTitle } from '@hooks/usePageTitle';
import { returnService } from '@services/returnService';
import { RETURN_STATUSES } from '@utils/constants';

const NOTE = 'Note, visible to the customer and the vendor (optional)';

const ACTIONS = {
  [RETURN_STATUSES.RECEIVED]: [
    {
      label: 'Process refund',
      field: NOTE,
      done: 'Refund initiated.',
      run: (id, text) => returnService.processRefund(id, { admin_notes: text }),
    },
  ],
  [RETURN_STATUSES.REFUND_INITIATED]: [
    {
      label: 'Confirm refund',
      field: NOTE,
      done: 'Refund confirmed.',
      run: (id, text) => returnService.confirmRefund(id, { admin_notes: text }),
    },
  ],
};

const AdminReturnsPage = () => {
  usePageTitle('Returns · Admin · PCCraft');
  return (
    <ReturnsQueue
      title="Return requests"
      subtitle="Vendors approve returns; you pay back the ones they received."
      queryKey="admin-returns"
      fetchPage={returnService.listAdminReturns}
      actions={ACTIONS}
      showVendor
    />
  );
};

export default AdminReturnsPage;
