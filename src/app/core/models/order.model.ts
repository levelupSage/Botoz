import { OrderMode, OrderStatus } from './enums';

export interface OrderRow {
  size: number;
  qty: number;
  packedQuantityPairs?: number;
  pairsPerCarton?: number;
}

export interface OrderItem {
  apiId?: number;
  productId: number;
  productName: string;
  code: string;
  brand?: string;
  mode: OrderMode;
  total: number;
  rows: OrderRow[];
  cartons?: number;
  packingName?: string;
  packingGroupId?: number;
  /** Snapshot of the per-customer price at the time of ordering. */
  priceSnapshot?: number;
  /** Internal staff-only rate saved per pair with this order line. */
  adminRatePerPair?: number;
}

export interface OrderPackingResult {
  orderId: number;
  lineId: number;
  orderStatus: string;
  orderWorkStatus: string;
  lineStatus: string;
  lineWorkStatus: string;
  readyPairs: number;
  sizes: { size: string; ready: boolean }[];
}

export interface Order {
  id: string;
  /** Numeric database id used by API detail routes. */
  apiId?: number;
  customerId: number;
  customer: string;
  /** Customer details included in the role-scoped order response. */
  customerCode?: string;
  customerCategory?: string;
  customerStation?: string;
  date: string;
  status: OrderStatus;
  /** The API booking state, shown separately from fulfilment work state. */
  bookingStatus?: string;
  /** The API fulfilment state, when returned. */
  workStatus?: OrderStatus;
  /** Original work status returned by the API. */
  rawWorkStatus?: string;
  /** API id of the Backend User assigned to this order, when assigned. */
  assignedUserId?: number;
  createdBy: string;
  items: OrderItem[];
}
