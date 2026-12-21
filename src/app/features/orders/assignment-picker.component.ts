import { Component, computed, ElementRef, input, OnDestroy, output, signal, viewChild } from '@angular/core';
import { createPopper, Instance } from '@popperjs/core';
import { BackendUserOption } from '../../core/models';

let nextPickerId = 0;

@Component({
  selector: 'app-assignment-picker',
  template: `
    <button #trigger type="button" class="picker-trigger" [disabled]="disabled()"
      [attr.aria-label]="'Backend user for ' + subject() + ' ' + orderId() + ': ' + selectedLabel()" [title]="selectedLabel()"
      [attr.aria-expanded]="isOpen()" aria-haspopup="dialog" [attr.aria-controls]="panelId"
      (click)="toggle()">
      <span>{{ selectedLabel() }}</span>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
    </button>
    <div #panel [id]="panelId" class="picker-panel" popover="auto" role="dialog"
      [attr.aria-label]="'Choose backend user for ' + subject() + ' ' + orderId()" (toggle)="onToggle($event)">
      <div class="search-wrap">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m16 16 4 4"/></svg>
        <input #searchInput type="search" autocomplete="off" placeholder="Search name or login ID"
          aria-label="Search backend users" [value]="query()" (input)="query.set($any($event.target).value)"
          (keydown.arrowdown)="focusOption($event)" />
      </div>
      <div class="options" aria-label="Backend users">
        @if (!query().trim() || 'unassigned'.includes(query().trim().toLowerCase())) {
          <button type="button" class="option" [class.selected]="value() === 0" [attr.aria-pressed]="value() === 0" (click)="choose(0)">Unassigned</button>
        }
        @if (missingSelected() && (!query().trim() || missingSelected().toLowerCase().includes(query().trim().toLowerCase()))) {
          <button type="button" class="option selected" aria-pressed="true" (click)="choose(value())">{{ missingSelected() }}</button>
        }
        @for (user of filteredUsers(); track user.id) {
          <button type="button" class="option" [class.selected]="value() === user.id" [attr.aria-pressed]="value() === user.id" (click)="choose(user.id)">
            <span>{{ user.fullName }}</span><small>{{ user.loginId }}</small>
          </button>
        }
        @if (!filteredUsers().length && query().trim() && !'unassigned'.includes(query().trim().toLowerCase()) && !missingMatches()) {
          <p class="empty-options">No users found.</p>
        }
      </div>
    </div>
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    .picker-trigger { display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%; min-height: 50px; padding: 0 14px; border: 1px solid var(--line); border-radius: 10px; color: var(--text); background: var(--panel); text-align: left; cursor: pointer; }
    .picker-trigger span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .picker-trigger svg, .search-wrap svg { width: 16px; height: 16px; flex: none; }
    .picker-trigger:disabled { cursor: not-allowed; opacity: .65; }
    .picker-trigger:focus-visible, .option:focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }
    .picker-panel { position: fixed; inset: auto; margin: 0; padding: 6px; width: min(340px, calc(100vw - 24px)); max-height: min(320px, calc(100dvh - 24px)); overflow: hidden; border: 1px solid var(--line); border-radius: 10px; color: var(--text); background: var(--panel); box-shadow: 0 12px 35px #0006; }
    .search-wrap { display: flex; align-items: center; gap: 9px; padding: 0 10px; border: 1px solid var(--line); border-radius: 7px; color: var(--muted); }
    .search-wrap input { box-sizing: border-box; width: 100%; min-width: 0; height: 42px; padding: 0; border: 0; outline: 0; color: var(--text); background: transparent; font: inherit; }
    .search-wrap input:focus, .search-wrap input:focus-visible { outline: none; box-shadow: none; }
    .search-wrap:focus-within { border-color: var(--gold); box-shadow: 0 0 0 2px var(--focus-tint); }
    .options { max-height: min(235px, calc(100dvh - 100px)); overflow-y: auto; padding-top: 5px; }
    .option { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; width: 100%; padding: 10px; border: 0; border-radius: 6px; color: var(--text); background: transparent; text-align: left; font: inherit; cursor: pointer; }
    .option small { color: var(--muted); }
    .option:hover, .option.selected { background: var(--panel2); }
    .option.selected { color: var(--gold); }
    .empty-options { margin: 0; padding: 14px 10px; color: var(--muted); }
  `],
})
export class AssignmentPickerComponent implements OnDestroy {
  readonly users = input.required<BackendUserOption[]>();
  readonly value = input.required<number>();
  readonly orderId = input.required<string>();
  readonly subject = input<'order' | 'basket'>('order');
  readonly disabled = input(false);
  readonly selectionChange = output<number>();
  readonly openChange = output<boolean>();
  readonly query = signal('');
  readonly isOpen = signal(false);
  readonly panelId = `assignment-picker-${++nextPickerId}`;
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly panel = viewChild.required<ElementRef<HTMLElement>>('panel');
  private readonly searchInput = viewChild.required<ElementRef<HTMLInputElement>>('searchInput');
  private popper: Instance | null = null;
  readonly filteredUsers = computed(() => {
    const term = this.query().trim().toLowerCase();
    return this.users().filter((user) => `${user.fullName} ${user.loginId}`.toLowerCase().includes(term));
  });
  readonly missingSelected = computed(() => this.value() && !this.users().some((user) => user.id === this.value()) ? `Backend User #${this.value()}` : '');
  readonly missingMatches = computed(() => !!this.missingSelected() && this.missingSelected().toLowerCase().includes(this.query().trim().toLowerCase()));
  readonly selectedLabel = computed(() => {
    if (!this.value()) return 'Unassigned';
    const user = this.users().find((item) => item.id === this.value());
    return user ? `${user.fullName} · ${user.loginId}` : this.missingSelected();
  });

  toggle(): void {
    const panel = this.panel().nativeElement;
    if (panel.matches(':popover-open')) panel.hidePopover();
    else panel.showPopover();
  }

  onToggle(event: Event): void {
    const open = (event as ToggleEvent).newState === 'open';
    this.isOpen.set(open);
    this.openChange.emit(open);
    this.popper?.destroy();
    this.popper = null;
    if (open) {
      this.query.set('');
      this.panel().nativeElement.style.width = `${Math.min(this.trigger().nativeElement.getBoundingClientRect().width, window.innerWidth - 24)}px`;
      this.popper = createPopper(this.trigger().nativeElement, this.panel().nativeElement, {
        placement: 'bottom-start', strategy: 'fixed',
        modifiers: [{ name: 'offset', options: { offset: [0, 6] } }, { name: 'preventOverflow', options: { padding: 12 } }],
      });
      this.searchInput().nativeElement.focus();
    }
  }

  focusOption(event: Event): void {
    event.preventDefault();
    this.panel().nativeElement.querySelector<HTMLButtonElement>('.option')?.focus();
  }

  choose(id: number): void {
    this.selectionChange.emit(id);
    this.panel().nativeElement.hidePopover();
    this.trigger().nativeElement.focus();
  }

  ngOnDestroy(): void {
    this.popper?.destroy();
    if (this.isOpen()) this.openChange.emit(false);
  }
}
