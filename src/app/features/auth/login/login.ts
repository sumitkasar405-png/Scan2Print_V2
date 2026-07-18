import { Component } from '@angular/core';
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
  private darkTheme = localStorage.getItem('scan2print.theme') === 'dark';

  private readonly apiUrl = apiUrl('auth/login');

  constructor(
    private readonly fb: FormBuilder,
    private readonly router: Router,
    private readonly http: HttpClient,
    private readonly auth: AuthService,
    private readonly socialAuth: SocialAuthService,
    private readonly notifications: NotificationService
  ) {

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


  socialLogin(provider: 'google' | 'microsoft' | 'apple'): void {
    this.socialAuth.start(provider);
  }


  // ================= FORGOT PASSWORD =================

  forgotPassword(): void {
    const entered = this.loginForm.value.email || window.prompt('Enter your account email address');
    const email = String(entered || '').trim().toLowerCase();
    if (!email || !/^\S+@\S+\.\S+$/.test(email)) {
      this.notifications.error('Enter a valid email address first.');
      return;
    }

    this.http.post<{ message?: string }>(apiUrl('auth/forgot-password'), { email }).subscribe({
      next: (response) => this.notifications.success(response.message || 'If the account exists, reset instructions have been sent.'),
      error: (error) => this.notifications.error(this.networkMessage(error, 'Password recovery could not be started.')),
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
