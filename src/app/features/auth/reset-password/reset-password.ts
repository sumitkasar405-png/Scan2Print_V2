import { ChangeDetectionStrategy, Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators,
  AbstractControl,
  ValidationErrors
} from '@angular/forms';
import { Router, RouterLink, ActivatedRoute } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { apiUrl } from '../../../core/config/api.config';
import { NotificationService } from '../../../core/services/notification.service';


// ================= PASSWORD MATCH VALIDATOR =================

function passwordsMatch(control: AbstractControl): ValidationErrors | null {
  const pw  = control.get('password')?.value;
  const cpw = control.get('confirmPassword')?.value;
  return pw === cpw ? null : { passwordMismatch: true };
}


// ================= STEP TYPE =================

type Step = 'verify' | 'otp' | 'newPassword' | 'success';


@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-reset-password',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink],
  templateUrl: './reset-password.html',
  styleUrl: './reset-password.css'
})
export class ResetPassword implements OnInit, OnDestroy {

  // ================= CURRENT STEP =================
  currentStep: Step = 'verify';

  // ================= FORMS =================
  verifyForm:      FormGroup;
  otpForm:         FormGroup;
  newPasswordForm: FormGroup;

  // ================= STATE =================
  isLoading        = false;
  submitted        = false;
  errorMsg         = '';
  maskedMobile     = '';     // shown after OTP is sent e.g. "98****12"
  showPassword     = false;
  showConfirmPw    = false;

  // Stored between steps
  private verifiedEmail = '';
  private resetToken    = '';

  // ================= OTP RESEND TIMER =================
  resendCountdown  = 0;
  private timerRef: ReturnType<typeof setInterval> | null = null;


  constructor(
    private readonly fb:            FormBuilder,
    private readonly router:        Router,
    private readonly route:         ActivatedRoute,
    private readonly http:          HttpClient,
    private readonly notifications: NotificationService
  ) {

    // Step 1 form — email + mobile
    this.verifyForm = this.fb.group({
      email:  ['', [Validators.required, Validators.email]],
      mobile: ['', [Validators.required, Validators.pattern('^[0-9]{7,15}$')]]
    });

    // Step 2 form — 6-digit OTP
    this.otpForm = this.fb.group({
      otp: ['', [Validators.required, Validators.pattern('^[0-9]{4,8}$')]]
    });

    // Step 3 form — new password + confirm
    this.newPasswordForm = this.fb.group(
      {
        password:        ['', [Validators.required, Validators.minLength(8)]],
        confirmPassword: ['', Validators.required]
      },
      { validators: passwordsMatch }
    );
  }

  ngOnInit(): void {
    // If user arrives from email link with ?token=xxx, skip to step 3
    const tokenParam = this.route.snapshot.queryParamMap.get('token');
    if (tokenParam) {
      this.resetToken  = tokenParam;
      this.currentStep = 'newPassword';
    }
  }

  ngOnDestroy(): void {
    this.clearTimer();
  }


  // ================= FORM GETTERS =================

  get vf() { return this.verifyForm.controls; }
  get of() { return this.otpForm.controls;    }
  get pf() { return this.newPasswordForm.controls; }


  // ================= STEP 1: VERIFY IDENTITY =================
  // Sends email + mobile to backend; backend verifies they match
  // the same account and sends OTP to the registered mobile.

  submitVerify(): void {
    this.submitted = true;
    this.errorMsg  = '';

    if (this.verifyForm.invalid) {
      this.verifyForm.markAllAsTouched();
      return;
    }

    this.isLoading = true;

    const { email, mobile } = this.verifyForm.value;
    this.verifiedEmail       = String(email).trim().toLowerCase();

    this.http
      .post<any>(apiUrl('auth/forgot-password-otp'), { email: this.verifiedEmail, mobile })
      .subscribe({
        next: (res) => {
          this.isLoading   = false;
          this.submitted   = false;
          this.maskedMobile = res.maskedMobile || mobile.replace(/(\d{2})\d+(\d{2})/, '$1*****$2');
          this.currentStep  = 'otp';
          this.notifications.success('OTP sent to your registered mobile number!');
          this.startResendTimer();
        },
        error: (err) => {
          this.isLoading = false;
          this.errorMsg  = err?.error?.message || 'Could not send OTP. Please check your details and try again.';
        }
      });
  }


