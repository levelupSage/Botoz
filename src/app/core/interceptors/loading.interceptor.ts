import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { defer, finalize } from 'rxjs';
import { LoadingService } from '../services/loading.service';
import { SILENT_REQUEST } from './loading-context';

export const loadingInterceptor: HttpInterceptorFn = (request, next) => {
  if (request.context.get(SILENT_REQUEST)) return next(request);
  const loading = inject(LoadingService);
  return defer(() => {
    loading.start();
    return next(request).pipe(finalize(() => loading.stop()));
  });
};
