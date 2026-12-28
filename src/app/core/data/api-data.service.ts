import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  EMPTY,
  Observable,
  catchError,
  concatMap,
  defer,
  expand,
  forkJoin,
  from,
  map,
  of,
  switchMap,
  tap,
  throwError,
  toArray,
} from 'rxjs';
import {
  AuthUser,
  Brand,
  Customer,
  LoginCredentials,
  LoginResult,
  RegisterAccountRequest,
  RegisterableAccountRole,
  RegistrationMenuOption,
  Order,
  OrderItem,
  OrderPackingResult,
  OrderStatus,
  Packing,
  Product,
  ProductImage,
  ProductSizeGroup,
  Staff,
  Station,
  PictureOrderRequest,
  PictureOrderCounts,
  PictureOrderDecision,
  BackendUserOption,
  UserRole,
} from '../models';
import { CustomerBasketPage, DailyOrderCounts, DataPage, DataService, FeaturedContent, OrderPage, OrderPageRequest, OrderTabCounts, ProductPage, RequestOptions } from './data.service';
import { requestContext } from '../interceptors/loading-context';
import { environment } from '../../../environments/environment';

type Json = Record<string, unknown>;
const WEEKDAY_BY_API_VALUE: Readonly<Record<string, string>> = {
  monday: 'Monday',
  tuesday: 'Tuesday',
  wednesday: 'Wednesday',
  thursday: 'Thursday',
  friday: 'Friday',
  saturday: 'Saturday',
  sunday: 'Sunday',
};

interface ApiPage<T> {
  items: T[];
  page: number;
  last: boolean;
}

interface ApiEnvelope<T> {
  success?: boolean;
  message?: string;
  data?: T;
}

@Injectable()
export class ApiDataService extends DataService {
  readonly supportsOrderStatusUpdate = false;
  readonly supportsExistingOrderAssignment = true;
  readonly supportsProductPriceOverrides = false;
  readonly supportsPhotoArchive = false;

  private readonly http = inject(HttpClient);
  private readonly baseUrl = environment.apiBaseUrl.replace(/\/$/, '');
  private readonly brandByName = new Map<string, number>();
  private readonly brandById = new Map<number, string>();
  private readonly stationByName = new Map<string, number>();
  private readonly productPackingIds = new Map<number, Set<number>>();
  private readonly productSizes = new Map<number, Set<number>>();
  private readonly productGroupSizes = new Map<number, Map<number, Set<number>>>();
  private readonly productGroupNames = new Map<number, Map<number, string>>();

  // ---- Authentication ------------------------------------------------
  login(credentials: LoginCredentials): Observable<LoginResult> {
    return this.request<Json>(this.http
      .post<ApiEnvelope<Json>>(`${this.baseUrl}/api/auth/login`, {
        usernameOrEmail: credentials.email.trim(),
        password: credentials.password,
      }))
      .pipe(
        map((result) => {
          const rawUser = this.asJson(result['user'] ?? result['userDetails'] ?? result);
          const rawMenus = rawUser['menus'] ?? rawUser['allowedMenus'] ?? rawUser['allowedFeatures'];
          const menuNames = this.menuNames(rawMenus);
          // The API returns an empty list for accounts using role defaults.
          const menus = menuNames?.length ? menuNames : undefined;
          const role = this.mapRole(this.text(rawUser['role']) || this.text(rawUser['roleName']), menus ?? []);
          const user: AuthUser = {
            id: this.number(rawUser['id'] ?? rawUser['userId']),
            name: this.text(rawUser['fullName']) || this.text(rawUser['loginId']),
            email: this.text(rawUser['email']) || this.text(rawUser['loginId']),
            loginId: this.text(rawUser['loginId']) || undefined,
            role,
            ...(menus !== undefined ? { menus } : {}),
            orderTabs: this.stringArray(rawUser['orderTabs'] ?? rawUser['allowedOrderTabs']),
            // The published UserDTO has no customerId; it currently assumes the ids align.
            ...(role === 'Customer'
              ? { customerId: this.number(rawUser['customerId']) || this.number(rawUser['id']) }
              : {}),
          };
          const token = this.text(result['accessToken']) || this.text(result['token']);
          if (!token) throw new Error('The API login response did not include an access token.');
          return {
            user,
            token,
            refreshToken: this.text(result['refreshToken']),
          };
        }),
      );
  }

  getRegistrationMenuOptions(role: RegisterableAccountRole): Observable<RegistrationMenuOption[]> {
    return this.request<unknown>(this.http.get(`${this.baseUrl}/api/admin/staff/role-options`)).pipe(
      switchMap((value) => {
        const key = (name: string) => name.toUpperCase().replace(/[^A-Z0-9]/g, '');
        const roles = Array.isArray(value) ? value.map((item) => this.asJson(item)) : [];
        const match = roles.find((item) => key(this.text(item['name'])) === key(role));
        const roleId = this.number(match?.['id']);
        if (!Number.isInteger(roleId) || roleId <= 0) return throwError(() => new Error(`Role options do not include ${role}.`));
        return this.request<unknown>(this.http.get(`${this.baseUrl}/api/auth/menu-options`, { params: new HttpParams().set('roleId', roleId) }));
      }),
      map((value) => Array.isArray(value) ? value.map((item) => {
        const row = this.asJson(item);
        const tabs = Array.isArray(row['tabs']) ? row['tabs'] : [];
        return {
          id: this.number(row['id']),
          title: this.text(row['title']),
          routePath: this.text(row['routePath']),
          icon: this.text(row['icon']),
          displayOrder: this.number(row['displayOrder']),
          hasTab: row['hasTab'] === true,
          tabs: tabs.map((tab) => {
            const tabRow = this.asJson(tab);
            return {
              id: this.number(tabRow['id']),
              title: this.text(tabRow['title']),
              routePath: this.text(tabRow['routePath']),
              displayOrder: this.number(tabRow['displayOrder']),
            };
          }),
        };
      }).sort((a, b) => a.displayOrder - b.displayOrder) : []),
    );
  }

  registerAccount(request: RegisterAccountRequest): Observable<void> {
    return this.request<unknown>(this.http.post(`${this.baseUrl}/api/auth/register`, request)).pipe(
      map(() => undefined),
    );
  }

  // ---- Brands ---------------------------------------------------------
  getBrands(): Observable<Brand[]> {
    return this.paged<Json>('/api/admin/brands', {}, ['brands']).pipe(
      map((rows) => rows.map((row) => this.toBrand(row))),
      tap((brands) => this.rememberBrands(brands)),
    );
  }

  saveBrand(brand: Brand): Observable<Brand> {
    if (!brand.id) {
      return this.request<Json>(this.http.post(`${this.baseUrl}/api/admin/brands`, { name: brand.name })).pipe(
        map((body) => {
          const saved = this.toBrand(body, brand);
          if (!saved.id) throw new Error('The API brand response did not include its ID.');
          return saved;
        }),
        tap((saved) => this.rememberBrands([saved])),
      );
    }

    const oldName = this.brandById.get(brand.id);
    const rename$: Observable<unknown> = oldName && oldName !== brand.name
      ? this.request<Json>(this.http.patch(`${this.baseUrl}/api/admin/brands/${brand.id}/name`, { name: brand.name }))
      : of(null);

    return rename$.pipe(
      switchMap(() =>
        this.request<Json>(
          this.http.patch(`${this.baseUrl}/api/admin/brands/${brand.id}/status`, { active: brand.active }),
        ).pipe(map((body) => this.toBrand(body, brand))),
      ),
      tap((saved) => this.rememberBrands([saved])),
    );
  }

  deleteBrand(id: number): Observable<void> {
    return this.request<unknown>(this.http.delete(`${this.baseUrl}/api/admin/brands/${id}`)).pipe(
      map(() => {
        const oldName = this.brandById.get(id);
        this.brandById.delete(id);
        if (oldName) this.brandByName.delete(oldName.toLowerCase());
        return undefined;
      }),
    );
  }

