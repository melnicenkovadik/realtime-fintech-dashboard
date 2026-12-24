import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withHashLocation } from '@angular/router';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // WHY: GitHub Pages has no fallback to index.html. With hash URLs (/#/settings) a direct
    // link or a reload of any page still loads the app.
    provideRouter(routes, withHashLocation()),
  ],
};
