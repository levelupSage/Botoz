import { HttpContext, HttpContextToken } from '@angular/common/http';

/** Marks background requests that should not block the interface. */
export const SILENT_REQUEST = new HttpContextToken<boolean>(() => false);

export function requestContext(silent = false): HttpContext {
  return new HttpContext().set(SILENT_REQUEST, silent);
}
