import { SearchSelectDirective } from '../../shared/search-select.directive';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { DailyOrderCounts, DataService } from '../../core/data/data.service';
import { Order } from '../../core/models';
import { AppStateService } from '../../core/services/app-state.service';
import { Router } from '@angular/router';
import { AutoRefreshService } from '../../core/services/auto-refresh.service';

interface StatCard {
  label: string;
  value: number;
  foot: string;
  icon: string;
}

/**
 * Dashboard: daily order & dispatch summary. Proves the full data pipeline
 * (DataService -> component signals -> template) end to end.
 */
@Component({
  selector: 'app-dashboard',
  imports: [SearchSelectDirective, ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss',
})
export class DashboardComponent {
  private readonly data = inject(DataService);
  private readonly appState = inject(AppStateService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly autoRefresh = inject(AutoRefreshService);
  private requestInFlight = false;
  openOrders(date: string): void {
    this.router.navigate(['/app', 'new-orders'], { queryParams: { date } });
  }
  openMetric(kind: string): void {
    if (!this.canViewOrders()) return;
    const tab = kind === 'pending' ? 'pending' : kind === 'dispatched' ? 'dispatched' : 'new';
    this.router.navigate(['/app', 'new-orders'], { queryParams: { tab } });
  }
  readonly isAdmin = computed(() => ['Admin', 'Super Admin'].includes(this.appState.role()));
  readonly dailyCounts = signal<DailyOrderCounts | null>(null);
  readonly days = computed(() => {
    const counts = this.dailyCounts();
    return counts ? [counts.today, counts.yesterday, counts.dayBeforeYesterday] : [];
  });

  readonly canViewOrders = computed(() => this.appState.canAccessMenu('New Orders'));
  readonly totals = computed(() => this.days().reduce((total, day) => ({
    orders: total.orders + day.totalOrders,
    pending: total.pending + day.pendingOrders,
    progress: total.progress + day.inProgressOrders,
    dispatched: total.dispatched + day.dispatchedOrders,
  }), { orders: 0, pending: 0, progress: 0, dispatched: 0 }));
  readonly metrics = computed(() => {
    const totals = this.totals();
    return [
      { label: 'Total orders', value: totals.orders, kind: 'total' },
      { label: 'Pending', value: totals.pending, kind: 'pending' },
      { label: 'In progress', value: totals.progress, kind: 'progress' },
      { label: 'Dispatched', value: totals.dispatched, kind: 'dispatched' },
    ];
  });
  readonly statusTotal = computed(() => this.totals().pending + this.totals().progress + this.totals().dispatched);
  readonly chartSegments = computed(() => {
    const totals = this.totals();
    const values = [totals.pending, totals.progress, totals.dispatched];
    const sum = this.statusTotal();
    let offset = 0;
    return values.map((value, index) => {
      const length = sum ? value / sum * 100 : 0;
      const segment = { kind: ['pending', 'progress', 'dispatched'][index], length, offset };
      offset += length;
      return segment;
    });
  });
  readonly actions = computed(() => [
    { label: 'Create order', description: 'Start a customer order', icon: '+', path: '/app/products', query: { createOrder: '1' }, menu: 'Products' },
    { label: 'View products', description: 'Browse the catalogue', icon: '▦', path: '/app/products', query: {}, menu: 'Products' },
    { label: 'Photo order', description: 'Review picture requests', icon: '▧', path: '/app/photo-order', query: {}, menu: 'Photo Order' },
    { label: 'Order history', description: 'See previous orders', icon: '◷', path: '/app/order-history', query: {}, menu: 'Order History' },
  ].filter((action) => this.appState.canAccessMenu(action.menu)));

  openAction(path: string, query: { createOrder?: string }): void {
    this.router.navigate([path], { queryParams: query });
  }

  segmentWidth(value: number, total: number, statusTotal: number): number {
    const denominator = Math.max(total, statusTotal);
    return denominator > 0 ? Math.max(0, value) / denominator * 100 : 0;
  }

  displayLabel(label: string, fallback: string): string {
    const text = label?.trim();
    if (!text) return fallback;
    return text.toLowerCase().replace(/[_-]+/g, ' ').replace(/^\w/, (letter) => letter.toUpperCase());
  }

  displayDate(date: string): string {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) return date || '';
    const parsed = new Date(`${date}T00:00:00Z`);
    return Number.isNaN(parsed.getTime()) ? date : new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(parsed);
  }

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

  private readonly orders = signal<Order[]>([]);

  readonly stats = computed<StatCard[]>(() => {
    const orders = this.orders();
    const bookingCount = (status: string) => orders.filter((order) => order.bookingStatus === status).length;

    return [
      { label: 'Assigned orders', value: orders.length, foot: 'Orders assigned to you', icon: '≡' },
      { label: 'Booked', value: bookingCount('BOOKED'), foot: 'Assigned orders', icon: '◷' },
      { label: 'Pending', value: bookingCount('PENDING'), foot: 'Assigned orders', icon: '…' },
      { label: 'In progress', value: bookingCount('IN_PROGRESS'), foot: 'Assigned orders', icon: '↻' },
    ];
  });

  constructor() {
    this.load();
    this.autoRefresh.start(
      this.destroyRef,
      () => this.load(false),
      () => !this.loading() && !this.requestInFlight,
    );
  }

  load(showLoading = true): void {
    if (this.requestInFlight) return;
    this.requestInFlight = true;
    if (showLoading) {
      this.loading.set(true);
      this.error.set(null);
    }
    if (this.isAdmin()) {
      this.data.getDailyOrderCounts({ silent: !showLoading }).subscribe({
        next: (counts) => {
          this.requestInFlight = false;
          if (!counts?.today || !counts.yesterday || !counts.dayBeforeYesterday) {
            if (showLoading) this.error.set('Dashboard data is incomplete. Please try again.');
          } else {
            this.dailyCounts.set(counts);
          }
          this.loading.set(false);
        },
        error: () => {
          this.requestInFlight = false;
          if (showLoading) {
            this.error.set('Could not load dashboard data.');
            this.loading.set(false);
          }
        },
      });
      return;
    }
    this.data.getAssignedOrders({ silent: !showLoading }).subscribe({
      next: (orders) => {
        this.orders.set(orders);
        this.requestInFlight = false;
        this.loading.set(false);
      },
      error: () => {
        this.requestInFlight = false;
        if (showLoading) {
          this.error.set('Could not load dashboard data.');
          this.loading.set(false);
        }
      },
    });
  }

}
