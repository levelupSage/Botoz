import { ElementRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormBuilder } from '@angular/forms';
import { of, Subject } from 'rxjs';
import { DataPage, DataService } from '../../core/data/data.service';
import { Staff } from '../../core/models';
import { AuthService } from '../../core/services/auth.service';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { ToastService } from '../../core/services/toast.service';
import { TeamComponent } from './team.component';

describe('team scroll pagination', () => {
  it('fetches the next page only on request and allows retry', () => {
    const data = jasmine.createSpyObj<DataService>('DataService', ['getStaffPage']);
    data.getStaffPage.and.returnValue(of({ content: [], last: false }));
    TestBed.configureTestingModule({ providers: [
      FormBuilder, { provide: DataService, useValue: data },
      { provide: AuthService, useValue: { role: () => 'Admin' } },
      { provide: ToastService, useValue: { error: () => undefined } },
      { provide: ConfirmDialogService, useValue: {} },
      { provide: ElementRef, useValue: new ElementRef(document.createElement('div')) },
    ] });
    const component = TestBed.runInInjectionContext(() => new TeamComponent());
    component.loadStaff();
    expect(data.getStaffPage).toHaveBeenCalledOnceWith(0, 20);
    const request = new Subject<DataPage<Staff>>();
    data.getStaffPage.and.returnValue(request);
    component.nextStaffPage(1);
    expect(data.getStaffPage).toHaveBeenCalledWith(1, 20);
    expect(component.loadingMore()).toBeTrue();
    request.error(new Error('network'));
    expect(component.pageError()).toBeTrue();
    data.getStaffPage.and.returnValue(of({ content: [], last: true }));
    component.retryStaffPage();
    expect(component.staffPage()).toBe(1);
    expect(component.hasMore()).toBeFalse();
    component.ngOnDestroy();
  });
});
