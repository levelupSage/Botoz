import { computed, inject, Injectable, signal, WritableSignal } from '@angular/core';
import { catchError, defer, finalize, forkJoin, Observable, of, shareReplay, switchMap, tap, timeout } from 'rxjs';
import { DataService } from '../data/data.service';
import { Customer, Product } from '../models';

/**
 * Reactive store for products and customers used throughout the workspace.
 * Loads once from the swappable {@link DataService} and exposes signals that
 * feature pages (Products, Orders, Basket) read from.
 */
@Injectable({ providedIn: 'root' })
export class CatalogService {
  private readonly data = inject(DataService);

  private readonly _products = signal<Product[]>([]);
  private readonly _customers = signal<Customer[]>([]);
  private readonly _loading = signal(false);
  private readonly _customersLoading = signal(false);
  private readonly _productsLoading = signal(false);
  private readonly _productsLoaded = signal(false);
  private readonly _customersLoaded = signal(false);
  private readonly _error = signal<string | null>(null);
  private readonly _customersError = signal<string | null>(null);
  private readonly _productsError = signal<string | null>(null);
  private productsRequest: Observable<Product[]> | null = null;
  private customersRequest: Observable<Customer[]> | null = null;
  private productPageRequest: Observable<void> | null = null;
  private readonly _productPage = signal(-1);
  private readonly _productsHasMore = signal(true);
  private readonly _productsLoadingMore = signal(false);
  private readonly _productsPageError = signal(false);
  private customerPageRequest: Observable<void> | null = null;
  private readonly _customerPage = signal(-1);
  private readonly _customersHasMore = signal(true);
  private readonly _customersLoadingMore = signal(false);
  private readonly _customersPageError = signal(false);

  readonly products = this._products.asReadonly();
  readonly customers = this._customers.asReadonly();
  readonly loading = this._loading.asReadonly();
  readonly customersLoading = this._customersLoading.asReadonly();
  readonly productsLoading = this._productsLoading.asReadonly();
  readonly error = this._error.asReadonly();
  readonly customersError = this._customersError.asReadonly();
  readonly productsError = this._productsError.asReadonly();
  readonly productsHasMore = this._productsHasMore.asReadonly();
  readonly productsLoadingMore = this._productsLoadingMore.asReadonly();
  readonly productsPageError = this._productsPageError.asReadonly();
  readonly customersHasMore = this._customersHasMore.asReadonly();
  readonly customersLoadingMore = this._customersLoadingMore.asReadonly();
  readonly customersPageError = this._customersPageError.asReadonly();
  readonly activeCustomers = computed(() => this._customers().filter((c) => c.active));

  /** Loads products and customers once; force=true refreshes both. */
  load(force = false): void {
    if (this._loading() || (!force && this._productsLoaded() && this._customersLoaded())) return;
    this._loading.set(true);
    this._error.set(null);
    forkJoin({
      products: this.productsLoad(force),
      customers: this.customersLoad(force),
    }).pipe(finalize(() => this._loading.set(false))).subscribe({
      error: () => this._error.set('Could not load catalog data. Check the API connection and try again.'),
    });
  }

  /** Load only customers for features that do not need the product catalogue. */
  loadCustomers(force = false): void {
    this.customersLoad(force).subscribe({ error: () => undefined });
  }