  setBrandSizeLock(brand: Brand, locked: boolean): Observable<Brand> {
    return this.request<Json>(this.http.patch(
      `${this.baseUrl}/api/admin/brands/${brand.id}/size-lock`,
      { locked },
    )).pipe(map((body) => this.toBrand(body, { ...brand, sizeLocked: locked })));
  }

  uploadBrandLogo(brand: Brand, file: File): Observable<Brand> {
    const form = new FormData();
    form.append('file', file);
    return this.request<Json>(this.http.post(
      `${this.baseUrl}/api/admin/brands/${brand.id}/logo`,
      form,
    )).pipe(map((body) => this.toBrand(body, brand)));
  }

  deleteBrandLogo(brand: Brand): Observable<Brand> {
    return this.request<Json>(this.http.delete(
      `${this.baseUrl}/api/admin/brands/${brand.id}/logo`,
    )).pipe(map((body) => this.toBrand(body, { ...brand, logoUrl: '' })));
  }

  // ---- Products -------------------------------------------------------
  getProductCategories(): Observable<string[]> {
    return this.request<string[]>(this.http.get(`${this.baseUrl}/api/admin/products/categories`));
  }

  getProducts(): Observable<Product[]> {
    return this.paged<Json>('/api/admin/products', { status: 'ALL' }, [], undefined, false, 20).pipe(
      map((rows) => rows.map((row) => this.toProduct(row))),
    );
  }

  getProductPage(page: number, size: number): Observable<ProductPage> {
    return this.singlePage('/api/admin/products', page, size, { status: 'ALL' }).pipe(map((result) => ({ ...result, content: result.content.map((row) => this.toProduct(row)) })));
  }

  getProduct(id: number): Observable<Product> {
    return this.request<Json>(this.http.get(`${this.baseUrl}/api/admin/products/${id}`)).pipe(
      map((body) => this.toProduct(body)),
    );
  }

  getPackingGroups(): Observable<ProductSizeGroup[]> {
    return this.request<unknown>(this.http.get(`${this.baseUrl}/api/admin/packing-groups`)).pipe(
      map((value) => {
        const rows = Array.isArray(value) ? value :
          Array.isArray(this.asJson(value)['content']) ? this.asJson(value)['content'] as unknown[] : [];
        return rows.map((item) => {
          const row = this.asJson(item);
          const sizes = Array.isArray(row['sizes']) ? row['sizes'] : [];
          return {
            id: this.number(row['id']),
            name: this.text(row['name']),
            active: true,
            sizes: sizes.map((size) => this.number(size)).filter((size) => size > 0),
          };
        }).filter((group) => group.id > 0 && group.name.length > 0);
      }),
    );
  }

  createPackingGroup(name: string, sizes: number[]): Observable<ProductSizeGroup> {
    return this.request<Json>(this.http.post(`${this.baseUrl}/api/admin/packing-groups`, {
      name,
      sizes: sizes.map(String),
    })).pipe(map((row) => {
      const id = this.number(row['id']);
      if (!id) throw new Error('The API did not return the created packing group ID.');
      return {
        id,
        name: this.text(row['name']) || name,
        active: true,
        sizes: Array.isArray(row['sizes'])
          ? (row['sizes'] as unknown[]).map((size) => this.number(size)).filter((size) => size > 0)
          : sizes,
      };
    }));
  }

  updatePackingGroup(id: number, name: string, sizes: number[]): Observable<ProductSizeGroup> {
    return this.request<Json>(this.http.put(`${this.baseUrl}/api/admin/packing-groups/${id}`, {
      name,
      sizes: sizes.map(String),
    })).pipe(map((row) => ({
      id,
      name: this.text(row['name']) || name,
      active: true,
      sizes: Array.isArray(row['sizes'])
        ? (row['sizes'] as unknown[]).map((size) => this.number(size)).filter((size) => size > 0)
        : sizes,
    })));
  }

  deletePackingGroup(id: number): Observable<void> {
    return this.request<unknown>(this.http.delete(`${this.baseUrl}/api/admin/packing-groups/${id}`))
      .pipe(map(() => undefined));
  }

  saveProduct(product: Product): Observable<Product> {
    return this.ensurePackingGroups(product).pipe(
      switchMap((packings) => {
        const body = this.productRequest(product, packings);
        const request = product.id
          ? this.http.put<ApiEnvelope<Json>>(`${this.baseUrl}/api/admin/products/${product.id}`, body)
          : this.http.post<ApiEnvelope<Json>>(`${this.baseUrl}/api/admin/products`, body);

        return this.request<Json>(request).pipe(
          map((saved) => this.toProduct(saved, product)),
          switchMap((saved) => {
            const cartonSaves = packings
              .filter((packing) => packing.rows.length > 0 && packing.rows.some((row) => row.pairs > 0))
              .map((packing) =>
                this.request<Json>(
                  this.http.put(
                    `${this.baseUrl}/api/admin/products/${saved.id}/packing-groups/${packing.id}/carton-packing`,
                    { pairsPerCarton: Object.fromEntries(packing.rows.map((row) => [String(row.size), row.pairs])) },
                  ),
                ));
            return (cartonSaves.length ? forkJoin(cartonSaves) : of([])).pipe(
              switchMap(() => this.uploadNewPhotos(saved.id, product.images)),
              map((updated) => updated ? this.toProduct(updated, saved) : saved),
            );
          }),
        );
      }),
    );
  }

  setProductArchived(id: number, archived: boolean): Observable<Product> {
    return this.request<Json>(
      this.http.patch(`${this.baseUrl}/api/admin/products/${id}/archive`, { archived }),
    ).pipe(map((body) => this.toProduct(body)));
  }

  setProductActive(id: number, active: boolean): Observable<Product> {
    return this.request<Json>(
      this.http.patch(`${this.baseUrl}/api/admin/products/${id}/status`, { active }),
    ).pipe(map((body) => this.toProduct(body)));
  }

  deleteProductPhoto(productId: number, photoId: number): Observable<void> {
    return this.request<unknown>(
      this.http.delete(`${this.baseUrl}/api/admin/products/${productId}/photos/${photoId}`),
    ).pipe(map(() => undefined));
  }

  getFeaturedContent(): Observable<FeaturedContent> {
    return this.request<Json>(this.http.get(`${this.baseUrl}/api/customer/featured-content`)).pipe(
      map((body) => this.toFeaturedContent(body)),
    );
  }

  saveFeaturedContent(productIds: number[], bannerDetails: string, banners: File[]): Observable<FeaturedContent> {
    const form = new FormData();
    form.append('request', new Blob([JSON.stringify({ productIds, bannerDetails: bannerDetails.trim() })], { type: 'application/json' }));
    for (const banner of banners.slice(0, 8)) form.append('banners', banner, banner.name);
    return this.request<Json>(this.http.put(`${this.baseUrl}/api/admin/featured-content`, form)).pipe(
      map((body) => this.toFeaturedContent(body)),
    );
  }

  // ---- Customers ------------------------------------------------------
  getCustomers(): Observable<Customer[]> {
    // Customer rows already contain stationName/stationId. Keep the list usable
    // even if the separate station-options endpoint is unavailable.
    return this.paged<Json>('/api/admin/customers', { status: 'ALL' }, ['customers'], undefined, false, 20)
      .pipe(map((rows) => rows.map((row) => this.toCustomer(row))));
  }

  getCustomerPage(page: number, size: number): Observable<DataPage<Customer>> {
    return this.singlePage('/api/admin/customers', page, size, { status: 'ALL' }, 'customers').pipe(map((result) => ({ ...result, content: result.content.map((row) => this.toCustomer(row)) })));
  }

  getCustomerProfileCandidates(): Observable<Customer[]> {
    return this.paged<Json>('/api/admin/customers', { status: 'ALL' }, ['customers']).pipe(map((rows) => rows.map((row) => ({ ...this.toCustomer(row), profileAddressKnown: Object.prototype.hasOwnProperty.call(row, 'shippingAddress') }))));
  }

  getCustomerStations(): Observable<Station[]> {
    const toStations = (rows: unknown[]) => rows.map((value) => {
      const row = this.asJson(value);
      return { id: this.number(row['id']), name: this.text(row['name']) };
    }).filter((station) => station.id > 0 && !!station.name);
    return this.paged<Json>('/api/admin/stations', { status: 'ACTIVE' }).pipe(map(toStations));
  }

