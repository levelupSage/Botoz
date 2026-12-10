import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { AuthService } from '../../core/services/auth.service';
import { DataService } from '../../core/data/data.service';
import { Customer, Station } from '../../core/models';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { finalize } from 'rxjs';

@Component({ selector: 'app-account', imports: [ReactiveFormsModule], changeDetection: ChangeDetectionStrategy.OnPush, templateUrl: './account.component.html', styleUrl: './account.component.scss' })
export class AccountComponent {
  readonly user = inject(AuthService).user;
  private readonly data = inject(DataService);
  readonly customer = signal<Customer | null>(null);
  readonly profileDetailsAvailable = signal(false);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly editing = signal(false);
  readonly saving = signal(false);
  readonly message = signal('');
  readonly stations = signal<Station[]>([]);
  readonly stationsError = signal(false);
  readonly stationsLoading = signal(false);
  readonly form = inject(FormBuilder).nonNullable.group({ name: ['', [Validators.required, Validators.maxLength(180)]], stationId: [0, [Validators.required, Validators.min(1)]], phone: ['', [Validators.pattern(/^(?:[+]?[0-9() .-]{7,20})?$/), Validators.maxLength(20)]], whatsapp: ['', [Validators.required, Validators.pattern(/^[+]?[0-9() .-]{7,20}$/), Validators.maxLength(20)]], email: ['', [Validators.email, Validators.maxLength(180)]], address: ['', Validators.maxLength(1000)] });

  constructor() { this.load(); }

  edit(): void {
    const customer = this.customer();
    if (!customer || !this.profileDetailsAvailable()) return;
    this.form.controls.address.setValidators(customer.profileAddressKnown ? [Validators.maxLength(1000)] : [Validators.required, Validators.maxLength(1000)]);
    this.form.controls.address.updateValueAndValidity();
    this.form.reset({ name: customer.name, stationId: customer.stationId ?? 0, phone: customer.phone || '', whatsapp: customer.whatsapp || '', email: customer.email || '', address: customer.address || '' });
    this.message.set('');
    this.editing.set(true);
    this.loadStations();
  }

  loadStations(): void {
    if (this.stationsLoading()) return;
    this.stationsError.set(false);
    this.stationsLoading.set(true);
    this.data.getCustomerStations().pipe(finalize(() => this.stationsLoading.set(false))).subscribe({
      next: (stations) => {
        this.stations.set(stations);
        const currentName = this.customer()?.station?.trim().toLowerCase();
        const matches = currentName ? stations.filter((station) => station.name.trim().toLowerCase() === currentName) : [];
        if (this.form.controls.stationId.value === 0 && matches.length === 1) this.form.controls.stationId.setValue(matches[0].id);
      },
      error: () => this.stationsError.set(true),
    });
  }

  hasStation(id: number): boolean { return this.stations().some((station) => station.id === id); }

  save(): void {
    const c = this.customer();
    if (!c || !this.editing() || !this.profileDetailsAvailable() || this.saving()) return;
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    const value = this.form.getRawValue();
    const name = value.name.trim();
    if (!name) { this.form.controls.name.setErrors({ required: true }); this.form.controls.name.markAsTouched(); return; }
    if (!c.profileAddressKnown && !value.address.trim()) { this.form.controls.address.setErrors({ required: true }); this.form.controls.address.markAsTouched(); return; }
    this.saving.set(true);
    this.message.set('');
    const selectedStation = this.stations().find((station) => station.id === value.stationId);
    this.data.updateCustomerProfile({ ...c, name, stationId: value.stationId, station: selectedStation?.name ?? c.station }, value).subscribe({
      next: (customer) => { this.customer.set(customer); this.saving.set(false); this.editing.set(false); this.message.set('Profile updated.'); },
      error: (error: unknown) => { this.saving.set(false); this.message.set(error instanceof Error ? error.message : 'Could not update your profile.'); },
    });
  }

  load(): void {
    const user = this.user();
    if (!user) return;
    this.loading.set(true);
    this.error.set('');
    this.message.set('');
    this.profileDetailsAvailable.set(false);
    this.data.getCustomerProfileCandidates().pipe(finalize(() => this.loading.set(false))).subscribe({
      next: (customers) => {
      const email = user.email.trim().toLowerCase();
      const login = user.loginId?.trim().toLowerCase();
      const matches = customers.filter((c) => (login && c.loginId?.trim().toLowerCase() === login) || (email && (c.email?.trim().toLowerCase() === email || c.loginId?.trim().toLowerCase() === email)));
      if (matches.length !== 1 || !matches[0].id) { this.error.set('Could not uniquely identify your account. Please sign in again or contact support.'); return; }
      this.customer.set(matches[0]);
      this.profileDetailsAvailable.set(true);
      },
      error: (error: unknown) => this.error.set(error instanceof Error ? error.message : 'Could not load your account details. Please try again.'),
    });
  }
}
