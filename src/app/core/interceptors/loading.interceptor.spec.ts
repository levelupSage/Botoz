import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { ApiDataService } from '../data/api-data.service';
import { LoadingService } from '../services/loading.service';
import { requestContext, SILENT_REQUEST } from './loading-context';
import { loadingInterceptor } from './loading.interceptor';

describe('background request loading', () => {
  let http: HttpTestingController;
  let client: HttpClient;
  let loading: LoadingService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [
      provideHttpClient(withInterceptors([loadingInterceptor])),
      provideHttpClientTesting(), ApiDataService,
    ] });
    http = TestBed.inject(HttpTestingController);
    client = TestBed.inject(HttpClient);
    loading = TestBed.inject(LoadingService);
  });

  afterEach(() => http.verify());

  it('keeps background requests silent without hiding foreground requests', fakeAsync(() => {
    client.get('/background', { context: requestContext(true) }).subscribe();
    tick(300);
    expect(loading.visible()).toBeFalse();

    client.get('/foreground').subscribe();
    tick(250);
    expect(loading.visible()).toBeTrue();
    http.expectOne('/foreground').flush({});
    expect(loading.visible()).toBeFalse();
    http.expectOne('/background').flush({});
  }));

  it('keeps every page of an automatic order refresh silent', fakeAsync(() => {
    const service = TestBed.inject(ApiDataService);
    const url = `${environment.apiBaseUrl.replace(/\/$/, '')}/api/admin/orders`;
    service.getOrders({ silent: true }).subscribe();
    const first = http.expectOne((request) => request.url === url && request.params.get('page') === '0');
    expect(first.request.context.get(SILENT_REQUEST)).toBeTrue();
    tick(300);
    expect(loading.visible()).toBeFalse();
    first.flush({ success: true, data: { content: [], last: false } });
    const second = http.expectOne((request) => request.url === url && request.params.get('page') === '1');
    expect(second.request.context.get(SILENT_REQUEST)).toBeTrue();
    second.flush({ success: true, data: { content: [], last: true } });
  }));

  it('requests history for the selected month', () => {
    TestBed.inject(ApiDataService).getOrderHistory(2026, 1).subscribe();
    const url = `${environment.apiBaseUrl.replace(/\/$/, '')}/api/admin/orders/history`;
    const request = http.expectOne((item) => item.url === url && item.params.get('year') === '2026' && item.params.get('month') === '1');
    expect(request.request.params.get('page')).toBe('0');
    request.flush({ success: true, data: { content: [], last: true } });
  });

  it('reports missing order data instead of treating it as an empty list', () => {
    let message = '';
    TestBed.inject(ApiDataService).getOrders().subscribe({ error: (error: Error) => message = error.message });
    const url = `${environment.apiBaseUrl.replace(/\/$/, '')}/api/admin/orders`;
    http.expectOne((request) => request.url === url).flush({ success: true, data: null });
    expect(message).toBe('Order data was not returned. Please try again.');
  });

  it('still accepts a valid empty order list', () => {
    let count = -1;
    TestBed.inject(ApiDataService).getOrders().subscribe((orders) => count = orders.length);
    const url = `${environment.apiBaseUrl.replace(/\/$/, '')}/api/admin/orders`;
    http.expectOne((request) => request.url === url).flush({ success: true, data: { content: [], last: true } });
    expect(count).toBe(0);
  });
});
