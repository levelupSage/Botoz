import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { LoadingService } from './core/services/loading.service';
import { LandingVisitService } from './core/services/landing-visit.service';
import { ConfirmDialogService } from './core/services/confirm-dialog.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  readonly loading = inject(LoadingService);
  readonly confirmDialog = inject(ConfirmDialogService);
  constructor() { inject(LandingVisitService); }
}
