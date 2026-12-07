import { Order } from '../../core/models';

export function assignedBookingLabel(order: Order): string {
  const value = order.bookingStatus?.trim();
  return value ? value.toLowerCase().replace(/(^|[_\s-])\w/g, (letter) => letter.toUpperCase().replace(/[_-]/, ' ')) : order.status;
}

export function filterAssignedOrders(orders: Order[], search: string, status: string): Order[] {
  const term = search.trim().toLowerCase();
  return orders.filter((order) => {
    if (['COMPLETED', 'DISPATCHED', 'DELIVERED'].includes((order.bookingStatus ?? '').toUpperCase()) ||
        ['DONE', 'COMPLETED', 'NOT_BOLLED', 'NOT_BILLED', 'BILLED', 'DISPATCHED'].includes((order.rawWorkStatus ?? '').toUpperCase())) return false;
    if (status && assignedBookingLabel(order) !== status) return false;
    const items = (order.items ?? []).map((item) => `${item.productName ?? ''} ${item.code ?? ''}`).join(' ');
    return `${order.id} ${order.customer} ${order.date} ${items}`.toLowerCase().includes(term);
  });
}
