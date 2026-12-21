import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { ApiDataService } from './api-data.service';

describe('order page requests', () => {
  let service: ApiDataService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), ApiDataService] });
    service = TestBed.inject(ApiDataService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('requests only the specified page and forwards filters', () => {
    let total = -1;
    let id = '';
    service.getOrderPage({ page: 1, size: 10, search: '  shoe  ', workStatus: 'DISPATCHED' }).subscribe((page) => {
      total = page.totalElements;
      id = page.content[0].id;
    });
    const request = http.expectOne((req) => req.url === `${environment.apiBaseUrl.replace(/\/$/, '')}/api/admin/orders`);
    expect(request.request.params.get('page')).toBe('1');
    expect(request.request.params.get('size')).toBe('10');
    expect(request.request.params.get('search')).toBe('shoe');
    expect(request.request.params.get('workStatus')).toBe('DISPATCHED');
    request.flush({ success: true, data: { content: [{ id: 12, orderNumber: 'BT-12', lines: [] }], totalElements: 13, last: true } });
    expect(total).toBe(13);
    expect(id).toBe('BT-12');
  });
});
