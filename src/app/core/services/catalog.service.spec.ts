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

  it('loads product pages only when requested and retries a failed page', () => {
    catalog.loadNextProductPage();
    const first = http.expectOne((request) => request.url === `${base}/api/admin/products` && request.params.get('page') === '0');
    expect(first.request.params.get('size')).toBe('20');
    first.flush({ success: true, data: { content: [{ id: 1 }], last: false } });
    expect(catalog.products().length).toBe(1);
    expect(catalog.productsHasMore()).toBeTrue();
    http.expectNone((request) => request.url === `${base}/api/admin/products`);

    catalog.loadNextProductPage();
    http.expectOne((request) => request.url === `${base}/api/admin/products` && request.params.get('page') === '1').flush({}, { status: 500, statusText: 'Error' });
    expect(catalog.productsPageError()).toBeTrue();
    catalog.loadNextProductPage();
    http.expectOne((request) => request.url === `${base}/api/admin/products` && request.params.get('page') === '1').flush({ success: true, data: { content: [{ id: 2 }], last: true } });
    expect(catalog.products().length).toBe(2);
    expect(catalog.productsHasMore()).toBeFalse();
  });

  it('waits for a pending page before requesting the full catalogue', () => {
    catalog.loadNextProductPage();
    const first = http.expectOne((request) => request.url === `${base}/api/admin/products`);
    catalog.loadProducts();
    http.expectNone((request) => request.url === `${base}/api/admin/products`);
    first.flush({ success: true, data: { content: [{ id: 1 }], last: false } });
    expect(catalog.productsLoading()).toBeTrue();
    http.expectOne((request) => request.url === `${base}/api/admin/products`).flush({ success: true, data: { content: [{ id: 1 }, { id: 2 }], last: true } });
    expect(catalog.products().length).toBe(2);
    expect(catalog.productsHasMore()).toBeFalse();
  });

  it('loads customer pages on demand and retries the same page after an error', () => {
    catalog.loadNextCustomerPage();
    const first = http.expectOne((request) => request.url === `${base}/api/admin/customers` && request.params.get('page') === '0');
    expect(first.request.params.get('size')).toBe('20');
    first.flush({ success: true, data: { customers: { content: [{ id: 1 }], last: false } } });
    http.expectNone((request) => request.url === `${base}/api/admin/customers`);
    catalog.loadNextCustomerPage();
    http.expectOne((request) => request.url === `${base}/api/admin/customers` && request.params.get('page') === '1').flush({}, { status: 500, statusText: 'Error' });
    expect(catalog.customersPageError()).toBeTrue();
    catalog.loadNextCustomerPage();
    http.expectOne((request) => request.url === `${base}/api/admin/customers` && request.params.get('page') === '1').flush({ success: true, data: { customers: { content: [{ id: 2 }], last: true } } });
    expect(catalog.customers().length).toBe(2);
    expect(catalog.customersHasMore()).toBeFalse();
  });
});
