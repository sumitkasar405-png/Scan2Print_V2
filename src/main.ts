import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
// Force include CustomerUpload component to prevent tree-shaking
import { CustomerUpload } from './app/features/customer-upload/customer-upload';

console.log('Scan2Print: Bootstrapping application...');
const bootstrapPromise = bootstrapApplication(App, appConfig);
bootstrapPromise
  .then(() => console.log('Scan2Print: Application bootstrapped successfully'))
  .catch((err) => console.error('Bootstrap failed:', err));

// Force reference to prevent tree-shaking - use in a way that can't be optimized away
console.log('CustomerUpload component registered:', CustomerUpload.name);