import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { AdminPhotoOrderService } from '../../core/services/admin-photo-order.service';
import { AppStateService } from '../../core/services/app-state.service';
import { AutoRefreshService } from '../../core/services/auto-refresh.service';
import { CatalogService } from '../../core/services/catalog.service';
import { ToastService } from '../../core/services/toast.service';
import { PictureOrderRequest } from '../../core/models';
import { PhotoOrdersComponent } from './photo-orders.component';

describe('picture order catalog loading', () => {
  let catalog: jasmine.SpyObj<CatalogService>;
  let api: jasmine.SpyObj<AdminPhotoOrderService>;
  let component: PhotoOrdersComponent;

  beforeEach(() => {
    catalog = jasmine.createSpyObj<CatalogService>('CatalogService', ['loadProducts', 'loadCustomers'], {
      products: signal([]), productsLoading: signal(false), productsError: signal(null),
      customersLoading: signal(false), customersError: signal(null),
    });
    api = jasmine.createSpyObj<AdminPhotoOrderService>('AdminPhotoOrderService', ['list', 'counts']);
    api.list.and.returnValue(of([]));
    api.counts.and.returnValue(of({ incoming: 0, pending: 0, processed: 0 }));
    TestBed.configureTestingModule({ providers: [
      { provide: CatalogService, useValue: catalog },
      { provide: AdminPhotoOrderService, useValue: api },
      { provide: AppStateService, useValue: { role: signal('Admin') } },
      { provide: AutoRefreshService, useValue: { start: () => undefined } },
      { provide: ToastService, useValue: { error: () => undefined } },
      { provide: Router, useValue: {} },
    ] });
    component = TestBed.runInInjectionContext(() => new PhotoOrdersComponent());
  });

  it('loads products and customers only when the photo composer opens', () => {
    expect(catalog.loadProducts).not.toHaveBeenCalled();
    expect(catalog.loadCustomers).not.toHaveBeenCalled();
    component.openPhotoComposer(1);
    expect(catalog.loadProducts).toHaveBeenCalledTimes(1);
    expect(catalog.loadCustomers).toHaveBeenCalledTimes(1);
  });

  it('loads products for an assignment without loading the customer catalog', () => {
    component.backendUsers.set([{ id: 2, fullName: 'Staff', loginId: 'staff' }]);
    component.selectPendingAssignee(7, 2);
    component.openAssignment({ id: 7 } as PictureOrderRequest);
    expect(catalog.loadProducts).toHaveBeenCalledTimes(1);
    expect(catalog.loadCustomers).not.toHaveBeenCalled();
  });

  it('loads processed requests only when expanded and refreshes them while open', () => {
    expect(api.list).not.toHaveBeenCalledWith('PROCESSED', jasmine.anything(), jasmine.anything());
    component.onProcessedToggle(true);
    expect(api.list).toHaveBeenCalledWith('PROCESSED', '', { silent: false });
    api.list.calls.reset();
    component.refresh(false, false);
    expect(api.list).toHaveBeenCalledWith('PROCESSED', '', { silent: true });
    component.onProcessedToggle(false);
    api.list.calls.reset();
    component.refresh(false, false);
    expect(api.list).not.toHaveBeenCalledWith('PROCESSED', jasmine.anything(), jasmine.anything());
  });
});
