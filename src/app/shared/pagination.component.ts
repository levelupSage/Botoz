import { AfterViewInit, ChangeDetectionStrategy, Component, effect, ElementRef, input, model, OnDestroy, ViewChild } from '@angular/core';

export function pageItems<T>(items: readonly T[], page: number, size = 10): readonly T[] {
  const current = Math.max(0, Math.min(page, Math.max(0, Math.ceil(items.length / size) - 1)));
  return items.slice(0, (current + 1) * size);
}

@Component({
  selector: 'app-pagination',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div #sentinel class="scroll-sentinel" role="status" aria-live="polite" [attr.aria-label]="label()">@if (showCount() && total() > size()) { Showing {{ end() }} of {{ total() }} }</div>`,
  styles: [`.scroll-sentinel{min-height:1px;margin-top:8px;color:var(--muted);font-size:12px;text-align:center}`],
})
export class PaginationComponent implements AfterViewInit, OnDestroy {
  @ViewChild('sentinel') private sentinel?: ElementRef<HTMLElement>;
  readonly total = input.required<number>();
  readonly size = input(10);
  readonly label = input('Pagination');
  readonly showCount = input(true);
  readonly page = model(0);
  private observer?: IntersectionObserver;
  private frame?: number;

  constructor() {
    effect(() => {
      this.page(); this.total(); this.size();
      if (this.observer && this.sentinel) {
        if (this.frame !== undefined) cancelAnimationFrame(this.frame);
        this.frame = requestAnimationFrame(() => {
          if (!this.observer || !this.sentinel) return;
          this.observer.unobserve(this.sentinel.nativeElement);
          this.observer.observe(this.sentinel.nativeElement);
        });
      }
    });
  }

  ngAfterViewInit(): void {
    if (typeof IntersectionObserver === 'undefined' || !this.sentinel) return;
    this.observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting) && this.current() + 1 < this.pages()) {
        this.page.set(this.current() + 1);
      }
    }, { rootMargin: '0px 0px 200px 0px' });
    this.observer.observe(this.sentinel.nativeElement);
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
  }
  pages(): number { return Math.max(1, Math.ceil(this.total() / this.size())); }
  current(): number { return Math.min(Math.max(0, this.page()), this.pages() - 1); }
  end(): number { return Math.min((this.current() + 1) * this.size(), this.total()); }
}
