import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { ApiDataService } from './api-data.service';

describe('customer baskets list', () => {
  it('requests a page and maps customer and size quantities', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), ApiDataService] });
    const http = TestBed.inject(HttpTestingController);
    let result: ReturnType<ApiDataService['getCustomerBaskets']> extends import('rxjs').Observable<infer T> ? T | undefined : never;
    TestBed.inject(ApiDataService).getCustomerBaskets(1, 10, 'shoe').subscribe((page) => result = page);
    const request = http.expectOne((req) => req.url === `${environment.apiBaseUrl.replace(/\/$/, '')}/api/admin/customer-baskets`);
    expect(request.request.params.get('page')).toBe('1');
    expect(request.request.params.get('size')).toBe('10');
    expect(request.request.params.get('search')).toBe('shoe');
    request.flush({ success: true, data: { content: [{ customerId: 3, customerName: 'Kapil', customerCode: 'CUS-3', totalPairs: 2, lines: [{ productId: 5, productName: 'Shoe', productCode: 'A', orderType: 'SIZE_WISE', quantityPairs: 2, sizes: [{ size: '7', quantityPairs: 2 }] }] }], last: true, totalElements: 1 } });
    expect(result?.content[0].customerName).toBe('Kapil');
    expect(result?.content[0].items[0].rows).toEqual([{ size: 7, qty: 2 }]);
    http.verify();
  });
});
