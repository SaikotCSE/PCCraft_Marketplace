// orders — small rules about orders that several pages need.
import { ORDER_STATUSES } from '@utils/constants';

/**
 * Badge text for an order. Every order starts as PENDING_PAYMENT, but with
 * cash on delivery there is nothing for the buyer to pay yet.
 */
export const orderStatusLabel = (order) =>
  order.status === ORDER_STATUSES.PENDING_PAYMENT && order.payment_method === 'COD'
    ? 'Placed'
    : undefined;
