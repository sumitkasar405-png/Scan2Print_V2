import { Component } from '@angular/core';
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

        mobile: [
          '',
          [
            Validators.required,
            Validators.pattern('^[0-9]{10}$')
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

  togglePassword(): void {
    this.showPassword =
      !this.showPassword;
  }

  toggleConfirmPassword(): void {
    this.showConfirmPassword =
      !this.showConfirmPassword;
  }

  socialLogin(provider: 'google' | 'microsoft' | 'apple'): void {
    this.socialAuth.start(provider);
  }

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

          this.router.navigate([
            '/login'
          ]);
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
