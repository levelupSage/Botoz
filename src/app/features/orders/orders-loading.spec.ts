import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { of, Subject } from 'rxjs';
import { DailyOrderCounts, DataService } from '../../core/data/data.service';
import { Order } from '../../core/models';
import { AdminPhotoOrderService } from '../../core/services/admin-photo-order.service';
import { AppStateService } from '../../core/services/app-state.service';
import { AuthService } from '../../core/services/auth.service';
import { AutoRefreshService } from '../../core/services/auto-refresh.service';
import { BasketService } from '../../core/services/basket.service';
import { CatalogService } from '../../core/services/catalog.service';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { ToastService } from '../../core/services/toast.service';
import { OrdersComponent } from './orders.component';

describe('orders loading and recovery', () => {
  let fixture: ComponentFixture<OrdersComponent>;
  let component: OrdersComponent;
  let data: jasmine.SpyObj<DataService>;
  let backgroundRefresh: () => void;
  let initialRequest: Subject<Order[]>;

  beforeEach(() => {
    initialRequest = new Subject<Order[]>();
    data = jasmine.createSpyObj<DataService>('DataService', ['getOrders', 'getDailyOrderCounts'], {
      supportsOrderStatusUpdate: false, supportsExistingOrderAssignment: true,
    });
    data.getOrders.and.returnValue(initialRequest);
    data.getDailyOrderCounts.and.returnValue(of({ today: { totalOrders: 0 }, yesterday: { totalOrders: 0 }, dayBeforeYesterday: { totalOrders: 0 } } as DailyOrderCounts));
    TestBed.configureTestingModule({ imports: [OrdersComponent], providers: [
      { provide: DataService, useValue: data },
      { provide: AppStateService, useValue: { role: signal('Admin') } },
      { provide: AuthService, useValue: { user: signal(null) } },
      { provide: BasketService, useValue: { snapshotByCustomer: () => ({}) } },
      { provide: CatalogService, useValue: { customerById: () => undefined, products: signal([]) } },
      { provide: AdminPhotoOrderService, useValue: { backendUsers: () => of([]) } },
      { provide: AutoRefreshService, useValue: { start: (_destroy: unknown, refresh: () => void) => backgroundRefresh = refresh } },
      { provide: ToastService, useValue: {} },
      { provide: ConfirmDialogService, useValue: {} },
      { provide: Router, useValue: { url: '/app/new-orders' } },
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } },
    ] });
    fixture = TestBed.createComponent(OrdersComponent);
    component = fixture.componentInstance;
    Object.defineProperty(component, 'remoteQueue', { value: signal(false) });
    fixture.detectChanges();
  });

  it('shows unavailable counts and a retry alert until orders load', () => {
    initialRequest.error(new Error('Server error'));
    fixture.detectChanges();
    const tabs: HTMLElement[] = Array.from(fixture.nativeElement.querySelectorAll('.queue-tab'));
    expect(tabs[0].textContent).toContain('—');
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('Could not load orders');
    data.getOrders.and.returnValue(of([]));
    component.retryOrders();
    fixture.detectChanges();
    expect(component.error()).toBeNull();
    expect(tabs[0].textContent).toContain('0');
  });

  it('preserves loaded orders after refresh failure and clears the warning on recovery', () => {
    initialRequest.next([]);
    initialRequest.complete();
    const failed = new Subject<Order[]>();
    data.getOrders.and.returnValue(failed);
    backgroundRefresh();
    failed.error(new Error('Server error'));
    fixture.detectChanges();
    expect(component.hasLoadedOrders()).toBeTrue();
    expect(component.refreshError()).toBeTrue();
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('last loaded data');
    data.getOrders.and.returnValue(of([]));
    component.retryOrders();
    expect(component.refreshError()).toBeFalse();
  });

  it('clears an initial error when a later background refresh succeeds', () => {
    initialRequest.error(new Error('Server error'));
    expect(component.error()).not.toBeNull();
    data.getOrders.and.returnValue(of([]));
    backgroundRefresh();
    expect(component.error()).toBeNull();
    expect(component.hasLoadedOrders()).toBeTrue();
  });

  it('shows completed orders in Not Billed and keeps every order in All Orders', () => {
    const order = (id: string, bookingStatus: string, rawWorkStatus: string, status: Order['status']): Order => ({
      id, customerId: 1, customer: 'Customer', date: '21 Dec 2026', status, bookingStatus, rawWorkStatus, createdBy: '', items: [],
    });
    initialRequest.next([
      order('completed', 'COMPLETED', 'COMPLETED', 'Processing'),
      order('pending', 'PENDING', 'PENDING', 'Pending'),
      order('dispatched', 'BOOKED', 'DISPATCHED', 'Dispatched'),
    ]);
    initialRequest.complete();
    component.selectQueue('not-billed');
    expect(component.queueOrders().map((item) => item.id)).toEqual(['completed']);
    component.selectQueue('all');
    expect(component.queueOrders().map((item) => item.id).sort()).toEqual(['completed', 'dispatched', 'pending']);
  });

  it('opens the dashboard-selected queue and ignores unknown tabs', () => {
    const route = TestBed.inject(ActivatedRoute) as unknown as { snapshot: { queryParamMap: ReturnType<typeof convertToParamMap> } };
    for (const [tab, expected] of [['new', 'new'], ['pending', 'pending'], ['dispatched', 'dispatched'], ['invalid', 'new']]) {
      route.snapshot.queryParamMap = convertToParamMap({ tab });
      const routedFixture = TestBed.createComponent(OrdersComponent);
      Object.defineProperty(routedFixture.componentInstance, 'remoteQueue', { value: signal(false) });
      routedFixture.detectChanges();
      expect(routedFixture.componentInstance.queueTab()).toBe(expected);
      routedFixture.destroy();
    }
  });
});
