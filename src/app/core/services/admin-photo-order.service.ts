import { Injectable, inject } from '@angular/core';
import { finalize, Observable, of, shareReplay, tap } from 'rxjs';
import { DataService, RequestOptions } from '../data/data.service';
import { BackendUserOption, OrderItem, PictureOrderCounts, PictureOrderDecision, PictureOrderRequest } from '../models';

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

/** API-backed picture-order operations. Images and audit state are durable. */
@Injectable({ providedIn: 'root' })
export class AdminPhotoOrderService {
  private readonly data = inject(DataService);
  /** Keep route revisits instant without delaying operational updates for long. */
  private static readonly cacheTtlMs = 15_000;
  private readonly listCache = new Map<string, CacheEntry<PictureOrderRequest[]>>();
  private readonly listInFlight = new Map<string, Observable<PictureOrderRequest[]>>();
  private countsCache: CacheEntry<PictureOrderCounts> | null = null;
  private countsInFlight: Observable<PictureOrderCounts> | null = null;
  /** Prevents an older request from repopulating cache after a mutation. */
  private cacheVersion = 0;

  create(customerId: number, files: File[], captions: string[]): Observable<PictureOrderRequest> {
    return this.data.createPictureOrder(customerId, files, captions).pipe(tap(() => this.clearRequestCache()));
  }

  list(status: 'INCOMING' | 'PENDING' | 'PROCESSED', search = '', options?: RequestOptions): Observable<PictureOrderRequest[]> {
    const key = `${status}:${search.trim().toLowerCase()}`;
    const cached = this.listCache.get(key);
    if (cached && cached.expiresAt > Date.now()) return of(cached.value);

    const activeRequest = this.listInFlight.get(key);
    if (activeRequest) return activeRequest;

    const cacheVersion = this.cacheVersion;
    let request!: Observable<PictureOrderRequest[]>;
    request = this.data.getPictureOrders(status, search, options).pipe(
      tap((value) => {
        if (this.cacheVersion === cacheVersion) {
          this.listCache.set(key, { value, expiresAt: Date.now() + AdminPhotoOrderService.cacheTtlMs });
        }
      }),
      finalize(() => {
        if (this.listInFlight.get(key) === request) this.listInFlight.delete(key);
      }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    this.listInFlight.set(key, request);
    return request;
  }

  counts(options?: RequestOptions): Observable<PictureOrderCounts> {
    if (this.countsCache && this.countsCache.expiresAt > Date.now()) return of(this.countsCache.value);
    if (this.countsInFlight) return this.countsInFlight;

    const cacheVersion = this.cacheVersion;
    let request!: Observable<PictureOrderCounts>;
    request = this.data.getPictureOrderCounts(options).pipe(
      tap((value) => {
        if (this.cacheVersion === cacheVersion) {
          this.countsCache = { value, expiresAt: Date.now() + AdminPhotoOrderService.cacheTtlMs };
        }
      }),
      finalize(() => {
        if (this.countsInFlight === request) this.countsInFlight = null;
      }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    this.countsInFlight = request;
    return request;
  }

  review(id: number, decisions: PictureOrderDecision[]): Observable<PictureOrderRequest> {
    return this.data.reviewPictureOrder(id, decisions).pipe(tap(() => this.clearRequestCache()));
  }
  backendUsers(options?: RequestOptions): Observable<BackendUserOption[]> { return this.data.getPictureOrderBackendUsers(options); }
  assign(id: number, backendUserId: number, lines: OrderItem[]): Observable<PictureOrderRequest> {
    return this.data.assignPictureOrder(id, backendUserId, lines).pipe(tap(() => this.clearRequestCache()));
  }

  private clearRequestCache(): void {
    this.cacheVersion++;
    this.listCache.clear();
    this.listInFlight.clear();
    this.countsCache = null;
    this.countsInFlight = null;
  }
}
