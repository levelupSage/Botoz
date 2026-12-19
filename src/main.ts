import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';

// These keys were created by earlier builds. Auth now lives only in
// sessionStorage, so remove any long-lived local auth data before Angular
// services or route guards initialize.
try {
  ['botoz.auth', 'token', 'loggedUser', 'loginTimestamp', 'userProfile'].forEach((key) =>
    localStorage.removeItem(key),
  );
} catch {
  // Storage may be unavailable in a restricted browser context.
}

bootstrapApplication(App, appConfig)
  .catch((err) => console.error(err));
