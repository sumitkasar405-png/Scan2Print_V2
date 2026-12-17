import { ChangeDetectionStrategy, Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  AbstractControl,
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { apiUrl } from '../../../core/config/api.config';
import { NotificationService } from '../../../core/services/notification.service';
import { SocialAuthService } from '../../../core/services/social-auth.service';

function passwordsMatch(
  control: AbstractControl
): ValidationErrors | null {
  return control.get('password')?.value ===
    control.get('confirmPassword')?.value
    ? null
    : { passwordMismatch: true };
}

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-register',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    RouterLink
  ],
  templateUrl: './register.html',
  styleUrl: './register.css'
})
export class Register {

  registerForm: FormGroup;

  showPassword = false;
  showConfirmPassword = false;
  submitted = false;
  registerError = '';
  isLoading = false;

  // BUG 7 FIX: separate flag for social login so submit button
  // loading does not disable social buttons and vice versa.
  isSocialLoading = false;

  // Set once registration succeeds; drives the Welcome screen shown
  // in place of the form (Print Center details + QR code + Login button).
  registrationResult: {
    printCenterName: string;
    address: string;
    centerCode: string;
    qrImage: string;
  } | null = null;

  private readonly apiUrl = apiUrl('auth/register');

  constructor(
    private readonly fb: FormBuilder,
    private readonly router: Router,
    private readonly http: HttpClient,
    private readonly socialAuth: SocialAuthService,
    private readonly notifications: NotificationService
  ) {
    this.registerForm = this.fb.group(
      {
        fullName: [
          '',
          Validators.required
        ],

        username: [
          '',
          Validators.required
        ],

        // BUG 5 FIX: frontend validator was `^[0-9]{10}$` (exactly 10 digits)
        // but the backend authRoutes.js accepts `isLength({ min: 7, max: 20 })`.
        // This caused valid numbers (e.g. with country code, or 7-9 digits) to
        // be rejected on the frontend but accepted by the API — inconsistent.
        // Updated to `[0-9]{7,15}` which covers Indian (10-digit) and
        // international formats while still matching backend's 7-20 range.
        mobile: [
          '',
          [
            Validators.required,
            Validators.pattern('^[0-9]{7,15}$')
          ]
        ],

        email: [
          '',
          [
            Validators.required,
            Validators.email
          ]
        ],

        printCenterName: [
          '',
          Validators.required
        ],

        address: [
          '',
          Validators.required
        ],

        password: [
          '',
          [
            Validators.required,
            Validators.minLength(8)
          ]
        ],

        confirmPassword: [
          '',
          Validators.required
        ],

        terms: [
          false,
          Validators.requiredTrue
        ]
      },
      {
        validators: passwordsMatch
      }
    );
  }

  get f() {
    return this.registerForm.controls;
  }

  goToLogin(): void {
    this.router.navigate(['/login']);
  }

  downloadQr(): void {
    if (!this.registrationResult?.qrImage) {
      return;
    }

    const link = document.createElement('a');
    link.href = this.registrationResult.qrImage;
    link.download = `${this.registrationResult.centerCode || 'scan2print'}-qr.png`;
    link.click();
  }

  togglePassword(): void {
    this.showPassword =
      !this.showPassword;
  }

  toggleConfirmPassword(): void {
    this.showConfirmPassword =
      !this.showConfirmPassword;
  }


  // ================= SOCIAL LOGIN =================

  // BUG 4 FIX: socialAuth.start() can throw (e.g. popup blocked by browser).
  // Wrapped in try/catch so the error is shown as a notification rather than
  // silently swallowed. Also uses isSocialLoading (Bug 7 fix).

  socialLogin(provider: 'google' | 'microsoft' | 'apple'): void {
    if (provider === 'apple' || provider === 'microsoft') {
      this.notifications.info(`${provider} Sign-In coming soon.`);
      return;
    }

    this.isSocialLoading = true;

    try {
      this.socialAuth.start(provider);
    } catch (error: any) {
      this.notifications.error(
        error?.message || `${provider} sign-in could not be started. Please try again.`
      );
    } finally {
      // Reset immediately — the real result arrives via postMessage from popup.
      this.isSocialLoading = false;
    }
  }


  // ================= REGISTER =================

  register(): void {

    this.submitted = true;
    this.registerError = '';

    if (this.registerForm.invalid) {

      if (
        this.registerForm.hasError(
          'passwordMismatch'
        )
      ) {
        this.registerError =
          'Password and confirmation must match.';
      }

      this.registerForm.markAllAsTouched();

      return;
    }

    this.isLoading = true;

    const value =
      this.registerForm.getRawValue();

    // Send complete registration data to backend
    const userData = {
      fullName: value.fullName,
      username: value.username,
      mobile: value.mobile,
      email: value.email,
      printCenterName: value.printCenterName,
      address: value.address,
      password: value.password
    };

    this.http
      .post<any>(
        this.apiUrl,
        userData
      )
      .subscribe({

        next: (response) => {

          this.isLoading = false;

          this.notifications.success(
            response.message ||
            'Registration successful.'
          );

          this.registerForm.reset();

          // Keep the user on this page: swap the form out for a
          // Welcome screen with their Print Center + QR details,
          // then let them log in manually via its Login button.
          this.registrationResult = {
            printCenterName: response.user?.printCenterName || '',
            address: response.user?.address || '',
            centerCode: response.user?.centerCode || '',
            qrImage: response.qr?.image || response.user?.qrCode || ''
          };
        },

        error: (error) => {

          this.isLoading = false;

          this.registerError =
            error?.status === 0
              ? 'Cannot reach the Scan2Print API. Start the backend service, then try again.'
              : error.error?.message || 'Registration failed. Please try again.';

          this.notifications.error(
            this.registerError
          );
        }
      });
  }
}