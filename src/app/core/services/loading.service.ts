import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class LoadingService {
  readonly visible = signal(false);
  private pending = 0;
  private timer?: ReturnType<typeof setTimeout>;

  start(): void {
    this.pending++;
    if (this.pending === 1) {
      this.timer = setTimeout(() => { if (this.pending > 0) this.visible.set(true); }, 250);
    }
  }

  stop(): void {
    this.pending = Math.max(0, this.pending - 1);
    if (this.pending === 0) {
      if (this.timer) clearTimeout(this.timer);
      this.timer = undefined;
      this.visible.set(false);
    }
  }
}
