import { Observable } from 'rxjs';
import {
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
  Product,
  ProductSizeGroup,
  Staff,
  Station,
  PictureOrderRequest,
  PictureOrderCounts,
  PictureOrderDecision,
  BackendUserOption,
} from '../models';

export interface DailyOrderCount {
  label: string;
  date: string;
  pendingLabel: string;
  pendingOrders: number;
  inProgressLabel: string;
  inProgressOrders: number;
  dispatchedLabel: string;
  dispatchedOrders: number;
  totalOrders: number;
}

export interface DailyOrderCounts {
  today: DailyOrderCount;
  yesterday: DailyOrderCount;
  dayBeforeYesterday: DailyOrderCount;
}

export interface RequestOptions { silent?: boolean; }
export interface ProductPage { content: Product[]; last: boolean; }
export interface DataPage<T> { content: T[]; last: boolean; }

export interface OrderPageRequest {
  page: number;
  size: number;
  search?: string;
  status?: string;
  workStatus?: string;
}

export interface OrderPage {
  content: Order[];
  page: number;
  totalElements: number;
  last: boolean;
}

export interface OrderTabCounts {
  assignTo: number;
  allOrders: number;
  notBilled: number;
  dispatched: number;
  pending: number;
  customerBasket: number;
}

export interface CustomerBasket {
  customerId: number;
  customerName: string;
  customerCode: string;
  items: OrderItem[];
  totalPairs: number;
}

export interface CustomerBasketPage { content: CustomerBasket[]; last: boolean; totalElements: number; }

export interface FeaturedContent {
  products: Product[];
  banners: { url: string; displayOrder: number }[];
  bannerDetails: string;
}

/**
 * Abstract data layer for the whole app.
 *
 * Components and feature services depend ONLY on this abstraction (via DI),
 * never on a concrete implementation. The provider uses `ApiDataService`.
 *
 * Upsert convention: pass an entity with `id === 0` to create (a new id is
 * assigned and returned), or an existing id to update in place.
 *
 * See `app.config.ts` for the provider wiring.
 */
export abstract class DataService {
  abstract readonly supportsOrderStatusUpdate: boolean;
  abstract readonly supportsExistingOrderAssignment: boolean;
  abstract readonly supportsProductPriceOverrides: boolean;
  abstract readonly supportsPhotoArchive: boolean;

  // ---- Auth -----------------------------------------------------------
  abstract login(credentials: LoginCredentials): Observable<LoginResult>;
  abstract getRegistrationMenuOptions(role: RegisterableAccountRole): Observable<RegistrationMenuOption[]>;
  abstract registerAccount(request: RegisterAccountRequest): Observable<void>;

  // ---- Brands ---------------------------------------------------------
  abstract getBrands(): Observable<Brand[]>;
  abstract saveBrand(brand: Brand): Observable<Brand>;
  abstract deleteBrand(id: number): Observable<void>;
  abstract setBrandSizeLock(brand: Brand, locked: boolean): Observable<Brand>;
  abstract uploadBrandLogo(brand: Brand, file: File): Observable<Brand>;
  abstract deleteBrandLogo(brand: Brand): Observable<Brand>;

  // ---- Products -------------------------------------------------------
  abstract getProductCategories(): Observable<string[]>;
  abstract getProducts(): Observable<Product[]>;
  abstract getProductPage(page: number, size: number): Observable<ProductPage>;
  abstract getProduct(id: number): Observable<Product>;
  abstract getPackingGroups(): Observable<ProductSizeGroup[]>;
  abstract createPackingGroup(name: string, sizes: number[]): Observable<ProductSizeGroup>;
  abstract updatePackingGroup(id: number, name: string, sizes: number[]): Observable<ProductSizeGroup>;
  abstract deletePackingGroup(id: number): Observable<void>;
  abstract saveProduct(product: Product): Observable<Product>;
  abstract setProductActive(id: number, active: boolean): Observable<Product>;
  abstract setProductArchived(id: number, archived: boolean): Observable<Product>;
  abstract deleteProductPhoto(productId: number, photoId: number): Observable<void>;
  abstract getFeaturedContent(): Observable<FeaturedContent>;
  abstract saveFeaturedContent(productIds: number[], bannerDetails: string, banners: File[]): Observable<FeaturedContent>;

