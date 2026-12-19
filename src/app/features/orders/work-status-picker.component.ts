import { Component, computed, ElementRef, input, OnDestroy, output, signal, viewChild } from '@angular/core';
import { createPopper, Instance } from '@popperjs/core';

let nextPickerId = 0;

@Component({
  selector: 'app-work-status-picker',
  template: `
    <button #trigger type="button" class="picker-trigger" [disabled]="disabled()"
      [attr.aria-label]="'Change status for order ' + orderId()" [attr.aria-expanded]="isOpen()"
      aria-haspopup="dialog" [attr.aria-controls]="panelId" (click)="toggle()">
      <span>Change status</span>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
    </button>
    <div #panel [id]="panelId" class="picker-panel" popover="auto" role="dialog"
      [attr.aria-label]="'Choose status for order ' + orderId()" (toggle)="onToggle($event)">
      <div class="search-wrap">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m16 16 4 4"/></svg>
        <input #searchInput type="search" autocomplete="off" placeholder="Search status" aria-label="Search status"
          [value]="query()" (input)="query.set($any($event.target).value)" (keydown.arrowdown)="focusOption($event)" />
      </div>
      <div class="options">
        @for (option of filteredOptions(); track option.value) {
          <button type="button" class="option" [disabled]="option.disabled" (click)="choose(option.value)">
            <span>{{ option.label }}</span>
            @if (option.disabled) { <small>{{ option.value === 'DISPATCHED' ? 'Confirm ready before dispatch' : 'Current status' }}</small> }
          </button>
        } @empty { <p class="empty-options">No statuses found.</p> }
      </div>
    </div>
  `,
  styles: [`
    :host { display: block; width: 100%; max-width: 240px; }
    .picker-trigger { display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%; min-height: 50px; padding: 0 14px; border: 1px solid var(--line); border-radius: 10px; color: var(--text); background: var(--panel); text-align: left; cursor: pointer; font: inherit; }
    .picker-trigger svg, .search-wrap svg { width: 16px; height: 16px; flex: none; }
    .picker-trigger:disabled { cursor: not-allowed; opacity: .65; }
    .picker-trigger:focus-visible, .option:focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }
    .picker-panel { box-sizing: border-box; position: fixed; inset: auto; margin: 0; padding: 6px; max-width: calc(100vw - 24px); max-height: min(320px, calc(100dvh - 24px)); overflow: hidden; border: 1px solid var(--line); border-radius: 10px; color: var(--text); background: var(--panel); box-shadow: 0 12px 35px #0006; }
    .search-wrap { display: flex; align-items: center; gap: 9px; padding: 0 10px; border: 1px solid var(--line); border-radius: 7px; color: var(--muted); }
    .search-wrap input { box-sizing: border-box; width: 100%; min-width: 0; height: 42px; padding: 0; border: 0; outline: 0; color: var(--text); background: transparent; font: inherit; }
    .search-wrap:focus-within { border-color: var(--gold); }
    .options { max-height: min(235px, calc(100dvh - 100px)); overflow-y: auto; padding-top: 5px; }
    .option { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; width: 100%; padding: 10px; border: 0; border-radius: 6px; color: var(--text); background: transparent; text-align: left; font: inherit; cursor: pointer; }
    .option small { color: var(--muted); }
    .option:hover:not(:disabled) { background: var(--panel2); }
    .option:disabled { opacity: .55; cursor: not-allowed; }
    .empty-options { margin: 0; padding: 14px 10px; color: var(--muted); }
  `],
})
export class WorkStatusPickerComponent implements OnDestroy {
  readonly orderId = input.required<string>();
  readonly currentStatus = input<string | undefined>();
  readonly disabled = input(false);
  readonly selectionChange = output<string>();
  readonly openChange = output<boolean>();
  readonly query = signal('');
  readonly isOpen = signal(false);
  readonly panelId = `work-status-picker-${++nextPickerId}`;
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly panel = viewChild.required<ElementRef<HTMLElement>>('panel');
  private readonly searchInput = viewChild.required<ElementRef<HTMLInputElement>>('searchInput');
  private popper: Instance | null = null;
  readonly filteredOptions = computed(() => {
    const term = this.query().trim().toLowerCase();
    return [
      { value: 'NOT_BILLED', label: 'Not billed', disabled: this.currentStatus() === 'NOT_BILLED' },
      { value: 'DISPATCHED', label: 'Dispatch', disabled: this.currentStatus() !== 'CONFIRM' },
    ].filter((option) => option.label.toLowerCase().includes(term));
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
      this.panel().nativeElement.style.width = `${Math.min(Math.max(this.trigger().nativeElement.getBoundingClientRect().width, 220), window.innerWidth - 24)}px`;
      this.popper = createPopper(this.trigger().nativeElement, this.panel().nativeElement, {
        placement: 'bottom-start', strategy: 'fixed',
        modifiers: [{ name: 'offset', options: { offset: [0, 6] } }, { name: 'preventOverflow', options: { padding: 12 } }],
      });
      this.searchInput().nativeElement.focus();
    }
  }

  focusOption(event: Event): void {
    event.preventDefault();
    this.panel().nativeElement.querySelector<HTMLButtonElement>('.option:not(:disabled)')?.focus();
  }

  choose(value: string): void {
    this.panel().nativeElement.hidePopover();
    this.trigger().nativeElement.focus();
    this.selectionChange.emit(value);
  }

  ngOnDestroy(): void {
    this.popper?.destroy();
    if (this.isOpen()) this.openChange.emit(false);
  }
}
