import { Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { apiUrl } from '../config/api.config';
import { AuthService } from './auth.service';
import { NotificationService } from './notification.service';

type SocialProvider = 'google' | 'microsoft' | 'apple';

interface SocialAuthMessage {
  source?: string;
  token?: string;
  user?: unknown;
  error?: string;
}

/** Opens a provider in a small window and accepts only same-origin results. */
@Injectable({ providedIn: 'root' })
export class SocialAuthService {
  private readonly resultSource = 'scan2print-social-auth';

  constructor(
    private readonly auth: AuthService,
    private readonly router: Router,
    private readonly notifications: NotificationService,
  ) {
    window.addEventListener('message', (event: MessageEvent<SocialAuthMessage>) => {
      const trustedOrigins = new Set([window.location.origin]);
      // Local OAuth providers must redirect to the Express listener rather
      // than the Angular proxy. Keep that development origin explicit.
      if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
        trustedOrigins.add(`${window.location.protocol}//${window.location.hostname}:5000`);
      }
      if (!trustedOrigins.has(event.origin) || event.data?.source !== this.resultSource) return;

      if (!event.data.token || !event.data.user) {
        this.notifications.error(event.data.error || 'Social sign-in could not be completed.');
        return;
      }

      this.auth.setAuthData(event.data.token, event.data.user);
      this.notifications.success('Signed in successfully.');
      void this.router.navigate(['/dashboard']);
    });
  }

  start(provider: SocialProvider): void {
    const popup = window.open(
      apiUrl(`auth/oauth/${provider}`),
      'scan2print-social-auth',
      'popup=yes,width=520,height=700,resizable=yes,scrollbars=yes',
    );

    if (!popup) {
      this.notifications.error('Your browser blocked the sign-in window. Allow pop-ups and try again.');
      return;
    }

    popup.focus();
  }
}
