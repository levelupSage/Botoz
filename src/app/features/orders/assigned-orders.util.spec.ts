import { Order } from '../../core/models';
import { assignedBookingLabel, filterAssignedOrders } from './assigned-orders.util';

describe('assigned order filters', () => {
  const orders = [
    { id: 'BT-1', customer: 'Kapil Retail', date: '05 Dec 2026', status: 'Pending', bookingStatus: 'IN_PROGRESS', items: [{ productName: 'Runner', code: 'BT-101' }] },
    { id: 'BT-2', customer: 'City Shoes', date: '04 Dec 2026', status: 'Confirmed', bookingStatus: 'COMPLETED', items: [] },
  ] as Order[];

  it('formats backend status and falls back to the order status', () => {
    expect(assignedBookingLabel(orders[0])).toBe('In Progress');
    expect(assignedBookingLabel({ ...orders[0], bookingStatus: undefined })).toBe('Pending');
  });

  it('combines case-insensitive product search with status filtering', () => {
    expect(filterAssignedOrders(orders, ' bt-101 ', 'In Progress')).toEqual([orders[0]]);
    expect(filterAssignedOrders(orders, 'runner', 'Completed')).toEqual([]);
    expect(filterAssignedOrders(orders, '', '')).toEqual([orders[0]]);
    expect(filterAssignedOrders([{ ...orders[0], rawWorkStatus: 'DONE' }], '', '')).toEqual([]);
  });
});