  // ---- Customers ------------------------------------------------------
  abstract getCustomers(): Observable<Customer[]>;
  abstract getCustomerPage(page: number, size: number): Observable<DataPage<Customer>>;
  abstract getCustomerProfileCandidates(): Observable<Customer[]>;
  abstract getCustomerStations(): Observable<Station[]>;
  abstract updateCustomerProfile(customer: Customer, contact: { phone: string; whatsapp: string; email: string; address: string }): Observable<Customer>;
  abstract getCustomer(id: number): Observable<Customer>;
  abstract setCustomerOrderRight(id: number, orderRight: boolean): Observable<void>;
  abstract saveCustomer(customer: Customer): Observable<Customer>;
  abstract setCustomerActive(customer: Customer, active: boolean): Observable<Customer>;
  abstract deleteCustomer(id: number): Observable<void>;
  abstract createStation(name: string): Observable<Station>;

  // ---- Staff ----------------------------------------------------------
  abstract getStaff(): Observable<Staff[]>;
  abstract getStaffPage(page: number, size: number): Observable<DataPage<Staff>>;
  abstract updateStaffAccount(staff: Staff, password: string): Observable<Staff>;
  abstract setStaffActive(id: number, active: boolean): Observable<void>;
  abstract setStaffAttendance(id: number, isPresent: boolean): Observable<void>;
  abstract deleteStaff(id: number): Observable<void>;

  // ---- Orders ---------------------------------------------------------
  abstract getDailyOrderCounts(options?: RequestOptions): Observable<DailyOrderCounts>;
  abstract getOrders(options?: RequestOptions): Observable<Order[]>;
  abstract getOrderPage(request: OrderPageRequest, options?: RequestOptions): Observable<OrderPage>;
  abstract getOrderTabCounts(options?: RequestOptions): Observable<OrderTabCounts>;
  abstract getOrderHistory(year: number, month: number): Observable<Order[]>;
  abstract getOrderHistoryPage(year: number, month: number, page: number, size: number): Observable<DataPage<Order>>;
  abstract getAssignedOrders(options?: RequestOptions): Observable<Order[]>;
  abstract updateOrderWorkStatus(id: number, status: 'NOT_BILLED' | 'BILLED' | 'DISPATCHED' | 'CONFIRM' | 'DONE'): Observable<Order>;
  abstract getOrder(id: number): Observable<Order>;
  abstract assignExistingOrder(id: number, backendUserId: number): Observable<void>;
  abstract updateOrderPacking(orderId: number, lineId: number, sizes: { size: string; ready: boolean; packedQuantityPairs: number }[], done: boolean): Observable<OrderPackingResult>;
  abstract deleteOrder(id: number): Observable<void>;
  abstract createOrder(order: Order): Observable<Order>;
  abstract updateOrderStatus(orderId: string, status: OrderStatus): Observable<Order>;

  // ---- Persisted baskets ---------------------------------------------
  abstract getBasket(customerId?: number): Observable<OrderItem[]>;
  abstract getCustomerBaskets(page: number, size: number, search?: string): Observable<CustomerBasketPage>;
  abstract saveBasket(lines: OrderItem[], customerId?: number): Observable<OrderItem[]>;

  // ---- Picture orders -------------------------------------------------
  abstract createPictureOrder(customerId: number, files: File[], captions: string[]): Observable<PictureOrderRequest>;
  abstract getPictureOrders(status: 'INCOMING' | 'PENDING' | 'PROCESSED', search?: string, options?: RequestOptions): Observable<PictureOrderRequest[]>;
  abstract getPictureOrderCounts(options?: RequestOptions): Observable<PictureOrderCounts>;
  abstract reviewPictureOrder(id: number, decisions: PictureOrderDecision[]): Observable<PictureOrderRequest>;
  abstract getPictureOrderBackendUsers(options?: RequestOptions): Observable<BackendUserOption[]>;
  abstract assignPictureOrder(id: number, backendUserId: number, lines: OrderItem[]): Observable<PictureOrderRequest>;
}
