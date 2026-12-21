import { ChangeDetectionStrategy, Component, computed, inject, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { Product } from '../../core/models';
import { AuthService } from '../../core/services/auth.service';
import { BrandService } from '../../core/services/brand.service';
import { CatalogService } from '../../core/services/catalog.service';
import { BasketService } from '../../core/services/basket.service';
import { ProductShowcaseService } from '../../core/services/product-showcase.service';
import { money } from '../../core/utils/pricing.util';

/** Customer landing: welcome, brand tiles, and a few featured products. */
@Component({
  selector: 'app-home',
  imports: [],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './home.component.html',
  styleUrl: './home.component.scss',
})
export class HomeComponent implements OnInit {
  private readonly catalog = inject(CatalogService);
  private readonly auth = inject(AuthService);
  private readonly brands = inject(BrandService);
  private readonly router = inject(Router);
  private readonly showcase = inject(ProductShowcaseService);
  private readonly basket = inject(BasketService);

  readonly loading = this.catalog.productsLoading;
  readonly error = this.catalog.productsError;
  readonly user = this.auth.user;
  readonly money = money;
  readonly banners = this.showcase.banners;
  readonly schemeMessage = this.showcase.message;
  readonly basketCount = this.basket.currentCount;
  readonly customer = computed(() => {
    const user = this.user();
    const loginId = user?.loginId?.trim().toLowerCase();
    const email = user?.email.trim().toLowerCase();
    return this.catalog.customers().find((customer) =>
      (!!loginId && customer.loginId?.trim().toLowerCase() === loginId)
      || (!!email && (customer.email?.trim().toLowerCase() === email || customer.loginId?.trim().toLowerCase() === email)),
    );
  });
  readonly welcomeName = computed(() => {
    const customer = this.customer();
    return customer?.station ? `${customer.name} (Station: ${customer.station.toUpperCase()})` : customer?.name || this.user()?.name || 'Customer';
  });

  readonly available = computed(() => this.catalog.products().filter((p) => p.active && !p.archived));
  readonly brandError = this.brands.error;
  readonly brandTiles = computed(() => this.brands.activeBrands().map((brand) => ({
    name: brand.name, logo: brand.logoUrl,
    available: this.available().filter((p) => p.brand.toLowerCase() === brand.name.toLowerCase()).length,
  })));
  readonly latest = computed(() => this.available().slice(0, 6));

  /** Admin-picked fast sellers, falling back to the first available products. */
  readonly featured = computed<Product[]>(() => {
    const available = this.available();
    const ids = this.showcase.featuredProductIds();
    return ids.length
      ? ids.map((id) => available.find((product) => product.id === id)).filter((product): product is Product => !!product)
      : available.slice(0, 6);
  });

  ngOnInit(): void {
    this.catalog.loadProducts();
    this.catalog.loadCustomers();
    this.brands.load();
    this.showcase.load().subscribe({ error: () => undefined });
  }

  retryBrands(): void { this.brands.load(true); }

  browseBrand(brand: string): void {
    this.router.navigate(['/app', 'products'], { queryParams: { brand, search: brand } });
  }

  browseProduct(product: Product): void {
    this.router.navigate(['/app', 'products'], { queryParams: { search: product.code } });
  }

  retry(): void { this.catalog.loadProducts(true); }

  browseAll(): void {
    this.router.navigate(['/app', 'products']);
  }

  openBasket(): void { this.router.navigate(['/app', 'basket']); }

  imageSrc(product: Product): string | null {
    return product.images.find((image) => image.active && image.src)?.src ?? null;
  }
}
