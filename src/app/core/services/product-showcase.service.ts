import { computed, inject, Injectable, signal } from '@angular/core';
import { map, Observable, tap } from 'rxjs';
import { DataService, FeaturedContent } from '../data/data.service';

export interface ShowcaseBanner {
  name: string;
  src: string;
  file?: File;
}

export interface ProductShowcase {
  featuredProductIds: number[];
  message: string;
  banners: ShowcaseBanner[];
}

const EMPTY_SHOWCASE: ProductShowcase = { featuredProductIds: [], message: '', banners: [] };

/** Server-backed featured products and customer scheme banners. */
@Injectable({ providedIn: 'root' })
export class ProductShowcaseService {
  private readonly data = inject(DataService);
  private readonly state = signal<ProductShowcase>(EMPTY_SHOWCASE);

  readonly featuredProductIds = computed(() => this.state().featuredProductIds);
  readonly message = computed(() => this.state().message);
  readonly banners = computed(() => this.state().banners);

  load(): Observable<ProductShowcase> {
    return this.data.getFeaturedContent().pipe(
      map((content) => this.fromApi(content)),
      tap((content) => this.state.set(content)),
    );
  }

  save(productIds: number[], bannerDetails: string, banners: File[]): Observable<ProductShowcase> {
    return this.data.saveFeaturedContent([...new Set(productIds)], bannerDetails, banners).pipe(
      tap((content) => this.state.set(this.fromApi(content))),
      map((content) => this.fromApi(content)),
    );
  }

  private fromApi(content: FeaturedContent): ProductShowcase {
    return {
      featuredProductIds: content.products.map((product) => product.id),
      message: content.bannerDetails,
      banners: content.banners.sort((a, b) => a.displayOrder - b.displayOrder).map((banner) => ({ name: 'Banner', src: banner.url })),
    };
  }
}
