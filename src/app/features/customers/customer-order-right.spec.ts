import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of, Subject } from 'rxjs';
import { DataService } from '../../core/data/data.service';
import { Customer } from '../../core/models';
import { AppStateService } from '../../core/services/app-state.service';
import { BasketService } from '../../core/services/basket.service';
import { BrandService } from '../../core/services/brand.service';
import { CatalogService } from '../../core/services/catalog.service';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { ToastService } from '../../core/services/toast.service';
import { CustomersComponent } from './customers.component';

describe('customer order rights control', () => {
  let fixture: ComponentFixture<CustomersComponent>;
  let component: CustomersComponent;
  let catalog: jasmine.SpyObj<CatalogService>;
  const customer: Customer = { id: 12, name: 'Shop', code: 'CUS-12', loginId: 'shop', phone: '9876543210', email: '', category: 'A', address: '', active: true, orderRight: false, overrides: {} };

  beforeEach(() => {
    catalog = jasmine.createSpyObj<CatalogService>('CatalogService', ['loadCustomers', 'loadNextCustomerPage', 'setCustomerOrderRight'], {
      customers: signal([customer]), products: signal([]), customersLoading: signal(false), customersError: signal(null),
      customersHasMore: signal(false), customersLoadingMore: signal(false), customersPageError: signal(false),
    });
    const data = jasmine.createSpyObj<DataService>('DataService', ['getCustomer'], { supportsProductPriceOverrides: false });
    data.getCustomer.and.returnValue(of(customer));
    TestBed.configureTestingModule({ imports: [CustomersComponent], providers: [
      { provide: CatalogService, useValue: catalog },
      { provide: DataService, useValue: data },
      { provide: BrandService, useValue: { brands: signal([]), loading: signal(false), error: signal(null), load: () => undefined } },
      { provide: AppStateService, useValue: { role: signal('Admin') } },
      { provide: BasketService, useValue: {} },
      { provide: ToastService, useValue: { success: () => undefined, error: () => undefined } },
      { provide: ConfirmDialogService, useValue: {} },
      { provide: Router, useValue: {} },
    ] });
    fixture = TestBed.createComponent(CustomersComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('shows the API-backed switch only while editing', () => {
    component.openNew();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.order-rights-toggle')).toBeNull();
    component.close();
    component.openEdit(customer);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.order-rights-toggle').textContent).toContain('OFF');
  });

  it('updates only after success, blocks repeated clicks, and keeps the old value on failure', () => {
    component.openEdit(customer);
    const request = new Subject<void>();
    catalog.setCustomerOrderRight.and.returnValue(request);
    component.toggleOrderRights();
    component.toggleOrderRights();
    expect(catalog.setCustomerOrderRight).toHaveBeenCalledOnceWith(12, true);
    expect(component.orderRightsEnabled()).toBeFalse();
    expect(component.orderRightsSaving()).toBeTrue();
    request.error(new Error('Could not save'));
    expect(component.orderRightsEnabled()).toBeFalse();
    expect(component.orderRightsError()).toBe('Could not save');
    expect(component.orderRightsSaving()).toBeFalse();
    catalog.setCustomerOrderRight.and.returnValue(of(undefined));
    component.toggleOrderRights();
    expect(component.orderRightsEnabled()).toBeTrue();
    expect(component.editing()?.orderRight).toBeTrue();
  });
});
