import { SearchSelectDirective } from '../../shared/search-select.directive';
import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { forkJoin, Subscription } from 'rxjs';
import { DataService } from '../../core/data/data.service';
import { Customer, Order, OrderItem } from '../../core/models';
import { orderStatusClass } from '../../core/utils/order-status.util';
import { CatalogService } from '../../core/services/catalog.service';
import { ToastService } from '../../core/services/toast.service';
import { PaginationComponent } from '../../shared/pagination.component';

interface HistoryRow {
  order: Order;
  assignedTo: string;
  station: string;
}

interface MonthGroup {
  label: string; // e.g. "October 2026"
  year: number;
  month: number; // 0-11
  rows: HistoryRow[];
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/**
 * Order History (Admin / Super Admin). A read-only, month-grouped archive of
 * orders. A year+month selector jumps to a specific month; the page shows the
 * selected ("current") month and the one before it, plus a free-text search.
 */
@Component({
  selector: 'app-order-history',
  imports: [SearchSelectDirective, NgTemplateOutlet, PaginationComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './order-history.component.html',
  styleUrl: './order-history.component.scss',
})
export class OrderHistoryComponent implements OnInit {
  private readonly data = inject(DataService);
  private readonly catalog = inject(CatalogService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private historyRequest: Subscription | null = null;
  private currentRequest: Subscription | null = null;
  private previousRequest: Subscription | null = null;

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly search = signal('');
  readonly selected = signal<Order | null>(null);
  readonly currentPage = signal(0);
  readonly previousPage = signal(0);
  readonly pageSize = 20;
  readonly currentHasMore = signal(true);
  readonly previousHasMore = signal(true);
  readonly currentLoadingMore = signal(false);
  readonly previousLoadingMore = signal(false);
  readonly currentPageError = signal(false);
  readonly previousPageError = signal(false);

  pageRows(rows: HistoryRow[], page: number): HistoryRow[] {
    const index = Math.min(page, Math.max(0, Math.ceil(rows.length / this.pageSize) - 1));
    return rows.slice(0, (index + 1) * this.pageSize);
  }

  setSearch(value: string): void {
    this.search.set(value);
    if (value.trim() || (!this.currentHasMore() && !this.previousHasMore())) {
      this.currentPage.set(0);
      this.previousPage.set(0);
    }
    if (value.trim() && (this.currentHasMore() || this.previousHasMore()) && !this.loading()) this.loadAllHistory();
  }

  private readonly orders = signal<Order[]>([]);

  readonly months = MONTHS;

  // Selector state — defaults to the current real month.
  private readonly now = new Date();
  readonly selYear = signal<number>(this.now.getFullYear());
  readonly selMonth = signal<number>(this.now.getMonth());
  // The month actually being viewed (applied via the button).
  readonly viewYear = signal<number>(this.now.getFullYear());
  readonly viewMonth = signal<number>(this.now.getMonth());

  /** Years available in the selector (a small window around now). */
  readonly years = computed<number[]>(() => {
    const y = this.now.getFullYear();
    return [y + 1, y, y - 1, y - 2];
  });

  private parseOrderDate(order: Order): { year: number; month: number } | null {
    const m = /^(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})$/.exec(order.date);
    if (!m) {
      return null;
    }
    const month = new Date(`${m[2]} 1, ${m[3]}`).getMonth();
    if (Number.isNaN(month)) {
      return null;
    }
    return { year: Number(m[3]), month };
  }

  private customerStation(customerId: number): string {
    const c: Customer | undefined = this.catalog.customerById(customerId);
    if (!c) {
      return '';
    }
    // Derive a simple "station" label from the address (town/area), matching
    // the prototype's "(Station: X)" convention.
    const parts = c.address.split(',').map((p) => p.trim());
    return parts[parts.length - 1] || '';
  }

  private toRow(order: Order): HistoryRow {
    return {
      order,
      assignedTo: order.assignedUserId ? `Backend User #${order.assignedUserId}` : 'Unassigned',
      station: order.customerStation || this.customerStation(order.customerId),
    };
  }

  private groupFor(year: number, month: number, label: string): MonthGroup {
    const term = this.search().trim().toLowerCase();
    const rows = this.orders()
      .filter((o) => {
        const d = this.parseOrderDate(o);
        return d && d.year === year && d.month === month;
      })
      .filter((o) => {
        if (!term) {
          return true;
        }
        const items = (o.items ?? []).map((i) => `${i.productName ?? ''} ${i.code ?? ''}`).join(' ');
        return `${o.id} ${o.customer} ${o.date} ${items}`.toLowerCase().includes(term);
      })
      .map((o) => this.toRow(o));
    return { label, year, month, rows };
  }

  readonly currentGroup = computed<MonthGroup>(() => {
    const y = this.viewYear();
    const m = this.viewMonth();
    return this.groupFor(y, m, `${MONTHS[m]} ${y}`);
  });

  readonly previousGroup = computed<MonthGroup>(() => {
    let y = this.viewYear();
    let m = this.viewMonth() - 1;
    if (m < 0) {
      m = 11;
      y -= 1;
    }
    return this.groupFor(y, m, `${MONTHS[m]} ${y}`);
  });

  ngOnInit(): void {
    this.catalog.loadCustomers();
    this.destroyRef.onDestroy(() => { this.historyRequest?.unsubscribe(); this.currentRequest?.unsubscribe(); this.previousRequest?.unsubscribe(); });
    this.loadHistory();
  }

  loadHistory(): void {
    if (this.search().trim()) { this.loadAllHistory(); return; }
    this.historyRequest?.unsubscribe();
    this.currentRequest?.unsubscribe();
    this.previousRequest?.unsubscribe();
    this.currentLoadingMore.set(false); this.previousLoadingMore.set(false);
    this.currentPageError.set(false); this.previousPageError.set(false);
    this.currentPage.set(0); this.previousPage.set(0);
    this.loading.set(true);
    this.error.set(null);
    const year = this.viewYear();
    const month = this.viewMonth();
    const previousYear = month === 0 ? year - 1 : year;
    const previousMonth = month === 0 ? 12 : month;
    this.historyRequest = forkJoin({
      current: this.data.getOrderHistoryPage(year, month + 1, 0, this.pageSize),
      previous: this.data.getOrderHistoryPage(previousYear, previousMonth, 0, this.pageSize),
    }).subscribe({
      next: ({ current, previous }) => {
        this.orders.set([...current.content, ...previous.content]);
        this.currentHasMore.set(!current.last); this.previousHasMore.set(!previous.last);
        if (this.search().trim() && (!current.last || !previous.last)) { this.loadAllHistory(); return; }
        this.loading.set(false);
      },
      error: () => {
        this.error.set('Could not load order history.');
        this.loading.set(false);
      },
    });
  }

  private loadAllHistory(): void {
    this.historyRequest?.unsubscribe(); this.currentRequest?.unsubscribe(); this.previousRequest?.unsubscribe();
    this.currentLoadingMore.set(false); this.previousLoadingMore.set(false);
    this.loading.set(true); this.error.set(null);
    const year = this.viewYear(), month = this.viewMonth();
    this.historyRequest = forkJoin({ current: this.data.getOrderHistory(year, month + 1), previous: this.data.getOrderHistory(month === 0 ? year - 1 : year, month === 0 ? 12 : month) }).subscribe({
      next: ({ current, previous }) => { this.orders.set([...current, ...previous]); this.currentHasMore.set(false); this.previousHasMore.set(false); this.currentPageError.set(false); this.previousPageError.set(false); this.loading.set(false); },
      error: () => { this.error.set('Could not load order history.'); this.loading.set(false); },
    });
  }

  nextHistoryPage(which: 'current' | 'previous', page: number): void {
    const current = which === 'current';
    const pageSignal = current ? this.currentPage : this.previousPage;
    const hasMore = current ? this.currentHasMore : this.previousHasMore;
    const loading = current ? this.currentLoadingMore : this.previousLoadingMore;
    const error = current ? this.currentPageError : this.previousPageError;
    if (page <= pageSignal() || !hasMore() || loading()) return;
    loading.set(true); error.set(false);
    const month = this.viewMonth(), year = this.viewYear();
    const request = this.data.getOrderHistoryPage(current ? year : month === 0 ? year - 1 : year, current ? month + 1 : month === 0 ? 12 : month, page, this.pageSize).subscribe({
      next: (result) => {
        this.orders.update((rows) => { const ids = new Set(rows.map((row) => row.id)); return [...rows, ...result.content.filter((row) => !ids.has(row.id))]; });
        pageSignal.set(page); hasMore.set(!result.last); loading.set(false);
      },
      error: () => { error.set(true); loading.set(false); },
    });
    if (current) this.currentRequest = request; else this.previousRequest = request;
  }

  applySelection(): void {
    this.currentPage.set(0);
    this.previousPage.set(0);
    const changed = this.viewYear() !== this.selYear() || this.viewMonth() !== this.selMonth();
    this.viewYear.set(this.selYear());
    this.viewMonth.set(this.selMonth());
    if (changed || this.error()) this.loadHistory();
    this.toast.show(`Showing ${MONTHS[this.selMonth()]} ${this.selYear()}`);
  }

  onYear(value: string): void {
    this.selYear.set(Number(value));
  }

  onMonth(value: string): void {
    this.selMonth.set(Number(value));
  }

  orderStatus(order: Order): string {
    const status = order.bookingStatus?.trim();
    return status ? status.toLowerCase().replace(/(^|[_\s-])\w/g, (letter) => letter.toUpperCase().replace(/[_-]/, ' ')) : 'Status unavailable';
  }

  statusClass(status: string): string {
    return orderStatusClass(status);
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
    this.selected.set(order);
  }

  close(): void {
    this.selected.set(null);
  }
}
