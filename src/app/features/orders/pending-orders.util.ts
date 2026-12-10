import { Order } from '../../core/models';

/** Only the API's booking status identifies a pending order. */
export function isPendingOrder(order: Order): boolean {
  return order.bookingStatus?.trim().toUpperCase() === 'PENDING';
}
