import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { DataService } from '../../core/data/data.service';
import { Customer } from '../../core/models';
import { AuthService } from '../../core/services/auth.service';
import { AccountComponent } from './account.component';

describe('account station editing', () => {
  const customer: Customer = { id: 3, name: 'Example', code: 'CUS-3', loginId: 'example', stationId: 2, station: 'Delhi', phone: '', whatsapp: '87654321', email: 'user@example.com', address: 'Address', profileAddressKnown: true, category: 'A', active: true, overrides: {} };
  let data: jasmine.SpyObj<DataService>;
  let component: AccountComponent;

  beforeEach(() => {
    data = jasmine.createSpyObj<DataService>('DataService', ['getCustomerProfileCandidates', 'getCustomerStations', 'createStation', 'updateCustomerProfile']);
    data.getCustomerProfileCandidates.and.returnValue(of([customer]));
    data.getCustomerStations.and.returnValue(of([{ id: 2, name: 'Delhi' }]));
    TestBed.configureTestingModule({ imports: [AccountComponent], providers: [
      { provide: DataService, useValue: data },
      { provide: AuthService, useValue: { user: signal({ loginId: 'example', email: 'user@example.com' }) } },
    ] });
    component = TestBed.createComponent(AccountComponent).componentInstance;
    component.edit();
  });

  it('selects an existing station without creating another', () => {
    component.startAddingStation();
    component.stationName.set(' delhi ');
    component.saveStation();
    expect(data.createStation).not.toHaveBeenCalled();
    expect(component.form.controls.stationId.value).toBe(2);
  });

  it('selects a newly created station for the profile update', () => {
    data.createStation.and.returnValue(of({ id: 7, name: 'Sirsa' }));
    data.updateCustomerProfile.and.returnValue(of({ ...customer, stationId: 7, station: 'Sirsa' }));
    component.startAddingStation();
    component.stationName.set(' Sirsa ');
    component.saveStation();
    expect(data.createStation).toHaveBeenCalledOnceWith('Sirsa');
    expect(component.form.controls.stationId.value).toBe(7);
    component.save();
    expect(data.updateCustomerProfile.calls.mostRecent().args[0].stationId).toBe(7);
  });

  it('keeps the entry and reports a failure when station creation is forbidden', () => {
    data.createStation.and.returnValue(throwError(() => new Error('Forbidden')));
    component.startAddingStation();
    component.stationName.set('Sirsa');
    component.saveStation();
    expect(component.stationError()).toBe('Forbidden');
    expect(component.addingStation()).toBeTrue();
    expect(component.form.controls.stationId.value).toBe(2);
  });
});
