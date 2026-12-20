import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { Order } from '../models';
import { ApiDataService } from './api-data.service';

describe('order creation request', () => {
  let service: ApiDataService;
  let http: HttpTestingController;
  const url = `${environment.apiBaseUrl.replace(/\/$/, '')}/api/admin/orders`;
  const order: Order = {
    id: '', customerId: 4, customer: 'Customer', date: '', status: 'Pending', createdBy: '',
    items: [
      { productId: 1, productName: 'Shoe', code: 'A', mode: 'size', total: 2, rows: [{ size: 7, qty: 2 }], adminRatePerPair: 125 },
      { productId: 2, productName: 'Shoe B', code: 'B', mode: 'carton', total: 4, rows: [{ size: 8, qty: 4 }], packingGroupId: 9, cartons: 2 },
    ],
  };

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), ApiDataService] });
    service = TestBed.inject(ApiDataService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('preserves size-wise and carton-wise payloads', () => {
    service.createOrder(order).subscribe();
    const request = http.expectOne(url);
    expect(request.request.body).toEqual({ customerId: 4, lines: [
      { productId: 1, orderType: 'SIZE_WISE', quantities: { 7: 2 }, adminRatePerPair: 125 },
      { productId: 2, orderType: 'CARTON_WISE', packingGroupId: 9, numberOfCartons: 2, quantities: { 8: 4 }, adminRatePerPair: 0 },
    ] });
    request.flush({ success: true, data: {} });
  });

  it('rejects carton orders without a packing group before making a request', () => {
    let message = '';
    service.createOrder({ ...order, items: [{ ...order.items[1], packingGroupId: undefined }] })
      .subscribe({ error: (error: Error) => message = error.message });
    expect(message).toContain('missing the API packing-group ID');
    http.expectNone(url);
  });
});