  updateCustomerProfile(customer: Customer, contact: { phone: string; whatsapp: string; email: string; address: string }): Observable<Customer> {
    if (!customer.name.trim() || !customer.loginId?.trim() || !customer.stationId || customer.stationId <= 0) {
      return throwError(() => new Error('Your profile is missing required account details. Please contact your account manager.'));
    }
    const body = { businessName: customer.name, loginId: customer.loginId, stationId: customer.stationId, whatsappNumber: contact.whatsapp.trim(), phoneNumber: contact.phone.trim(), email: contact.email.trim(), shippingAddress: contact.address.trim() };
    return this.request<Json>(this.http.put(`${this.baseUrl}/api/customer/profile`, body)).pipe(map((value) => {
      const saved = this.asJson(value);
      if (saved['id'] != null && this.number(saved['id']) !== customer.id) throw new Error('The updated profile did not match your account.');
      const field = (name: string, fallback: string) => typeof saved[name] === 'string' ? this.text(saved[name]) : fallback;
      return { ...customer, name: field('businessName', customer.name), code: field('customerCode', customer.code), loginId: field('loginId', customer.loginId!), station: field('stationName', customer.station ?? ''), stationId: this.number(saved['stationId']) || customer.stationId, whatsapp: field('whatsappNumber', body.whatsappNumber), phone: field('phoneNumber', body.phoneNumber), email: field('email', body.email), address: field('shippingAddress', body.shippingAddress), profileAddressKnown: true };
    }));
  }

  getCustomer(id: number): Observable<Customer> {
    return this.request<Json>(this.http.get(`${this.baseUrl}/api/admin/customers/${id}`)).pipe(
      map((body) => this.toCustomer(body)),
    );
  }

  setCustomerOrderRight(id: number, orderRight: boolean): Observable<void> {
    return this.request<unknown>(this.http.patch(`${this.baseUrl}/api/admin/customers/${id}/order-right`, { orderRight }))
      .pipe(map(() => undefined));
  }

  createStation(name: string): Observable<Station> {
    const normalizedName = name.trim();
    if (!normalizedName) return throwError(() => new Error('Station name is required.'));
    if (normalizedName.length > 100) return throwError(() => new Error('Station name must be 100 characters or fewer.'));
    if (/[\u0000-\u001f\u007f]/.test(normalizedName)) {
      return throwError(() => new Error('Station name contains invalid characters.'));
    }
    const knownId = this.stationByName.get(normalizedName.toLowerCase());
    if (knownId) return of({ id: knownId, name: normalizedName });
    return this.request<Json>(
      this.http.post(`${this.baseUrl}/api/admin/stations`, { name: normalizedName }),
    ).pipe(map((row) => {
      const station = { id: this.number(row['id']), name: this.text(row['name']) || normalizedName };
      if (!station.id) throw new Error('The API did not return the created station ID.');
      this.stationByName.set(station.name.toLowerCase(), station.id);
      return station;
    }));
  }

  saveCustomer(customer: Customer): Observable<Customer> {
    if (Object.keys(customer.overrides ?? {}).length) {
      return throwError(() => new Error('The API does not support per-product customer price overrides yet.'));
    }
    return this.resolveStationId(customer).pipe(
      switchMap((stationId) => {
        const body = this.customerRequest(customer, stationId);
        const url = customer.id
          ? `${this.baseUrl}/api/admin/customers/${customer.id}`
          : `${this.baseUrl}/api/admin/customers`;
        const request = customer.id ? this.http.put<ApiEnvelope<Json>>(url, body) : this.http.post<ApiEnvelope<Json>>(url, body);
        return this.request<Json>(request).pipe(
          map((result) => {
            const saved = this.toCustomer(result);
            return { ...saved, orderRight: saved.orderRight ?? customer.orderRight };
          }),
          switchMap((saved) => {
            if (saved.active === customer.active) return of(saved);
            return this.request<Json>(
              this.http.patch(`${this.baseUrl}/api/admin/customers/${saved.id}/status`, { active: customer.active }),
            ).pipe(map((result) => this.toCustomer(result, saved)));
          }),
        );
      }),
    );
  }

  setCustomerActive(customer: Customer, active: boolean): Observable<Customer> {
    return this.request<Json>(
      this.http.patch(`${this.baseUrl}/api/admin/customers/${customer.id}/status`, { active }),
    ).pipe(map((body) => this.toCustomer(body, { ...customer, active })));
  }

  deleteCustomer(id: number): Observable<void> {
    return this.request<unknown>(this.http.delete(`${this.baseUrl}/api/admin/customers/${id}`)).pipe(
      map(() => undefined),
    );
  }

  // ---- Staff ----------------------------------------------------------
  getStaff(): Observable<Staff[]> {
    return this.paged<Json>('/api/admin/staff', {}, ['accounts']).pipe(
      map((rows) => rows.map((row) => this.toStaff(row))),
    );
  }

  getStaffPage(page: number, size: number): Observable<DataPage<Staff>> {
    return this.singlePage('/api/admin/staff', page, size, {}, 'accounts').pipe(map((result) => ({ ...result, content: result.content.map((row) => this.toStaff(row)) })));
  }

  private toStaff(row: Json): Staff {
    return {
        id: this.number(row['id']),
        name: this.text(row['fullName']),
        loginId: this.text(row['loginId']),
        email: this.text(row['email']),
        role: this.mapRole(this.text(row['role'])),
        permissions: this.stringArray(row['allowedFeatures']),
        permissionNamesKnown: Array.isArray(row['allowedFeatures']),
        ...(Array.isArray(row['orderTabs']) ? { orderTabNames: this.stringArray(row['orderTabs']) } : {}),
        ...(Array.isArray(row['menuIds']) ? { menuIds: row['menuIds'].map((id: unknown) => this.number(id)).filter((id: number) => id > 0) } : {}),
        ...(Array.isArray(row['orderTabIds']) ? { orderTabIds: row['orderTabIds'].map((id: unknown) => this.number(id)).filter((id: number) => id > 0) } : {}),
        active: this.text(row['status']).toUpperCase() === 'ACTIVE',
        isPresent: typeof row['isPresent'] === 'boolean' ? row['isPresent'] : null,
      };
  }

  setStaffActive(id: number, active: boolean): Observable<void> {
    return this.request<unknown>(this.http.patch(`${this.baseUrl}/api/admin/staff/${id}/status`, { active })).pipe(map(() => undefined));
  }

  setStaffAttendance(id: number, isPresent: boolean): Observable<void> {
    return this.request<unknown>(this.http.patch(`${this.baseUrl}/api/admin/staff/${id}/attendance`, { isPresent })).pipe(map(() => undefined));
  }

  deleteStaff(id: number): Observable<void> {
    return this.request<unknown>(this.http.delete(`${this.baseUrl}/api/admin/staff/${id}`)).pipe(map(() => undefined));
  }

  updateStaffAccount(staff: Staff, password: string): Observable<Staff> {
    return this.request<Json>(this.http.put(
      `${this.baseUrl}/api/admin/staff/${staff.id}`,
      {
        fullName: staff.name,
        email: staff.email,
        loginId: staff.loginId,
        password,
        status: staff.active ? 'ACTIVE' : 'INACTIVE',
        role: staff.role === 'Super Admin' ? 'SUPER_ADMIN' : staff.role === 'Admin' ? 'ADMIN' : 'BACKEND_USER',
        menus: staff.menuIds,
        orderTabs: staff.orderTabIds,
      },
    )).pipe(map((row) => {
      const result = this.asJson(row);
      return {
        id: this.number(result['id']) || staff.id,
        name: this.text(result['fullName']) || staff.name,
        loginId: this.text(result['loginId']) || staff.loginId,
        email: this.text(result['email']) || staff.email,
        role: this.mapRole(this.text(result['role']) || staff.role),
        permissions: Array.isArray(result['allowedFeatures']) ? this.stringArray(result['allowedFeatures']) : staff.permissions,
        permissionNamesKnown: Array.isArray(result['allowedFeatures']) || staff.permissionNamesKnown,
        orderTabNames: Array.isArray(result['orderTabs']) ? this.stringArray(result['orderTabs']) : staff.orderTabNames,
        menuIds: Array.isArray(result['menuIds']) ? result['menuIds'].map((id: unknown) => this.number(id)).filter((id: number) => id > 0) : staff.menuIds,
        orderTabIds: Array.isArray(result['orderTabIds']) ? result['orderTabIds'].map((id: unknown) => this.number(id)).filter((id: number) => id > 0) : staff.orderTabIds,
        active: this.text(result['status'])
          ? this.text(result['status']).toUpperCase() === 'ACTIVE' : staff.active,
        isPresent: typeof result['isPresent'] === 'boolean' ? result['isPresent'] : staff.isPresent,
      };
    }));
  }

