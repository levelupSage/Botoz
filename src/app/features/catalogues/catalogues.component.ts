import { SearchSelectDirective } from '../../shared/search-select.directive';
import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { Customer, Product } from '../../core/models';
import { BrandService } from '../../core/services/brand.service';
import { CatalogService } from '../../core/services/catalog.service';
import { activeImageSrc, hasActiveImage, money, priceFor } from '../../core/utils/pricing.util';

/**
 * Catalogues: pick a brand (or all), optionally show MRP, and print a
 * grid-style A4 catalogue of active products via the browser print dialog.
 */
@Component({
  selector: 'app-catalogues',
  imports: [SearchSelectDirective, ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './catalogues.component.html',
  styleUrl: './catalogues.component.scss',
})
export class CataloguesComponent implements OnInit {
  private readonly catalog = inject(CatalogService);
  private readonly brandService = inject(BrandService);

  readonly loading = this.catalog.loading;
  readonly error = this.catalog.error;

  readonly brandFilter = signal<string>('All');
  readonly catalogueType = signal<'standard' | 'customer'>('standard');
  readonly customerId = signal<number>(0);
  readonly includeCode = signal(true);
  readonly includeMrp = signal(true);
  readonly includeSizes = signal(true);
  readonly includePrice = signal(false);
  readonly previewGenerated = signal(true);
  readonly previewPage = signal(1);
  readonly previewZoom = signal(100);
  readonly previewView = signal<'page' | 'grid'>('page');
  readonly previewExpanded = signal(false);

  readonly brandOptions = computed(() => ['All', ...this.brandService.activeBrands().map((b) => b.name)]);
  readonly customerOptions = this.catalog.activeCustomers;
  readonly selectedCustomer = computed<Customer | null>(
    () => this.catalog.customerById(this.customerId()) ?? null,
  );

  readonly items = computed<Product[]>(() => {
    const filter = this.brandFilter();
    return this.catalog
      .products()
      .filter(
        (p) =>
          p.active &&
          !p.archived &&
          hasActiveImage(p) &&
          (filter === 'All' || p.brand === filter),
      );
  });

  /** Leave room for product details and avoid splitting the last row on A4. */
  readonly pages = computed(() => {
    const products = this.items();
    const pageCount = Math.max(1, Math.ceil(products.length / 12));
    return Array.from({ length: pageCount }, (_, index) => ({
      number: index + 1,
      products: products.slice(index * 12, (index + 1) * 12),
      rows: Array.from({ length: 3 }, (_, row) => products.slice(index * 12 + row * 4, index * 12 + (row + 1) * 4)).filter((row) => row.length),
    }));
  });
  readonly currentPreviewPage = computed(() => Math.min(this.previewPage(), this.pages().length));

  ngOnInit(): void {
    this.catalog.load();
    this.brandService.load();
  }

  imageSrc(product: Product): string | null {
    return activeImageSrc(product);
  }

  displayPrice(product: Product): string {
    const customer = this.selectedCustomer();
    return money(priceFor(product, customer));
  }

  displayMrp(product: Product): string {
    return money(product.mrp);
  }

  activeSizeGroups(product: Product): { name: string; sizes: number[] }[] {
    if (product.sizeGroups) {
      return product.sizeGroups
        .filter((group) => group.active)
        .map((group) => ({
          name: group.name,
          sizes: [...new Set(group.sizes)].sort((a, b) => a - b),
        }))
        .filter((group) => group.sizes.length > 0);
    }
    return (product.packings ?? [])
      .filter((packing) => packing.active !== false && packing.rows?.length)
      .map((packing) => ({
        name: packing.name,
        sizes: [...new Set(packing.rows.map((row) => row.size))].sort((a, b) => a - b),
      }));
  }

  selectCustomer(value: string): void {
    this.customerId.set(Number(value));
  }

  generatePreview(): void {
    this.previewPage.set(1);
    this.previewGenerated.set(true);
  }

  changeZoom(amount: number): void {
    this.previewZoom.update((zoom) => Math.max(70, Math.min(150, zoom + amount)));
  }

  print(): void {
    window.print();
  }
}
