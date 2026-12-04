import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';

console.log('Scan2Print: Bootstrapping application...');
const bootstrapPromise = bootstrapApplication(App, appConfig);
bootstrapPromise
  .then(() => console.log('Scan2Print: Application bootstrapped successfully'))
  .catch((err) => console.error('Bootstrap failed:', err));