  // ================= STEP 2: VERIFY OTP =================

  submitOtp(): void {
    this.submitted = true;
    this.errorMsg  = '';

    if (this.otpForm.invalid) {
      this.otpForm.markAllAsTouched();
      return;
    }

    this.isLoading = true;

    const { otp } = this.otpForm.value;

    this.http
      .post<any>(apiUrl('auth/verify-otp'), { email: this.verifiedEmail, otp })
      .subscribe({
        next: (res) => {
          this.isLoading   = false;
          this.submitted   = false;
          this.resetToken  = res.resetToken;
          this.currentStep = 'newPassword';
          this.notifications.success('OTP verified! Now set your new password.');
          this.clearTimer();
        },
        error: (err) => {
          this.isLoading = false;
          this.errorMsg  = err?.error?.message || 'Invalid OTP. Please try again.';
        }
      });
  }


  // ================= RESEND OTP =================

  resendOtp(): void {
    if (this.resendCountdown > 0) return;

    this.errorMsg  = '';
    this.isLoading = true;

    const { mobile } = this.verifyForm.value;

    this.http
      .post<any>(apiUrl('auth/forgot-password-otp'), { email: this.verifiedEmail, mobile })
      .subscribe({
        next: (res) => {
          this.isLoading    = false;
          this.maskedMobile = res.maskedMobile || this.maskedMobile;
          this.otpForm.reset();
          this.submitted = false;
          this.notifications.success('A new OTP has been sent.');
          this.startResendTimer();
        },
        error: (err) => {
          this.isLoading = false;
          this.errorMsg  = err?.error?.message || 'Could not resend OTP. Please try again.';
        }
      });
  }


  // ================= STEP 3: SET NEW PASSWORD =================

  submitNewPassword(): void {
    this.submitted = true;
    this.errorMsg  = '';

    if (this.newPasswordForm.invalid) {
      this.newPasswordForm.markAllAsTouched();
      return;
    }

    this.isLoading = true;

    const { password } = this.newPasswordForm.value;

    // Decide which backend endpoint to use:
    // if resetToken came from the email link → use /reset-password
    // if resetToken came from OTP flow       → use /reset-password-otp
    const isEmailToken = this.resetToken.length > 40; // email tokens are 64-char hex
    const endpoint     = isEmailToken ? 'auth/reset-password' : 'auth/reset-password-otp';

    const body = isEmailToken
      ? { token: this.resetToken, password }
      : { resetToken: this.resetToken, password };

    this.http
      .post<any>(apiUrl(endpoint), body)
      .subscribe({
        next: (res) => {
          this.isLoading   = false;
          this.currentStep = 'success';
          this.notifications.success('Your password has reset successfully');
        },
        error: (err) => {
          this.isLoading = false;
          this.errorMsg  = err?.error?.message || 'Could not reset password. Please start over.';
        }
      });
  }


  // ================= NAVIGATE TO LOGIN =================

  goToLogin(): void {
    this.router.navigate(['/login']);
  }


  // ================= PASSWORD TOGGLE =================

  togglePassword(): void        { this.showPassword  = !this.showPassword;  }
  toggleConfirmPassword(): void { this.showConfirmPw = !this.showConfirmPw; }


  // ================= RESEND TIMER =================

  private startResendTimer(): void {
    this.clearTimer();
    this.resendCountdown = 60; // 60-second cooldown before resend is allowed

    this.timerRef = setInterval(() => {
      this.resendCountdown--;
      if (this.resendCountdown <= 0) this.clearTimer();
    }, 1000);
  }

  private clearTimer(): void {
    if (this.timerRef) {
      clearInterval(this.timerRef);
      this.timerRef = null;
    }
    this.resendCountdown = 0;
  }

}