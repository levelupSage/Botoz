import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';

/** Captures the initial browser URL before the first router navigation. */
@Injectable({ providedIn: 'root' })
export class LandingVisitService {
  private readonly document = inject(DOCUMENT);
  private readonly initialUrl = this.document.location?.pathname ?? '';
  private consumed = false;

  consume(): boolean {
    if (this.consumed) return false;
    this.consumed = true;
    const base = new URL(this.document.baseURI).pathname.replace(/\/+$/, '') || '/';
    const path = this.initialUrl.replace(/\/+$/, '') || '/';
    return path === base;
  }
}
