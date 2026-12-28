import { SearchSelectDirective } from '../../shared/search-select.directive';
import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { finalize, Subscription } from 'rxjs';
import { DataService } from '../../core/data/data.service';
import { RegisterAccountRequest, RegisterableAccountRole, RegistrationMenuOption, Staff } from '../../core/models';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { PaginationComponent, pageItems } from '../../shared/pagination.component';
import { mapStaffPermissions } from './permission-mapping.util';

const STRONG_PASSWORD = /^(?=.*[A-Z])(?=.*[a-z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,72}$/;
const LOGIN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{2,99}$/;

@Component({
  selector: 'app-team',
  imports: [SearchSelectDirective, ReactiveFormsModule, PaginationComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './team.component.html',
  styleUrl: './team.component.scss',
})
export class TeamComponent implements OnInit, OnDestroy {
  readonly pageItems = pageItems;
  readonly staffPage = signal(0);
  private readonly confirmDialog = inject(ConfirmDialogService);
  private readonly data = inject(DataService);
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly host = inject(ElementRef<HTMLElement>);
  private menuRequest?: Subscription;
  private roleChanges?: Subscription;
  private staffRequest?: Subscription;

  readonly staff = signal<Staff[]>([]);
  readonly menuOptions = signal<RegistrationMenuOption[]>([]);
  readonly allMenuOptions = signal<RegistrationMenuOption[]>([]);
  readonly editPermissionsAvailable = signal(false);
  readonly unmatchedPermissions = signal<string[]>([]);
  readonly permissionsCanBeReplaced = signal(false);
  readonly loading = signal(true);
  readonly loadingMore = signal(false);
  readonly hasMore = signal(true);
  readonly pageError = signal(false);
  readonly loadingMenus = signal(false);
  readonly menuError = signal<string | null>(null);
  readonly saving = signal(false);
  readonly staffActionId = signal<number | null>(null);
  readonly error = signal<string | null>(null);
  readonly modalOpen = signal(false);
  readonly editing = signal<Staff | null>(null);
  readonly showPassword = signal(false);
  readonly permissionError = signal(false);
  readonly selectedMenuIds = signal<number[]>([]);
  readonly selectedTabIds = signal<number[]>([]);
  readonly orderTabs = computed(() => {
    const orderMenu = this.menuOptions().find((menu) => this.isOrdersMenu(menu));
    return orderMenu?.tabs ?? [];
  });
  readonly roleOptions = computed(() => {
    if (this.auth.role() === 'Super Admin') {
      return [
        { value: 'SUPER_ADMIN' as const, label: 'Super Admin' },
        { value: 'ADMIN' as const, label: 'Admin' },
        { value: 'BACKEND_USER' as const, label: 'Backend User' },
      ];
    }
    if (this.auth.role() === 'Admin') {
      return [
        { value: 'ADMIN' as const, label: 'Admin' },
        { value: 'BACKEND_USER' as const, label: 'Backend User' },
      ];
    }
    return [{ value: 'BACKEND_USER' as const, label: 'Backend User' }];
  });

  readonly superAdminCount = computed(() => this.staff().filter((item) => item.role === 'Super Admin').length);
  readonly adminCount = computed(() => this.staff().filter((item) => item.role === 'Admin').length);
  readonly backendCount = computed(() => this.staff().filter((item) => item.role === 'Backend User').length);

  readonly form = this.fb.nonNullable.group({
    fullName: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(120)]],
    loginId: ['', [Validators.required, Validators.pattern(LOGIN_ID)]],
    email: ['', [Validators.email, Validators.maxLength(180)]],
    password: ['', [Validators.required, Validators.pattern(STRONG_PASSWORD)]],
    role: ['BACKEND_USER' as RegisterableAccountRole, Validators.required],
    active: [true],
  });

  ngOnInit(): void {
    this.loadStaff();
    this.roleChanges = this.form.controls.role.valueChanges.subscribe(() => {
      if (this.modalOpen()) this.loadMenus();
    });
  }

  ngOnDestroy(): void { this.menuRequest?.unsubscribe(); this.roleChanges?.unsubscribe(); this.staffRequest?.unsubscribe(); }

  loadStaff(): void {
    this.staffRequest?.unsubscribe();
    this.staffPage.set(0);
    this.hasMore.set(true);
    this.pageError.set(false);
    this.loading.set(true);
    this.error.set(null);
    this.staffRequest = this.data.getStaffPage(0, 20).pipe(finalize(() => this.loading.set(false))).subscribe({
      next: (result) => { this.staff.set(result.content); this.hasMore.set(!result.last); },
      error: (error: unknown) => {
        const message = this.errorMessage(error, 'Could not load staff accounts.');
        this.error.set(message);
        this.toast.error(message);
      },
    });
  }

  nextStaffPage(page: number): void {
    if (page <= this.staffPage() || this.loadingMore() || !this.hasMore()) return;
    this.loadStaffPage(page);
  }

  retryStaffPage(): void { this.loadStaffPage(this.staffPage() + 1); }

  private loadStaffPage(page: number): void {
    if (this.loadingMore() || !this.hasMore()) return;
    this.loadingMore.set(true);
    this.pageError.set(false);
    this.staffRequest = this.data.getStaffPage(page, 20).pipe(finalize(() => this.loadingMore.set(false))).subscribe({
      next: (result) => {
        this.staff.update((rows) => { const ids = new Set(rows.map((row) => row.id)); return [...rows, ...result.content.filter((row) => !ids.has(row.id))]; });
        this.staffPage.set(page);
        this.hasMore.set(!result.last);
      },
      error: () => this.pageError.set(true),
    });
  }

  canManageAccount(account: Staff): boolean {
    const role = this.auth.role();
    return account.id !== this.auth.user()?.id && account.role !== 'Super Admin' && (role === 'Super Admin' || (role === 'Admin' && account.role === 'Backend User'));
  }

  canDeleteAccount(account: Staff): boolean {
    return this.auth.role() === 'Super Admin' && this.canManageAccount(account);
  }

  toggleStaffStatus(account: Staff): void {
    if (!this.canManageAccount(account) || this.staffActionId() !== null) return;
    const active = !account.active;
    this.staffActionId.set(account.id);
    this.data.setStaffActive(account.id, active).pipe(finalize(() => this.staffActionId.set(null))).subscribe({
      next: () => {
        this.staff.update((rows) => rows.map((row) => row.id === account.id ? { ...row, active } : row));
        if (this.editing()?.id === account.id) {
          this.editing.update((staff) => staff ? { ...staff, active } : staff);
          this.form.controls.active.setValue(active);
        }
        this.toast.success(active ? 'Staff account activated.' : 'Staff account deactivated.');
      },
      error: (error: unknown) => this.toast.error(this.errorMessage(error, 'Could not update staff status.')),
    });
  }

  setStaffAttendance(account: Staff, isPresent: boolean): void {
    if (!this.canManageAccount(account) || this.staffActionId() !== null || account.isPresent === isPresent) return;
    this.staffActionId.set(account.id);
    this.data.setStaffAttendance(account.id, isPresent).pipe(finalize(() => this.staffActionId.set(null))).subscribe({
      next: () => {
        this.staff.update((rows) => rows.map((row) => row.id === account.id ? { ...row, isPresent } : row));
        if (this.editing()?.id === account.id) this.editing.update((staff) => staff ? { ...staff, isPresent } : staff);
        this.toast.success(isPresent ? 'Staff marked present.' : 'Staff marked absent.');
      },
      error: (error: unknown) => this.toast.error(this.errorMessage(error, 'Could not update attendance.')),
    });
  }

  async deleteStaffAccount(account: Staff): Promise<void> {
    if (!this.canDeleteAccount(account) || this.staffActionId() !== null) return;
    if (!await this.confirmDialog.confirm(`Permanently delete staff account "${account.name}" (${account.loginId})?`)) return;
    this.staffActionId.set(account.id);
    this.data.deleteStaff(account.id).pipe(finalize(() => this.staffActionId.set(null))).subscribe({
      next: () => {
        this.staff.update((rows) => rows.filter((row) => row.id !== account.id));
        if (this.editing()?.id === account.id) this.closeModal();
        this.toast.success('Staff account deleted.');
      },
      error: (error: unknown) => this.toast.error(this.errorMessage(error, 'Could not delete staff account.')),
    });
  }

  private loadMenus(): void {
    this.menuRequest?.unsubscribe();
    this.menuOptions.set([]);
    this.allMenuOptions.set([]);
    this.selectedMenuIds.set([]);
    this.selectedTabIds.set([]);
    this.editPermissionsAvailable.set(false);
    this.unmatchedPermissions.set([]);
    this.permissionsCanBeReplaced.set(false);
    this.loadingMenus.set(true);
    this.menuError.set(null);
    const role = this.form.controls.role.value;
    this.menuRequest = this.data.getRegistrationMenuOptions(role).pipe(finalize(() => this.loadingMenus.set(false))).subscribe({
      next: (options) => {
        this.allMenuOptions.set(options);
        this.menuOptions.set(options);
        const current = this.editing();
        const originalRole = current?.role === 'Admin' ? 'ADMIN' : current?.role === 'Super Admin' ? 'SUPER_ADMIN' : 'BACKEND_USER';
        if (current && role === originalRole) this.setEditMenuSelection(current);
        else if (current) this.editPermissionsAvailable.set(options.length > 0);
        else this.applyRoleDefaults(role);
      },
      error: (error: unknown) => {
        const message = this.errorMessage(error, 'Could not load staff permissions.');
        this.menuError.set(message);
        this.toast.error(message);
      },
    });
  }

  retryMenus(): void {
    this.loadMenus();
  }

  openAdd(): void {
    this.editing.set(null);
    this.form.controls.loginId.enable({ emitEvent: false });
    const role: RegisterableAccountRole = this.auth.role() === 'Admin' || this.auth.role() === 'Super Admin'
      ? 'ADMIN'
      : 'BACKEND_USER';
    this.form.reset({ fullName: '', loginId: '', email: '', password: '', role, active: true }, { emitEvent: false });
    this.selectedMenuIds.set([]);
    this.selectedTabIds.set([]);
    this.editPermissionsAvailable.set(false);
    this.showPassword.set(false);
    this.permissionError.set(false);
    this.setPasswordRequired(true);
    this.modalOpen.set(true);
    this.loadMenus();
  }

  private applyRoleDefaults(role: RegisterableAccountRole): void {
    const menus = this.menuOptions();
    if (!menus.length) return;
    const defaultTitles = role === 'ADMIN'
      ? ['products', 'customers', 'brands', 'orders']
      : role === 'BACKEND_USER' ? ['orders'] : [];
    const selected = role === 'SUPER_ADMIN'
      ? menus
      : menus.filter((menu) => defaultTitles.includes(menu.title.trim().toLowerCase()) || (defaultTitles.includes('orders') && this.isOrdersMenu(menu)));
    this.selectedMenuIds.set(selected.map((menu) => menu.id));
    const orders = selected.find((menu) => this.isOrdersMenu(menu));
    this.selectedTabIds.set(role === 'ADMIN' || role === 'SUPER_ADMIN' ? (orders?.tabs.map((tab) => tab.id) ?? []) : []);
  }

  openEdit(staff: Staff): void {
    this.editing.set(staff);
    this.editPermissionsAvailable.set(false);
    this.form.controls.loginId.disable({ emitEvent: false });
    this.form.reset({
      fullName: staff.name,
      loginId: staff.loginId || '',
      email: staff.email,
      password: '',
      role: staff.role === 'Admin' ? 'ADMIN' : staff.role === 'Super Admin' ? 'SUPER_ADMIN' : 'BACKEND_USER',
      active: staff.active,
    }, { emitEvent: false });
    this.selectedMenuIds.set([]);
    this.selectedTabIds.set([]);
    this.showPassword.set(false);
    this.permissionError.set(false);
    this.setPasswordRequired(false);
    this.modalOpen.set(true);
    this.loadMenus();
  }

  closeModal(): void {
    if (this.saving()) return;
    this.menuRequest?.unsubscribe();
    this.modalOpen.set(false);
    this.editing.set(null);
  }

  toggleMenu(menuId: number, checked: boolean): void {
    this.selectedMenuIds.update((ids) => checked ? [...new Set([...ids, menuId])] : ids.filter((id) => id !== menuId));
    const menu = this.menuOptions().find((item) => item.id === menuId);
    if (!checked) {
      const tabIds = new Set(menu?.tabs.map((tab) => tab.id) ?? []);
      this.selectedTabIds.update((ids) => ids.filter((id) => !tabIds.has(id)));
    } else if (this.form.controls.role.value === 'ADMIN' && menu?.tabs.length) {
      this.selectedTabIds.update((ids) => [...new Set([...ids, ...menu.tabs.map((tab) => tab.id)])]);
    }
  }

  toggleTab(tabId: number, checked: boolean): void {
    this.selectedTabIds.update((ids) => checked ? [...new Set([...ids, tabId])] : ids.filter((id) => id !== tabId));
  }

  hasMenu(menuId: number): boolean { return this.selectedMenuIds().includes(menuId); }
  hasTab(tabId: number): boolean { return this.selectedTabIds().includes(tabId); }

  showMenuTabs(menu: RegistrationMenuOption): boolean {
    return this.form.controls.role.value !== 'BACKEND_USER' && menu.hasTab && menu.tabs.length > 0;
  }

  showAdminOrderTabs(): boolean {
    const orderMenu = this.menuOptions().find((menu) => this.isOrdersMenu(menu));
    return this.form.controls.role.value === 'ADMIN' && !!orderMenu?.tabs.length;
  }

  ordersFeatureSelected(): boolean {
    const orderMenu = this.menuOptions().find((menu) => this.isOrdersMenu(menu));
    return !!orderMenu && this.hasMenu(orderMenu.id);
  }

  setStatus(value: string): void {
    this.form.controls.active.setValue(value === 'ACTIVE');
  }

  togglePassword(): void {
    this.showPassword.update((visible) => !visible);
  }

  submit(): void {
    if (this.saving()) return;
    this.form.markAllAsTouched();
    this.permissionError.set(false);
    if (this.form.invalid) {
      this.focusFirstInvalid();
      this.toast.error('Please correct the highlighted staff details.');
      return;
    }
    const value = this.form.getRawValue();
    const password = value.password;
    const current = this.editing();

    if (current && (this.loadingMenus() || !this.editPermissionsAvailable())) {
      this.toast.error('Resolve the staff permissions before saving this account.');
      return;
    }

    if (value.role === 'SUPER_ADMIN' && (!current || current.role !== 'Super Admin')) {
      this.toast.error('A Super Admin account cannot be created here.');
      return;
    }

    const originalRole = current?.role === 'Admin' ? 'ADMIN' : current?.role === 'Super Admin' ? 'SUPER_ADMIN' : 'BACKEND_USER';
    if (current && value.role !== originalRole && (this.loadingMenus() || !this.editPermissionsAvailable())) {
      this.toast.error('Load the permissions for the selected role before saving.');
      return;
    }
    if ((!current || value.role !== originalRole) && this.selectedMenuIds().length === 0) {
      this.permissionError.set(true);
      this.toast.error('Select at least one allowed feature for this account.');
      return;
    }

    this.saving.set(true);
    if (current) {
      const updated: Staff = {
        ...current,
        name: value.fullName.trim(),
        loginId: value.loginId.trim(),
        email: value.email.trim(),
        role: value.role === 'SUPER_ADMIN' ? 'Super Admin' : value.role === 'ADMIN' ? 'Admin' : 'Backend User',
        active: value.active,
        menuIds: this.editPermissionsAvailable() ? this.selectedMenuIds() : undefined,
        orderTabIds: this.editPermissionsAvailable() ? this.selectedTabIds() : undefined,
      };
      this.data.updateStaffAccount(updated, password).pipe(finalize(() => this.saving.set(false))).subscribe({
        next: (saved) => {
          this.staff.update((rows) => rows.map((row) => row.id === saved.id ? saved : row));
          this.toast.success('Staff credentials updated successfully.');
          this.closeAfterSave();
        },
        error: (error: unknown) => this.toast.error(this.errorMessage(error, 'Could not update staff credentials.')),
      });
      return;
    }

    const payload: RegisterAccountRequest = {
      fullName: value.fullName.trim(),
      loginId: value.loginId.trim(),
      email: value.email.trim(),
      password,
      role: value.role,
      status: value.active ? 'ACTIVE' : 'INACTIVE',
      menus: this.selectedMenuIds(),
      orderTabs: this.selectedTabIds(),
    };
    this.data.registerAccount(payload).pipe(finalize(() => this.saving.set(false))).subscribe({
      next: () => {
        this.toast.success('Staff account created successfully.');
        this.closeAfterSave();
        this.loadStaff();
      },
      error: (error: unknown) => this.toast.error(this.errorMessage(error, 'Could not create staff account.')),
    });
  }

  private closeAfterSave(): void {
    this.modalOpen.set(false);
    this.editing.set(null);
  }

  private setPasswordRequired(required: boolean): void {
    const control = this.form.controls.password;
    control.setValidators(required
      ? [Validators.required, Validators.pattern(STRONG_PASSWORD)]
      : [Validators.pattern(/^$|(?=.{8,72}$)(?=.*[A-Z])(?=.*[a-z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]+$/)]);
    control.updateValueAndValidity({ emitEvent: false });
  }

  private setEditMenuSelection(staff: Staff): void {
    if (!this.menuOptions().length) return;
    const result = mapStaffPermissions(staff, this.allMenuOptions());
    this.selectedMenuIds.set(result.menuIds);
    this.selectedTabIds.set(result.tabIds);
    this.unmatchedPermissions.set(result.unmatched);
    this.permissionsCanBeReplaced.set(result.complete && result.unmatched.length > 0);
    this.editPermissionsAvailable.set(result.complete && result.unmatched.length === 0);
  }

  setReplacePermissions(confirmed: boolean): void {
    if (this.permissionsCanBeReplaced()) this.editPermissionsAvailable.set(confirmed);
  }

  private menuKey(value: string): string {
    return value.toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  private isOrdersMenu(menu: RegistrationMenuOption): boolean {
    return ['orders', 'neworder', 'neworders'].includes(this.menuKey(menu.title));
  }

  private focusFirstInvalid(): void {
    requestAnimationFrame(() => {
      const field = this.host.nativeElement.querySelector('[aria-invalid="true"]') as HTMLElement | null;
      field?.focus();
    });
  }

  private errorMessage(error: unknown, fallback: string): string {
    return error instanceof Error && error.message.trim() ? error.message : fallback;
  }
}
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
