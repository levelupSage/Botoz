import { UserRole } from './enums';

export interface Staff {
  id: number;
  name: string;
  loginId: string;
  email: string;
  role: UserRole;
  permissions: string[];
  permissionNamesKnown?: boolean;
  orderTabNames?: string[];
  menuIds?: number[];
  orderTabIds?: number[];
  active: boolean;
  isPresent?: boolean | null;
}
