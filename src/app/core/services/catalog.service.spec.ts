import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { ApiDataService } from '../data/api-data.service';
import { DataService } from '../data/data.service';
import { CatalogService } from './catalog.service';

describe('catalog request sharing', () => {
  let catalog: CatalogService;
  let http: HttpTestingController;
  const base = environment.apiBaseUrl.replace(/\/$/, '');

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [
      provideHttpClient(), provideHttpClientTesting(),
      { provide: DataService, useClass: ApiDataService },
    ] });
    catalog = TestBed.inject(CatalogService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('shares in-flight product and customer loads with combined catalog loading', () => {
    catalog.loadProducts();
    catalog.load();
    catalog.loadCustomers();
    const products = http.expectOne((request) => request.url === `${base}/api/admin/products`);
    const customers = http.expectOne((request) => request.url === `${base}/api/admin/customers`);
    products.flush({ success: true, data: { content: [], last: true } });
    customers.flush({ success: true, data: { customers: { content: [], last: true } } });
    expect(catalog.loading()).toBeFalse();
    expect(catalog.productsLoading()).toBeFalse();
    expect(catalog.customersLoading()).toBeFalse();
    catalog.loadProducts();
    catalog.loadCustomers();
    http.expectNone((request) => request.url === `${base}/api/admin/products` || request.url === `${base}/api/admin/customers`);
  });

  it('allows a failed load to be retried', () => {
    catalog.loadProducts();
    http.expectOne((request) => request.url === `${base}/api/admin/products`).flush({}, { status: 500, statusText: 'Error' });
    expect(catalog.productsError()).toBeTruthy();
    catalog.loadProducts();
    http.expectOne((request) => request.url === `${base}/api/admin/products`).flush({ success: true, data: { content: [], last: true } });
    expect(catalog.productsError()).toBeNull();
  });
});
