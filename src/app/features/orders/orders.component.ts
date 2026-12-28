import { SearchSelectDirective } from '../../shared/search-select.directive';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, OnInit, signal } from '@angular/core';
import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { CustomerBasket, DailyOrderCounts, DataService, OrderPageRequest, OrderTabCounts } from '../../core/data/data.service';
import { Subscription } from 'rxjs';
import { BackendUserOption, Order, OrderItem, OrderPackingResult, OrderStatus } from '../../core/models';
import { AdminPhotoOrderService } from '../../core/services/admin-photo-order.service';
import { AppStateService } from '../../core/services/app-state.service';
import { AuthService } from '../../core/services/auth.service';
import { CatalogService } from '../../core/services/catalog.service';
import { ToastService } from '../../core/services/toast.service';
import { AutoRefreshService } from '../../core/services/auto-refresh.service';
import { assignedBookingLabel, filterAssignedOrders } from './assigned-orders.util';
import { orderStatusClass } from '../../core/utils/order-status.util';
import { isPendingOrder } from './pending-orders.util';
import { PaginationComponent } from '../../shared/pagination.component';
import { AssignmentPickerComponent } from './assignment-picker.component';
import { WorkStatusPickerComponent } from './work-status-picker.component';

type QueueTab = 'all' | 'new' | 'not-billed' | 'dispatched' | 'pending' | 'basket';
type SizeDisposition = 'ready' | 'pending';

/**
 * Orders list + detail. Customers see only their own orders; staff see all.
 * Customer order history never displays any monetary total.
 */
