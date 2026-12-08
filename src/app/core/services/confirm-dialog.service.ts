import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class ConfirmDialogService {
  readonly message = signal<string | null>(null);
  private resolve: ((confirmed: boolean) => void) | null = null;

  confirm(message: string): Promise<boolean> {
    if (this.resolve) return Promise.resolve(false);
    this.message.set(message);
    return new Promise((resolve) => { this.resolve = resolve; });
  }

  close(confirmed: boolean): void {
    const resolve = this.resolve;
    this.resolve = null;
    this.message.set(null);
    resolve?.(confirmed);
  }
}
