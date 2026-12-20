import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { auditTime, filter, fromEvent, interval, merge, Observable } from 'rxjs';

/**
 * Refreshes a currently-open operational screen without reloading the browser.
 *
 * It deliberately runs only while the tab is visible, on a modest interval, and
 * when the user returns to the tab. The owning component decides when a refresh
 * is safe (for example, never while a modal is being edited).
 */
@Injectable({ providedIn: 'root' })
export class AutoRefreshService {
  private readonly document = inject(DOCUMENT);

  start(
    destroyRef: DestroyRef,
    refresh: () => void,
    canRefresh: () => boolean,
    intervalMs = 30_000,
  ): void {
    const windowRef = this.document.defaultView;
    const triggers: Observable<unknown>[] = [interval(intervalMs)];
    // Browsers commonly emit focus and visibility events while the route is
    // mounting. The owner has already loaded its initial data, so accepting
    // those events causes an immediate duplicate background refresh.
    const startedAt = Date.now();
    const startupGraceMs = 1_500;
    if (windowRef) triggers.push(fromEvent(windowRef, 'focus'));
    triggers.push(fromEvent(this.document, 'visibilitychange'));

    merge(...triggers).pipe(
      // A focus event and visibility event commonly fire together.
      auditTime(150),
      filter(() => Date.now() - startedAt >= startupGraceMs
        && this.document.visibilityState === 'visible'
        && canRefresh()),
      takeUntilDestroyed(destroyRef),
    ).subscribe(() => refresh());
  }
}
