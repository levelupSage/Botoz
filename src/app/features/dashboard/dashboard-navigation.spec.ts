import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { DataService } from '../../core/data/data.service';
import { AppStateService } from '../../core/services/app-state.service';
import { AutoRefreshService } from '../../core/services/auto-refresh.service';
import { DashboardComponent } from './dashboard.component';

describe('dashboard order navigation', () => {
  const day = { label: '', date: '2026-12-19', pendingLabel: '', pendingOrders: 1,
    inProgressLabel: '', inProgressOrders: 1, dispatchedLabel: '', dispatchedOrders: 1, totalOrders: 3 };
  let navigate: jasmine.Spy;
  let canAccessMenu: jasmine.Spy;

  beforeEach(() => {
    navigate = jasmine.createSpy('navigate');
    canAccessMenu = jasmine.createSpy('canAccessMenu').and.returnValue(true);
    TestBed.configureTestingModule({ imports: [DashboardComponent], providers: [
      { provide: DataService, useValue: { getDailyOrderCounts: () => of({ today: day, yesterday: day, dayBeforeYesterday: day }) } },
      { provide: AppStateService, useValue: { role: signal('Admin'), canAccessMenu } },
      { provide: AutoRefreshService, useValue: { start: () => {} } },
      { provide: Router, useValue: { navigate } },
    ] });
  });

  it('opens the requested order queue when a summary card is clicked', () => {
    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();
    const cards: HTMLButtonElement[] = Array.from(fixture.nativeElement.querySelectorAll('.kpi-link'));
    expect(cards.length).toBe(4);
    ['new', 'pending', 'new', 'dispatched'].forEach((tab, index) => {
      cards[index].click();
      expect(navigate).toHaveBeenCalledWith(['/app', 'new-orders'], { queryParams: { tab } });
    });
  });

  it('does not offer navigation without New Orders permission', () => {
    canAccessMenu.and.returnValue(false);
    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();
    const cards: HTMLButtonElement[] = Array.from(fixture.nativeElement.querySelectorAll('.kpi-link'));
    expect(cards.every((card) => card.disabled)).toBeTrue();
    cards[0].click();
    expect(navigate).not.toHaveBeenCalled();
  });
});
