import { SearchSelectDirective } from '../../shared/search-select.directive';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { PaginationComponent, pageItems } from '../../shared/pagination.component';
import { ActivatedRoute, Router } from '@angular/router';
import { finalize, firstValueFrom, Subscription, switchMap } from 'rxjs';
import { Customer, Product, ProductImage, PriceTier } from '../../core/models';
import { AppStateService } from '../../core/services/app-state.service';
import { AuthService } from '../../core/services/auth.service';
import { BrandService } from '../../core/services/brand.service';
import { CatalogService } from '../../core/services/catalog.service';
import { PackingGroupsService } from '../../core/services/packing-groups.service';
import { ToastService } from '../../core/services/toast.service';
import { AdminPhotoOrderService } from '../../core/services/admin-photo-order.service';
import { ProductShowcaseService, ShowcaseBanner } from '../../core/services/product-showcase.service';
import { activeImageSrc, hasActiveImage, isOrderableFor, money, priceFor } from '../../core/utils/pricing.util';
import { OrderModalComponent } from './order-modal.component';
import { ProductModalComponent } from './product-modal.component';
import { BasketReviewModalComponent } from '../basket/basket-review-modal.component';
import { BasketService } from '../../core/services/basket.service';
import { DataService } from '../../core/data/data.service';

type StatusFilter = 'All' | 'Active' | 'Archived' | 'Deactivated';
type ProductSort = 'Relevance' | 'A–Z' | 'MRP: low to high' | 'MRP: high to low';

interface PhotoDraft { name: string; caption: string; src: string; file: File; }

/**
 * Products catalogue. Behaviour mirrors the prototype:
 * - Customers / staff-ordering see only orderable products and an "Order" button.
 * - Admins browsing see all products with pricing and management affordances.
 */