@Component({
  selector: 'app-orders',
  imports: [SearchSelectDirective, NgTemplateOutlet, PaginationComponent, AssignmentPickerComponent, WorkStatusPickerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './orders.component.html',
  styleUrls: ['./orders.component.scss', './orders-modal.component.scss', './orders-detail.component.scss'],
})
export class OrdersComponent implements OnInit {
  readonly orderStatusClass = orderStatusClass;
  readonly page = signal(0);
  readonly pageSize = 10;
  private readonly confirmDialog = inject(ConfirmDialogService);
  private readonly data = inject(DataService);
  private readonly appState = inject(AppStateService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly catalog = inject(CatalogService);
  private readonly toast = inject(ToastService);
  private readonly photoOrders = inject(AdminPhotoOrderService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly autoRefresh = inject(AutoRefreshService);
  private readonly document = inject(DOCUMENT);

  readonly loading = signal(true);
  readonly hasLoadedOrders = signal(false);
  readonly refreshingOrders = signal(false);
  readonly refreshError = signal(false);
  readonly dailyCounts = signal<DailyOrderCounts | null>(null);
  readonly dailyCountsError = signal(false);
  readonly tabCounts = signal<OrderTabCounts | null>(null);
  readonly remoteHasMore = signal(false);
  readonly remoteLoadingMore = signal(false);
  readonly remotePageError = signal(false);
  readonly customerBaskets = signal<CustomerBasket[]>([]);
  readonly expandedBasketProducts = signal<Set<number>>(new Set());
  readonly selectedBasket = signal<CustomerBasket | null>(null);
  toggleBasketProducts(customerId: number): void {
    this.expandedBasketProducts.update((current) => {
      const next = new Set(current);
      if (next.has(customerId)) next.delete(customerId); else next.add(customerId);
      return next;
    });
  }
  readonly basketsLoading = signal(false);
  readonly basketsError = signal(false);
  readonly basketsHasMore = signal(false);
  readonly basketsPage = signal(0);
  private basketGeneration = 0;
  private basketRequest?: Subscription;
  private remoteReady = signal(false);
  private remoteGeneration = 0;
  private remoteRequest?: Subscription;
  private remoteFilters: Pick<OrderPageRequest, 'status' | 'workStatus'>[] = [];
  private remoteFilterIndex = 0;
  private remoteNextPage = 0;
  readonly supportsOrderStatusUpdate = this.data.supportsOrderStatusUpdate;
  readonly error = signal<string | null>(null);
  readonly search = signal('');
  readonly customerStatusFilter = signal('');
  readonly categoryFilter = signal<'All' | 'A' | 'B' | 'C'>('All');
  readonly statusFilter = signal('');
  readonly workStatusFilter = signal('');
  readonly queueTab = signal<QueueTab>('new');
  readonly dashboardDate = signal('');
  readonly dashboardDateLabel = computed(() => {
    const date = this.dashboardDate();
    return date ? new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
  });
  readonly selected = signal<Order | null>(null);
  readonly previewImage = signal<{ src: string; alt: string } | null>(null);
  readonly showBill = signal(false);
  readonly billPreviewOrder = computed<Order | null>(() => {
    const basket = this.selectedBasket();
    if (!basket) return this.selected();
    return {
      id: basket.customerCode ? `BASKET-${basket.customerCode}` : `Customer #${basket.customerId}`,
      customerId: basket.customerId, customer: basket.customerName, customerCode: basket.customerCode,
      date: '—', status: 'Pending', createdBy: '',
      items: basket.items.map((item) => ({ ...item, adminRatePerPair: undefined, rows: item.rows.map((row) => ({ ...row, packedQuantityPairs: row.qty })) })),
    };
  });
  readonly detailLoading = signal(false);
  readonly detailError = signal('');
  private detailSession = 0;
  private packingChanged = false;
  readonly statusDraft = signal<OrderStatus>('Confirmed');
  readonly savingStatus = signal(false);
  readonly workStatusSavingId = signal<number | null>(null);
  readonly deletingOrderId = signal<number | null>(null);
  readonly statusError = signal<string | null>(null);
  readonly sizeDispositions = signal<Record<string, SizeDisposition>>({});
  readonly packedDrafts = signal<Record<string, number>>({});
  readonly packedErrors = signal<Record<string, boolean>>({});
  readonly editingPackingLineId = signal<number | null>(null);
  readonly orderDetailView = signal<'card' | 'table'>(this.readOrderDetailView());
  readonly hasPackedInputErrors = computed(() => Object.values(this.packedErrors()).some(Boolean));

  setOrderDetailView(view: 'card' | 'table'): void {
    if (this.hasPackedInputErrors() || this.savingPackingLineId() !== null) return;
    this.orderDetailView.set(view);
    try { this.document.defaultView?.localStorage.setItem('botoz.order-detail-view', view); } catch { /* Preference is optional. */ }
  }

  private readOrderDetailView(): 'card' | 'table' {
    try { return this.document.defaultView?.localStorage.getItem('botoz.order-detail-view') === 'table' ? 'table' : 'card'; }
    catch { return 'card'; }
  }

  editingLine(item: OrderItem): boolean { return !!item.apiId && this.editingPackingLineId() === item.apiId; }

  startPackingEdit(order: Order, item: OrderItem, lineIndex: number): void {
    if (!this.canEditPacking(order, item) || !item.apiId || this.editingPackingLineId() !== null || this.savingPackingLineId() !== null) return;
    // API responses may initialize new lines with zero packed pairs. Prefill
    // only an untouched open order; a saved zero can mean intentionally pending.
    const untouched = (order.rawWorkStatus ?? '').toUpperCase() === 'OPEN'
      && !this.linePackingResult(order, item)
      && item.rows.every((row) => (row.packedQuantityPairs ?? 0) === 0)
      && !this.hasPackingChoices(order, item, lineIndex);
    if (untouched) {
      this.packedDrafts.update((drafts) => {
        const next = { ...drafts };
        for (const row of item.rows) next[this.sizeDispositionKey(order, lineIndex, row.size)] = row.qty;
        return next;
      });
      this.sizeDispositions.update((drafts) => {
        const next = { ...drafts };
        for (const row of item.rows) next[this.sizeDispositionKey(order, lineIndex, row.size)] = row.qty > 0 ? 'ready' : 'pending';
        return next;
      });
    }
    this.editingPackingLineId.set(item.apiId);
  }

  cancelPackingEdit(order: Order, item: OrderItem, lineIndex: number): void {
    if (this.savingPackingLineId() !== null) return;
    const keys = item.rows.map((row) => this.sizeDispositionKey(order, lineIndex, row.size));
    this.packedDrafts.update((drafts) => { const next = { ...drafts }; for (const key of keys) delete next[key]; return next; });
    this.packedErrors.update((errors) => { const next = { ...errors }; for (const key of keys) delete next[key]; return next; });
    this.sizeDispositions.update((drafts) => { const next = { ...drafts }; for (const key of keys) delete next[key]; return next; });
    this.editingPackingLineId.set(null);
  }
  readonly packingResults = signal<Record<string, OrderPackingResult>>({});
  readonly savingPackingLineId = signal<number | null>(null);

  private readonly orders = signal<Order[]>([]);
  readonly backendUsers = signal<BackendUserOption[]>([]);
  readonly backendUsersError = signal(false);
  readonly backendUsersLoading = signal(false);
  readonly supportsExistingOrderAssignment = this.data.supportsExistingOrderAssignment;
  readonly assigningOrderId = signal<number | null>(null);
  readonly assignmentDrafts = signal<Record<string, number>>({});
  readonly openAssignmentPickerId = signal<string | null>(null);
  private ordersRequestInFlight = false;

  readonly isCustomer = computed(() => this.appState.role() === 'Customer');
  readonly isBackendUser = computed(() => this.appState.role() === 'Backend User');
  readonly canViewAdminRate = computed(() => ['Admin', 'Super Admin'].includes(this.appState.role()));
  readonly remoteQueue = computed(() => this.isNewOrdersView() && this.canViewAdminRate());

  isNewOrdersView(): boolean {
    return this.router.url.includes('/new-orders');
  }

  readonly filtered = computed<Order[]>(() => {
    const term = this.search().trim().toLowerCase();
    const status = this.customerStatusFilter();

    return this.orders().filter((o) => {
      // The API scopes this response to the authenticated customer's own orders.
      // Do not compare customer IDs here: login account IDs may differ from customer IDs.
      if (this.isCustomer() && status && this.customerOrderStatus(o) !== status) return false;
      if (!this.isCustomer() && this.isNewOrdersView() && o.status === 'Delivered') {
        return false;
      }
      if (!term) {
        return true;
      }
      const items = (o.items ?? [])
        .map((i) => `${i.productName ?? ''} ${i.code ?? ''}`)
        .join(' ');
      return `${o.id} ${o.customer} ${o.date} ${items}`.toLowerCase().includes(term);
    });
  });

  readonly customerStatuses = computed(() => [...new Set(this.orders().map((order) => this.customerOrderStatus(order)))].sort());

  customerOrderStatus(order: Order): string {
    const status = order.bookingStatus?.trim();
    return status ? status.toLowerCase().replace(/(^|[_\s-])\w/g, (letter) => letter.toUpperCase().replace(/[_-]/, ' ')) : 'Status unavailable';
  }

  readonly assignedStatuses = computed(() => [...new Set(['Booked', 'Pending', 'In Progress', ...filterAssignedOrders(this.orders(), '', '').map((order) => this.bookingLabel(order))])]);
  readonly assignedOrders = computed(() => filterAssignedOrders(this.orders(), this.search(), this.statusFilter()));

  readonly queueOrders = computed<Order[]>(() => {
    const tab = this.queueTab();
    const term = this.search().trim().toLowerCase();
    const category = this.categoryFilter();
    return this.orders().filter((order) => {
      if (this.dashboardDate() && order.date !== this.dashboardDateLabel()) return false;
      if (!this.remoteQueue() && !(this.dashboardDate() && tab === 'new') && !this.inQueue(order, tab)) return false;
      if (this.remoteQueue() && tab === 'not-billed' && this.inQueue(order, 'dispatched')) return false;
      if (this.statusFilter() && order.bookingStatus !== this.statusFilter()) return false;
      if (this.workStatusFilter() && order.rawWorkStatus !== this.workStatusFilter()) return false;
      const customer = this.catalog.customerById(order.customerId);
      if (category !== 'All' && (customer?.category ?? order.customerCategory) !== category) return false;
      if (!term || this.remoteQueue()) return true;
      const items = order.items.map((item) => `${item.productName} ${item.code}`).join(' ');
      return `${order.id} ${order.customer} ${order.date} ${items}`.toLowerCase().includes(term);
    }).sort((a, b) => {
      const rank = (order: Order): number => {
        const category = this.catalog.customerById(order.customerId)?.category ?? order.customerCategory;
        return category === 'A' ? 0 : category === 'B' ? 1 : category === 'C' ? 2 : 3;
      };
      const completed = (order: Order): number => ['Dispatched', 'Delivered'].includes(order.status) ? 1 : 0;
      return completed(a) - completed(b) || rank(a) - rank(b);
    });
  });

  readonly paginatedSource = computed(() => this.isNewOrdersView()
    ? this.isBackendUser() ? this.assignedOrders() : this.queueOrders()
    : this.filtered());
  readonly visibleOrders = computed(() => {
    const orders = this.paginatedSource();
    if (this.remoteQueue()) return orders;
    const page = Math.min(this.page(), Math.max(0, Math.ceil(orders.length / this.pageSize) - 1));
    return orders.slice(0, (page + 1) * this.pageSize);
  });

  constructor() {
    this.destroyRef.onDestroy(() => { this.remoteGeneration++; this.remoteRequest?.unsubscribe(); this.basketGeneration++; this.basketRequest?.unsubscribe(); });
    effect(() => {
      this.search(); this.customerStatusFilter(); this.categoryFilter();
      this.statusFilter(); this.workStatusFilter(); this.queueTab(); this.dashboardDate();
      this.page.set(0);
    });
    effect((onCleanup) => {
      if (!this.remoteReady() || !this.remoteQueue()) return;
      const tab = this.queueTab();
      const search = this.search().trim();
      const timer = setTimeout(() => this.startRemoteQueue(tab, search), search ? 300 : 0);
      onCleanup(() => clearTimeout(timer));
    });
    this.autoRefresh.start(
      this.destroyRef,
      () => this.refreshOrders(),
      () => (!this.remoteQueue() || (this.page() === 0 && !this.remoteLoadingMore() && this.queueTab() !== 'basket')) && !this.loading() && !this.selected() && !this.openAssignmentPickerId() && this.workStatusSavingId() === null
        && this.assigningOrderId() === null && this.deletingOrderId() === null,
    );
  }

  queueCount(tab: QueueTab): number | string {
    if (tab === 'basket') return this.tabCounts()?.customerBasket ?? '—';
    if (this.remoteQueue()) {
      const counts = this.tabCounts();
      if (!counts) return '—';
      return tab === 'all' ? counts.allOrders : tab === 'new' ? counts.assignTo : tab === 'not-billed' ? counts.notBilled : tab === 'dispatched' ? counts.dispatched : counts.pending;
    }
    return this.orders().filter((order) => (!this.dashboardDate() || order.date === this.dashboardDateLabel()) && ((this.dashboardDate() && tab === 'new') || this.inQueue(order, tab))).length;
  }

  selectQueue(tab: QueueTab): void {
    this.queueTab.set(tab);
  }

  private loadTabCounts(): void {
    this.data.getOrderTabCounts({ silent: true }).subscribe({ next: (counts) => this.tabCounts.set(counts), error: () => this.tabCounts.set(null) });
  }

  private startRemoteQueue(tab: QueueTab, search: string): void {
    this.remoteGeneration++;
    this.remoteRequest?.unsubscribe();
    this.remoteLoadingMore.set(false);
    this.remotePageError.set(false);
    this.page.set(0);
    this.orders.set([]);
    this.remoteFilters = tab === 'new' ? [{ workStatus: 'OPEN' }, { workStatus: 'ASSIGNED' }]
      : tab === 'not-billed' ? [{ status: 'COMPLETED' }, { workStatus: 'COMPLETED' }, { status: 'DONE' }, { workStatus: 'DONE' }]
      : tab === 'dispatched' ? [{ workStatus: 'DISPATCHED' }]
      : tab === 'pending' ? [{ status: 'PENDING' }] : [{}];
    this.remoteFilterIndex = 0;
    this.remoteNextPage = 0;
    this.remoteHasMore.set(tab !== 'basket');
    this.basketGeneration++;
    this.basketRequest?.unsubscribe();
    if (tab === 'basket') { this.loading.set(false); this.customerBaskets.set([]); this.basketsPage.set(0); this.loadCustomerBaskets(0, search); return; }
    this.loading.set(true);
    this.error.set(null);
    this.loadRemotePage(search);
  }

  private loadRemotePage(search: string): void {
    if (!this.remoteHasMore() || this.remoteLoadingMore()) return;
    const generation = this.remoteGeneration;
    const firstPage = this.loading();
    this.remoteLoadingMore.set(true);
    this.remotePageError.set(false);
    this.remoteRequest = this.data.getOrderPage({ page: this.remoteNextPage, size: this.pageSize, search, ...this.remoteFilters[this.remoteFilterIndex] }, { silent: true }).subscribe({
      next: (result) => {
        if (generation !== this.remoteGeneration) return;
        const existing = new Set(this.orders().map((order) => order.id));
        const additions = result.content.filter((order) => !existing.has(order.id));
        this.orders.update((orders) => [...orders, ...additions]);
        if (result.last) { this.remoteFilterIndex++; this.remoteNextPage = 0; } else this.remoteNextPage++;
        this.remoteHasMore.set(this.remoteFilterIndex < this.remoteFilters.length);
        this.remoteLoadingMore.set(false);
        this.hasLoadedOrders.set(true);
        if (additions.length === 0 && this.remoteHasMore()) { this.loadRemotePage(search); return; }
        this.loading.set(false);
        this.error.set(null);
      },
      error: () => {
        if (generation !== this.remoteGeneration) return;
        this.remoteLoadingMore.set(false);
        this.loading.set(false);
        if (firstPage && !this.orders().length) this.error.set('Could not load orders. Please try again.');
        else this.remotePageError.set(true);
      },
    });
  }

  nextRemotePage(nextPage: number): void {
    if (nextPage <= this.page() || this.remoteLoadingMore() || this.remotePageError()) return;
    this.page.set(nextPage);
    this.loadRemotePage(this.search().trim());
  }

  retryRemotePage(): void { this.loadRemotePage(this.search().trim()); }

  loadCustomerBaskets(page = 0, search = this.search().trim()): void {
    const generation = this.basketGeneration;
    this.basketsLoading.set(true);
    this.basketsError.set(false);
    this.basketRequest = this.data.getCustomerBaskets(page, this.pageSize, search).subscribe({
      next: (result) => {
        if (generation !== this.basketGeneration) return;
        this.customerBaskets.update((baskets) => page === 0 ? result.content : [...baskets, ...result.content.filter((basket) => !baskets.some((existing) => existing.customerId === basket.customerId))]);
        this.basketsPage.set(page);
        this.basketsHasMore.set(!result.last);
        this.basketsLoading.set(false);
      },
      error: () => { if (generation === this.basketGeneration) { this.basketsLoading.set(false); this.basketsError.set(true); } },
    });
  }

  nextBasketPage(page: number): void {
    if (page > this.basketsPage() && this.basketsHasMore() && !this.basketsLoading()) this.loadCustomerBaskets(page);
  }

  clearDashboardDate(): void {
    this.dashboardDate.set('');
    this.router.navigate([], { relativeTo: this.route, queryParams: { date: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  async updateWorkStatus(order: Order, value: string): Promise<void> {
    if (!this.canViewAdminRate() || !order.apiId || this.workStatusSavingId() !== null || (value !== 'NOT_BILLED' && value !== 'BILLED' && value !== 'DISPATCHED' && value !== 'CONFIRM')) return;
    if (value === 'DISPATCHED' && order.rawWorkStatus !== 'CONFIRM') { this.toast.error('Confirm ready before dispatch.'); return; }
    if (value === 'CONFIRM' && this.editingPackingLineId() !== null) { this.toast.error('Save or cancel your edits first.'); return; }
    if (order.rawWorkStatus === 'DISPATCHED' || order.status === 'Dispatched' || order.status === 'Delivered') {
      this.toast.error('Dispatched orders cannot be changed.');
      return;
    }
    if (value === order.rawWorkStatus) return;
    if (!await this.confirmDialog.confirm(`Mark order ${order.id} as ${this.statusOptionLabel(value)}?`)) return;
    this.workStatusSavingId.set(order.apiId);
    this.data.updateOrderWorkStatus(order.apiId, value).subscribe({
      next: (updated) => { const merge = (current: Order): Order => ({ ...current, ...updated, customer: updated.customer || current.customer, customerId: updated.customerId || current.customerId, date: updated.date || current.date, items: updated.items.length ? updated.items : current.items, rawWorkStatus: updated.rawWorkStatus || value }); this.orders.update((orders) => orders.map((item) => item.apiId === order.apiId ? merge(item) : item)); if (this.selected()?.apiId === order.apiId) this.selected.update((current) => current ? merge(current) : current); if (this.remoteQueue()) this.loadTabCounts(); this.workStatusSavingId.set(null); this.toast.success('Order status updated.'); },
      error: (error: unknown) => { this.workStatusSavingId.set(null); this.toast.error(error instanceof Error ? error.message : 'Could not update order status.'); },
    });
  }

  statusOptionLabel(value: string): string {
    if (value === 'NOT_BILLED') return 'Not Billed';
    return value.toLowerCase().replace(/(^|[_\s-])\w/g, (letter) => letter.toUpperCase().replace(/[_-]/, ' '));
  }

  notBilledStatusLabel(order: Order): string {
    const status = order.rawWorkStatus;
    return status ? this.statusOptionLabel(status) : 'Status unavailable';
  }

  customerMeta(order: Order): string {
    const customer = this.catalog.customerById(order.customerId);
    const code = order.customerCode || customer?.code;
    const category = order.customerCategory || customer?.category;
    if (code && category) return `${code} · Category ${category}`;
    if (code) return code;
    return customer ? `${customer.code} · Category ${customer.category}` : `Customer #${order.customerId}`;
  }

  customerLabel(order: Order): string {
    const station = (order.customerStation || this.catalog.customerById(order.customerId)?.station)?.trim();
    return station ? `${order.customer} (Station: ${station.toUpperCase()})` : order.customer;
  }

  assignmentLabel(order: Order): string {
    if (order.assignedUserId) {
      const user = this.backendUsers().find((item) => item.id === order.assignedUserId);
      return user ? `${user.fullName} · ${user.loginId}` : `Backend User #${order.assignedUserId}`;
    }
    return order.createdBy && order.createdBy !== 'API' ? order.createdBy : 'Unassigned';
  }

  assignmentSelection(order: Order): number {
    return this.assignmentDrafts()[order.id] ?? order.assignedUserId ?? 0;
  }

  setAssignmentPickerOpen(orderId: string, open: boolean): void {
    if (open) this.openAssignmentPickerId.set(orderId);
    else if (this.openAssignmentPickerId() === orderId) this.openAssignmentPickerId.set(null);
  }

  hasUnsavedAssignment(order: Order): boolean {
    return this.assignmentSelection(order) !== (order.assignedUserId ?? 0);
  }

  assignmentActionLabel(order: Order): string {
    const savedUserId = order.assignedUserId ?? 0;
    const selectedUserId = this.assignmentSelection(order);
    if (!selectedUserId && savedUserId) return 'Unassign';
    if (selectedUserId !== savedUserId) return 'Save assignment';
    return savedUserId ? 'Unassign' : 'Assign';
  }

  assignmentActionTitle(order: Order): string {
    const selectedUserId = this.assignmentSelection(order);
    if (this.hasUnsavedAssignment(order)) {
      return selectedUserId ? 'Save the selected backend user' : 'Remove this assignment';
    }
    return selectedUserId ? 'Remove this assignment' : 'Select a backend user first';
  }

  isBackendUserListed(id: number): boolean { return this.backendUsers().some((user) => user.id === id); }

  setAssignmentSelection(order: Order, userId: number): void {
    if (!this.canViewAdminRate()) return;
    this.assignmentDrafts.update((drafts) => ({ ...drafts, [order.id]: userId }));
  }

  stagePendingAssignment(order: Order, userId: number): void {
    if (!this.canViewAdminRate()) return;
    this.assignmentDrafts.update((drafts) => ({ ...drafts, [order.id]: userId }));
  }

  toggleAssignment(order: Order): void {
    if (order.assignedUserId && this.assignmentSelection(order) === order.assignedUserId) {
      this.assignmentDrafts.update((drafts) => ({ ...drafts, [order.id]: 0 }));
    }
    this.saveAssignment(order);
  }

  saveAssignment(order: Order): void {
    const id = order.apiId;
    const userId = this.assignmentSelection(order);
    if (!this.canViewAdminRate() || !this.supportsExistingOrderAssignment || !id || this.assigningOrderId() !== null) return;
    this.assigningOrderId.set(id);
    this.data.assignExistingOrder(id, userId).subscribe({
      next: () => this.data.getOrder(id).subscribe({
        next: (updated) => {
          this.assigningOrderId.set(null);
          this.orders.update((orders) => orders.map((item) => item.apiId === id ? {
            ...item, ...updated,
            customer: updated.customer || item.customer,
            customerId: updated.customerId || item.customerId,
            date: updated.date || item.date,
            items: updated.items.length ? updated.items : item.items,
          } : item));
          if ((updated.assignedUserId ?? 0) !== userId) {
            this.toast.error('The API did not confirm the selected assignment.');
            return;
          }
          if (this.selected()?.apiId === id) this.selected.update((current) => current ? {
            ...current, ...updated,
            customer: updated.customer || current.customer,
            customerId: updated.customerId || current.customerId,
            date: updated.date || current.date,
            items: updated.items.length ? updated.items : current.items,
          } : current);
          this.assignmentDrafts.update((drafts) => { const next = { ...drafts }; delete next[order.id]; return next; });
          if (this.remoteQueue()) this.loadTabCounts();
          this.toast.success(userId ? 'Order assigned.' : 'Order unassigned.');
        },
        error: () => { this.assigningOrderId.set(null); this.toast.error('Could not verify the assignment. Refresh the order before retrying.'); },
      }),
      error: (error: unknown) => { this.assigningOrderId.set(null); this.toast.error(error instanceof Error ? error.message : 'Could not update the assignment.'); },
    });
  }

  loadBackendUsers(): void {
    if (this.backendUsersLoading()) return;
    this.backendUsersLoading.set(true);
    this.backendUsersError.set(false);
    this.photoOrders.backendUsers().subscribe({
      next: (users) => { this.backendUsers.set(users); this.backendUsersLoading.set(false); },
      error: () => { this.backendUsersError.set(true); this.backendUsersLoading.set(false); },
    });
  }

  bookingLabel(order: Order): string {
    return assignedBookingLabel(order);
  }

  isSavedOrder(order: Order): boolean {
    return [order.bookingStatus, order.rawWorkStatus].some((status) => status?.trim().toUpperCase() === 'SAVE');
  }

  completeSavedOrder(order: Order): void {
    if (!this.isBackendUser() || !order.apiId || !this.isSavedOrder(order) || this.workStatusSavingId() !== null) return;
    this.workStatusSavingId.set(order.apiId);
    this.data.updateOrderWorkStatus(order.apiId, 'DONE').subscribe({
      next: (updated) => {
        this.workStatusSavingId.set(null);
        if (updated.rawWorkStatus && updated.rawWorkStatus !== 'DONE') {
          this.toast.error('The order was not marked as done.');
          this.loadAssignedOrders(false);
          return;
        }
        this.orders.update((orders) => orders.filter((item) => item.apiId !== order.apiId));
        this.toast.success('Order completed.');
        this.loadAssignedOrders(false);
      },
      error: (error: unknown) => {
        this.workStatusSavingId.set(null);
        this.toast.error(error instanceof Error ? error.message : 'Could not complete the order.');
      },
    });
  }

  workLabel(order: Order): string {
    return `Work: ${this.workStatusLabel(order)}`;
  }

  workStatusLabel(order: Order): string {
    const status = order.rawWorkStatus;
    return status ? this.statusOptionLabel(status) : 'Unavailable';
  }

  productBrand(item: OrderItem): string {
    return item.brand || this.catalog.products().find((product) => product.id === item.productId)?.brand || '—';
  }

  pendingBrands(order: Order): string {
    const brands = order.items.map((item) => this.productBrand(item)).filter((brand) => brand !== '—');
    return [...new Set(brands)].join(', ') || '—';
  }

  orderPairs(order: Order): number {
    return order.items.reduce((total, item) => total + item.total, 0);
  }

  productImage(item: OrderItem): string | null {
    const product = this.catalog.productById(item.productId);
    return product?.images.find((image) => image.active && !image.archived)?.src
      ?? product?.images.find((image) => !image.archived)?.src
      ?? null;
  }

  isSizeReady(order: Order, lineIndex: number, size: number): boolean {
    return this.sizeChoice(order, lineIndex, size) === 'ready';
  }

  isSizePending(order: Order, lineIndex: number, size: number): boolean {
    return this.sizeChoice(order, lineIndex, size) === 'pending';
  }

  private sizeChoice(order: Order, lineIndex: number, size: number): SizeDisposition | undefined {
    const draft = this.sizeDispositions()[this.sizeDispositionKey(order, lineIndex, size)];
    if (draft) return draft;
    const item = order.items[lineIndex];
    const saved = item?.apiId ? this.packingResults()[`${order.apiId}:${item.apiId}`]?.sizes.find((row) => row.size === String(size)) : undefined;
    if (saved) return saved.ready ? 'ready' : 'pending';
    const row = item?.rows.find((entry) => entry.size === size);
    if (row?.packedQuantityPairs != null && row.packedQuantityPairs > 0) return 'ready';
    if (row?.packedQuantityPairs === 0 && ((this.canViewAdminRate() && !!item && (this.editingLine(item) || item.rows.some((entry) => (entry.packedQuantityPairs ?? 0) > 0))) || ['DONE', 'COMPLETED', 'NOT_BOLLED', 'NOT_BILLED', 'BILLED', 'DISPATCHED'].includes(order.rawWorkStatus ?? ''))) return 'pending';
    return undefined;
  }

  canEditPacking(order: Order, item: OrderItem): boolean {
    const admin = this.canViewAdminRate();
    const backend = this.appState.role() === 'Backend User' && order.assignedUserId === this.auth.user()?.id && !['DONE', 'COMPLETED', 'NOT_BOLLED', 'NOT_BILLED', 'DISPATCHED'].includes(order.rawWorkStatus ?? '');
    const readOnlyQueue = this.isNewOrdersView() && (this.queueTab() === 'all' || this.queueTab() === 'dispatched');
    const dispatchedOrder = order.rawWorkStatus === 'DISPATCHED' || ['Dispatched', 'Delivered'].includes(order.status);
    return !readOnlyQueue && !dispatchedOrder && (admin || backend) && order.rawWorkStatus !== 'CONFIRM' && !!order.apiId && !!item.apiId && !this.detailLoading() && !this.detailError();
  }

  showReadOnlyPackingSummary(): boolean {
    return this.canViewAdminRate() && this.isNewOrdersView()
      && (this.queueTab() === 'dispatched' || this.queueTab() === 'all');
  }

  packedQuantity(order: Order, item: OrderItem, lineIndex: number, size: number): number {
    const row = item.rows.find((entry) => entry.size === size);
    return this.packedDrafts()[this.sizeDispositionKey(order, lineIndex, size)] ?? row?.packedQuantityPairs ?? 0;
  }

  displayedPackedQuantity(order: Order, item: OrderItem, lineIndex: number, size: number): number {
    if (this.canViewAdminRate()) return this.packedQuantity(order, item, lineIndex, size);
    const row = item.rows.find((entry) => entry.size === size);
    const choice = this.sizeDispositions()[this.sizeDispositionKey(order, lineIndex, size)];
    return choice ? (choice === 'ready' ? row?.qty ?? 0 : 0) : row?.packedQuantityPairs ?? 0;
  }

  setPackedQuantity(order: Order, lineIndex: number, size: number, value: string): void {
    // Keep the user's in-progress input independent from API state until Save.
    const quantity = value.trim() === '' ? NaN : Number(value);
    const row = order.items[lineIndex]?.rows.find((entry) => entry.size === size);
    if (!row) return;
    const key = this.sizeDispositionKey(order, lineIndex, size);
    // Admin may pack more than the original order quantity.
    // Previous limit: quantity > row.qty.
    const invalid = value.trim() === '' || !Number.isInteger(quantity) || quantity < 0;
    this.packedErrors.update((errors) => ({ ...errors, [key]: invalid }));
    if (invalid) return;
    this.packedDrafts.update((drafts) => ({ ...drafts, [key]: quantity }));
    this.sizeDispositions.update((drafts) => ({ ...drafts, [key]: quantity > 0 ? 'ready' : 'pending' }));
  }

  packedQuantityInvalid(order: Order, lineIndex: number, size: number): boolean {
    return !!this.packedErrors()[this.sizeDispositionKey(order, lineIndex, size)];
  }

  lineHasPackedErrors(order: Order, item: OrderItem, lineIndex: number): boolean {
    return item.rows.some((row) => this.packedQuantityInvalid(order, lineIndex, row.size));
  }

  hasPackingChoices(order: Order, item: OrderItem, lineIndex: number): boolean {
    return item.rows.some((row) => !!this.sizeChoice(order, lineIndex, row.size));
  }

  lineChoicesComplete(order: Order, item: OrderItem, lineIndex: number): boolean {
    return item.rows.length > 0 && item.rows.every((row) => !!this.sizeChoice(order, lineIndex, row.size));
  }

  lineHasUnsavedChoices(order: Order, item: OrderItem, lineIndex: number): boolean {
    return item.rows.some((row) => !!this.sizeDispositions()[this.sizeDispositionKey(order, lineIndex, row.size)]);
  }

  linePackingResult(order: Order, item: OrderItem): OrderPackingResult | undefined {
    return order.apiId && item.apiId ? this.packingResults()[`${order.apiId}:${item.apiId}`] : undefined;
  }

  finishPacking(order: Order, item: OrderItem, lineIndex: number): void {
    const orderId = order.apiId; const lineId = item.apiId;
    if (!orderId || !lineId || !this.canEditPacking(order, item) || !this.lineChoicesComplete(order, item, lineIndex) || this.lineHasPackedErrors(order, item, lineIndex) || this.savingPackingLineId() !== null) return;
    const sizes = item.rows.map((row) => {
      const key = this.sizeDispositionKey(order, lineIndex, row.size);
      if (this.canViewAdminRate()) {
        const packedQuantityPairs = this.packedDrafts()[key] ?? row.packedQuantityPairs ?? 0;
        return { size: String(row.size), ready: packedQuantityPairs > 0, packedQuantityPairs };
      }
      const ready = this.isSizeReady(order, lineIndex, row.size);
      return { size: String(row.size), ready, packedQuantityPairs: ready ? row.qty : 0 };
    });
    this.savingPackingLineId.set(lineId);
    this.data.updateOrderPacking(orderId, lineId, sizes, this.canViewAdminRate()).subscribe({
      next: (result) => {
        this.savingPackingLineId.set(null);
        if (Array.isArray(result.sizes) && result.sizes.length > 0 && sizes.some((size) => {
          const saved = result.sizes.find((row) => String(row.size) === size.size);
          return !saved || saved.ready !== size.ready;
        })) {
          this.toast.error('Some size selections were not saved. Please check and try again.');
          return;
        }
        this.editingPackingLineId.set(null);
        this.packingChanged = true;
        this.packingResults.update((all) => ({ ...all, [`${orderId}:${lineId}`]: result }));
        this.sizeDispositions.update((all) => {
          const next = { ...all };
          for (const row of item.rows) delete next[this.sizeDispositionKey(order, lineIndex, row.size)];
          return next;
        });
        this.packedDrafts.update((all) => { const next = { ...all }; for (const row of item.rows) delete next[this.sizeDispositionKey(order, lineIndex, row.size)]; return next; });
        const update = (current: Order): Order => ({ ...current, bookingStatus: result.orderStatus || current.bookingStatus, rawWorkStatus: result.orderWorkStatus || current.rawWorkStatus, items: current.items.map((line) => line.apiId === lineId ? { ...line, rows: line.rows.map((row) => ({ ...row, packedQuantityPairs: sizes.find((size) => size.size === String(row.size))?.packedQuantityPairs ?? row.packedQuantityPairs })) } : line) });
        this.orders.update((orders) => orders.map((current) => current.apiId === orderId ? update(current) : current));
        if (this.selected()?.apiId === orderId) this.selected.update((current) => current ? update(current) : current);
        this.toast.success('Packing decisions saved.');
      },
      error: (error: unknown) => { this.savingPackingLineId.set(null); this.toast.error(error instanceof Error ? error.message : 'Could not save packing decisions.'); },
    });
  }

  setSizeDisposition(order: Order, lineIndex: number, size: number, disposition: SizeDisposition): void {
    const key = this.sizeDispositionKey(order, lineIndex, size);
    this.sizeDispositions.update((current) => ({ ...current, [key]: disposition }));
    if (this.canViewAdminRate()) {
      const row = order.items[lineIndex]?.rows.find((entry) => entry.size === size);
      // Selecting the ready/pending marker changes disposition only. Admin-entered
      // packed quantities are independent and must not be silently replaced here.
      if (disposition === 'pending') {
        this.packedDrafts.update((drafts) => ({ ...drafts, [key]: 0 }));
      } else if ((this.packedDrafts()[key] ?? row?.packedQuantityPairs ?? 0) === 0 && row?.qty) {
        this.packedDrafts.update((drafts) => ({ ...drafts, [key]: row.qty }));
      }
    }
  }

  readyPairs(order: Order, item: OrderItem, lineIndex: number): number {
    return item.rows.reduce(
      (total, row) => total + (this.canViewAdminRate() ? this.packedQuantity(order, item, lineIndex, row.size) : this.sizeDispositions()[this.sizeDispositionKey(order, lineIndex, row.size)] || this.linePackingResult(order, item) ? (this.isSizeReady(order, lineIndex, row.size) ? row.qty : 0) : row.packedQuantityPairs ?? 0),
      0,
    );
  }

  pendingPairs(order: Order, item: OrderItem, lineIndex: number): number {
    return Math.max(0, item.total - this.readyPairs(order, item, lineIndex));
  }

  hasPackingProgress(order: Order, item: OrderItem, lineIndex: number): boolean {
    return this.hasPackingChoices(order, item, lineIndex) || item.rows.some((row) => row.packedQuantityPairs != null);
  }

  /** Read-only packing progress shown to customers. */
  customerPackedPairs(item: OrderItem): number {
    return item.rows.reduce((total, row) => total + Math.min(row.qty, Math.max(0, row.packedQuantityPairs ?? 0)), 0);
  }

  customerPendingPairs(item: OrderItem): number {
    return Math.max(0, item.total - this.customerPackedPairs(item));
  }

  customerOrderPackedPairs(order: Order): number {
    return order.items.reduce((total, item) => total + this.customerPackedPairs(item), 0);
  }

  customerOrderPendingPairs(order: Order): number {
    return Math.max(0, this.orderPairs(order) - this.customerOrderPackedPairs(order));
  }

  customerSizePackingClass(row: OrderItem['rows'][number]): 'ready' | 'partial' | 'pending' {
    const packed = Math.min(row.qty, Math.max(0, row.packedQuantityPairs ?? 0));
    if (packed >= row.qty && row.qty > 0) return 'ready';
    return packed > 0 ? 'partial' : 'pending';
  }

  billRows(order: Order): { item: OrderItem; sizes: { size: number; qty: number }[]; pairs: number }[] {
    return order.items.map((item, index) => {
      const sizes = item.rows.map((row) => ({ size: row.size, qty: this.canViewAdminRate() ? this.packedQuantity(order, item, index, row.size) : this.linePackingResult(order, item) || this.sizeDispositions()[this.sizeDispositionKey(order, index, row.size)] ? (this.isSizeReady(order, index, row.size) ? row.qty : 0) : row.packedQuantityPairs ?? 0 })).filter((row) => row.qty > 0);
      return { item, sizes, pairs: sizes.reduce((sum, row) => sum + row.qty, 0) };
    }).filter((line) => line.sizes.length > 0);
  }

  billTotal(order: Order): number { return this.billRows(order).reduce((total, line) => total + line.pairs, 0); }
  billPages(order: Order): ReturnType<OrdersComponent['billRows']>[] {
    const rows = this.billRows(order);
    return Array.from({ length: Math.ceil(rows.length / 20) }, (_, index) => rows.slice(index * 20, index * 20 + 20));
  }
  billPageTotal(page: ReturnType<OrdersComponent['billRows']>): number { return page.reduce((total, line) => total + line.pairs, 0); }
  billMrp(item: OrderItem): number | undefined { return this.catalog.productById(item.productId)?.mrp; }
  printBill(): void { window.print(); }

  lineWorkStatus(order: Order, item: OrderItem, lineIndex: number): string {
    const ready = this.readyPairs(order, item, lineIndex);
    if (!this.hasPackingChoices(order, item, lineIndex) && !item.rows.some((row) => row.packedQuantityPairs != null)) return 'Unavailable';
    if (ready === 0) return 'None ready';
    if (ready < item.total) return 'Partially ready';
    return 'Fully ready';
  }

  lineWorkStatusClass(order: Order, item: OrderItem, lineIndex: number): string {
    return this.lineWorkStatus(order, item, lineIndex) === 'In progress' ? 'blue' : '';
  }

  private sizeDispositionKey(order: Order, lineIndex: number, size: number): string {
    return `${order.id}:${lineIndex}:${size}`;
  }

  private inQueue(order: Order, tab: QueueTab): boolean {
    if (tab === 'basket') return false;
    if (tab === 'all') return true;
    if (tab === 'pending') return isPendingOrder(order);
    if (isPendingOrder(order)) return false;
    const dispatched = ['Dispatched', 'Delivered'].includes(order.status) || /DISPATCH|DELIVER/.test(order.bookingStatus ?? '') || order.rawWorkStatus === 'DISPATCHED';
    const done = ['DONE', 'COMPLETED', 'NOT_BOLLED', 'NOT_BILLED', 'BILLED', 'CONFIRM'].includes(order.rawWorkStatus ?? '') || ['DONE', 'COMPLETED'].includes(order.bookingStatus ?? '');
    if (tab === 'new') return !dispatched && !done && order.status !== 'Processing';
    if (tab === 'not-billed') return !dispatched && (done || order.status === 'Processing');
    if (tab === 'dispatched') return dispatched;
    return false;
  }

  ngOnInit(): void {
    const tab = this.route.snapshot.queryParamMap.get('tab');
    if (this.isNewOrdersView() && (tab === 'all' || tab === 'new' || tab === 'pending' || tab === 'dispatched' || tab === 'not-billed')) this.queueTab.set(tab);
    const date = this.route.snapshot.queryParamMap.get('date') ?? '';
    if (this.isNewOrdersView() && /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(new Date(`${date}T00:00:00`).getTime())) this.dashboardDate.set(date);
    if (this.isBackendUser()) {
      this.loadAssignedOrders();
      return;
    }
    // The order-list response already includes the customer and product-line
    // information needed by the queue. Product images and MRP are only used in
    // an opened order, so loading the catalogue here would make every New Orders
    // visit issue two unnecessary requests (products + customers).
    if (this.remoteQueue()) {
      this.loadTabCounts();
      this.remoteReady.set(true);
      const linkedOrderId = Number(this.route.snapshot.queryParamMap.get('orderId'));
      if (linkedOrderId > 0) this.data.getOrder(linkedOrderId).subscribe({ next: (order) => this.open(order), error: () => this.toast.error('Could not load the requested order.') });
    }
    else this.loadOrders(true, true);
    if (this.canViewAdminRate()) {
      this.loadBackendUsers();
      if (this.isNewOrdersView()) this.loadDailyCounts();
    }
  }

  loadDailyCounts(): void {
    this.data.getDailyOrderCounts({ silent: true }).subscribe({
      next: (counts) => {
        if (!counts?.today || !counts.yesterday || !counts.dayBeforeYesterday) { this.dailyCountsError.set(true); return; }
        this.dailyCounts.set(counts);
        this.dailyCountsError.set(false);
      },
      error: () => this.dailyCountsError.set(true),
    });
  }

  /** Refreshes the visible queue without a browser reload or loading flicker. */
  private refreshOrders(): void {
    if (this.remoteQueue()) {
      this.loadTabCounts();
      this.loadDailyCounts();
      this.startRemoteQueue(this.queueTab(), this.search().trim());
      return;
    }
    if (this.isBackendUser()) {
      this.loadAssignedOrders(false);
      return;
    }
    this.loadOrders(false);
    if (this.isNewOrdersView() && this.canViewAdminRate()) this.loadDailyCounts();
  }

  retryOrders(): void {
    if (this.remoteQueue()) { this.startRemoteQueue(this.queueTab(), this.search().trim()); return; }
    if (this.isBackendUser()) this.loadAssignedOrders(!this.hasLoadedOrders());
    else this.loadOrders(!this.hasLoadedOrders());
  }

  private loadOrders(showLoading = true, openLinkedOrder = false): void {
    if (this.ordersRequestInFlight) return;
    this.ordersRequestInFlight = true;
    this.refreshingOrders.set(true);
    if (showLoading) {
      this.loading.set(true);
      this.error.set(null);
    }
    this.data.getOrders({ silent: !showLoading }).subscribe({
      next: (orders) => {
        this.orders.set(orders);
        this.hasLoadedOrders.set(true);
        this.error.set(null);
        this.refreshError.set(false);
        this.loading.set(false);
        this.ordersRequestInFlight = false;
        this.refreshingOrders.set(false);
        const orderId = openLinkedOrder ? Number(this.route.snapshot.queryParamMap.get('orderId')) : 0;
        if (orderId > 0) {
          const order = orders.find((item) => item.apiId === orderId);
          if (order) this.open(order);
          else this.toast.error('Could not find the requested order.');
        }
      },
      error: (error: unknown) => {
        this.ordersRequestInFlight = false;
        this.refreshingOrders.set(false);
        this.loading.set(false);
        if (!this.hasLoadedOrders()) {
          this.error.set(error instanceof Error && error.message === 'Order data was not returned. Please try again.'
            ? error.message : 'Could not load orders. Please try again.');
        } else this.refreshError.set(true);
      },
    });
  }

  loadAssignedOrders(showLoading = true): void {
    if (this.ordersRequestInFlight) return;
    this.ordersRequestInFlight = true;
    this.refreshingOrders.set(true);
    if (showLoading) {
      this.loading.set(true);
      this.error.set(null);
    }
    this.data.getAssignedOrders({ silent: !showLoading }).subscribe({
      next: (orders) => {
        this.orders.set(orders);
        this.hasLoadedOrders.set(true);
        this.error.set(null);
        this.refreshError.set(false);
        this.ordersRequestInFlight = false;
        this.refreshingOrders.set(false);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.ordersRequestInFlight = false;
        this.refreshingOrders.set(false);
        this.loading.set(false);
        if (!this.hasLoadedOrders()) {
          this.error.set(error instanceof Error && error.message === 'Order data was not returned. Please try again.'
            ? error.message : 'Could not load assigned orders. Please try again.');
        } else this.refreshError.set(true);
      },
    });
  }

  async deleteOrder(order: Order): Promise<void> {
    if (!this.canViewAdminRate() || !['new', 'pending'].includes(this.queueTab()) || !order.apiId || this.deletingOrderId() !== null) return;
    if (!await this.confirmDialog.confirm(`Permanently delete order ${order.id}?`)) return;
    const id = order.apiId;
    this.deletingOrderId.set(id);
    this.data.deleteOrder(id).subscribe({
      next: () => {
        this.orders.update((orders) => orders.filter((item) => item.apiId !== id));
        if (this.selected()?.apiId === id) this.selected.set(null);
        this.deletingOrderId.set(null);
        if (this.remoteQueue()) this.loadTabCounts();
        this.toast.success(`Order ${order.id} deleted.`);
      },
      error: (error: unknown) => {
        this.deletingOrderId.set(null);
        this.toast.error(error instanceof Error ? error.message : 'Could not delete the order.');
      },
    });
  }

  distribution(item: OrderItem): string {
    return item.rows.map((r) => `${r.size}: ${r.qty}`).join(' · ');
  }

  typeLabel(item: OrderItem): string {
    return item.mode === 'carton'
      ? `${item.cartons} carton(s) · ${item.packingName}`
      : 'Size-wise';
  }

  open(order: Order): void {
    const session = ++this.detailSession;
    this.packingChanged = false;
    this.selected.set(order);
    this.detailError.set('');
    this.detailLoading.set(false);
    this.sizeDispositions.set({});
    this.packedDrafts.set({});
    this.packedErrors.set({});
    this.editingPackingLineId.set(null);
    this.statusDraft.set(order.status);
    this.statusError.set(null);
    // Load product-only enrichment (images, brand fallback and bill MRP) on
    // demand. It is not needed for the New Orders list itself.
    if (!this.catalog.products().length) this.catalog.loadProducts();
    if (!order.apiId || this.isCustomer() || this.isBackendUser()) return;
    this.detailLoading.set(true);
    this.data.getOrder(order.apiId).subscribe({
      next: (details) => {
        if (session !== this.detailSession) return;
        this.selected.set({ ...details, items: details.items.map((item) => {
          const listed = order.items.find((line) => line.apiId != null && line.apiId === item.apiId);
          return { ...item, adminRatePerPair: item.adminRatePerPair ?? listed?.adminRatePerPair };
        }) });
        this.detailLoading.set(false);
      },
      error: () => {
        if (session !== this.detailSession) return;
        this.detailLoading.set(false);
        this.detailError.set('Could not load full order details. Please reopen the order to retry.');
      },
    });
  }

  close(): void {
    if (this.savingPackingLineId() !== null || (this.queueTab() === 'pending' && this.assigningOrderId() !== null)) return;
    const selected = this.selected();
    if (this.queueTab() === 'pending' && selected) this.assignmentDrafts.update((drafts) => {
      const next = { ...drafts }; delete next[selected.id]; return next;
    });
    this.detailSession++;
    this.detailLoading.set(false);
    this.showBill.set(false);
    this.selected.set(null);
    if (this.isBackendUser() && this.packingChanged) {
      this.packingChanged = false;
      this.loadAssignedOrders();
    }
  }

  saveStatus(): void {
    const order = this.selected();
    if (!order || this.isCustomer() || !this.supportsOrderStatusUpdate || this.savingStatus()) {
      return;
    }

    this.statusError.set(null);
    this.savingStatus.set(true);
    this.data.updateOrderStatus(order.id, this.statusDraft()).subscribe({
      next: (updated) => {
        this.orders.update((orders) => orders.map((item) => item.id === updated.id ? updated : item));
        this.selected.set(updated);
        this.savingStatus.set(false);
        this.toast.success('Order status updated successfully.');
      },
      error: () => {
        this.savingStatus.set(false);
        this.statusError.set('Could not update the order status. Please try again.');
        this.toast.error('Could not update the order status. Please try again.');
      },
    });
  }

  newOrder(): void {
    if (this.isCustomer()) {
      this.router.navigate(['/app', 'products']);
      return;
    }
    this.router.navigate(['/app', 'products'], { queryParams: { createOrder: '1' } });
  }
}
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
