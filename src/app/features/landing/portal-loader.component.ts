import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, OnDestroy, Output, afterNextRender, inject, signal } from '@angular/core';

@Component({
  selector: 'app-portal-loader',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './portal-loader.component.html',
  styleUrl: './portal-loader.component.scss',
})
export class PortalLoaderComponent implements OnDestroy {
  @Output() readonly finished = new EventEmitter<void>();
  readonly exiting = signal(false);
  private readonly document = inject(DOCUMENT);
  private readonly previousOverflow = this.document.body.style.overflow;
  private readonly reducedMotion = this.document.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  private rendered = false;
  private introFinished = false;
  private destroyed = false;
  private completed = false;
  private introTimer?: ReturnType<typeof setTimeout>;
  private exitTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    this.document.body.style.overflow = 'hidden';
    afterNextRender(() => { this.rendered = true; this.tryExit(); });
    this.introTimer = setTimeout(() => { this.introFinished = true; this.tryExit(); }, this.reducedMotion ? 0 : 900);
  }

  onRevealEnd(event: AnimationEvent): void {
    if (event.animationName.endsWith('portal-open') && this.exiting()) this.finish();
  }

  private tryExit(): void {
    if (this.destroyed || this.exiting() || !this.rendered || !this.introFinished) return;
    this.exiting.set(true);
    // Fallback also covers browsers that don't emit animationend.
    this.exitTimer = setTimeout(() => this.finish(), this.reducedMotion ? 0 : 750);
  }

  private finish(): void {
    if (this.destroyed || this.completed) return;
    this.completed = true;
    if (this.exitTimer) clearTimeout(this.exitTimer);
    this.finished.emit();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    if (this.introTimer) clearTimeout(this.introTimer);
    if (this.exitTimer) clearTimeout(this.exitTimer);
    this.document.body.style.overflow = this.previousOverflow;
  }
}