  loadNextCustomerPage(): void {
    if (this._customersLoaded() || this.customersRequest || this.customerPageRequest || !this._customersHasMore()) return;
    const page = this._customerPage() + 1;
    this._customersPageError.set(false);
    if (page === 0) { this._customersLoading.set(true); this._customersError.set(null); }
    else this._customersLoadingMore.set(true);
    this.customerPageRequest = this.data.getCustomerPage(page, 20).pipe(
      timeout({ first: 60_000 }),
      tap((result) => {
        this._customers.update((existing) => {
          const known = new Set(existing.map((customer) => customer.id));
          return [...existing, ...result.content.filter((customer) => !known.has(customer.id))];
        });
        this._customerPage.set(page);
        this._customersHasMore.set(!result.last);
        if (result.last) this._customersLoaded.set(true);
      }),
      switchMap(() => of(void 0)),
      finalize(() => { if (!this.customersRequest) this._customersLoading.set(false); this._customersLoadingMore.set(false); this.customerPageRequest = null; }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    this.customerPageRequest.subscribe({ error: () => {
      if (page === 0) this._customersError.set('Could not load customers. Check the API connection and try again.');
      else this._customersPageError.set(true);
    } });
  }

  ensureCustomersLoaded(): Observable<Customer[]> { return this.customersLoad(false); }

  /** Load products without coupling their request state to customer data. */
  loadProducts(force = false): void {
    this.productsLoad(force).subscribe({ error: () => undefined });
  }

  /** Load one catalogue page; other screens can still request the full catalogue. */
  loadNextProductPage(): void {
    if (this._productsLoaded() || this.productsRequest || this.productPageRequest || !this._productsHasMore()) return;
    const page = this._productPage() + 1;
    this._productsPageError.set(false);
    if (page === 0) { this._productsLoading.set(true); this._productsError.set(null); }
    else this._productsLoadingMore.set(true);
    this.productPageRequest = this.data.getProductPage(page, 20).pipe(
      timeout({ first: 60_000 }),
      tap((result) => {
        this._products.update((existing) => {
          const known = new Set(existing.map((product) => product.id));
          return [...existing, ...result.content.filter((product) => !known.has(product.id))];
        });
        this._productPage.set(page);
        this._productsHasMore.set(!result.last);
        if (result.last) this._productsLoaded.set(true);
      }),
      switchMap(() => of(void 0)),
      finalize(() => { if (!this.productsRequest) this._productsLoading.set(false); this._productsLoadingMore.set(false); this.productPageRequest = null; }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    this.productPageRequest.subscribe({ error: () => {
      if (page === 0) this._productsError.set('Could not load products. Check the API connection and try again.');
      else this._productsPageError.set(true);
    } });
  }

  ensureProductsLoaded(): Observable<Product[]> { return this.productsLoad(false); }

  private productsLoad(force: boolean): Observable<Product[]> {
    if (this.productsRequest) return this.productsRequest;
    if (this._productsLoaded() && !force) return of(this._products());
    this.productsRequest = defer(() => {
      this._productsLoading.set(true);
      this._productsError.set(null);
      const pendingPage = this.productPageRequest;
      return pendingPage ? pendingPage.pipe(catchError(() => of(undefined)), switchMap(() => this.data.getProducts())) : this.data.getProducts();
    }).pipe(
      timeout({ first: 60_000 }),
      tap({
        next: (products) => { this._products.set(products); this._productsLoaded.set(true); this._productsHasMore.set(false); this._productsPageError.set(false); },
        error: () => this._productsError.set('Could not load products. Check the API connection and try again.'),
      }),
      finalize(() => {
        this._productsLoading.set(false);
        this.productsRequest = null;
      }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    return this.productsRequest;
  }

  private customersLoad(force: boolean): Observable<Customer[]> {
    if (this.customersRequest) return this.customersRequest;
    if (this._customersLoaded() && !force) return of(this._customers());
    this.customersRequest = defer(() => {
      this._customersLoading.set(true);
      this._customersError.set(null);
      const pendingPage = this.customerPageRequest;
      return pendingPage ? pendingPage.pipe(catchError(() => of(undefined)), switchMap(() => this.data.getCustomers())) : this.data.getCustomers();
    }).pipe(
      timeout({ first: 60_000 }),
      tap({
        next: (customers) => { this._customers.set(customers); this._customersLoaded.set(true); this._customersHasMore.set(false); this._customersPageError.set(false); },
        error: () => this._customersError.set('Could not load customers. Check the API connection and try again.'),
      }),
      finalize(() => {
        this._customersLoading.set(false);
        this.customersRequest = null;
      }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    return this.customersRequest;
  }

  productById(id: number): Product | undefined {
    return this._products().find((p) => p.id === id);
  }

  customerById(id: number): Customer | undefined {
    return this._customers().find((c) => c.id === id);
  }

  // ---- Writes (persist via DataService, then update local signals) -----
  saveProduct(product: Product): Observable<Product> {
    return this.data
      .saveProduct(product)
      .pipe(tap((saved) => this.mergeInto(this._products, saved)));
  }

  setProductArchived(id: number, archived: boolean): Observable<Product> {
    return this.data.setProductArchived(id, archived).pipe(
      tap((saved) => this.mergeInto(this._products, saved)),
    );
  }

  setProductActive(id: number, active: boolean): Observable<Product> {
    return this.data.setProductActive(id, active).pipe(
      tap((saved) => this.mergeInto(this._products, saved)),
    );
  }

  getProduct(id: number): Observable<Product> {
    return this.data.getProduct(id).pipe(tap((product) => this.mergeInto(this._products, product)));
  }

  deleteProductPhoto(productId: number, photoId: number): Observable<void> {
    return this.data.deleteProductPhoto(productId, photoId).pipe(
      tap(() => this._products.update((products) => products.map((product) => product.id === productId
        ? { ...product, images: product.images.filter((image) => image.id !== photoId) }
        : product))),
    );
  }

  saveCustomer(customer: Customer): Observable<Customer> {
    return this.data
      .saveCustomer(customer)
      .pipe(tap((saved) => this.mergeInto(this._customers, saved)));
  }

  setCustomerActive(customer: Customer, active: boolean): Observable<Customer> {
    return this.data.setCustomerActive(customer, active).pipe(
      tap((saved) => this.mergeInto(this._customers, saved)),
    );
  }

  setCustomerOrderRight(id: number, orderRight: boolean): Observable<void> {
    return this.data.setCustomerOrderRight(id, orderRight).pipe(
      tap(() => this._customers.update((customers) => customers.map((customer) =>
        customer.id === id ? { ...customer, orderRight } : customer,
      ))),
    );
  }

  deleteCustomer(id: number): Observable<void> {
    return this.data.deleteCustomer(id).pipe(
      tap(() => this._customers.update((customers) => customers.filter((customer) => customer.id !== id))),
    );
  }

  /** Replace-or-append the saved entity into a signal-backed list by id. */
  private mergeInto<T extends { id: number }>(list: WritableSignal<T[]>, saved: T): void {
    list.update((items) => {
      const index = items.findIndex((i) => i.id === saved.id);
      if (index >= 0) {
        const copy = [...items];
        copy[index] = saved;
        return copy;
      }
      return [...items, saved];
    });
  }
}
