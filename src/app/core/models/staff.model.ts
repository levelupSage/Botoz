import { UserRole } from './enums';

export interface Staff {
  id: number;
  name: string;
  loginId: string;
  email: string;
  role: UserRole;
  permissions: string[];
  menuIds?: number[];
  orderTabIds?: number[];
  active: boolean;
}
