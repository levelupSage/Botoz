import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { Staff } from '../models';
import { ApiDataService } from './api-data.service';

describe('staff attendance and account status', () => {
  let service: ApiDataService;
  let http: HttpTestingController;
  const base = environment.apiBaseUrl.replace(/\/$/, '');

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), ApiDataService] });
    service = TestBed.inject(ApiDataService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('reads attendance separately from account status, including missing attendance', () => {
    let staff: Staff[] = [];
    service.getStaff().subscribe((result) => staff = result);
    http.expectOne((request) => request.url === `${base}/api/admin/staff`).flush({ success: true, data: {
      accounts: { content: [
        { id: 1, role: 'ADMIN', status: 'ACTIVE', isPresent: false },
        { id: 2, role: 'ADMIN', status: 'INACTIVE', isPresent: true },
        { id: 3, role: 'ADMIN', status: 'ACTIVE' },
      ], last: true },
    } });
    expect(staff.map((item) => [item.active, item.isPresent])).toEqual([[true, false], [false, true], [true, null]]);
  });

  it('sends attendance and account updates to their separate endpoints', () => {
    service.setStaffAttendance(7, false).subscribe();
    const attendance = http.expectOne(`${base}/api/admin/staff/7/attendance`);
    expect(attendance.request.method).toBe('PATCH');
    expect(attendance.request.body).toEqual({ isPresent: false });
    attendance.flush({ success: true, data: { isPresent: false } });

    service.setStaffActive(7, true).subscribe();
    const status = http.expectOne(`${base}/api/admin/staff/7/status`);
    expect(status.request.method).toBe('PATCH');
    expect(status.request.body).toEqual({ active: true });
    status.flush({ success: true, data: { status: 'ACTIVE' } });
  });
});
