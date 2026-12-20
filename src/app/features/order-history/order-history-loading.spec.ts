import { TestBed } from '@angular/core/testing';
import { of, Subject } from 'rxjs';
import { DataService } from '../../core/data/data.service';
import { Order } from '../../core/models';
import { CatalogService } from '../../core/services/catalog.service';
import { ToastService } from '../../core/services/toast.service';
import { OrderHistoryComponent } from './order-history.component';

describe('order history month loading', () => {
  let data: jasmine.SpyObj<DataService>;
  let component: OrderHistoryComponent;

  beforeEach(() => {
    data = jasmine.createSpyObj<DataService>('DataService', ['getOrderHistory']);
    data.getOrderHistory.and.returnValue(of([]));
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
    expect(data.getOrderHistory.calls.allArgs()).toEqual([[2026, 1], [2025, 12]]);
    expect(component.loading()).toBeFalse();
  });

  it('cancels old month requests when another month is selected', () => {
    const oldMonth = new Subject<Order[]>();
    data.getOrderHistory.and.returnValues(oldMonth, of([]), of([]), of([]));
    component.loadHistory();
    expect(oldMonth.observed).toBeTrue();
    component.selMonth.set((component.viewMonth() + 1) % 12);
    component.applySelection();
    expect(oldMonth.observed).toBeFalse();
    expect(component.loading()).toBeFalse();
  });
});
