import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { AuthService } from '../../core/services/auth.service';
import { DataService } from '../../core/data/data.service';
import { Customer } from '../../core/models';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';

@Component({ selector: 'app-account', imports: [ReactiveFormsModule], changeDetection: ChangeDetectionStrategy.OnPush, templateUrl: './account.component.html', styleUrl: './account.component.scss' })
export class AccountComponent {
  readonly user = inject(AuthService).user;
  private readonly data = inject(DataService);
  readonly customer = signal<Customer | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly editing = signal(false);
  readonly saving = signal(false);
  readonly message = signal('');
  readonly form = inject(FormBuilder).nonNullable.group({ phone: ['', [Validators.pattern(/^(?:[+]?[0-9() .-]{7,20})?$/)]], whatsapp: ['', [Validators.required, Validators.pattern(/^[+]?[0-9() .-]{7,20}$/)]], email: ['', [Validators.email, Validators.maxLength(180)]], address: ['', Validators.maxLength(1000)] });

  constructor() { this.load(); }

  edit(): void {
    this.message.set('Profile editing is not available for this account. Please contact your account manager.');
  }

  save(): void {
    const c = this.customer();
    if (!c || this.saving()) return;
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    this.saving.set(true);
    this.message.set('');
    this.data.updateCustomerContact(c.id, this.form.getRawValue()).subscribe({
      next: (customer) => { this.customer.set(customer); this.saving.set(false); this.editing.set(false); this.message.set('Profile updated.'); },
      error: (error: unknown) => { this.saving.set(false); this.message.set(error instanceof Error ? error.message : 'Could not update your profile.'); },
    });
  }

  load(): void {
    const user = this.user();
    if (!user) return;
    this.loading.set(true);
    this.error.set('');
    this.data.getCustomerProfileCandidates().subscribe({
      next: (customers) => {
      const email = user.email.trim().toLowerCase();
      const login = user.loginId?.trim().toLowerCase();
      const matches = customers.filter((c) => (login && c.loginId?.trim().toLowerCase() === login) || (email && (c.email?.trim().toLowerCase() === email || c.loginId?.trim().toLowerCase() === email)));
      if (matches.length === 1) this.customer.set(matches[0]);
      else this.error.set('Could not uniquely identify your account. Please sign in again or contact support.');
      this.loading.set(false);
      },
      error: () => { this.error.set('Could not load your account details. Please try again.'); this.loading.set(false); },
    });
  }
}