  // ---- Orders ---------------------------------------------------------
  getDailyOrderCounts(options?: RequestOptions): Observable<DailyOrderCounts> {
    return this.request<DailyOrderCounts>(this.http.get(`${this.baseUrl}/api/admin/orders/daily-counts`, { context: requestContext(options?.silent) }));
  }

  getOrders(options?: RequestOptions): Observable<Order[]> {
    return this.paged<Json>('/api/admin/orders', {}, [], options, true).pipe(map((rows) => rows.map((row) => this.toOrder(row))));
  }

  getOrderPage(request: OrderPageRequest, options?: RequestOptions): Observable<OrderPage> {
    let params = new HttpParams().set('page', request.page).set('size', request.size);
    if (request.search?.trim()) params = params.set('search', request.search.trim());
    if (request.status) params = params.set('status', request.status);
    if (request.workStatus) params = params.set('workStatus', request.workStatus);
    return this.request<Json>(this.http.get(`${this.baseUrl}/api/admin/orders`, { params, context: requestContext(options?.silent) })).pipe(map((body) => {
      if (!Array.isArray(body['content']) || typeof body['last'] !== 'boolean' || typeof body['totalElements'] !== 'number') {
        throw new Error('Order page data was not returned. Please try again.');
      }
      return { content: body['content'].map((row) => this.toOrder(row)), page: request.page, totalElements: body['totalElements'], last: body['last'] };
    }));
  }

  getOrderTabCounts(options?: RequestOptions): Observable<OrderTabCounts> {
    return this.request<OrderTabCounts>(this.http.get(`${this.baseUrl}/api/admin/orders/tab-counts`, { context: requestContext(options?.silent) }));
  }

  getOrderHistory(year: number, month: number): Observable<Order[]> {
    return this.paged<Json>('/api/admin/orders/history', { year: String(year), month: String(month) }, [], undefined, false, 20)
      .pipe(map((rows) => rows.map((row) => this.toOrder(row))));
  }

  getOrderHistoryPage(year: number, month: number, page: number, size: number): Observable<DataPage<Order>> {
    return this.singlePage('/api/admin/orders/history', page, size, { year: String(year), month: String(month) }).pipe(map((result) => ({ ...result, content: result.content.map((row) => this.toOrder(row)) })));
  }

  getAssignedOrders(options?: RequestOptions): Observable<Order[]> {
    return this.paged<Json>('/api/backend/orders', {}, [], options, true).pipe(map((rows) => rows.map((row) => this.toOrder(row))));
  }

  updateOrderWorkStatus(id: number, status: 'NOT_BILLED' | 'BILLED' | 'DISPATCHED' | 'CONFIRM' | 'DONE'): Observable<Order> {
    return this.request<Json>(this.http.patch(`${this.baseUrl}/api/admin/orders/${id}/work-status`, { workStatus: status })).pipe(map((body) => this.toOrder(body)));
  }

  getOrder(id: number): Observable<Order> {
    return this.request<Json>(this.http.get(`${this.baseUrl}/api/admin/orders/${id}`)).pipe(map((row) => this.toOrder(row)));
  }

  assignExistingOrder(id: number, backendUserId: number): Observable<void> {
    if (!this.supportsExistingOrderAssignment) return throwError(() => new Error('Existing order assignment is not enabled on the backend.'));
    return this.request<unknown>(this.http.patch(`${this.baseUrl}/api/admin/orders/${id}/assignment`, backendUserId ? { backendUserId } : {})).pipe(map(() => undefined));
  }

  updateOrderPacking(orderId: number, lineId: number, sizes: { size: string; ready: boolean; packedQuantityPairs: number }[], done: boolean): Observable<OrderPackingResult> {
    return this.request<OrderPackingResult>(this.http.patch(`${this.baseUrl}/api/backend/orders/${orderId}/lines/${lineId}/packing`, { sizes, done }));
  }

  deleteOrder(id: number): Observable<void> {
    return this.request<unknown>(this.http.delete(`${this.baseUrl}/api/admin/orders/${id}`)).pipe(map(() => undefined));
  }

  createOrder(order: Order): Observable<Order> {
    if (order.items.some((item) => item.mode === 'carton' && !item.packingGroupId)) {
      return throwError(() => new Error('Carton order is missing the API packing-group ID. Please reopen the product and add it again.'));
    }
    const request = {
      customerId: order.customerId,
      lines: order.items.map((item) => this.orderLineRequest(item)),
    };
    return this.request<Json>(this.http.post(`${this.baseUrl}/api/admin/orders`, request)).pipe(
      map((body) => this.toOrder(body, order)),
    );
  }

  updateOrderStatus(_orderId: string, _status: OrderStatus): Observable<Order> {
    return throwError(() => new Error('The API spec does not provide an order status update endpoint.'));
  }

  // ---- Persisted baskets ---------------------------------------------
  getCustomerBaskets(page: number, size: number, search = ''): Observable<CustomerBasketPage> {
    let params = new HttpParams().set('page', page).set('size', size);
    if (search.trim()) params = params.set('search', search.trim());
    return this.request<Json>(this.http.get(`${this.baseUrl}/api/admin/customer-baskets`, { params, context: requestContext(true) })).pipe(map((body) => {
      if (!Array.isArray(body['content']) || typeof body['last'] !== 'boolean' || typeof body['totalElements'] !== 'number') throw new Error('Customer baskets were not returned.');
      return { content: body['content'].map((value) => { const row = this.asJson(value); return { customerId: this.number(row['customerId']), customerName: this.text(row['customerName']), customerCode: this.text(row['customerCode']), items: this.toBasketLines(row), totalPairs: this.number(row['totalPairs']) }; }), last: body['last'], totalElements: body['totalElements'] };
    }));
  }

  getBasket(customerId?: number): Observable<OrderItem[]> {
    const path = customerId ? `/api/admin/customer-baskets/${customerId}` : '/api/customer/basket';
    return this.request<Json>(this.http.get(`${this.baseUrl}${path}`)).pipe(
      map((body) => this.toBasketLines(body)),
    );
  }

  saveBasket(lines: OrderItem[], customerId?: number): Observable<OrderItem[]> {
    const path = customerId ? `/api/admin/customer-baskets/${customerId}` : '/api/customer/basket';
    return this.request<Json>(this.http.put(`${this.baseUrl}${path}`, {
      lines: lines.map((item) => this.basketLineRequest(item)),
    })).pipe(map((body) => this.toBasketLines(body, lines)));
  }

  // ---- Picture orders -------------------------------------------------
  createPictureOrder(customerId: number, files: File[], captions: string[]): Observable<PictureOrderRequest> {
    const form = new FormData();
    for (const file of files) form.append('files', file, file.name);
    let params = new HttpParams().set('customerId', customerId);
    for (const caption of captions) params = params.append('captions', caption);
    return this.request<Json>(this.http.post(`${this.baseUrl}/api/admin/picture-orders/requests`, form, { params }))
      .pipe(map((body) => this.toPictureOrder(body)));
  }

  getPictureOrders(status: 'INCOMING' | 'PENDING' | 'PROCESSED', search = '', options?: RequestOptions): Observable<PictureOrderRequest[]> {
    return this.paged<Json>('/api/admin/picture-orders/requests', { status, ...(search.trim() ? { search: search.trim() } : {}) }, [], options)
      .pipe(map((rows) => rows.map((row) => this.toPictureOrder(row))));
  }

