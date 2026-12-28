import { ChangeDetectionStrategy, Component, computed, ElementRef, HostListener, inject, signal, ViewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map, startWith } from 'rxjs';
import { AppStateService } from '../../core/services/app-state.service';
import { AuthService } from '../../core/services/auth.service';
import { ThemeService } from '../../core/services/theme.service';
import { ToastService } from '../../core/services/toast.service';

interface NavEntry {
  label: string;
  path: string;
  icon: string;
}

/** Shared by desktop navigation, mobile navigation and the active page heading. */
const ICONS: Readonly<Record<string, string>> = {
  Dashboard: '◫',
  Products: '▧',
  Packaging: '📦︎',
  Orders: '≡',
  'New Orders': '≡',
  'Photo Order': '📷︎',
  Customers: '♙',
  Brands: '◇',
  Catalogues: '📖︎',
  Home: '⌂',
  Basket: '🧺',
  Account: '◎',
  'Order History': '◷',
  'User Accounts': '⊕',
  Team: '♧',
  Settings: '⚙',
};

/** Convert a nav label to its route slug (e.g. "Order History" -> "order-history"). */
function toSlug(label: string): string {
  return label.toLowerCase().replace(/\s+/g, '-');
}

/** Authenticated app shell: fixed sidebar + topbar around the routed content. */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.scss',
})
export class ShellComponent {
  @ViewChild('mainScroll') private mainScroll?: ElementRef<HTMLElement>;
  @ViewChild('profileMenu') private profileMenu?: ElementRef<HTMLElement>;
  @ViewChild('profileButton') private profileButton?: ElementRef<HTMLButtonElement>;
  private readonly appState = inject(AppStateService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly theme = inject(ThemeService);

  constructor() {
    let previousPath = this.router.url.split('?')[0];
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      takeUntilDestroyed(),
    ).subscribe((event) => {
      const path = event.urlAfterRedirects.split('?')[0];
      if (path !== previousPath) this.mainScroll?.nativeElement.scrollTo({ top: 0 });
      previousPath = path;
    });
  }

  readonly user = this.auth.user;
  readonly role = this.appState.role;
  readonly toasts = this.toast.toasts;
  readonly isDarkMode = this.theme.isDark;
  readonly profileOpen = signal(false);

  @HostListener('document:click', ['$event'])
  closeProfileOnOutsideClick(event: MouseEvent): void {
    if (this.profileOpen() && event.target instanceof Node && !this.profileMenu?.nativeElement.contains(event.target)) this.profileOpen.set(false);
  }

  @HostListener('document:keydown.escape')
  closeProfileOnEscape(): void {
    if (!this.profileOpen()) return;
    this.profileOpen.set(false);
    this.profileButton?.nativeElement.focus();
  }

  closeProfileOnFocusOut(event: FocusEvent): void {
    if (event.relatedTarget instanceof Node && !this.profileMenu?.nativeElement.contains(event.relatedTarget)) this.profileOpen.set(false);
  }

  toggleTheme(): void {
    this.theme.toggle();
  }

  dismissToast(id: number): void {
    this.toast.dismiss(id);
  }

  readonly nav = computed<NavEntry[]>(() =>
    this.appState.navItems().map((label) => ({
      label,
      path: '/app/' + toSlug(label),
      icon: ICONS[label] ?? '◇',
    })),
  );

  readonly initial = computed(() => {
    const r = this.role();
    return r === 'Customer' ? 'C' : r === 'Backend User' ? 'B' : 'A';
  });

  /** Current page label derived from the active route, for the topbar. */
  private readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
      startWith(this.router.url),
    ),
    { initialValue: this.router.url },
  );

  readonly pageLabel = computed(() => {
    const url = this.currentUrl().split('?')[0];
    const last = url.split('/').filter(Boolean).pop() ?? '';
    if (!last || last === 'app') {
      return 'Dashboard';
    }
    // Turn a slug ("order-history") into a title ("Order History").
    return last
      .split('-')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  });

  // CSS content requires a quoted string; use the same icon as the navigation.
  readonly pageIcon = computed(() => JSON.stringify(ICONS[this.pageLabel()] ?? '◇'));

  logout(): void {
    this.profileOpen.set(false);
    this.auth.logout();
    this.router.navigateByUrl('/login');
  }
}
