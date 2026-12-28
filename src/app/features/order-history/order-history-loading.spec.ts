import { TestBed } from '@angular/core/testing';
import { of, Subject } from 'rxjs';
import { DataPage, DataService } from '../../core/data/data.service';
import { Order } from '../../core/models';
import { CatalogService } from '../../core/services/catalog.service';
import { ToastService } from '../../core/services/toast.service';
import { OrderHistoryComponent } from './order-history.component';

describe('order history month loading', () => {
  let data: jasmine.SpyObj<DataService>;
  let component: OrderHistoryComponent;

  beforeEach(() => {
    data = jasmine.createSpyObj<DataService>('DataService', ['getOrderHistory', 'getOrderHistoryPage']);
    data.getOrderHistory.and.returnValue(of([]));
    data.getOrderHistoryPage.and.returnValue(of({ content: [], last: true }));
    TestBed.configureTestingModule({ providers: [
      { provide: DataService, useValue: data },
      { provide: CatalogService, useValue: { loadCustomers: () => undefined } },
      { provide: ToastService, useValue: { show: () => undefined } },
    ] });
    component = TestBed.runInInjectionContext(() => new OrderHistoryComponent());
  });

  it('loads January and the previous December', () => {
    component.viewYear.set(2026);
    component.viewMonth.set(0);
    component.loadHistory();
    expect(data.getOrderHistoryPage.calls.allArgs()).toEqual([[2026, 1, 0, 20], [2025, 12, 0, 20]]);
    expect(component.loading()).toBeFalse();
  });

  it('cancels old month requests when another month is selected', () => {
    const oldMonth = new Subject<DataPage<Order>>();
    data.getOrderHistoryPage.and.returnValues(oldMonth, of({ content: [], last: true }), of({ content: [], last: true }), of({ content: [], last: true }));
    component.loadHistory();
    expect(oldMonth.observed).toBeTrue();
    component.selMonth.set((component.viewMonth() + 1) % 12);
    component.applySelection();
    expect(oldMonth.observed).toBeFalse();
    expect(component.loading()).toBeFalse();
  });

  it('loads only the requested month on scroll and retries a failed page', () => {
    component.viewYear.set(2026);
    component.viewMonth.set(0);
    data.getOrderHistoryPage.and.returnValues(of({ content: [], last: false }), of({ content: [], last: false }));
    component.loadHistory();
    data.getOrderHistoryPage.calls.reset();
    const request = new Subject<DataPage<Order>>();
    data.getOrderHistoryPage.and.returnValue(request);
    component.nextHistoryPage('previous', 1);
    expect(data.getOrderHistoryPage).toHaveBeenCalledOnceWith(2025, 12, 1, 20);
    expect(component.previousLoadingMore()).toBeTrue();
    request.error(new Error('network'));
    expect(component.previousPageError()).toBeTrue();
    data.getOrderHistoryPage.and.returnValue(of({ content: [], last: true }));
    component.nextHistoryPage('previous', 1);
    expect(component.previousPage()).toBe(1);
    expect(component.previousHasMore()).toBeFalse();
    expect(component.currentPage()).toBe(0);
  });
});
