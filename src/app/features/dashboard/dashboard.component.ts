import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { forkJoin } from 'rxjs';
import { DailyOrderCounts, DataService } from '../../core/data/data.service';
import { Order, Staff } from '../../core/models';
import { AppStateService } from '../../core/services/app-state.service';
import { Router } from '@angular/router';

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
  imports: [],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss',
})
export class DashboardComponent {
  private readonly data = inject(DataService);
  private readonly appState = inject(AppStateService);
  private readonly router = inject(Router);
  openOrders(date: string): void {
    this.router.navigate(['/app', 'new-orders'], { queryParams: { date } });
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
  private readonly staff = signal<Staff[]>([]);

  readonly stats = computed<StatCard[]>(() => {
    const orders = this.orders();
    const todayKey = this.dayKey(new Date());
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yKey = this.dayKey(yesterday);

    const todayCount = orders.filter((o) => this.orderDayKey(o) === todayKey).length;
    const yesterdayCount = orders.filter((o) => this.orderDayKey(o) === yKey).length;
    const pendingCount = orders.filter(
      (o) => o.status === 'Pending' || o.status === 'Confirmed',
    ).length;
    const dispatchedCount = orders.filter((o) => o.status === 'Dispatched').length;
    const backendUsers = this.staff().filter(
      (s) => s.role === 'Backend User' && s.active,
    ).length;

    return [
      { label: 'Today orders', value: todayCount, foot: 'Orders placed today', icon: '≡' },
      {
        label: 'Yesterday orders',
        value: yesterdayCount,
        foot: 'Orders placed yesterday',
        icon: '◷',
      },
      {
        label: 'Open orders',
        value: pendingCount,
        foot: 'Awaiting fulfilment',
        icon: '…',
      },
      {
        label: 'Dispatched',
        value: dispatchedCount,
        foot: 'Orders dispatched',
        icon: '✓',
      },
      {
        label: 'Active backend users',
        value: backendUsers,
        foot: 'Currently active',
        icon: '♧',
      },
    ];
  });

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    if (this.isAdmin()) {
      this.data.getDailyOrderCounts().subscribe({
        next: (counts) => {
          if (!counts?.today || !counts.yesterday || !counts.dayBeforeYesterday) {
            this.error.set('Dashboard data is incomplete. Please try again.');
          } else {
            this.dailyCounts.set(counts);
          }
          this.loading.set(false);
        },
        error: () => {
          this.error.set('Could not load dashboard data.');
          this.loading.set(false);
        },
      });
      return;
    }
    forkJoin({
      orders: this.data.getOrders(),
      staff: this.data.getStaff(),
    }).subscribe({
      next: ({ orders, staff }) => {
        this.orders.set(orders);
        this.staff.set(staff);
        this.loading.set(false);
      },
      error: () => {
        this.error.set('Could not load dashboard data.');
        this.loading.set(false);
      },
    });
  }

  private dayKey(d: Date): string {
    return [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, '0'),
      String(d.getDate()).padStart(2, '0'),
    ].join('-');
  }

  /** Parse the prototype's "11 Oct 2026" date format into a day key. */
  private orderDayKey(order: Order): string {
    const match = /^(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})$/.exec(order.date);
    if (!match) {
      return '';
    }
    const month = new Date(`${match[2]} 1, ${match[3]}`).getMonth();
    if (Number.isNaN(month)) {
      return '';
    }
    return this.dayKey(new Date(Number(match[3]), month, Number(match[1])));
  }
}
