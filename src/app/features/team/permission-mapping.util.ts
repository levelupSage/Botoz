import { RegistrationMenuOption, Staff } from '../../core/models';

/** Match only unambiguous saved permissions to options offered for this role. */
export function mapStaffPermissions(staff: Staff, options: RegistrationMenuOption[]): {
  menuIds: number[]; tabIds: number[]; unmatched: string[]; complete: boolean;
} {
  const menuIds: number[] = [];
  const tabIds: number[] = [];
  const unmatched: string[] = [];
  if (staff.menuIds && staff.orderTabIds) {
    const menus = new Set(options.map((option) => option.id));
    const tabs = new Set(options.flatMap((option) => option.tabs.map((tab) => tab.id)));
    for (const id of staff.menuIds) menus.has(id) ? menuIds.push(id) : unmatched.push(`Menu ID ${id}`);
    for (const id of staff.orderTabIds) tabs.has(id) ? tabIds.push(id) : unmatched.push(`Tab ID ${id}`);
    return { menuIds, tabIds, unmatched, complete: true };
  }
  if (!staff.permissionNamesKnown || !staff.orderTabNames) return { menuIds, tabIds, unmatched, complete: false };
  const key = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const name of staff.permissions) {
    const matches = options.filter((option) => key(option.title) === key(name));
    if (matches.length === 1) menuIds.push(matches[0].id); else unmatched.push(name);
  }
  const allTabs = options.flatMap((option) => option.tabs);
  for (const name of staff.orderTabNames) {
    const matches = allTabs.filter((tab) => key(tab.title) === key(name));
    if (matches.length === 1) tabIds.push(matches[0].id); else unmatched.push(name);
  }
  return { menuIds, tabIds, unmatched, complete: true };
}