  getPictureOrderCounts(options?: RequestOptions): Observable<PictureOrderCounts> {
    return this.request<Json>(this.http.get(`${this.baseUrl}/api/admin/picture-orders/counts`, { context: requestContext(options?.silent) })).pipe(map((body) => ({
      incoming: this.number(body['incoming']), pending: this.number(body['pending']), processed: this.number(body['processed']),
    })));
  }

  reviewPictureOrder(id: number, decisions: PictureOrderDecision[]): Observable<PictureOrderRequest> {
    return this.request<Json>(this.http.post(`${this.baseUrl}/api/admin/picture-orders/requests/${id}/review`, {
      decisions: decisions.map((decision) => ({
        photoId: decision.photoId,
        action: decision.action,
        ...(decision.line ? { line: this.orderLineRequest(decision.line) } : {}),
      })),
    })).pipe(map((body) => this.toPictureOrder(body)));
  }

  getPictureOrderBackendUsers(options?: RequestOptions): Observable<BackendUserOption[]> {
    return this.request<unknown>(this.http.get(`${this.baseUrl}/api/admin/picture-orders/backend-users`, { context: requestContext(options?.silent) })).pipe(
      map((body) => (Array.isArray(body) ? body : []).map((value) => {
        const row = this.asJson(value);
        return { id: this.number(row['id']), fullName: this.text(row['fullName']), loginId: this.text(row['loginId']) };
      }).filter((user) => user.id > 0)),
    );
  }

  assignPictureOrder(id: number, backendUserId: number, lines: OrderItem[]): Observable<PictureOrderRequest> {
    return this.request<Json>(this.http.post(`${this.baseUrl}/api/admin/picture-orders/requests/${id}/assign`, {
      backendUserId,
      lines: lines.map((line) => this.orderLineRequest(line)),
    })).pipe(map((body) => this.toPictureOrder(body)));
  }

  // ---- API request helpers -------------------------------------------
  private request<T>(request: Observable<unknown>): Observable<T> {
    return request.pipe(
      map((response) => this.data<T>(response)),
      catchError((error: unknown) => throwError(() => this.apiError(error))),
    );
  }

  private data<T>(response: unknown): T {
    const record = this.asJson(response);
    if (record['success'] === false) {
      throw new Error(this.text(record['message']) || 'The API request failed.');
    }
    return (Object.prototype.hasOwnProperty.call(record, 'data') ? record['data'] : response) as T;
  }

  private singlePage(path: string, page: number, size: number, filters: Record<string, string> = {}, nestedKey?: string): Observable<DataPage<Json>> {
    let params = new HttpParams().set('page', page).set('size', size);
    for (const [key, value] of Object.entries(filters)) params = params.set(key, value);
    return this.request<unknown>(this.http.get(`${this.baseUrl}${path}`, { params, context: requestContext(true) })).pipe(map((response) => {
      const payload = nestedKey ? (this.asJson(response)[nestedKey] ?? response) : response;
      if (Array.isArray(payload)) return { content: payload.map((row) => this.asJson(row)), last: true };
      const result = this.asJson(payload);
      if (!Array.isArray(result['content'])) throw new Error('Page data was not returned.');
      const content = result['content'].map((row: unknown) => this.asJson(row));
      const totalPages = this.number(result['totalPages']);
      const last = typeof result['last'] === 'boolean' ? result['last'] : totalPages > 0 ? page + 1 >= totalPages : content.length < size;
      return { content, last };
    }));
  }

  private paged<T>(path: string, filters: Record<string, string> = {}, nestedKeys: string[] = [], options?: RequestOptions, requireContent = false, pageSize = 100): Observable<T[]> {
    const loadPage = (page: number): Observable<ApiPage<T>> => {
      let params = new HttpParams().set('page', page).set('size', pageSize);
      for (const [key, value] of Object.entries(filters)) params = params.set(key, value);
      return this.request<unknown>(this.http.get(`${this.baseUrl}${path}`, { params, context: requestContext(options?.silent) })).pipe(
        map((payload) => {
          for (const key of nestedKeys) payload = this.asJson(payload)[key] ?? payload;
          if (Array.isArray(payload)) return { items: payload as T[], page, last: true };
          const result = this.asJson(payload);
          if (requireContent && !Array.isArray(result['content'])) {
            throw new Error('Order data was not returned. Please try again.');
          }
          const items = Array.isArray(result['content']) ? result['content'] as T[] : [];
          const totalPages = this.number(result['totalPages']);
          const last = typeof result['last'] === 'boolean'
            ? result['last'] as boolean
            : totalPages > 0 ? page + 1 >= totalPages : items.length < pageSize;
          return { items, page, last };
        }),
      );
    };
    return loadPage(0).pipe(
      expand((result) => result.last ? EMPTY : loadPage(result.page + 1)),
      // Each page is bounded by the API's documented maximum of 100 records.
      map((page) => page.items),
      // Flatten pages after pagination has completed.
      toArray(),
      map((pages) => pages.flat()),
    );
  }

  private ensurePackingGroups(product: Product): Observable<Packing[]> {
    const known = new Set([
      ...(this.productPackingIds.get(product.id) ?? []),
      ...(product.packingGroupIds ?? []).filter((id) => id > 0),
    ]);
    const requestedSizes = new Set(product.sizes);
    const retainedGroupIds = new Set((product.packingGroupIds ?? [...known]).filter((id) => id > 0));
    const knownSizes = this.productSizes.get(product.id) ?? new Set<number>();
    const retainedSizes = new Set<number>();
    const groupSizes = new Map(this.productGroupSizes.get(product.id) ?? []);
    const groupNames = new Map(this.productGroupNames.get(product.id) ?? []);
    for (const group of product.sizeGroups ?? []) {
      groupSizes.set(group.id, new Set(group.sizes));
      groupNames.set(group.id, group.name);
    }
    for (const groupId of retainedGroupIds) {
      for (const size of groupSizes.get(groupId) ?? []) retainedSizes.add(size);
    }
    if ([...knownSizes].some((size) => retainedSizes.has(size) && !requestedSizes.has(size))) {
      return throwError(() => new Error('This API shares size groups across products; removing an existing size needs a group management change.'));
    }
    const assignedSizes = new Set<number>();
    for (const groupId of retainedGroupIds) {
      for (const size of groupSizes?.get(groupId) ?? []) assignedSizes.add(size);
    }
    for (const packing of product.packings ?? []) {
      for (const row of packing.rows) assignedSizes.add(row.size);
    }
    const unassignedSizes = product.sizes.filter((size) => !assignedSizes.has(size));
    const requestedPackings: Packing[] = [
      ...(product.packings ?? []),
      ...(unassignedSizes.length ? [{
        id: 0,
        name: 'Size-wise sizes',
        active: true,
        rows: unassignedSizes.map((size) => ({ size, pairs: 0 })),
      }] : []),
    ];
    return from(requestedPackings).pipe(
      concatMap((packing) => {
        if (packing.id && known.has(packing.id)) {
          const oldSizes = [...(groupSizes?.get(packing.id) ?? [])].sort((a, b) => a - b);
          const newSizes = packing.rows.map((row) => row.size).sort((a, b) => a - b);
          const unchanged = groupNames?.get(packing.id) === packing.name &&
            oldSizes.length === newSizes.length &&
            oldSizes.every((size, index) => size === newSizes[index]);
          if (unchanged) return of(packing);

          // Packing groups are shared records, so edits must use their own API endpoint.
          return this.request<Json>(this.http.put(
            `${this.baseUrl}/api/admin/packing-groups/${packing.id}`,
            { name: packing.name, sizes: newSizes.map(String) },
          )).pipe(map(() => packing));
        }
        return this.request<Json>(
          this.http.post(`${this.baseUrl}/api/admin/packing-groups`, {
            name: packing.name,
            sizes: packing.rows.map((row) => String(row.size)),
          }),
        ).pipe(
          map((body) => {
            const id = this.number(body['id']);
            if (!id) throw new Error(`Could not create packing group "${packing.name}".`);
            return { ...packing, id };
          }),
        );
      }),
      toArray(),
    );
  }

