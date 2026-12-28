import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { Customer } from '../models';
import { ApiDataService } from './api-data.service';

describe('customer profile update', () => {
  let service: ApiDataService;
  let http: HttpTestingController;
  const base = environment.apiBaseUrl.replace(/\/$/, '');
  const customer: Customer = { id: 3, name: 'Example', code: 'CUS-3', loginId: 'example', stationId: 2, station: 'Delhi', phone: '12345678', whatsapp: '87654321', email: 'old@example.com', address: 'Old address', category: 'B', active: true, overrides: {} };

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), ApiDataService] });
    service = TestBed.inject(ApiDataService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('requests customer data in batches of 20 until the final page', () => {
    let count = 0;
    service.getCustomers().subscribe((customers) => count = customers.length);
    const first = http.expectOne((request) => request.url === `${base}/api/admin/customers` && request.params.get('page') === '0');
    expect(first.request.params.get('size')).toBe('20');
    first.flush({ success: true, data: { customers: { content: [{ id: 1 }], last: false } } });
    const second = http.expectOne((request) => request.url === `${base}/api/admin/customers` && request.params.get('page') === '1');
    expect(second.request.params.get('size')).toBe('20');
    second.flush({ success: true, data: { customers: { content: [{ id: 2 }], last: true } } });
    expect(count).toBe(2);
  });

  it('updates the signed-in profile with required account details and keeps cleared fields empty', () => {
    let result: Customer | undefined;
    service.updateCustomerProfile(customer, { whatsapp: '87654321', phone: '', email: 'new@example.com', address: '' }).subscribe((saved) => result = saved);
    const request = http.expectOne(`${base}/api/customer/profile`);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ businessName: 'Example', loginId: 'example', stationId: 2, whatsappNumber: '87654321', phoneNumber: '', email: 'new@example.com', shippingAddress: '' });
    request.flush({ success: true, data: { id: 3, phoneNumber: '', email: 'new@example.com', shippingAddress: '' } });
    expect(result?.phone).toBe('');
    expect(result?.address).toBe('');
    expect(result?.category).toBe('B');
  });

  it('does not submit when required existing account details are missing', () => {
    let error = '';
    service.updateCustomerProfile({ ...customer, stationId: undefined }, { whatsapp: '87654321', phone: '', email: '', address: '' }).subscribe({ error: (value: Error) => error = value.message });
    expect(error).toContain('required account details');
    http.expectNone(`${base}/api/customer/profile`);
  });

  it('reports a forbidden station list without calling another endpoint', () => {
    let failed = false;
    service.getCustomerStations().subscribe({ error: () => failed = true });
    http.expectOne((request) => request.url === `${base}/api/admin/stations`).flush({}, { status: 403, statusText: 'Forbidden' });
    expect(failed).toBeTrue();
    http.expectNone(`${base}/api/admin/customers/options`);
  });
});