@Component({
  selector: 'app-products',
  imports: [SearchSelectDirective, OrderModalComponent, ProductModalComponent, BasketReviewModalComponent, PaginationComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './products.component.html',
  styleUrls: ['./products.component.scss', './products-dialogs.component.scss'],
})
export class ProductsComponent implements OnInit {
  readonly pageItems = pageItems;
  readonly productPage = signal(0);
  private readonly resetProductPage = effect(() => {
    this.search(); this.brandFilter(); this.productCategoryFilter(); this.sizeFilter(); this.sort(); this.statusFilter();
    this.productPage.set(0);
  });
  private readonly loadForFilters = effect(() => {
    if (this.search().trim() || this.brandFilter() !== 'All' || this.productCategoryFilter() !== 'All' ||
        this.sizeFilter() !== 'All' || this.sort() !== 'Relevance' || this.statusFilter() !== 'All' || this.orderingMode()) {
      this.catalog.loadProducts();
    }
  });
  private readonly confirmDialog = inject(ConfirmDialogService);
  private readonly catalog = inject(CatalogService);
  private readonly data = inject(DataService);
  private readonly basket = inject(BasketService);
  private readonly packingGroups = inject(PackingGroupsService);
  private readonly brandService = inject(BrandService);
  private readonly appState = inject(AppStateService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly showcase = inject(ProductShowcaseService);
  private readonly destroyRef = inject(DestroyRef);
  private showcaseLoadSubscription?: Subscription;
  private readonly photoOrders = inject(AdminPhotoOrderService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly loading = this.catalog.productsLoading;
  readonly error = this.catalog.productsError;
  readonly productsHasMore = this.catalog.productsHasMore;
  readonly productsLoadingMore = this.catalog.productsLoadingMore;
  readonly productsPageError = this.catalog.productsPageError;
  readonly role = this.appState.role;

  readonly search = signal('');
  readonly brandFilter = signal<string>('All');
  readonly productCategoryFilter = signal('All');
  readonly productCategories = ['All', 'MEN', 'WOMEN', 'KIDS'];
  readonly sizeFilter = signal('All');
  readonly categoryOptions = signal<string[]>([]);
  readonly categoriesLoading = signal(false);
  readonly categoriesError = signal(false);
  readonly sort = signal<ProductSort>('Relevance');
  readonly draftBrandFilter = signal('All');
  readonly draftSizeFilter = signal('All');
  readonly draftCategoryFilter = signal('All');
  readonly draftSort = signal<ProductSort>('Relevance');
  readonly advancedOpen = signal(false);
  readonly imageSearchPreview = signal('');
  readonly imageSearchMessage = signal('');
  readonly imageSearching = signal(false);
  /** Status tab: All / Active / Archived (staff catalogue view). */
  readonly statusFilter = signal<StatusFilter>('All');

  /** Product chosen to open the order modal, or null. */
  readonly orderProduct = signal<Product | null>(null);
  readonly preparingOrderProductId = signal<number | null>(null);
  readonly reviewBasketOpen = signal(false);

  /** Product edit/add modal state. undefined = closed, null = add, Product = edit. */
  readonly editProduct = signal<Product | null | undefined>(undefined);
  readonly deactivateProduct = signal<Product | null>(null);
  readonly productStatusSaving = signal(false);

  readonly isCustomer = computed(() => this.role() === 'Customer');
  readonly customerCanOrder = this.appState.customerCanOrder;
  readonly isStaff = this.appState.isStaff;
  readonly isStaffOrdering = this.appState.isStaffOrdering;
  readonly canManage = computed(() => this.role() === 'Admin' || this.role() === 'Super Admin');
  readonly canManageProducts = computed(() => this.canManage() && this.appState.canAccessFeature('Products'));
  readonly canManagePrices = computed(() => this.canManage() && this.appState.canAccessFeature('Prices'));
  readonly canManagePhotos = computed(() => this.canManageProducts());
  readonly canTakePhotoOrder = computed(() => this.canManage() && this.appState.canAccessMenu('Photo Order'));
  readonly canCreateOrders = computed(() => this.isStaff() && this.appState.canAccessMenu('New Orders'));

  readonly orderableCustomers = computed(() => this.catalog.activeCustomers());

  /** Customer-picker modal (opened by "＋ Create order"). */
  readonly pickerOpen = signal(false);
  readonly pickerSearch = signal('');
  readonly selectedPickerCustomerId = signal<number | null>(null);
  readonly customersLoading = this.catalog.customersLoading;
  readonly customersError = this.catalog.customersError;
  readonly featureableProducts = computed(() => this.catalog.products().filter((product) => product.active && !product.archived));
  readonly showcaseOpen = signal(false);
  readonly showcaseLoading = signal(false);
  readonly showcaseLoadError = signal(false);
  readonly featuredIds = signal<number[]>([]);
  readonly showcaseSearch = signal('');
  readonly showcasePage = signal(0);
  private readonly resetShowcasePage = effect(() => {
    this.showcaseSearch();
    this.showcasePage.set(0);
  });
  readonly schemeMessage = signal('');
  readonly showcaseBanners = signal<ShowcaseBanner[]>([]);
  readonly showcaseBannersLoading = signal(false);
  private showcaseSession = 0;
  readonly showcaseSaving = signal(false);
  readonly showcaseProducts = computed(() => {
    const term = this.showcaseSearch().trim().toLowerCase();
    return this.featureableProducts().filter((product) =>
      !term || `${product.name} ${product.code} ${product.brand}`.toLowerCase().includes(term),
    );
  });
  readonly photoOrderOpen = signal(false);
  readonly photoCustomerId = signal(0);
  readonly photoDraft = signal<PhotoDraft[]>([]);
  readonly photoOrderSubmitted = signal(false);
  readonly photoOrderSaving = signal(false);
  readonly photoFilesLoading = signal(false);
  readonly photoRequests = signal<{ id: number; customerName: string; photos: unknown[]; createdAt: string }[]>([]);
  readonly priceProduct = signal<Product | null>(null);
  readonly priceTiers: PriceTier[] = ['A', 'B', 'C'];
  readonly priceDraft = signal<Record<PriceTier, number>>({ A: 0, B: 0, C: 0 });
  readonly priceSaving = signal(false);
  readonly photoProduct = signal<Product | null>(null);
  readonly photoDraftImages = signal<ProductImage[]>([]);
  readonly photosSaving = signal(false);
  readonly photosLoading = signal(false);
  readonly photoPreview = signal<{ images: ProductImage[]; index: number; name: string } | null>(null);
  readonly photosLoadError = signal(false);

  readonly pickerResults = computed(() => {
    const term = this.pickerSearch().trim().toLowerCase();
    return this.orderableCustomers().filter((c) =>
      `${c.name} ${c.code} ${c.phone} ${c.whatsapp ?? ''} ${c.station ?? ''} ${c.loginId ?? ''}`
        .toLowerCase().includes(term),
    );
  });

  openPicker(): void {
    this.pickerSearch.set('');
    this.selectedPickerCustomerId.set(null);
    this.pickerOpen.set(true);
    this.catalog.loadCustomers();
  }

  closePicker(): void {
    this.pickerOpen.set(false);
  }

  retryCustomersLoad(): void {
    this.catalog.loadCustomers(true);
  }

  selectPickerCustomer(id: number): void {
    this.selectedPickerCustomerId.set(id);
  }

  confirmPickerCustomer(): void {
    const id = this.selectedPickerCustomerId();
    if (!id) return;
    this.appState.setStaffOrderCustomer(id);
    this.pickerOpen.set(false);
    const name = this.catalog.customerById(id)?.name ?? '';
    this.toast.show(`Choosing products for ${name}`);
  }

  startStaffOrder(customerId: string): void {
    const id = Number(customerId);
    if (id > 0) {
      this.appState.setStaffOrderCustomer(id);
    }
  }

  stopStaffOrder(): void {
    this.appState.clearStaffOrderCustomer();
  }

  /** The customer whose pricing applies to the current view. */
  readonly activeCustomer = computed<Customer | null>(() => {
    if (this.isCustomer()) {
      const user = this.auth.user();
      const loginId = user?.loginId?.trim().toLowerCase();
      const email = user?.email.trim().toLowerCase();
      return this.catalog.customers().find((customer) =>
        (!!loginId && customer.loginId?.trim().toLowerCase() === loginId)
        || (!!email && (customer.email?.trim().toLowerCase() === email || customer.loginId?.trim().toLowerCase() === email)),
      ) ?? null;
    }
    const id = this.appState.activeCustomerId();
    return id ? (this.catalog.customerById(id) ?? null) : null;
  });

  /** True when prices/order buttons should be customer-scoped. */
  readonly orderingMode = computed(() => this.isCustomer() || this.isStaffOrdering());

  readonly brandOptions = computed(() => ['All', ...this.brandService.brands().map((b) => b.name)]);
  readonly sizeOptions = computed(() => [
    'All',
    ...[...new Set(this.catalog.products().flatMap((product) => product.sizes ?? []))]
      .sort((a, b) => a - b)
      .map(String),
  ]);

  /** Counts shown on the status tabs. */
  readonly counts = computed(() => {
    const term = this.search().trim().toLowerCase();
    const all = this.catalog.products().filter((p) =>
      (this.brandFilter() === 'All' || p.brand === this.brandFilter()) &&
      (this.sizeFilter() === 'All' || (p.sizes ?? []).includes(Number(this.sizeFilter()))) &&
      (this.productCategoryFilter() === 'All' || p.category?.trim().toUpperCase() === this.productCategoryFilter().trim().toUpperCase()) &&
      `${p.name} ${p.code} ${p.brand}`.toLowerCase().includes(term),
    );
    return {
      all: all.length,
      active: all.filter((p) => p.active && !p.archived).length,
      archived: all.filter((p) => p.archived).length,
      deactivated: all.filter((p) => !p.active && !p.archived).length,
    };
  });

  readonly filtered = computed<Product[]>(() => {
    const term = this.search().trim().toLowerCase();
    const brand = this.brandFilter();
    const status = this.statusFilter();
    const ordering = this.orderingMode();
    const customer = this.activeCustomer();
    const size = this.sizeFilter();

    return this.catalog.products().filter((p) => {
      // Ordering views only ever show orderable products.
      if (ordering) {
        // Customers can browse every active product directly. A missing price
        // prevents ordering, but must not make the product disappear.
        if (this.isCustomer()) {
          if (!p.active || p.archived) return false;
        } else if (!isOrderableFor(p, customer)) {
          return false;
        }
      } else {
        // Staff catalogue: apply the status tab.
        if (status === 'Active' && (!p.active || p.archived)) {
          return false;
        }
        if (status === 'Archived' && !p.archived) {
          return false;
        }
        if (status === 'Deactivated' && (p.active || p.archived)) {
          return false;
        }
      }
      if (brand !== 'All' && p.brand !== brand) {
        return false;
      }
      if (this.productCategoryFilter() !== 'All' && p.category?.trim().toUpperCase() !== this.productCategoryFilter().trim().toUpperCase()) return false;
      if (size !== 'All' && !(p.sizes ?? []).includes(Number(size))) return false;
      const haystack = `${p.name} ${p.code} ${p.brand}`.toLowerCase();
      return haystack.includes(term);
    });
  });

  readonly results = computed(() => {
    const items = [...this.filtered()];
    switch (this.sort()) {
      case 'A–Z': return items.sort((a, b) => a.name.localeCompare(b.name));
      case 'MRP: low to high': return items.sort((a, b) => a.mrp - b.mrp);
      case 'MRP: high to low': return items.sort((a, b) => b.mrp - a.mrp);
      default: return items;
    }
  });

  readonly heading = computed(() => {
    if (this.isCustomer()) {
      return 'Shop products';
    }
    if (this.isStaffOrdering()) {
      return `Create order · ${this.activeCustomer()?.name ?? ''}`;
    }
    return 'Product catalogue';
  });

  ngOnInit(): void {
    this.catalog.loadNextProductPage();
    if (this.canManage()) this.loadFilterCategories();
    if (this.isCustomer()) this.catalog.loadCustomers();
    // Admin/Super Admin can open the photo-order modal directly from this page.
    // Load its customer picker here as well, rather than relying on a prior route.
    if (this.isStaffOrdering() || this.canTakePhotoOrder()) this.catalog.loadCustomers();
    if (!this.isCustomer()) this.brandService.load();
    const query = this.route.snapshot.queryParamMap;
    const startPhotoOrder = query.get('photoOrder') === '1';
    const startCreateOrder = query.get('createOrder') === '1';
    if (startPhotoOrder) {
      this.openPhotoOrder();
    } else if (startCreateOrder) {
      this.openPicker();
    }
    if (startPhotoOrder || startCreateOrder) {
      this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { photoOrder: null, createOrder: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    }
    const brand = this.route.snapshot.queryParamMap.get('brand');
    if (brand) {
      this.brandFilter.set(brand);
      this.draftBrandFilter.set(brand);
    }
    const search = this.route.snapshot.queryParamMap.get('search');
    if (search && this.isCustomer()) this.search.set(search);
  }

  toggleAdvancedSearch(): void {
    if (!this.advancedOpen()) this.catalog.loadProducts();
    this.advancedOpen.update((open) => !open);
  }

  nextProductPage(page: number): void {
    if (page <= this.productPage() || this.productsLoadingMore()) return;
    this.productPage.set(page);
    this.catalog.loadNextProductPage();
  }

  retryProductPage(): void { this.catalog.loadNextProductPage(); }

  updateCatalogueSearch(value: string): void {
    this.search.set(value);
    if (this.isCustomer() && this.brandFilter() !== 'All') {
      this.brandFilter.set('All');
      this.draftBrandFilter.set('All');
    }
    if (this.isCustomer() && (this.route.snapshot.queryParamMap.has('brand') || this.route.snapshot.queryParamMap.has('search'))) {
      this.router.navigate([], { relativeTo: this.route, queryParams: { brand: null, search: null }, queryParamsHandling: 'merge', replaceUrl: true });
    }
  }

  retryCatalogLoad(): void {
    if (this.search().trim() || this.brandFilter() !== 'All' || this.productCategoryFilter() !== 'All' ||
        this.sizeFilter() !== 'All' || this.sort() !== 'Relevance' || this.statusFilter() !== 'All' || this.orderingMode()) {
      this.catalog.loadProducts(true);
    } else {
      this.catalog.loadNextProductPage();
    }
    if (!this.isCustomer()) this.brandService.load(true);
  }

  applyAdvancedSearch(): void {
    this.brandFilter.set(this.draftBrandFilter());
    this.sizeFilter.set(this.draftSizeFilter());
    this.productCategoryFilter.set(this.draftCategoryFilter());
    this.sort.set(this.draftSort());
  }

  loadFilterCategories(): void {
    if (this.categoriesLoading()) return;
    this.categoriesLoading.set(true);
    this.categoriesError.set(false);
    this.data.getProductCategories().pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.categoriesLoading.set(false)),
    ).subscribe({
      next: (categories) => this.categoryOptions.set([...new Set(categories.map((category) => category.trim()).filter(Boolean))]),
      error: () => this.categoriesError.set(true),
    });
  }

  openShowcase(): void {
    this.catalog.loadProducts();
    this.showcaseSearch.set('');
    this.showcasePage.set(0);
    this.showcaseSession++;
    this.showcaseBannersLoading.set(false);
    this.showcaseOpen.set(true);
    this.loadShowcase();
  }

  loadShowcase(): void {
    this.showcaseLoadSubscription?.unsubscribe();
    this.showcaseLoading.set(true);
    this.showcaseLoadError.set(false);
    this.showcaseLoadSubscription = this.showcase.load().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (content) => {
        this.featuredIds.set([...content.featuredProductIds]);
        this.schemeMessage.set(content.message);
        this.showcaseBanners.set(content.banners.map((banner) => ({ ...banner })));
        this.showcaseLoading.set(false);
      },
      error: () => {
        this.showcaseLoading.set(false);
        this.showcaseLoadError.set(true);
      },
    });
  }

  closeShowcase(): void {
    this.showcaseSession++;
    this.showcaseBannersLoading.set(false);
    this.showcaseLoadSubscription?.unsubscribe();
    this.showcaseOpen.set(false);
  }

  toggleFeatured(productId: number): void {
    this.featuredIds.update((ids) => ids.includes(productId)
      ? ids.filter((id) => id !== productId)
      : [...ids, productId]);
  }

  async addShowcaseBanners(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    if (this.showcaseBannersLoading() || this.showcaseSaving()) { input.value = ''; return; }
    const session = this.showcaseSession;
    this.showcaseBannersLoading.set(true);
    const files = [...(input.files ?? [])];
    let rejected = 0;
    for (const file of files) {
      if (this.showcaseBanners().length >= 8 || file.size > 8 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        rejected++;
        continue;
      }
      try {
        const src = await this.compressImage(file, 1500, 500, 0.77, true);
        if (session !== this.showcaseSession) return;
        this.showcaseBanners.update((banners) => [...banners, { name: file.name, src, file }]);
      } catch {
        rejected++;
      }
    }
    input.value = '';
    if (session !== this.showcaseSession) return;
    this.showcaseBannersLoading.set(false);
    if (rejected) this.toast.show(`${rejected} banner photo(s) skipped; limit is 8, JPG/PNG/WebP, 8 MB each.`);
  }

  removeShowcaseBanner(index: number): void {
    this.showcaseBanners.update((banners) => banners.filter((_, i) => i !== index));
  }

  saveShowcase(): void {
    if (this.showcaseSaving() || this.showcaseLoading() || this.showcaseLoadError() || this.showcaseBannersLoading()) return;
    if (this.schemeMessage().trim().length > 2000) {
      this.toast.error('Banner details must be 2,000 characters or fewer.');
      return;
    }
    this.showcaseSaving.set(true);
    const files = this.showcaseBanners().flatMap((banner) => banner.file ? [banner.file] : []);
    this.showcase.save(this.featuredIds(), this.schemeMessage(), files).pipe(
      finalize(() => this.showcaseSaving.set(false)),
    ).subscribe({
      next: () => { this.closeShowcase(); this.toast.success('Featured products and banners saved.'); },
      error: () => this.toast.error('Could not save featured products and banners.'),
    });
  }

  openPhotoOrder(): void {
    this.photoCustomerId.set(0);
    this.photoDraft.set([]);
    this.photoRequests.set([]);
    this.photoOrderSubmitted.set(false);
    this.catalog.loadCustomers();
    this.photoOrderOpen.set(true);
  }

  closePhotoOrder(): void {
    if (this.photoOrderSaving() || this.photoFilesLoading()) return;
    this.photoOrderOpen.set(false);
  }

  async addPhotoOrderFiles(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    if (this.photoFilesLoading() || this.photoOrderSaving()) return;
    const files = [...(input.files ?? [])];
    const invalidFiles = files.filter((file) => !file.type.startsWith('image/') || file.size === 0 || file.size > 8 * 1024 * 1024);
    if (invalidFiles.length) {
      this.toast.error('Some files were skipped. Use images up to 8 MB each.');
    }
    if (files.length > 12 - this.photoDraft().length) {
      this.toast.error('A photo order can include up to 12 photos.');
    }
    this.photoFilesLoading.set(true);
    for (const file of files) {
      if (this.photoDraft().length >= 12) break;
      if (!file.type.startsWith('image/') || file.size === 0 || file.size > 8 * 1024 * 1024) continue;
      try {
        const src = await this.compressImage(file, 1280, 1280, 0.76, false);
        this.photoDraft.update((items) => [...items, { name: file.name, caption: '', src, file }]);
      } catch {
        this.toast.error(`Could not read ${file.name}.`);
      }
    }
    input.value = '';
    this.photoFilesLoading.set(false);
  }

  setPhotoCaption(index: number, caption: string): void {
    this.photoDraft.update((items) => items.map((item, i) => i === index ? { ...item, caption } : item));
  }

  removePhotoDraft(index: number): void {
    this.photoDraft.update((items) => items.filter((_, i) => i !== index));
  }

  submitPhotoOrder(): void {
    if (this.photoOrderSaving() || this.photoFilesLoading()) return;
    this.photoOrderSubmitted.set(true);
    const customer = this.catalog.customerById(this.photoCustomerId());
    const photos = this.photoDraft();
    if (!customer?.active) {
      this.toast.error('Choose an active customer.');
      return;
    }
    if (!photos.length || photos.some((photo) => !photo.caption.trim())) {
      this.toast.error('Add at least one photo and enter a caption for each photo.');
      return;
    }
    this.photoOrderSaving.set(true);
    this.photoOrders.create(customer.id, photos.map((photo) => photo.file), photos.map((photo) => photo.caption.trim())).pipe(
      finalize(() => this.photoOrderSaving.set(false)),
    ).subscribe({
      next: (request) => {
        this.photoRequests.set([request]);
        this.photoDraft.set([]);
        this.photoCustomerId.set(0);
        this.photoOrderSubmitted.set(false);
        this.toast.success(`Photo order #${request.id} submitted for ${customer.name}.`);
      },
      error: (error: unknown) => this.toast.error(error instanceof Error ? error.message : 'Could not submit the photo order.'),
    });
  }

  formatPhotoDate(value: string): string {
    return new Date(value).toLocaleString();
  }

  private compressImage(file: File, maxWidth: number, maxHeight: number, quality: number, crop: boolean): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error);
      reader.onload = () => {
        const image = new Image();
        image.onerror = () => reject(new Error('Invalid image'));
        image.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = maxWidth;
          canvas.height = maxHeight;
          const context = canvas.getContext('2d');
          if (!context) return reject(new Error('Canvas unavailable'));
          context.fillStyle = '#fff';
          context.fillRect(0, 0, maxWidth, maxHeight);
          const ratio = crop
            ? Math.max(maxWidth / image.width, maxHeight / image.height)
            : Math.min(maxWidth / image.width, maxHeight / image.height, 1);
          const width = image.width * ratio;
          const height = image.height * ratio;
          context.drawImage(image, (maxWidth - width) / 2, (maxHeight - height) / 2, width, height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        image.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });
  }

  priceLabel(product: Product): string {
    if (this.orderingMode()) {
      const price = priceFor(product, this.activeCustomer());
      if (this.isCustomer()) return price ? `Customer price ${money(price)}` : 'Customer price not assigned';
      return price ? money(price) : 'Not assigned';
    }
    const cp = product.categoryPrices;
    return `A ${money(cp.A)} · B ${money(cp.B)} · C ${money(cp.C)}`;
  }

  imageSrc(product: Product): string | null {
    return activeImageSrc(product);
  }

  openProductGallery(product: Product): void {
    this.catalog.getProduct(product.id).subscribe({
      next: (details) => {
        const images = (details.images ?? []).filter((image) => image.active && !!image.src);
        if (!images.length) {
          this.toast.show('No active product photos are available.');
          return;
        }
        this.photoPreview.set({ images, index: 0, name: product.name });
      },
      error: () => this.toast.error('Could not load product photos.'),
    });
  }

  movePhotoPreview(step: number): void {
    this.photoPreview.update((preview) => {
      if (!preview || preview.images.length < 2) return preview;
      const index = (preview.index + step + preview.images.length) % preview.images.length;
      return { ...preview, index };
    });
  }

  statusLabel(product: Product): string {
    if (product.archived) return 'ARCHIVED';
    return product.active ? 'ACTIVE' : 'DEACTIVATED';
  }

  showOrderButton(): boolean {
    return this.isStaffOrdering() || (this.isCustomer() && this.customerCanOrder());
  }

  openOrder(product: Product): void {
    if (this.isCustomer() && !this.customerCanOrder()) {
      this.toast.error('Ordering is disabled for this account. Contact your account manager.');
      return;
    }
    const customer = this.activeCustomer();
    if (this.isCustomer()) {
      if (!this.appState.activeCustomerId()) { this.toast.error('Your account is not linked to a customer.'); return; }
      if (!customer) { this.toast.show('Loading your customer price list. Please try again in a moment.'); return; }
      if (!isOrderableFor(product, customer)) { this.toast.show('This product does not have a price assigned for your account.'); return; }
      this.preparingOrderProductId.set(product.id);
      this.basket.loadCurrent().pipe(finalize(() => this.preparingOrderProductId.set(null))).subscribe({
        next: () => this.orderProduct.set(product),
        error: () => this.toast.error('Could not load your basket. Please try again.'),
      });
      return;
    }
    if (!customer) {
      this.toast.show('No customer context — please sign in again or pick a customer.');
      return;
    }
    if (!isOrderableFor(product, customer)) {
      this.toast.show('Product unavailable or price not assigned for this customer');
      return;
    }
    this.preparingOrderProductId.set(product.id);
    this.basket.loadCurrent().pipe(
      switchMap(() => this.packingGroups.resolveProduct(product)),
      finalize(() => this.preparingOrderProductId.set(null)),
    ).subscribe({
      next: (resolvedProduct) => this.orderProduct.set(resolvedProduct),
      error: () => this.toast.error('Could not load the basket or product sizes. Please try again.'),
    });
  }

  closeOrder(): void {
    this.orderProduct.set(null);
  }

  onAdded(): void {
    this.orderProduct.set(null);
    this.reviewBasketOpen.set(true);
  }

  money = money;

  goToBasket(): void {
    if (this.isCustomer() && !this.customerCanOrder()) {
      this.toast.error('Ordering is disabled for this account.');
      return;
    }
    this.reviewBasketOpen.set(true);
  }

  closeBasketReview(): void {
    this.reviewBasketOpen.set(false);
  }

  addMoreToOrder(): void {
    this.reviewBasketOpen.set(false);
  }

  // ---- Product management (Admin / Super Admin) -----------------------
  openAdd(): void {
    this.editProduct.set(null);
  }

  openEdit(product: Product): void {
    this.editProduct.set(product);
    this.toast.show('Opening editor…');
  }

  openPriceManager(product: Product): void {
    this.priceProduct.set(product);
    this.priceDraft.set({ ...product.categoryPrices });
  }

  closePriceManager(): void {
    this.priceProduct.set(null);
  }

  setPrice(tier: PriceTier, value: string): void {
    const price = Number(value);
    this.priceDraft.update((prices) => ({ ...prices, [tier]: Number.isFinite(price) ? price : 0 }));
  }

  savePrices(): void {
    const product = this.priceProduct();
    if (!product) return;
    this.priceSaving.set(true);
    this.catalog.saveProduct({ ...product, categoryPrices: this.priceDraft() }).subscribe({
      next: () => {
        this.priceSaving.set(false);
        this.closePriceManager();
        this.toast.success('Category prices updated successfully.');
      },
      error: () => {
        this.priceSaving.set(false);
        this.toast.error('Could not update category prices.');
      },
    });
  }

  openPhotoManager(product: Product): void {
    this.photoProduct.set(product);
    this.photoDraftImages.set([]);
    this.photosLoadError.set(false);
    this.photosLoading.set(true);
    this.catalog.getProduct(product.id).subscribe({
      next: (details) => {
        if (this.photoProduct()?.id !== product.id) return;
        this.photoProduct.set(details);
        this.photoDraftImages.set(details.images.map((image) => ({ ...image })));
        this.photosLoading.set(false);
      },
      error: () => {
        if (this.photoProduct()?.id !== product.id) return;
        this.photosLoading.set(false);
        this.photosLoadError.set(true);
      },
    });
  }

  closePhotoManager(): void {
    this.photoProduct.set(null);
  }

  closeEdit(): void {
    this.editProduct.set(undefined);
  }

  onProductSaved(): void {
    this.editProduct.set(undefined);
  }

  toggleArchive(product: Product): void {
    this.dataArchive(product).subscribe({
      next: (saved) =>
        this.toast.success(saved.archived ? 'Product archived successfully.' : 'Product restored successfully.'),
      error: () => this.toast.error('Could not update the product.'),
    });
  }

  toggleActive(product: Product): void {
    if (this.productStatusSaving()) return;
    if (product.active) {
      this.deactivateProduct.set(product);
      return;
    }
    this.updateProductActive(product);
  }

  closeDeactivate(): void {
    if (!this.productStatusSaving()) this.deactivateProduct.set(null);
  }

  confirmDeactivate(): void {
    const product = this.deactivateProduct();
    if (product && !this.productStatusSaving()) this.updateProductActive(product);
  }

  private updateProductActive(product: Product): void {
    this.productStatusSaving.set(true);
    this.catalog.setProductActive(product.id, !product.active).pipe(
      finalize(() => this.productStatusSaving.set(false)),
    ).subscribe({
      next: (saved) => {
        this.deactivateProduct.set(null);
        this.toast.success(saved.active ? 'Product activated successfully.' : 'Product deactivated successfully.');
      },
      error: () => this.toast.error('Could not update product status.'),
    });
  }

  async deleteProductPhoto(product: Product, photo: ProductImage): Promise<void> {
    if (!photo.id || !await this.confirmDialog.confirm('Delete photo "' + photo.name + '" from ' + product.name + '? This cannot be undone.')) return;
    this.photosSaving.set(true);
    this.catalog.deleteProductPhoto(product.id, photo.id).pipe(
      finalize(() => this.photosSaving.set(false)),
    ).subscribe({
      next: () => {
        if (this.photoProduct()?.id === product.id) {
          this.photoDraftImages.update((images) => images.filter((image) => image.id !== photo.id));
          this.photoProduct.update((current) => current ? { ...current, images: current.images.filter((image) => image.id !== photo.id) } : current);
        }
        this.toast.success('Product photo deleted successfully.');
      },
      error: () => this.toast.error('Could not delete the product photo.'),
    });
  }

  async searchByPhoto(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.imageSearching.set(true);
    this.imageSearchMessage.set('Comparing this photo with saved product photos…');
    try {
      await firstValueFrom(this.catalog.ensureProductsLoaded());
      const preview = await this.readImageFile(file);
      this.imageSearchPreview.set(preview);
      const target = await this.imageSignature(preview);
      let best: { product: Product; score: number } | null = null;
      for (const product of this.catalog.products()) {
        for (const image of (product.images ?? []).filter((item) => item.active && item.src)) {
          const signature = await this.imageSignature(image.src);
          const score = this.signatureSimilarity(target, signature);
          if (!best || score > best.score) best = { product, score };
        }
      }
      if (best && best.score >= 0.76) {
        this.search.set(best.product.name);
        this.brandFilter.set('All');
        this.draftBrandFilter.set('All');
        this.statusFilter.set('All');
        this.sizeFilter.set('All');
        this.draftSizeFilter.set('All');
        this.productCategoryFilter.set('All');
        this.draftCategoryFilter.set('All');
        this.imageSearchMessage.set(`Closest visual match: ${best.product.name} · ${best.product.code}. Check the result before editing.`);
      } else {
        this.search.set('');
        this.brandFilter.set('All');
        this.draftBrandFilter.set('All');
        this.statusFilter.set('All');
        this.sizeFilter.set('All');
        this.draftSizeFilter.set('All');
        this.productCategoryFilter.set('All');
        this.draftCategoryFilter.set('All');
        this.imageSearchMessage.set(best
          ? 'No reliable visual match. Compare the products shown below.'
          : 'No saved product photos are available for visual matching yet.');
      }
    } catch {
      this.search.set('');
      this.brandFilter.set('All');
      this.draftBrandFilter.set('All');
      this.statusFilter.set('All');
      this.sizeFilter.set('All');
      this.draftSizeFilter.set('All');
      this.productCategoryFilter.set('All');
      this.draftCategoryFilter.set('All');
      this.imageSearchMessage.set('Photo selected. Visual matching was unavailable; compare the catalogue manually.');
    } finally {
      this.imageSearching.set(false);
      input.value = '';
    }
  }

  resetAdvancedSearch(): void {
    this.brandFilter.set('All');
    this.draftBrandFilter.set('All');
    this.sizeFilter.set('All');
    this.draftSizeFilter.set('All');
    this.productCategoryFilter.set('All');
    this.draftCategoryFilter.set('All');
    this.sort.set('Relevance');
    this.draftSort.set('Relevance');
    this.search.set('');
    this.statusFilter.set('All');
    this.imageSearchPreview.set('');
    this.imageSearchMessage.set('');
  }

  private readImageFile(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }

  private imageSignature(src: string): Promise<Uint8ClampedArray | null> {
    return new Promise((resolve) => {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 8;
          canvas.height = 8;
          const context = canvas.getContext('2d', { willReadFrequently: true });
          if (!context) return resolve(null);
          context.drawImage(image, 0, 0, 8, 8);
          resolve(context.getImageData(0, 0, 8, 8).data);
        } catch {
          resolve(null);
        }
      };
      image.onerror = () => resolve(null);
      image.src = src;
    });
  }

  private signatureSimilarity(a: Uint8ClampedArray | null, b: Uint8ClampedArray | null): number {
    if (!a || !b || a.length !== b.length) return 0;
    let difference = 0;
    for (let i = 0; i < a.length; i += 4) {
      difference += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
    }
    return 1 - difference / (a.length / 4 * 3 * 255);
  }

  private dataArchive(product: Product) {
    return this.catalog.setProductArchived(product.id, !product.archived);
  }

  photoCount(product: Product): number {
    return (product.images ?? []).length;
  }

  hasPhoto(product: Product): boolean {
    return hasActiveImage(product);
  }
}
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