  private productRequest(product: Product, packings: Packing[]): Json {
    const brandId = this.brandByName.get(product.brand.toLowerCase());
    if (!brandId) throw new Error(`Brand "${product.brand}" is missing from the API brand list.`);
    return {
      name: product.name,
      code: product.code,
      category: product.category,
      brandId,
      mrp: product.mrp,
      priceA: product.categoryPrices.A,
      priceB: product.categoryPrices.B,
      priceC: product.categoryPrices.C,
      flatDiscount: product.flatDiscount,
      active: product.active,
      packingGroupIds: [...new Set([...(product.packingGroupIds ?? []).filter((id) => id > 0), ...packings.map((packing) => packing.id)])],
      enabledPackingGroupIds: [...new Set([
        ...(product.enabledPackingGroupIds ?? []).filter((id) => id > 0),
        ...packings.filter((packing) => packing.active !== false).map((packing) => packing.id),
      ])],
    };
  }

  private uploadNewPhotos(productId: number, images: Product['images']): Observable<Json | null> {
    const uploads = (images ?? []).filter((image) => image.src.startsWith('data:image/'));
    if (!uploads.length) return of(null);
    const batches: Product['images'][] = [];
    for (let index = 0; index < uploads.length; index += 10) {
      batches.push(uploads.slice(index, index + 10));
    }

    return from(batches).pipe(
      concatMap((batch) => defer(() => from(Promise.all(batch.map(async (image) => {
        const blob = await (await fetch(image.src)).blob();
        return new File([blob], image.name || 'product-photo', { type: blob.type });
      })))).pipe(
        switchMap((files) => {
          const form = new FormData();
          for (const file of files) form.append('files', file, file.name);
          return this.request<Json>(
            this.http.post(`${this.baseUrl}/api/admin/products/${productId}/photos`, form),
          );
        }),
      )),
      toArray(),
      map((responses) => responses.at(-1) ?? null),
    );
  }

  private resolveStationId(customer: Customer): Observable<number> {
    if (customer.stationId) return of(customer.stationId);
    const known = this.stationByName.get((customer.station ?? '').toLowerCase());
    if (known) return of(known);
    if (!customer.station?.trim()) return throwError(() => new Error('Choose a station before saving the customer.'));
    return this.createStation(customer.station).pipe(map((station) => station.id));
  }

  private customerRequest(customer: Customer, stationId: number): Json {
    const password = customer.loginPassword?.trim();
    if (!customer.id && !password) throw new Error('Enter a password when creating a customer.');
    const brandDiscounts = Object.entries(customer.brandDiscounts ?? []).flatMap(([name, discount]) => {
      const brandId = this.brandByName.get(name.toLowerCase());
      return brandId && discount.discountPercent > 0 && discount.quantity > 0
        ? [{ brandId, discountPercent: discount.discountPercent, quantity: discount.quantity, lockSize: false }]
        : [];
    });
    return {
      businessName: customer.name,
      loginId: customer.loginId || customer.code,
      ...(password ? { password } : {}),
      stationId,
      priceCategory: customer.category,
      whatsappNumber: customer.whatsapp || customer.phone,
      phoneNumber: customer.phone,
      email: customer.email,
      contactPerson: customer.contact,
      shippingAddress: customer.address,
      weeklyReminderDay: (customer.reminderDay || 'Tuesday').toUpperCase(),
      brandDiscounts,
    };
  }

  // ---- DTO mapping ----------------------------------------------------
  private toFeaturedContent(value: unknown): FeaturedContent {
    const row = this.asJson(value);
    const products = Array.isArray(row['products']) ? row['products'].map((product) => this.toProduct(product)) : [];
    const banners = Array.isArray(row['banners']) ? row['banners'].map((banner, index) => {
      const item = this.asJson(banner);
      return { url: this.text(item['url']), displayOrder: this.number(item['displayOrder']) || index };
    }).filter((banner) => !!banner.url) : [];
    return { products, banners, bannerDetails: this.text(row['bannerDetails']) };
  }

  private toBrand(value: unknown, fallback?: Brand): Brand {
    const row = this.asJson(value);
    const id = this.number(row['id']) || fallback?.id || 0;
    const name = this.text(row['name']) || this.text(row['brandName']) || fallback?.name || '';
    const logoPath = this.text(row['logoUrl']) || this.text(row['logo']) || this.text(row['imageUrl']) || fallback?.logoUrl || '';
    return {
      id,
      name,
      active: typeof row['active'] === 'boolean' ? row['active'] : this.text(row['status']).toUpperCase() !== 'INACTIVE',
      ...(logoPath ? { logoUrl: this.absoluteUrl(logoPath) } : {}),
      ...(typeof row['sizeLocked'] === 'boolean' ? { sizeLocked: row['sizeLocked'] } :
        typeof row['lockSize'] === 'boolean' ? { sizeLocked: row['lockSize'] } :
          typeof fallback?.sizeLocked === 'boolean' ? { sizeLocked: fallback.sizeLocked } : {}),
    };
  }

