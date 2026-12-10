import { Order } from '../../core/models';
import { isPendingOrder } from './pending-orders.util';

describe('pending order filter', () => {
  const order: Order = { id: 'BT-1', customerId: 1, customer: 'Customer', date: '', status: 'Pending', createdBy: 'API', items: [] };
  it('only includes the actual API booking status PENDING', () => {
    expect(isPendingOrder({ ...order, bookingStatus: 'PENDING' })).toBeTrue();
    expect(isPendingOrder({ ...order, bookingStatus: 'pending' })).toBeTrue();
    expect(isPendingOrder({ ...order, bookingStatus: 'BOOKED', rawWorkStatus: 'OPEN' })).toBeFalse();
    expect(isPendingOrder({ ...order, bookingStatus: undefined })).toBeFalse();
  });
});
