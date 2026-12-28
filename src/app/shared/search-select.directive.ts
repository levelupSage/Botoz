import { AfterViewInit, Directive, DoCheck, ElementRef, OnDestroy, inject } from '@angular/core';
import { createPopper, Instance } from '@popperjs/core';

/** Adds a searchable picker while keeping the native select as the form control. */
@Directive({ selector: 'select[appSearchSelect]' })
export class SearchSelectDirective implements AfterViewInit, DoCheck, OnDestroy {
  private readonly select = inject<ElementRef<HTMLSelectElement>>(ElementRef).nativeElement;
  private trigger?: HTMLButtonElement;
  private triggerLabel?: HTMLSpanElement;
  private panel?: HTMLDivElement;
  private search?: HTMLInputElement;
  private options?: HTMLDivElement;
  private popper?: Instance;
  private observer?: MutationObserver;
  private isOpen = false;
  private readonly focusNative = () => this.trigger?.focus();
  private readonly closeOnOutside = (event: Event) => {
    if (!this.panel?.contains(event.target as Node) && !this.trigger?.contains(event.target as Node)) this.close();
  };
  private readonly closeOnFocusOutside = (event: FocusEvent) => {
    if (!this.panel?.contains(event.target as Node) && !this.trigger?.contains(event.target as Node)) this.close();
  };
  private readonly reposition = () => this.popper?.update();

  ngAfterViewInit(): void {
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'search-select-trigger';
    trigger.setAttribute('aria-haspopup', 'dialog');
    const triggerLabel = document.createElement('span');
    triggerLabel.className = 'search-select-label';
    trigger.append(triggerLabel);
    trigger.addEventListener('click', () => this.isOpen ? this.close() : this.open());
    this.select.insertAdjacentElement('afterend', trigger);
    this.select.classList.add('search-select-native');
    this.select.addEventListener('focus', this.focusNative);
    this.select.addEventListener('change', () => this.sync());
    this.trigger = trigger;
    this.triggerLabel = triggerLabel;

    const panel = document.createElement('div');
    panel.className = 'search-select-panel';
    panel.setAttribute('popover', 'manual');
    panel.setAttribute('role', 'dialog');
    const search = document.createElement('input');
    search.type = 'search';
    search.className = 'search-select-search';
    search.placeholder = 'Search options…';
    search.setAttribute('aria-label', 'Search options');
    search.addEventListener('input', () => this.renderOptions());
    search.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown') { event.preventDefault(); this.options?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus(); }
      if (event.key === 'Escape') { event.preventDefault(); this.close(true); }
    });
    const options = document.createElement('div');
    options.className = 'search-select-options';
    options.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { event.preventDefault(); this.close(true); return; }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      const buttons = Array.from(options.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
      const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons[Math.max(0, Math.min(buttons.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1)))]?.focus();
    });
    panel.append(search, options);
    document.body.append(panel);
    this.panel = panel;
    this.search = search;
    this.options = options;
    this.observer = new MutationObserver(() => { this.sync(); if (this.isOpen) this.renderOptions(); });
    this.observer.observe(this.select, { childList: true, subtree: true, characterData: true, attributes: true });
    this.sync();
  }

  ngDoCheck(): void { this.sync(); }

  private sync(): void {
    if (!this.trigger) return;
    const label = this.select.selectedOptions.item(0)?.textContent?.trim() || 'Select an option';
    const associatedLabel = this.select.labels?.[0];
    const name = this.select.getAttribute('aria-label') || associatedLabel?.querySelector(':scope > span')?.textContent?.trim() || associatedLabel?.firstChild?.textContent?.trim() || 'Selection';
    if (this.triggerLabel) this.triggerLabel.textContent = label;
    this.trigger.setAttribute('aria-label', `${name}: ${label}`);
    this.trigger.setAttribute('aria-expanded', String(this.isOpen));
    this.trigger.disabled = this.select.disabled;
    this.trigger.setAttribute('aria-invalid', this.select.getAttribute('aria-invalid') || 'false');
    if (this.select.disabled && this.isOpen) this.close();
  }

  private renderOptions(): void {
    if (!this.options || !this.search) return;
    const query = this.search.value.trim().toLocaleLowerCase();
    this.options.replaceChildren();
    const matching = Array.from(this.select.options).filter((option) => !option.hidden && option.textContent?.toLocaleLowerCase().includes(query));
    for (const option of matching) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'search-select-option';
      button.textContent = option.textContent?.trim() || '';
      button.disabled = option.disabled || !!option.closest('optgroup:disabled');
      button.setAttribute('aria-pressed', String(option.selected));
      button.addEventListener('click', () => {
        this.select.value = option.value;
        this.select.dispatchEvent(new Event('change', { bubbles: true }));
        this.close(true);
        this.select.dispatchEvent(new Event('blur'));
      });
      this.options.append(button);
    }
    if (!matching.length) {
      const empty = document.createElement('p');
      empty.className = 'search-select-empty';
      empty.textContent = 'No options found.';
      this.options.append(empty);
    }
  }

  private open(): void {
    if (!this.panel || !this.trigger || !this.search || this.select.disabled) return;
    this.isOpen = true;
    this.search.value = '';
    this.renderOptions();
    this.panel.showPopover();
    this.panel.style.width = `${Math.min(Math.max(this.trigger.getBoundingClientRect().width, 220), window.innerWidth - 24)}px`;
    this.popper = createPopper(this.trigger, this.panel, { placement: 'bottom-start', strategy: 'fixed', modifiers: [{ name: 'offset', options: { offset: [0, 6] } }, { name: 'preventOverflow', options: { padding: 12 } }] });
    document.addEventListener('pointerdown', this.closeOnOutside);
    document.addEventListener('focusin', this.closeOnFocusOutside);
    window.addEventListener('resize', this.reposition);
    this.sync();
    this.search.focus();
  }

  private close(returnFocus = false): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.popper?.destroy();
    this.popper = undefined;
    this.panel?.hidePopover();
    document.removeEventListener('pointerdown', this.closeOnOutside);
    document.removeEventListener('focusin', this.closeOnFocusOutside);
    window.removeEventListener('resize', this.reposition);
    this.sync();
    if (returnFocus) this.trigger?.focus();
  }

  ngOnDestroy(): void {
    this.close();
    this.observer?.disconnect();
    this.select.removeEventListener('focus', this.focusNative);
    this.trigger?.remove();
    this.panel?.remove();
  }
}
