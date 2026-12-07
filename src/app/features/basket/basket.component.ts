import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { BasketReviewModalComponent } from './basket-review-modal.component';
import { AppStateService } from '../../core/services/app-state.service';
import { BasketService } from '../../core/services/basket.service';
import { DataService } from '../../core/data/data.service';
import { AuthService } from '../../core/services/auth.service';

/**
 * The basket route is deliberately modal-only so the sidebar and product
 * catalogue both keep the prototype's review-basket dialog behaviour.
 */
@Component({
  selector: 'app-basket',
  imports: [BasketReviewModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './basket.component.html',
  styleUrl: './basket.component.scss',
})
export class BasketComponent {
  private readonly router = inject(Router);
  private readonly basket = inject(BasketService);
  private readonly state = inject(AppStateService);
  private readonly data = inject(DataService);
  private readonly auth = inject(AuthService);
  readonly isCustomer = this.state.role() === 'Customer';
  readonly items = this.basket.currentItems;
  readonly totalPairs = computed(() => this.items().reduce((total, item) => total + item.total, 0));
  readonly loading = this.basket.loading;
  readonly error = signal('');
  readonly saving = signal(false);
  readonly confirmationOpen = signal(false);
  readonly submittedOrder = signal('');
  readonly submitError = signal('');
  readonly saveError = signal('');

  constructor() {
    if (this.isCustomer) this.basket.loadCurrent().subscribe({ error: () => this.error.set('Could not load your basket. Please try again.') });
  }

  retry(): void {
    this.error.set('');
    this.basket.loadCurrent().subscribe({ error: () => this.error.set('Could not load your basket. Please try again.') });
  }

  remove(index: number): void {
    if (this.saving()) return;
    this.basket.removeItem(index);
    this.saveChanges();
  }

  saveChanges(): void {
    if (this.saving()) return;
    this.saveError.set('');
    this.saving.set(true);
    this.basket.saveCurrent().subscribe({
      next: () => this.saving.set(false),
      error: () => { this.saving.set(false); this.saveError.set('Could not save the basket change. Retry to keep it after reload.'); },
    });
  }

  reviewBasket(): void {
    if (this.saving()) return;
    this.saveError.set('');
    this.saving.set(true);
    this.basket.saveCurrent().subscribe({
      next: () => { this.saving.set(false); this.confirmationOpen.set(false); },
      error: () => { this.saving.set(false); this.saveError.set('Could not save the basket. Please try again.'); },
    });
  }

  confirmOrder(): void {
    const customerId = this.state.activeCustomerId();
    if (!customerId || !this.items().length || this.saving()) return;
    this.submitError.set('');
    this.saving.set(true);
    this.data.createOrder({ id: '', customerId, customer: this.auth.user()?.name ?? '', date: '', status: 'Confirmed', createdBy: 'Customer', items: this.items().map((item) => ({ ...item, rows: item.rows.map((row) => ({ ...row })) })) }).subscribe({
      next: (order) => {
        this.basket.clear(customerId);
        this.confirmationOpen.set(false);
        this.submittedOrder.set(order.id);
        this.basket.saveCurrent().subscribe({
          next: () => this.saving.set(false),
          error: () => { this.saving.set(false); this.saveError.set('Order submitted, but the saved basket could not be cleared. Retry before placing another order.'); },
        });
      },
      error: (error: unknown) => { this.saving.set(false); this.submitError.set(error instanceof Error ? error.message : 'Could not submit the order.'); },
    });
  }

  returnToProducts(): void {
    this.router.navigate(['/app', 'products']);
  }
}