  private toProduct(value: unknown, fallback?: Product): Product {
    const row = this.asJson(value);
    const id = this.number(row['id']);
    const brandId = this.number(row['brandId']);
    const brand = this.text(row['brandName']) || this.brandById.get(brandId) || '';
    if (brandId && brand) {
      this.brandById.set(brandId, brand);
      this.brandByName.set(brand.toLowerCase(), brandId);
    }
    const groupRows = Array.isArray(row['packingGroups']) && row['packingGroups'].length
      ? row['packingGroups']
      : Array.isArray(row['sizeGroups']) && row['sizeGroups'].length
        ? row['sizeGroups']
        : fallback?.sizeGroups ?? [];
    const nestedGroupIds = groupRows.map((group) => this.number(this.asJson(group)['id'])).filter((groupId) => groupId > 0);
    const assignedGroupIds = [...new Set([
      ...nestedGroupIds,
      ...(Array.isArray(row['packingGroupIds']) ? row['packingGroupIds'].map((group) => {
        const groupRow = this.asJson(group);
        return this.number(groupRow['id'] ?? group);
      }).filter((groupId) => groupId > 0) : fallback?.packingGroupIds ?? []),
    ])];
    const nestedEnabledGroupIds = groupRows
        .filter((group) => this.asJson(group)['enabled'] !== false && this.asJson(group)['active'] !== false)
      .map((group) => this.number(this.asJson(group)['id']))
      .filter((groupId) => groupId > 0);
    const enabledGroupIds = [...new Set([
      ...nestedEnabledGroupIds,
      ...(Array.isArray(row['enabledPackingGroupIds']) ? row['enabledPackingGroupIds'].map((group) => {
        const groupRow = this.asJson(group);
        return this.number(groupRow['id'] ?? group);
      }).filter((groupId) => groupId > 0) : fallback?.enabledPackingGroupIds ?? []),
    ])];
    const groupSizeMap = new Map<number, Set<number>>();
    const groupNameMap = new Map<number, string>();
    const sizeGroups: ProductSizeGroup[] = groupRows.map((item) => {
      const group = this.asJson(item);
      const groupId = this.number(group['id']);
      groupNameMap.set(groupId, this.text(group['name']));
      const sizes = Array.isArray(group['sizes']) ? group['sizes'] : [];
      const parsedSizes = sizes.map((sizeRow) => this.productSize(sizeRow))
        .filter((size) => Number.isFinite(size) && size > 0);
      groupSizeMap.set(groupId, new Set(parsedSizes));
      return {
        id: groupId,
        name: this.text(group['name']),
        active: group['enabled'] !== false && group['active'] !== false &&
          (!enabledGroupIds.length || enabledGroupIds.includes(groupId)),
        sizes: parsedSizes,
      };
    });
    const packings: Packing[] = groupRows.map((item) => {
      const group = this.asJson(item);
      const rows = Array.isArray(group['sizes']) ? group['sizes'] : [];
      const pairMap = this.asJson(group['pairsPerCarton'] ?? group['pairQuantities']);
      return {
        id: this.number(group['id']),
        name: this.text(group['name']),
        active: group['enabled'] !== false && group['active'] !== false &&
          (!enabledGroupIds.length || enabledGroupIds.includes(this.number(group['id']))),
        rows: rows.map((sizeRow) => {
          const r = this.asJson(sizeRow);
          const size = this.productSize(sizeRow);
          const pairs = this.number(r['pairsPerCarton'] ?? r['pairs'] ?? pairMap[String(size)]);
          return { size, pairs };
        }).filter((r) => Number.isFinite(r.size) && r.size > 0),
      };
    }).filter((packing) => packing.rows.some((row) => row.pairs > 0));
    const sizeValues = new Set<number>();
    const productSizes = Array.isArray(row['sizes']) ? row['sizes'] : fallback?.sizes ?? [];
    for (const size of productSizes) {
      const parsed = this.productSize(size);
      if (parsed > 0) sizeValues.add(parsed);
    }
    for (const item of groupRows) {
      const sizes = this.asJson(item)['sizes'];
      if (!Array.isArray(sizes)) continue;
      const groupId = this.number(this.asJson(item)['id']);
      for (const sizeRow of sizes) {
        const parsed = this.productSize(sizeRow);
        if (Number.isFinite(parsed) && parsed > 0) {
          sizeValues.add(parsed);
        }
      }
    }
    this.productPackingIds.set(id, new Set(assignedGroupIds));
    this.productSizes.set(id, sizeValues);
    this.productGroupSizes.set(id, groupSizeMap);
    this.productGroupNames.set(id, groupNameMap);
    const photos = Array.isArray(row['photos']) ? row['photos'] : [];
    const images: ProductImage[] = photos.map((photo) => {
      const p = this.asJson(photo);
      return {
        id: this.number(p['id']),
        name: `Photo ${this.number(p['id']) || ''}`.trim(),
        active: true,
        src: this.absoluteUrl(this.text(p['url'])),
      };
    });
    if (!images.length && this.text(row['coverPhotoUrl'])) {
      images.push({ name: 'Product photo', active: true, src: this.absoluteUrl(this.text(row['coverPhotoUrl'])) });
    }
    if (!images.length && fallback?.images.length) images.push(...fallback.images);
    return {
      id: id || fallback?.id || 0,
      brand: brand || fallback?.brand || '',
      code: this.text(row['code']) || fallback?.code || '',
      name: this.text(row['name']) || fallback?.name || '',
      category: this.text(row['category']) || fallback?.category || '',
      mrp: this.number(row['mrp']) || fallback?.mrp || 0,
      categoryPrices: {
        A: row['priceA'] == null ? fallback?.categoryPrices.A ?? 0 : this.number(row['priceA']),
        B: row['priceB'] == null ? fallback?.categoryPrices.B ?? 0 : this.number(row['priceB']),
        C: row['priceC'] == null ? fallback?.categoryPrices.C ?? 0 : this.number(row['priceC']),
      },
      flatDiscount: typeof row['flatDiscount'] === 'boolean' ? row['flatDiscount'] : fallback?.flatDiscount,
      active: typeof row['active'] === 'boolean' ? row['active'] : fallback?.active ?? true,
      archived: typeof row['archived'] === 'boolean' ? row['archived'] : fallback?.archived ?? false,
      images,
      sizes: [...new Set([...sizeValues, ...(fallback?.sizes ?? [])])].sort((a, b) => a - b),
      packings: packings.length ? packings : fallback?.packings ?? [],
      packingGroupIds: assignedGroupIds.length ? assignedGroupIds : fallback?.packingGroupIds ?? [],
      enabledPackingGroupIds: enabledGroupIds.length ? enabledGroupIds : fallback?.enabledPackingGroupIds ?? [],
      sizeGroups: sizeGroups.length ? sizeGroups : fallback?.sizeGroups ?? [],
    };
  }

  private productSize(value: unknown): number {
    if (value && typeof value === 'object') {
      return this.number(this.asJson(value)['size']);
    }
    return this.number(value);
  }

  private toCustomer(value: unknown, fallback?: Customer): Customer {
    const row = this.asJson(value);
    const category = this.text(row['priceCategory'] ?? row['category']);
    const discounts = Array.isArray(row['brandDiscounts']) ? row['brandDiscounts'] : [];
    const brandDiscounts: Record<string, { discountPercent: number; quantity: number }> = {};
    for (const item of discounts) {
      const discount = this.asJson(item);
      const name = this.text(discount['brandName']) || this.brandById.get(this.number(discount['brandId']));
      if (name) {
        brandDiscounts[name] = {
          discountPercent: this.number(discount['discountPercent']),
          quantity: this.number(discount['quantity']) || 1,
        };
      }
    }
    const station = this.text(row['stationName']) || fallback?.station || '';
    const stationId = this.number(row['stationId']) || fallback?.stationId;
    if (stationId && station) this.stationByName.set(station.toLowerCase(), stationId);
    return {
      id: this.number(row['id']) || fallback?.id || 0,
      name: this.text(row['businessName']) || this.text(row['name']) || fallback?.name || '',
      code: this.text(row['customerCode']) || this.text(row['loginId']) || fallback?.code || '',
      customerId: this.text(row['customerCode']) || fallback?.customerId,
      loginId: this.text(row['loginId']) || fallback?.loginId,
      phone: typeof row['phoneNumber'] === 'string' ? this.text(row['phoneNumber']) : (fallback?.phone ?? ''),
      whatsapp: this.text(row['whatsappNumber']) || fallback?.whatsapp,
      email: this.text(row['email']) || fallback?.email || '',
      category: (['A', 'B', 'C'].includes(category) ? category : 'A') as Customer['category'],
      address: this.text(row['shippingAddress']) || fallback?.address || '',
      station,
      stationId,
      contact: this.text(row['contactPerson']) || fallback?.contact,
      reminderDay: WEEKDAY_BY_API_VALUE[this.text(row['weeklyReminderDay']).toLowerCase()]
        ?? fallback?.reminderDay
        ?? 'Tuesday',
      active: typeof row['active'] === 'boolean'
        ? row['active']
        : row['status'] != null
          ? this.text(row['status']).toUpperCase() === 'ACTIVE'
          : fallback?.active ?? true,
      orderRight: typeof row['orderRight'] === 'boolean' ? row['orderRight'] : fallback?.orderRight,
      overrides: {},
      brandDiscounts,
      loginPassword: '',
    };
  }

  private basketLineRequest(item: OrderItem): Json {
    return {
      productId: item.productId,
      orderType: item.mode === 'carton' ? 'CARTON_WISE' : 'SIZE_WISE',
      ...(item.mode === 'carton' ? { packingGroupId: item.packingGroupId, numberOfCartons: item.cartons } : {}),
      quantities: Object.fromEntries(item.rows.map((row) => [String(row.size), row.qty])),
    };
  }

  private orderLineRequest(item: OrderItem): Json {
    return { ...this.basketLineRequest(item), adminRatePerPair: item.adminRatePerPair ?? 0 };
  }

  private toBasketLines(value: unknown, fallback: OrderItem[] = []): OrderItem[] {
    const body = this.asJson(value);
    const lines = Array.isArray(body['lines']) ? body['lines'] : [];
    return lines.map((value, index) => {
      const row = this.asJson(value);
      const carton = this.text(row['orderType']).toUpperCase() === 'CARTON_WISE';
      const sizes = Array.isArray(row['sizes']) ? row['sizes'] : [];
      const quantities = this.asJson(row['quantities']);
      const mapped = sizes.map((value) => {
        const size = this.asJson(value);
        return { size: this.number(size['size']), qty: this.number(size['quantityPairs'] ?? size['quantity']) };
      }).filter((line) => line.size > 0);
      const rows = mapped.length ? mapped : Object.entries(quantities).map(([size, qty]) => ({ size: this.number(size), qty: this.number(qty) }));
      return {
        productId: this.number(row['productId']) || fallback[index]?.productId || 0,
        productName: this.text(row['productName']) || fallback[index]?.productName || '',
        code: this.text(row['productCode']) || fallback[index]?.code || '',
        mode: carton ? 'carton' : 'size',
        total: this.number(row['quantityPairs']) || rows.reduce((total, line) => total + line.qty, 0),
        rows,
        ...(carton ? { packingGroupId: this.number(row['packingGroupId']), numberOfCartons: undefined, cartons: this.number(row['numberOfCartons']), packingName: fallback[index]?.packingName } : {}),
        adminRatePerPair: fallback[index]?.adminRatePerPair ?? 0,
      } as OrderItem;
    }).filter((line) => line.productId > 0);
  }

