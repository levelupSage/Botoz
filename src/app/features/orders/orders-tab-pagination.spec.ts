import { signal } from '@angular/core';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { of, Subject } from 'rxjs';
import { DailyOrderCounts, DataService, OrderPage } from '../../core/data/data.service';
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

describe('order tab pagination', () => {
  const order = (id: string): Order => ({ id, customerId: 1, customer: 'Customer', date: '', status: 'Processing', createdBy: '', items: [] });
  let data: jasmine.SpyObj<DataService>;

  beforeEach(() => {
    data = jasmine.createSpyObj<DataService>('DataService', ['getOrderPage', 'getOrderTabCounts', 'getDailyOrderCounts'], { supportsExistingOrderAssignment: true });
    data.getOrderTabCounts.and.returnValue(of({ assignTo: 2, allOrders: 3, notBilled: 1, dispatched: 0, pending: 0, customerBasket: 0 }));
    data.getDailyOrderCounts.and.returnValue(of({ today: {}, yesterday: {}, dayBeforeYesterday: {} } as DailyOrderCounts));
    TestBed.configureTestingModule({ imports: [OrdersComponent], providers: [
      { provide: DataService, useValue: data },
      { provide: AppStateService, useValue: { role: signal('Admin') } },
      { provide: AuthService, useValue: { user: signal(null) } },
      { provide: BasketService, useValue: { snapshotByCustomer: () => ({}) } },
      { provide: CatalogService, useValue: { customerById: () => undefined, productById: () => undefined, products: signal([]) } },
      { provide: AdminPhotoOrderService, useValue: { backendUsers: () => of([]) } },
      { provide: AutoRefreshService, useValue: { start: () => undefined } },
      { provide: ToastService, useValue: {} },
      { provide: ConfirmDialogService, useValue: {} },
      { provide: Router, useValue: { url: '/app/new-orders' } },
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } },
    ] });
  });

  it('requests OPEN first and ASSIGNED on the next page', fakeAsync(() => {
    data.getOrderPage.and.callFake((request) => of({ content: [order(request.workStatus!)], page: request.page, totalElements: 1, last: true }));
    const fixture = TestBed.createComponent(OrdersComponent);
    fixture.detectChanges(); tick(); fixture.detectChanges();
    expect(data.getOrderPage.calls.count()).toBe(1);
    expect(data.getOrderPage.calls.argsFor(0)[0]).toEqual(jasmine.objectContaining({ workStatus: 'OPEN', page: 0, size: 10 }));
    fixture.componentInstance.nextRemotePage(1);
    expect(data.getOrderPage.calls.argsFor(1)[0]).toEqual(jasmine.objectContaining({ workStatus: 'ASSIGNED', page: 0, size: 10 }));
    expect(fixture.componentInstance.visibleOrders().length).toBe(2);
    fixture.destroy();
  }));

  it('loads the next API page only when requested', fakeAsync(() => {
    data.getOrderPage.and.callFake((request) => of({ content: [order(String(request.page))], page: request.page, totalElements: 11, last: request.page === 1 }));
    const fixture = TestBed.createComponent(OrdersComponent);
    fixture.detectChanges(); tick(); fixture.detectChanges();
    expect(data.getOrderPage.calls.count()).toBe(1);
    fixture.componentInstance.nextRemotePage(1);
    expect(data.getOrderPage.calls.argsFor(1)[0]).toEqual(jasmine.objectContaining({ workStatus: 'OPEN', page: 1, size: 10 }));
    expect(fixture.componentInstance.visibleOrders().map((item) => item.id)).toEqual(['0', '1']);
    fixture.destroy();
  }));

  it('shows open orders read-only in All Orders while retaining the bill button', fakeAsync(() => {
    data.getOrderPage.and.returnValue(of({ content: [], page: 0, totalElements: 0, last: true }));
    const fixture = TestBed.createComponent(OrdersComponent);
    fixture.detectChanges(); tick(); fixture.detectChanges();
    const component = fixture.componentInstance;
    const item = { apiId: 2, productId: 1, productName: 'Shoe', code: 'A', mode: 'size' as const, total: 4, rows: [{ size: 7, qty: 4, packedQuantityPairs: 2 }] };
    const openOrder: Order = { ...order('open'), apiId: 1, rawWorkStatus: 'OPEN', items: [item] };
    component.selectQueue('all');
    component.selected.set(openOrder);
    fixture.detectChanges();
    expect(component.canEditPacking(openOrder, item)).toBeFalse();
    expect(fixture.nativeElement.querySelector('.customer-packing').textContent).toContain('2 / 4');
    expect(fixture.nativeElement.querySelector('.packing-actions')).toBeNull();
    expect(fixture.nativeElement.querySelector('.modal-actions').textContent).toContain('View Bill');
    component.selectQueue('new');
    expect(component.canEditPacking(openOrder, item)).toBeTrue();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.admin-compact-size')).not.toBeNull();
    component.startPackingEdit(openOrder, item, 0);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.admin-compact-size input[type="number"]').value).toBe('2');
    expect(fixture.nativeElement.querySelectorAll('.admin-compact-size input[type="radio"]').length).toBe(2);
    expect(fixture.nativeElement.querySelector('.packing-save-label').textContent).toContain('Save');
    fixture.destroy();
  }));

  it('shows ready and pending pairs in both order detail views', fakeAsync(() => {
    data.getOrderPage.and.returnValue(of({ content: [], page: 0, totalElements: 0, last: true }));
    const fixture = TestBed.createComponent(OrdersComponent);
    fixture.detectChanges(); tick(); fixture.detectChanges();
    const component = fixture.componentInstance;
    const item = { apiId: 2, productId: 1, productName: 'Shoe', code: 'A', mode: 'size' as const, total: 8, rows: [{ size: 5, qty: 2, packedQuantityPairs: 2 }, { size: 6, qty: 2, packedQuantityPairs: 2 }, { size: 7, qty: 2, packedQuantityPairs: 2 }, { size: 8, qty: 2, packedQuantityPairs: 0 }] };
    const selected: Order = { ...order('open'), apiId: 1, rawWorkStatus: 'OPEN', items: [item] };
    component.selected.set(selected);
    component.setOrderDetailView('table');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('td.detail-ready-col').textContent.trim()).toBe('6 / 2');
    component.setOrderDetailView('card');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.line-ready-count').textContent.trim()).toBe('6 / 2');
    expect(fixture.nativeElement.querySelectorAll('.admin-compact-size')[3].querySelector('input[aria-label="Size 8 pending"]').checked).toBeTrue();
    component.startPackingEdit(selected, item, 0);
    fixture.detectChanges();
    const sizeCards = fixture.nativeElement.querySelectorAll('.admin-compact-size');
    expect(sizeCards[3].querySelector('input[aria-label="Size 8 pending"]').checked).toBeTrue();
    expect(fixture.nativeElement.querySelector('.packing-save-label').disabled).toBeFalse();
    fixture.destroy();
  }));

  it('uses both completed filters without duplicating orders and ignores old tab results', fakeAsync(() => {
    const oldPage = new Subject<OrderPage>();
    data.getOrderPage.and.returnValue(oldPage);
    const fixture = TestBed.createComponent(OrdersComponent);
    fixture.detectChanges(); tick(); fixture.detectChanges();
    data.getOrderPage.and.callFake((request) => of({ content: [order('same')], page: request.page, totalElements: 1, last: true }));
    fixture.componentInstance.selectQueue('not-billed');
    fixture.detectChanges(); tick(); fixture.detectChanges();
    oldPage.next({ content: [order('stale')], page: 0, totalElements: 1, last: true });
    expect(data.getOrderPage.calls.argsFor(1)[0]).toEqual(jasmine.objectContaining({ status: 'COMPLETED', page: 0, size: 10 }));
    fixture.componentInstance.nextRemotePage(1);
    expect(data.getOrderPage.calls.argsFor(2)[0]).toEqual(jasmine.objectContaining({ workStatus: 'COMPLETED', page: 0, size: 10 }));
    expect(fixture.componentInstance.visibleOrders().map((item) => item.id)).toEqual(['same']);
    fixture.destroy();
  }));

  it('loads Done status and work status after Completed without duplicates', fakeAsync(() => {
    data.getOrderPage.and.callFake((request) => of({ content: [order(request.status ?? request.workStatus!)], page: request.page, totalElements: 1, last: true }));
    const fixture = TestBed.createComponent(OrdersComponent);
    fixture.detectChanges(); tick(); fixture.detectChanges();
    fixture.componentInstance.selectQueue('not-billed');
    fixture.detectChanges(); tick(); fixture.detectChanges();
    fixture.componentInstance.nextRemotePage(1);
    expect(data.getOrderPage.calls.allArgs().map(([request]) => request.status ?? request.workStatus)).toEqual(['OPEN', 'COMPLETED', 'COMPLETED', 'DONE']);
    fixture.componentInstance.nextRemotePage(2);
    expect(data.getOrderPage.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({ workStatus: 'DONE', page: 0, size: 10 }));
    expect(fixture.componentInstance.visibleOrders().map((item) => item.id)).toEqual(['COMPLETED', 'DONE']);
    fixture.destroy();
  }));
});
