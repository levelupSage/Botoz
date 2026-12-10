import { RegistrationMenuOption, Staff } from '../../core/models';
import { mapStaffPermissions } from './permission-mapping.util';

describe('staff permission mapping', () => {
  const options: RegistrationMenuOption[] = [
    { id: 1, title: 'Dashboard', routePath: '/dashboard', icon: '', displayOrder: 0, hasTab: false, tabs: [] },
    { id: 5, title: 'Orders', routePath: '/orders', icon: '', displayOrder: 1, hasTab: true, tabs: [
      { id: 1, title: 'New Orders', routePath: '', displayOrder: 1 },
    ] },
  ];
  const staff: Staff = { id: 2, name: 'Admin', loginId: 'admin', email: '', role: 'Admin', active: true,
    permissions: ['Dashboard', 'Orders', 'Customers'], permissionNamesKnown: true, orderTabNames: [] };

  it('keeps known saved access selected and identifies options missing for the role', () => {
    expect(mapStaffPermissions(staff, options)).toEqual({ menuIds: [1, 5], tabIds: [], unmatched: ['Customers'], complete: true });
  });

  it('does not treat an incomplete staff response as empty permissions', () => {
    expect(mapStaffPermissions({ ...staff, orderTabNames: undefined }, options).complete).toBeFalse();
  });

  it('requires explicit handling for ambiguous saved menu names', () => {
    const result = mapStaffPermissions({ ...staff, permissions: ['Orders'] }, [...options, { ...options[1], id: 9 }]);
    expect(result.menuIds).toEqual([]);
    expect(result.unmatched).toEqual(['Orders']);
  });
});
