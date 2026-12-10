import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { ApiDataService } from './api-data.service';

describe('role-specific menu options', () => {
  let service: ApiDataService;
  let http: HttpTestingController;
  const base = environment.apiBaseUrl.replace(/\/$/, '');

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), ApiDataService] });
    service = TestBed.inject(ApiDataService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('uses the API role ID to load menus for the selected role', () => {
    let title = '';
    service.getRegistrationMenuOptions('BACKEND_USER').subscribe((menus) => title = menus[0].title);
    http.expectOne(`${base}/api/admin/staff/role-options`).flush({ success: true, data: [
      { id: 7, name: 'Admin' }, { id: 12, name: 'Backend User' },
    ] });
    const menus = http.expectOne((request) => request.url === `${base}/api/auth/menu-options` && request.params.get('roleId') === '12');
    menus.flush({ success: true, data: [{ id: 4, title: 'Orders', hasTab: false, tabs: [] }] });
    expect(title).toBe('Orders');
  });

  it('fails safely when the selected role is not returned', () => {
    let message = '';
    service.getRegistrationMenuOptions('ADMIN').subscribe({ error: (error: Error) => message = error.message });
    http.expectOne(`${base}/api/admin/staff/role-options`).flush({ success: true, data: [{ id: 12, name: 'Backend User' }] });
    expect(message).toContain('ADMIN');
    http.expectNone((request) => request.url === `${base}/api/auth/menu-options`);
  });
});
