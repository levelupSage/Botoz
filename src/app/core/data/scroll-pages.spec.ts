import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { ApiDataService } from './api-data.service';

describe('scroll page requests', () => {
  let service: ApiDataService;
  let http: HttpTestingController;
  const base = environment.apiBaseUrl.replace(/\/$/, '');
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), ApiDataService] });
    service = TestBed.inject(ApiDataService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('requests individual customer and staff pages of 20', () => {
    service.getCustomerPage(1, 20).subscribe((page) => expect(page.last).toBeFalse());
    const customers = http.expectOne((r) => r.url === `${base}/api/admin/customers` && r.params.get('page') === '1');
    expect(customers.request.params.get('size')).toBe('20');
    customers.flush({ success: true, data: { customers: { content: [{ id: 1 }], last: false } } });
    service.getStaffPage(2, 20).subscribe((page) => expect(page.content.length).toBe(1));
    const staff = http.expectOne((r) => r.url === `${base}/api/admin/staff` && r.params.get('page') === '2');
    expect(staff.request.params.get('size')).toBe('20');
    staff.flush({ success: true, data: { accounts: { content: [{ id: 2, role: 'ADMIN' }], last: true } } });
  });

  it('keeps the requested month in an order history page request', () => {
    service.getOrderHistoryPage(2026, 12, 1, 20).subscribe((page) => expect(page.last).toBeTrue());
    const orders = http.expectOne((r) => r.url === `${base}/api/admin/orders/history`);
    expect(orders.request.params.get('year')).toBe('2026');
    expect(orders.request.params.get('month')).toBe('12');
    expect(orders.request.params.get('page')).toBe('1');
    expect(orders.request.params.get('size')).toBe('20');
    orders.flush({ success: true, data: { content: [], last: true } });
  });
});
