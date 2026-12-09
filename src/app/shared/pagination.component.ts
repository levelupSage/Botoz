import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';

export function pageItems<T>(items: readonly T[], page: number, size = 10): readonly T[] {
  const current = Math.max(0, Math.min(page, Math.max(0, Math.ceil(items.length / size) - 1)));
  return items.slice(current * size, (current + 1) * size);
}

@Component({
  selector: 'app-pagination',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (total() > size()) {
    <nav class="pagination-controls" [attr.aria-label]="label()">
      <span>Showing {{ start() + 1 }}–{{ end() }} of {{ total() }}</span>
      <div><button type="button" class="btn small" [disabled]="current() === 0" (click)="page.set(current() - 1)">Previous</button>
      <span>Page {{ current() + 1 }} of {{ pages() }}</span>
      <button type="button" class="btn small" [disabled]="current() + 1 >= pages()" (click)="page.set(current() + 1)">Next</button></div>
    </nav>
  }`,
  styles: [`.pagination-controls{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-top:14px;color:var(--muted);font-size:12px}.pagination-controls div{display:flex;align-items:center;gap:10px}`],
})
export class PaginationComponent {
  readonly total = input.required<number>();
  readonly size = input(10);
  readonly label = input('Pagination');
  readonly page = model(0);
  pages(): number { return Math.max(1, Math.ceil(this.total() / this.size())); }
  current(): number { return Math.min(Math.max(0, this.page()), this.pages() - 1); }
  start(): number { return this.current() * this.size(); }
  end(): number { return Math.min(this.start() + this.size(), this.total()); }
}
