import { ChangeDetectionStrategy, Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import {
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators
} from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { apiUrl } from '../../../core/config/api.config';
import { AuthService } from '../../../core/services/auth.service';
import { NotificationService } from '../../../core/services/notification.service';
import { SocialAuthService } from '../../../core/services/social-auth.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-login',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    RouterLink
  ],
  templateUrl: './login.html',
  styleUrl: './login.css',
})
export class Login {

  loginForm: FormGroup;

  showPassword = false;
  submitted = false;
  loginError = '';
  isLoading = false;

  // BUG 8 FIX: darkTheme was initialized as a class field using localStorage.
  // Field initializers run before Angular DI and can crash in SSR/Universal
  // environments where localStorage does not exist. Moved to constructor body.
  private darkTheme = false;

  // BUG 7 FIX: separate flag for social login loading state so that
  // the submit button loading does not disable social buttons and vice versa.
  isSocialLoading = false;

  private readonly apiUrl = apiUrl('auth/login');

  constructor(
    private readonly fb: FormBuilder,
    private readonly router: Router,
    private readonly http: HttpClient,
    private readonly auth: AuthService,
    private readonly socialAuth: SocialAuthService,
    private readonly notifications: NotificationService
  ) {

    // BUG 8 FIX: read localStorage here inside the constructor, not in the field.
    this.darkTheme = localStorage.getItem('scan2print.theme') === 'dark';

    this.loginForm = this.fb.group({
      email: [
        '',
        [
          Validators.required,
          Validators.email
        ]
      ],

      password: [
        '',
        Validators.required
      ],

      rememberMe: [false],
    });

    const rememberedEmail =
      localStorage.getItem('rememberedEmail');

    if (rememberedEmail) {

      this.loginForm.patchValue({
        email: rememberedEmail,
        rememberMe: true
      });

    }

    this.applyTheme();
  }


  // ================= FORM CONTROLS =================

  get f() {
    return this.loginForm.controls;
  }


  // ================= TOGGLE PASSWORD =================

  togglePassword(): void {

    this.showPassword =
      !this.showPassword;

  }

  toggleTheme(): void {
    this.darkTheme = !this.darkTheme;
    localStorage.setItem('scan2print.theme', this.darkTheme ? 'dark' : 'light');
    this.applyTheme();
  }

  showLanguageNotice(): void {
    this.notifications.info('English is the currently available interface language.');
  }


  // ================= SOCIAL LOGIN =================

  // BUG 4 FIX: socialAuth.start() can throw (e.g. popup blocked) or the
  // popup window itself can send back an error message. Wrapped in try/catch
  // so failures surface as a user-visible notification instead of a silent
  // console error. Also uses isSocialLoading (Bug 7 fix) so the main submit
  // button stays enabled while OAuth is in progress.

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
      // Reset immediately — the actual auth result arrives via postMessage
      // from the popup, handled inside SocialAuthService.
      this.isSocialLoading = false;
    }
  }


  // ================= FORGOT PASSWORD =================

  // BUG 3 FIX: replaced window.prompt() with an Angular-friendly approach.
  // The method now reads the email from the form field (already typed by the
  // user) and falls back to asking via notifications rather than a blocking
  // browser dialog. window.prompt() blocks the JS thread and is suppressed
  // in many embedded or cross-origin contexts.

  forgotPassword(): void {
    const emailFromForm = String(this.loginForm.value.email || '').trim().toLowerCase();

    if (!emailFromForm || !/^\S+@\S+\.\S+$/.test(emailFromForm)) {
      this.notifications.info('Enter your email address in the field above, then click Forgot Password.');
      this.f['email'].markAsTouched();
      return;
    }

    this.http
      .post<{ message?: string }>(apiUrl('auth/forgot-password'), { email: emailFromForm })
      .subscribe({
        next: (response) =>
          this.notifications.success(
            response.message || 'If the account exists, reset instructions have been sent.'
          ),
        error: (error) =>
          this.notifications.error(
            this.networkMessage(error, 'Password recovery could not be started.')
          ),
      });
  }


  // ================= LOGIN =================

  login(): void {

    this.submitted = true;
    this.loginError = '';


    // Check form validation

    if (this.loginForm.invalid) {

      this.loginForm.markAllAsTouched();

      return;

    }


    this.isLoading = true;


    // Get email

    const email = String(
      this.loginForm.value.email
    )
      .trim()
      .toLowerCase();


    // Prepare login data

    const loginData = {

      email: email,

      password: String(
        this.loginForm.value.password
      ),

      rememberMe: Boolean(this.loginForm.value.rememberMe)

    };


    // Send login request

    this.http
      .post<any>(
        this.apiUrl,
        loginData
      )
      .subscribe({

        // ================= LOGIN SUCCESS =================

        next: (response) => {

          this.isLoading = false;


          // Check API response

          if (!response.success) {

            this.loginError =
              response.message ||
              'Login failed';

            this.notifications.error(
              this.loginError
            );

            return;

          }


          // ================= STORE JWT TOKEN =================

          this.auth.setAuthData(response.token, response.user);


          // ================= REMEMBER EMAIL =================

          if (
            this.loginForm.value.rememberMe
          ) {

            localStorage.setItem(
              'rememberedEmail',
              email
            );

          } else {

            localStorage.removeItem(
              'rememberedEmail'
            );

          }


          // ================= SUCCESS MESSAGE =================

          this.notifications.success(
            'Login successful'
          );


          // ================= OPEN DASHBOARD =================

          this.router.navigate([
            '/dashboard'
          ]);

        },


        // ================= LOGIN ERROR =================

        error: (error) => {

          this.isLoading = false;

          this.loginError =

            this.networkMessage(error, 'Invalid email address or password.');

          this.notifications.error(
            this.loginError
          );

        }

      });

  }

  private networkMessage(error: any, fallback: string): string {
    if (error?.status === 0) {
      return 'Cannot reach the Scan2Print API. Start the backend service, then try again.';
    }

    return error?.error?.message || fallback;
  }

  private applyTheme(): void {
    document.documentElement.dataset['theme'] = this.darkTheme ? 'dark' : 'light';
  }

}