  private toPictureOrder(value: unknown): PictureOrderRequest {
    const row = this.asJson(value);
    const photos = Array.isArray(row['photos']) ? row['photos'] : [];
    return {
      id: this.number(row['id']), customerId: this.number(row['customerId']), customerName: this.text(row['customerName']),
      customerCode: this.text(row['customerCode']), customerLoginId: this.text(row['customerLoginId']) || undefined,
      status: this.pictureStatus(this.text(row['status'])), createdAt: this.text(row['createdAt']),
      reviewedAt: this.text(row['reviewedAt']) || undefined,
      releasedAt: this.text(row['releasedAt'] ?? row['assignedAt']) || undefined,
      assignedToId: this.number(row['assignedToId'] ?? row['backendUserId']) || undefined,
      assignedToName: this.text(row['assignedToName'] ?? row['backendUserName']) || undefined,
      orderId: this.number(row['orderId'] ?? row['createdOrderId']) || undefined,
      orderNumber: this.text(row['orderNumber'] ?? row['createdOrderNumber']) || undefined,
      photos: photos.map((value) => {
        const photo = this.asJson(value);
        return { id: this.number(photo['id']), imageUrl: this.absoluteUrl(this.text(photo['imageUrl'])), caption: this.text(photo['caption']),
          status: this.picturePhotoStatus(this.text(photo['status'])), orderId: this.number(photo['orderId']) || undefined,
          orderNumber: this.text(photo['orderNumber']) || undefined, createdAt: this.text(photo['createdAt']) || undefined };
      }),
    };
  }

  private toOrder(value: unknown, fallback?: Order): Order {
    const row = this.asJson(value);
    const customer = this.asJson(row['customer']);
    const lines = Array.isArray(row['lines']) ? row['lines'] : [];
    const items: OrderItem[] = lines.map((item, index) => {
      const line = this.asJson(item);
      const carton = this.text(line['orderType']).toUpperCase() === 'CARTON_WISE';
      const sizes = Array.isArray(line['sizes']) ? line['sizes'] : [];
      const rows = sizes.map((size) => {
        const s = this.asJson(size);
        return { size: Number(s['size']), qty: this.number(s['quantityPairs']), ...(s['packedQuantityPairs'] != null ? { packedQuantityPairs: this.number(s['packedQuantityPairs']) } : {}), ...(s['pairsPerCarton'] != null ? { pairsPerCarton: this.number(s['pairsPerCarton']) } : {}) };
      }).filter((s) => Number.isFinite(s.size));
      return {
        apiId: this.number(line['id']) || undefined,
        productId: this.number(line['productId']),
        productName: this.text(line['productName']),
        code: this.text(line['productCode']),
        mode: carton ? 'carton' : 'size',
        total: this.number(line['quantityPairs']),
        rows,
        ...(carton ? {
          cartons: this.number(line['numberOfCartons']),
          packingName: this.text(line['packingGroupName']),
          packingGroupId: this.number(line['packingGroupId']),
        } : {}),
        priceSnapshot: this.number(line['customerUnitPrice']),
        adminRatePerPair: line['adminRatePerPair'] != null ? this.number(line['adminRatePerPair']) : fallback?.items[index]?.adminRatePerPair,
      };
    });
    const rawBookingStatus = this.text(row['status']).toUpperCase();
    const rawWorkStatus = this.text(row['workStatus']).toUpperCase();
    return {
      id: this.text(row['orderNumber']) || fallback?.id || String(this.number(row['id'])),
      apiId: this.number(row['id']) || fallback?.apiId,
      customerId: this.number(customer['id']) || fallback?.customerId || 0,
      customer: this.text(customer['name']) || this.text(customer['businessName']) || fallback?.customer || '',
      customerCode: this.text(customer['customerCode']) || fallback?.customerCode,
      customerCategory: this.text(customer['category'] ?? row['customerCategory']) || fallback?.customerCategory,
      customerStation: this.text(customer['station'] ?? customer['stationName']) || fallback?.customerStation,
      date: this.formatDate(this.text(row['createdAt'])) || fallback?.date || '',
      status: this.orderStatus(rawWorkStatus || rawBookingStatus),
      bookingStatus: rawBookingStatus || undefined,
      workStatus: rawWorkStatus ? this.orderStatus(rawWorkStatus) : undefined,
      rawWorkStatus: rawWorkStatus || undefined,
      assignedUserId: this.number(row['assignedUserId']) || undefined,
      createdBy: fallback?.createdBy || 'API',
      items: items.length ? items : fallback?.items || [],
    };
  }

  // ---- Small conversion helpers --------------------------------------
  private rememberBrands(brands: Brand[]): void {
    for (const brand of brands) {
      this.brandById.set(brand.id, brand.name);
      this.brandByName.set(brand.name.toLowerCase(), brand.id);
    }
  }

  private apiError(error: unknown): Error {
    if (!(error instanceof HttpErrorResponse)) {
      return error instanceof Error ? error : new Error('The API request failed.');
    }
    const body = this.asJson(error.error);
    return new Error(this.text(body['message']) || this.text(body['error']) || error.message);
  }

  private asJson(value: unknown): Json {
    return value && typeof value === 'object' ? value as Json : {};
  }

  private text(value: unknown): string {
    return value == null ? '' : String(value);
  }

  private number(value: unknown): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private stringArray(value: unknown): string[] {
    return Array.isArray(value) ? value.map((item) => String(item)) : [];
  }

  private menuNames(value: unknown): string[] | undefined {
    if (!Array.isArray(value)) return undefined;
    return value.map((item) => {
      if (typeof item !== 'object' || item === null) return String(item);
      const row = this.asJson(item);
      return this.text(row['title']) || this.text(row['name']) || this.text(row['label']) || this.text(row['routePath']);
    }).filter(Boolean);
  }

  private mapRole(value: string, menus: string[] = []): UserRole {
    switch (value.toUpperCase().replace(/[ -]/g, '_')) {
      case 'SUPER_ADMIN': return 'Super Admin';
      case 'ADMIN': return 'Admin';
      case 'BACKEND_USER': return 'Backend User';
      case 'USER': {
        const menuNames = menus.join(' ').toLowerCase();
        return /home|basket|account|my orders/.test(menuNames) ? 'Customer' : 'Backend User';
      }
      case 'CUSTOMER': return 'Customer';
      default: throw new Error(`Unsupported API role: ${value || '(empty)'}`);
    }
  }

  private orderStatus(value: string): OrderStatus {
    if (value.includes('DELIVER')) return 'Delivered';
    if (value.includes('DISPATCH')) return 'Dispatched';
    if (value.includes('PROCESS')) return 'Processing';
    if (value.includes('CONFIRM') || value.includes('SUBMIT') || value.includes('RECEIVED')) return 'Confirmed';
    return 'Pending';
  }

  private pictureStatus(value: string): PictureOrderRequest['status'] {
    switch (value.toUpperCase()) {
      case 'PENDING': return 'PENDING';
      case 'PROCESSED': return 'PROCESSED';
      default: return 'INCOMING';
    }
  }

  private picturePhotoStatus(value: string): PictureOrderRequest['photos'][number]['status'] {
    switch (value.toUpperCase()) {
      case 'GREEN': case 'RED': case 'PENDING': case 'PROCESSED': return value.toUpperCase() as PictureOrderRequest['photos'][number]['status'];
      default: return 'INCOMING';
    }
  }

  private formatDate(value: string): string {
    if (!value) return '';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric',
    });
  }

  private absoluteUrl(path: string): string {
    if (!path || /^https?:\/\//i.test(path) || path.startsWith('data:')) return path;
    return new URL(path, `${this.baseUrl}/`).toString();
  }
}
