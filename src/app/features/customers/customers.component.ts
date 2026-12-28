import { SearchSelectDirective } from '../../shared/search-select.directive';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  HostListener,
  inject,
  OnInit,
  signal,
  ViewChild,
} from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, ValidatorFn, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { BrandDiscount, Customer, PriceTier, Product, Station } from '../../core/models';
import { DataService } from '../../core/data/data.service';
import { AppStateService } from '../../core/services/app-state.service';
import { BrandService } from '../../core/services/brand.service';
import { BasketService } from '../../core/services/basket.service';
import { CatalogService } from '../../core/services/catalog.service';
import { ToastService } from '../../core/services/toast.service';
import { PaginationComponent, pageItems } from '../../shared/pagination.component';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const LOGIN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{2,79}$/;
const PASSWORD_PATTERN = /^(?=.*[A-Z])(?=.*[a-z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,72}$/;
const phoneNumberValidator: ValidatorFn = (control: AbstractControl): ValidationErrors | null => {
  const value = String(control.value ?? '').trim();
  if (!value) return null;
  if (!/^\d+$/.test(value)) return { phoneFormat: true };
  if (value.length !== 10) return { phoneLength: true };
  return /^[6-9]/.test(value) ? null : { phoneStart: true };
};

/**
 * Customers management: list/search, add/edit account (full profile matching
 * the prototype: Login ID, 4-digit password, station, price category, WhatsApp,
 * contact, shipping, reminder day, brand discounts, per-product overrides) and
 * "Create order" which sets the staff ordering context.
 */
@Component({
  selector: 'app-customers',
  imports: [SearchSelectDirective, ReactiveFormsModule, PaginationComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './customers.component.html',
  styleUrl: './customers.component.scss',
})
export class CustomersComponent implements OnInit {
  readonly pageItems = pageItems;
  readonly customerPage = signal(0);
  private readonly resetCustomerPage = effect(() => {
    this.search(); this.categoryFilter(); this.statusFilter();
    this.customerPage.set(0);
  });
  private readonly loadForFilters = effect(() => {
    if (this.search().trim() || this.categoryFilter() !== 'All' || this.statusFilter() !== 'All') this.catalog.loadCustomers();
  });
  private readonly confirmDialog = inject(ConfirmDialogService);
  private readonly catalog = inject(CatalogService);
  private readonly brandService = inject(BrandService);
  private readonly data = inject(DataService);
  private readonly appState = inject(AppStateService);
  private readonly basket = inject(BasketService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder);
  @ViewChild('businessNameInput') private businessNameInput?: ElementRef<HTMLInputElement>;
  @ViewChild('customerForm') private customerForm?: ElementRef<HTMLFormElement>;

  readonly loading = this.catalog.customersLoading;
  readonly error = this.catalog.customersError;
  readonly customers = this.catalog.customers;
  readonly customersHasMore = this.catalog.customersHasMore;
  readonly customersLoadingMore = this.catalog.customersLoadingMore;
  readonly customersPageError = this.catalog.customersPageError;
  readonly products = this.catalog.products;
  readonly brands = this.brandService.brands;
  readonly brandsLoading = this.brandService.loading;
  readonly brandsError = this.brandService.error;

  readonly search = signal('');
  readonly categoryFilter = signal<'All' | PriceTier>('All');
  readonly statusFilter = signal<'All' | 'Active' | 'Inactive'>('All');
  readonly editing = signal<Customer | null>(null);
  readonly modalOpen = signal(false);
  readonly showPassword = signal(false);
  readonly saving = signal(false);
  readonly customerSaveError = signal('');
  readonly loadingDetails = signal(false);
  readonly updatingStatusId = signal<number | null>(null);
  readonly deletingCustomerId = signal<number | null>(null);
  readonly stationAddOpen = signal(false);
  readonly stationDraft = signal('');
  readonly stationDraftError = signal('');
  readonly stationSaving = signal(false);
  readonly orderRightsEnabled = signal<boolean | null>(null);
  readonly orderRightsSaving = signal(false);
  readonly orderRightsError = signal('');
  /** True while Phone No. is mirroring the WhatsApp number. */
  private readonly phoneMirrorsWhatsapp = signal(true);
  private scrollToOverrides = false;
  readonly supportsProductPriceOverrides = this.data.supportsProductPriceOverrides;
  readonly canDeleteCustomers = computed(() => this.appState.role() === 'Super Admin');
  readonly tiers: PriceTier[] = ['A', 'B', 'C'];
  readonly weekdays = WEEKDAYS;

  /** Known stations derived from existing customers, plus any added inline. */
  readonly stations = signal<string[]>([]);
  private readonly stationIds = signal<Record<string, number>>({});

  /** Auto-generated Customer ID shown (read-only) when adding. */
  readonly generatedId = signal<string>('');

  readonly form = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.pattern(/\S/), Validators.maxLength(120)]],
    loginId: ['', [Validators.required, Validators.pattern(LOGIN_ID_PATTERN)]],
    loginPassword: [
      '',
      [
        Validators.required,
        Validators.pattern(PASSWORD_PATTERN),
      ],
    ],
    station: ['', [Validators.required]],
    category: ['', [Validators.required]],
    whatsapp: ['', [Validators.required, Validators.maxLength(10), phoneNumberValidator]],
    phone: ['', [Validators.maxLength(10), phoneNumberValidator]],
    email: ['', [Validators.email]],
    contact: ['', [Validators.maxLength(120)]],
    address: ['', [Validators.maxLength(300)]],
    reminderDay: ['', [Validators.required]],
    active: ['', [Validators.required]],
  });

  /** Per-product override working copy (productId -> price|null). */
  readonly overrides = signal<Record<number, number | null>>({});
  /** Per-brand discount working copy (brand -> discount rule|null). */
  readonly discounts = signal<Record<string, BrandDiscount | null>>({});
  readonly selectedDiscountBrand = signal('');
  readonly discountDraft = signal('');
  readonly discountQuantityDraft = signal('');
  readonly discountRows = computed(() => Object.entries(this.discounts())
    .filter((entry): entry is [string, BrandDiscount] => entry[1] != null)
    .map(([brand, discount]) => ({ brand, ...discount })));

  readonly filtered = computed<Customer[]>(() => {
    const term = this.search().trim().toLowerCase();
    const cat = this.categoryFilter();
    const status = this.statusFilter();
    return this.customers().filter((c) => {
      if (cat !== 'All' && c.category !== cat) {
        return false;
      }
      if ((status === 'Active' && !c.active) || (status === 'Inactive' && c.active)) return false;
      return `${c.name} ${c.code} ${c.phone} ${c.email} ${c.loginId ?? ''}`
        .toLowerCase()
        .includes(term);
    });
  });
  readonly activeCount = computed(() => this.customers().filter((customer) => customer.active).length);
  readonly inactiveCount = computed(() => this.customers().filter((customer) => !customer.active).length);

  ngOnInit(): void {
    this.catalog.loadNextCustomerPage();
    this.refreshStations();
  }

  private mergeStations(stations: Station[]): void {
    const ids = { ...this.stationIds() };
    const names = new Map(this.stations().map((name) => [name.toLowerCase(), name]));
    for (const station of stations) {
      if (!station.name.trim()) continue;
      const key = station.name.trim().toLowerCase();
      names.set(key, station.name.trim());
      if (station.id > 0) ids[key] = station.id;
    }
    this.stationIds.set(ids);
    this.stations.set([...names.values()].sort((a, b) => a.localeCompare(b)));
  }

  private refreshStations(): void {
    const set = new Set<string>();
    const ids = { ...this.stationIds() };
    for (const c of this.customers()) {
      const s = (c.station ?? '').trim();
      if (s) {
        set.add(s);
        if (c.stationId) ids[s.toLowerCase()] = c.stationId;
      }
      // Fall back to the last address segment so there are sensible defaults.
      const area = c.address.split(',').map((p) => p.trim()).pop();
      if (area) {
        set.add(area);
      }
    }
    this.stationIds.set(ids);
    this.mergeStations([...set].map((name) => ({ id: ids[name.toLowerCase()] ?? 0, name })));
  }

  retryCatalog(): void {
    if (this.search().trim() || this.categoryFilter() !== 'All' || this.statusFilter() !== 'All') this.catalog.loadCustomers(true);
    else this.catalog.loadNextCustomerPage();
  }

  nextCustomerPage(page: number): void {
    if (page <= this.customerPage() || this.customersLoadingMore()) return;
    this.customerPage.set(page);
    this.catalog.loadNextCustomerPage();
  }

  retryCustomerPage(): void { this.catalog.loadNextCustomerPage(); }

  private nextCustomerId(): string {
    const maxId = this.customers().reduce((m, c) => Math.max(m, c.id), 0);
    return 'CUS-' + String(maxId + 1).padStart(4, '0');
  }

  priceRule(c: Customer): string {
    return Object.keys(c.overrides ?? {}).length ? 'Category price + override' : 'Category price';
  }

  toggleOrderRights(): void {
    const customer = this.editing();
    const current = this.orderRightsEnabled();
    if (!customer || current === null || this.orderRightsSaving() || this.saving() || this.updatingStatusId() !== null || this.deletingCustomerId() !== null) return;
    const next = !current;
    this.orderRightsError.set('');
    this.orderRightsSaving.set(true);
    this.catalog.setCustomerOrderRight(customer.id, next).subscribe({
      next: () => {
        this.orderRightsEnabled.set(next);
        this.editing.update((editing) => editing?.id === customer.id ? { ...editing, orderRight: next } : editing);
        this.orderRightsSaving.set(false);
        this.toast.success(next ? 'Order rights enabled.' : 'Order rights disabled.');
      },
      error: (error: unknown) => {
        this.orderRightsSaving.set(false);
        this.orderRightsError.set(error instanceof Error ? error.message : 'Could not update order rights. Please try again.');
      },
    });
  }

  productCategoryPrice(product: Product): number | undefined {
    const category = this.form.controls.category.value;
    return this.tiers.includes(category as PriceTier)
      ? product.categoryPrices[category as PriceTier]
      : undefined;
  }

  openNew(): void {
    if (this.loadingDetails() || this.saving()) return;
    if (this.customersHasMore()) {
      this.catalog.ensureCustomersLoaded().subscribe({ next: () => this.openNew(), error: () => this.toast.error('Could not load customers. Please retry.') });
      return;
    }
    this.showPassword.set(false);
    this.brandService.load();
    this.refreshStations();
    this.editing.set(null);
    this.orderRightsEnabled.set(null);
    this.orderRightsError.set('');
    this.phoneMirrorsWhatsapp.set(true);
    this.customerSaveError.set('');
    this.setPasswordRequired(true);
    this.generatedId.set(this.nextCustomerId());
    this.form.reset({
      name: '',
      loginId: '',
      loginPassword: '',
      station: '',
      category: '',
      whatsapp: '',
      phone: '',
      email: '',
      contact: '',
      address: '',
      reminderDay: '',
      active: '',
    });
    this.overrides.set({});
    this.discounts.set({});
    this.selectedDiscountBrand.set('');
    this.discountDraft.set('');
    this.discountQuantityDraft.set('');
    this.stationAddOpen.set(false);
    this.stationDraft.set('');
    this.scrollToOverrides = false;
    this.modalOpen.set(true);
    this.focusBusinessName();
  }

  openEdit(customer: Customer): void {
    if (this.loadingDetails() || this.saving()) return;
    this.brandService.load();
    this.refreshStations();
    this.loadingDetails.set(true);
    this.data.getCustomer(customer.id).subscribe({
      next: (details) => {
        this.loadingDetails.set(false);
        this.populateEdit(details);
      },
      error: () => {
        this.loadingDetails.set(false);
        this.toast.error('Could not load customer details.');
      },
    });
  }

  private populateEdit(customer: Customer): void {
    this.showPassword.set(false);
    this.editing.set(customer);
    this.orderRightsEnabled.set(customer.orderRight ?? null);
    this.orderRightsError.set('');
    this.phoneMirrorsWhatsapp.set((customer.phone ?? '') === (customer.whatsapp ?? customer.phone ?? ''));
    this.customerSaveError.set('');
    this.setPasswordRequired(false);
    this.generatedId.set(customer.customerId ?? 'CUS-' + String(customer.id).padStart(4, '0'));
    this.form.setValue({
      name: customer.name,
      loginId: customer.loginId ?? customer.code,
      loginPassword: customer.loginPassword ?? '',
      station: customer.station ?? (customer.address.split(',').map((p) => p.trim()).pop() ?? ''),
      category: customer.category,
      whatsapp: customer.whatsapp ?? customer.phone,
      phone: customer.phone,
      email: customer.email,
      contact: customer.contact ?? '',
      address: customer.address,
      reminderDay: this.validReminderDay(customer.reminderDay),
      active: customer.active ? 'ACTIVE' : 'INACTIVE',
    });
    this.form.markAsPristine();
    this.form.markAsUntouched();
    const ov: Record<number, number | null> = {};
    for (const [pid, price] of Object.entries(customer.overrides ?? {})) {
      ov[Number(pid)] = price;
    }
    this.overrides.set(ov);
    const disc: Record<string, BrandDiscount | null> = {};
    for (const [brand, discount] of Object.entries(customer.brandDiscounts ?? {})) {
      disc[brand] = discount;
    }
    this.discounts.set(disc);
    this.selectedDiscountBrand.set('');
    this.discountDraft.set('');
    this.discountQuantityDraft.set('');
    this.stationAddOpen.set(false);
    this.stationDraft.set('');
    this.modalOpen.set(true);
    this.focusBusinessName();
    if (this.scrollToOverrides) {
      this.scrollToOverrides = false;
      requestAnimationFrame(() =>
        document.getElementById('customer-price-overrides')?.scrollIntoView({ behavior: 'smooth' }),
      );
    }
  }

  close(): void {
    if (this.saving() || this.orderRightsSaving()) return;
    this.modalOpen.set(false);
    this.customerSaveError.set('');
    this.cancelStationCreation();
  }

  @HostListener('document:keydown.escape', ['$event'])
  onEscape(event: Event): void {
    if (!this.modalOpen() || this.saving() || this.orderRightsSaving()) return;
    event.preventDefault();
    this.close();
  }

  private focusBusinessName(): void {
    requestAnimationFrame(() => this.businessNameInput?.nativeElement.focus());
  }

  private focusFirstInvalidField(): void {
    requestAnimationFrame(() =>
      this.customerForm?.nativeElement.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
    );
  }

  private validReminderDay(value?: string): string {
    const normalized = value?.trim().toLowerCase();
    return this.weekdays.find((day) => day.toLowerCase() === normalized) ?? 'Tuesday';
  }

  private setPasswordRequired(required: boolean): void {
    const validators = [Validators.pattern(PASSWORD_PATTERN)];
    if (required) validators.unshift(Validators.required);
    this.form.controls.loginPassword.setValidators(validators);
    this.form.controls.loginPassword.updateValueAndValidity({ emitEvent: false });
  }

  addStation(): void {
    this.stationDraft.set('');
    this.stationDraftError.set('');
    this.stationAddOpen.set(true);
  }

  updateStationDraft(value: string): void {
    this.stationDraft.set(value);
    this.stationDraftError.set(this.stationNameError(value));
  }

  private stationNameError(value: string): string {
    const name = value.trim();
    if (!name) return 'Station name is required.';
    if (name.length > 100) return 'Station name must be 100 characters or fewer.';
    if (/[\u0000-\u001f\u007f]/.test(name)) return 'Station name contains invalid characters.';
    return '';
  }

  saveStation(): void {
    const name = this.stationDraft().trim();
    const validationError = this.stationNameError(name);
    this.stationDraftError.set(validationError);
    if (validationError || this.stationSaving()) return;
    const existing = this.stations().find((station) => station.toLowerCase() === name.toLowerCase());
    if (existing) {
      this.selectStation(existing);
      this.toast.info('That station already exists; it has been selected.');
      return;
    }
    this.stationSaving.set(true);
    this.data.createStation(name).subscribe({
      next: (station) => {
        this.stationSaving.set(false);
        this.mergeStations([station]);
        this.selectStation(station.name);
        this.toast.success('Station added successfully.');
      },
      error: (err: unknown) => {
        this.stationSaving.set(false);
        this.toast.error(err instanceof Error ? err.message : 'Could not add station.');
      },
    });
  }

  private selectStation(name: string): void {
    this.form.controls.station.setValue(name);
    this.form.controls.station.markAsTouched();
    this.stationAddOpen.set(false);
    this.stationDraft.set('');
    this.stationDraftError.set('');
  }

  cancelStationCreation(): void {
    this.stationAddOpen.set(false);
    this.stationDraft.set('');
    this.stationDraftError.set('');
  }

  retryBrands(): void {
    this.brandService.load(true);
  }

  onWhatsappInput(value: string): void {
    const whatsapp = value.replace(/\D/g, '').slice(0, 10);
    this.form.controls.whatsapp.setValue(whatsapp);
    if (this.phoneMirrorsWhatsapp() || !this.form.controls.phone.value.trim()) {
      this.form.controls.phone.setValue(whatsapp);
      this.form.controls.phone.markAsTouched();
      this.form.controls.phone.markAsDirty();
      this.phoneMirrorsWhatsapp.set(true);
    }
  }

  onPhoneInput(value: string): void {
    const phone = value.replace(/\D/g, '').slice(0, 10);
    this.form.controls.phone.setValue(phone);
    this.phoneMirrorsWhatsapp.set(phone === this.form.controls.whatsapp.value || !phone);
  }

  overrideValue(productId: number): number | null {
    return this.overrides()[productId] ?? null;
  }

  setOverride(productId: number, value: string): void {
    const n = value.trim() === '' ? null : Number(value);
    this.overrides.update((m) => ({ ...m, [productId]: Number.isFinite(n as number) ? n : null }));
  }

  selectDiscountBrand(brand: string): void {
    this.selectedDiscountBrand.set(brand);
    const currentDiscount = this.discounts()[brand];
    this.discountDraft.set(currentDiscount == null ? '' : String(currentDiscount.discountPercent));
    this.discountQuantityDraft.set(currentDiscount == null ? '' : String(currentDiscount.quantity));
  }

  hasBrandDiscount(brand: string): boolean {
    return this.discounts()[brand] != null;
  }

  applyBrandDiscount(): void {
    const brand = this.selectedDiscountBrand();
    const discountPercent = Number(this.discountDraft());
    const quantity = Number(this.discountQuantityDraft());
    if (!brand || !this.discountDraft().trim() || !Number.isFinite(discountPercent) || discountPercent < 0.1 || discountPercent > 100
      || !this.discountQuantityDraft().trim() || !Number.isInteger(quantity) || quantity < 1) {
      this.toast.error('Choose a brand, enter a discount from 0.1% to 100%, and a quantity of at least 1.');
      return;
    }
    this.discounts.update((current) => ({ ...current, [brand]: { discountPercent, quantity } }));
    this.selectedDiscountBrand.set(brand);
    this.discountDraft.set(String(discountPercent));
    this.discountQuantityDraft.set(String(quantity));
  }

  removeBrandDiscount(brand: string): void {
    this.discounts.update((current) => {
      const updated = { ...current };
      delete updated[brand];
      return updated;
    });
    if (this.selectedDiscountBrand() === brand) {
      this.discountDraft.set('');
      this.discountQuantityDraft.set('');
    }
  }

  save(): void {
    if (this.saving() || this.orderRightsSaving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.focusFirstInvalidField();
      return;
    }
    this.customerSaveError.set('');
    const raw = this.form.getRawValue();
    const loginId = raw.loginId.trim();
    const existing = this.editing();
    const duplicateLogin = this.customers().some((customer) =>
      customer.id !== existing?.id &&
      (customer.loginId ?? customer.code).trim().toLowerCase() === loginId.toLowerCase(),
    );
    if (duplicateLogin) {
      this.form.controls.loginId.setErrors({ ...this.form.controls.loginId.errors, duplicate: true });
      this.form.controls.loginId.markAsTouched();
      this.focusFirstInvalidField();
      return;
    }

    const cleanOverrides: Record<number, number> = {};
    for (const [pid, price] of Object.entries(this.overrides())) {
      if (price != null && price > 0) {
        cleanOverrides[Number(pid)] = price;
      }
    }
    const cleanDiscounts: Record<string, BrandDiscount> = {};
    for (const [brand, discount] of Object.entries(this.discounts())) {
      if (discount != null && discount.discountPercent > 0 && Number.isInteger(discount.quantity) && discount.quantity > 0) {
        cleanDiscounts[brand] = discount;
      }
    }

    const customer: Customer = {
      id: existing?.id ?? 0,
      name: raw.name.trim().replace(/\s+/g, ' '),
      code: loginId,
      customerId: this.generatedId(),
      loginId,
      loginPassword: raw.loginPassword.trim() || undefined,
      station: raw.station.trim(),
      stationId: this.stationIds()[raw.station.toLowerCase()] ?? (existing?.station === raw.station ? existing.stationId : undefined),
      phone: raw.phone.trim() || raw.whatsapp.trim(),
      whatsapp: raw.whatsapp.trim(),
      email: raw.email.trim(),
      category: raw.category as PriceTier,
      contact: raw.contact.trim().replace(/\s+/g, ' '),
      address: raw.address.trim(),
      reminderDay: raw.reminderDay,
      active: raw.active === 'ACTIVE',
      orderRight: existing?.orderRight,
      overrides: cleanOverrides,
      brandDiscounts: cleanDiscounts,
    };

    this.saving.set(true);
    this.catalog.saveCustomer(customer).subscribe({
      next: (saved) => {
        this.saving.set(false);
        this.modalOpen.set(false);
        this.refreshStations();
        this.toast.success(existing ? 'Customer updated successfully.' : 'Customer added successfully.');
      },
      error: (err: unknown) => {
        this.saving.set(false);
        const message = err instanceof Error ? err.message : 'Could not save the customer.';
        const userMessage = existing && !raw.loginPassword.trim() && /validation failed/i.test(message)
          ? 'The connected backend currently requires a password when editing a customer. Backend must make password optional for updates.'
          : /conflict|already exists|duplicate/i.test(message)
          ? 'Login ID, email, or customer details already exist. Use a unique Login ID/email and check the customer details.'
          : message;
        this.customerSaveError.set(userMessage);
        this.toast.error(userMessage);
      },
    });
  }

  startOrder(customer: Customer): void {
    if (this.orderRightsSaving()) return;
    this.appState.setStaffOrderCustomer(customer.id);
    this.router.navigate(['/app', 'products']);
  }

  setCustomerStatus(customer: Customer, active: boolean): void {
    if (this.updatingStatusId() !== null || this.orderRightsSaving()) return;
    this.updatingStatusId.set(customer.id);
    this.catalog.setCustomerActive(customer, active).subscribe({
      next: (saved) => {
        this.updatingStatusId.set(null);
        if (this.editing()?.id === saved.id) {
          this.editing.set(saved);
          this.form.controls.active.setValue(saved.active ? 'ACTIVE' : 'INACTIVE');
        }
        this.toast.success(active ? 'Customer activated.' : 'Customer deactivated.');
      },
      error: (error: unknown) => {
        this.updatingStatusId.set(null);
        this.toast.error(error instanceof Error ? error.message : 'Could not update customer status.');
      },
    });
  }

  async deleteCustomer(customer: Customer): Promise<void> {
    if (this.orderRightsSaving()) return;
    if (this.appState.role() !== 'Super Admin') {
      this.toast.error('Only Super Admin can permanently delete customers.');
      return;
    }
    if (this.customers().length <= 1) {
      this.toast.error('Keep at least one customer account.');
      return;
    }
    if (this.basket.snapshotByCustomer()[customer.id]?.length) {
      this.toast.error('Cannot delete: customer has an active basket. Deactivate it instead.');
      return;
    }
    if (!await this.confirmDialog.confirm(`Permanently delete ${customer.name} (${customer.code})? This cannot be undone.`)) {
      return;
    }

    this.deletingCustomerId.set(customer.id);
    this.data.getOrders().subscribe({
      next: (orders) => {
        if (orders.some((order) => order.customerId === customer.id)) {
          this.deletingCustomerId.set(null);
          this.toast.error('Cannot delete: customer has order history. Deactivate it instead.');
          return;
        }
        this.catalog.deleteCustomer(customer.id).subscribe({
          next: () => {
            this.deletingCustomerId.set(null);
            this.refreshStations();
            if (this.editing()?.id === customer.id) this.close();
            this.toast.success('Customer deleted.');
          },
          error: (error: unknown) => {
            this.deletingCustomerId.set(null);
            this.toast.error(error instanceof Error ? error.message : 'Could not delete customer.');
          },
        });
      },
      error: () => {
        this.deletingCustomerId.set(null);
        this.toast.error('Could not verify customer order history; customer was not deleted.');
      },
    });
  }

  openPriceOverrides(customer: Customer): void {
    if (!this.supportsProductPriceOverrides) {
      this.toast.error('Per-product price overrides are not supported by the connected API yet.');
      return;
    }
    this.scrollToOverrides = true;
    this.openEdit(customer);
  }
}
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
