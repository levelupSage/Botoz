import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { LandingVisitService } from '../../core/services/landing-visit.service';
import { PortalLoaderComponent } from './portal-loader.component';

@Component({
  selector: 'app-landing',
  imports: [RouterLink, PortalLoaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './landing.component.html',
  styleUrl: './landing.component.scss',
})
export class LandingComponent implements OnInit, OnDestroy {
  private readonly router = inject(Router);
  private readonly landingVisit = inject(LandingVisitService);
  private redirectTimer?: ReturnType<typeof setTimeout>;
  showLandingLoader = this.landingVisit.consume();
  readonly year = new Date().getFullYear();

  ngOnInit(): void { this.redirectTimer = setTimeout(() => this.router.navigateByUrl('/login', { replaceUrl: true }), 20000); }
  ngOnDestroy(): void { if (this.redirectTimer) clearTimeout(this.redirectTimer); }
}
