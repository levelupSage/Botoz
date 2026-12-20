import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { ApiDataService } from './api-data.service';

describe('customer order rights API', () => {
  let service: ApiDataService;
  let http: HttpTestingController;
  const base = environment.apiBaseUrl.replace(/\/$/, '');

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), ApiDataService] });
    service = TestBed.inject(ApiDataService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('reads a disabled order right from the customer detail response', () => {
    let right: boolean | undefined;
    service.getCustomer(12).subscribe((customer) => right = customer.orderRight);
    http.expectOne(`${base}/api/admin/customers/12`).flush({ success: true, data: { id: 12, orderRight: false } });
    expect(right).toBeFalse();
  });

  it('does not assume order rights when the field is missing', () => {
    let right: boolean | undefined = true;
    service.getCustomer(12).subscribe((customer) => right = customer.orderRight);
    http.expectOne(`${base}/api/admin/customers/12`).flush({ success: true, data: { id: 12 } });
    expect(right).toBeUndefined();
  });

  it('patches the documented orderRight boolean for the selected customer', () => {
    let complete = false;
    service.setCustomerOrderRight(12, false).subscribe(() => complete = true);
    const request = http.expectOne(`${base}/api/admin/customers/12/order-right`);
    expect(request.request.method).toBe('PATCH');
    expect(request.request.body).toEqual({ orderRight: false });
    request.flush({ success: true, data: null });
    expect(complete).toBeTrue();
  });
});
