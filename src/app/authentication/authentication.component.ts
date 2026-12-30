import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { ToastrService } from 'ngx-toastr';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { WaveComponent } from './wave/wave.component';
import { QpBuoyComponent } from './qp-buoy/qp-buoy.component';
import { CurrentUser } from '../user-model/user-model.module';

@Component({
  selector: 'app-authentication',
  standalone: true,
  imports: [CommonModule, FormsModule, WaveComponent, QpBuoyComponent],
  templateUrl: './authentication.component.html',
  styleUrl: './authentication.component.css',
})
export class AuthenticationComponent {
  username!: string;
  password!: string;
  currentUser!: CurrentUser;
  email!: string;

  // Popup State Variables
  showForgetPopup = false;
  showPassword = false;
  step = 1;

  // Step 2
  otpSent = false;
  enteredOtp = '';
  resetToken = '';

  // Step 3
  newPassword = '';
  confirmPassword = '';

  constructor(
    private router: Router,
    private auth: AuthService,
    private toast: ToastrService
  ) {}

  togglePassword() {
    this.showPassword = !this.showPassword;
  }

  login(event: Event) {
    event.preventDefault();
    const credentials = {
      username: this.username,
      password: this.password,
    };

    this.auth.login(credentials).subscribe({
      next: (user) => {
        this.currentUser = user;
        localStorage.setItem('selectedCurrentspeed', 'speed1');
        localStorage.setItem('selectedCurrentdir', 'direction1');
        this.router.navigate(['/base']);
        this.toast.success('Logged in Successfully', 'Access Granted');
      },
      error: (error) => {
        if (error?.status === 429) {
          this.toast.error(
            error?.error?.message ||
              'Too many failed attempts. Please wait before trying again.',
            'Account Temporarily Locked'
          );
        } else {
          this.toast.error('Invalid Credentials', 'Login Failed');
        }
      },
    });
  }

  resetForm(): void {
    this.username = '';
    this.password = '';
    this.email = '';
    this.showForgetPopup = false;
    this.step = 1;
    this.otpSent = false;
    this.enteredOtp = '';
    this.resetToken = '';
    this.newPassword = '';
    this.confirmPassword = '';
  }

  openPopup() {
    this.showForgetPopup = true;
    this.step = 1;
    this.otpSent = false;
    this.resetPopupFields();
  }

  closePopup() {
    this.showForgetPopup = false;
    this.resetPopupFields();
  }

  resetPopupFields() {
    this.username = '';
    this.email = '';
    this.enteredOtp = '';
    this.resetToken = '';
    this.newPassword = '';
    this.confirmPassword = '';
  }

  // STEP 1: Request OTP via email
  verifyUser() {
    if (!this.username || !this.email) {
      this.toast.error('Please enter both username and email');
      return;
    }

    this.auth.requestPasswordOtp(this.username, this.email).subscribe({
      next: (res) => {
        this.otpSent = true;
        this.step = 2;
        this.toast.info(
          res?.message ||
            'If an account matches, a verification code has been sent to your email.'
        );
      },
      error: (err) => {
        this.toast.error(
          err?.error?.message || 'Unable to send verification code right now'
        );
      },
    });
  }

  // STEP 2: Verify OTP
  verifyOTP() {
    if (!this.enteredOtp?.trim()) {
      this.toast.error('Please enter the verification code');
      return;
    }

    this.auth
      .verifyPasswordOtp(this.username, this.email, this.enteredOtp.trim())
      .subscribe({
        next: (res) => {
          this.resetToken = res.resetToken;
          this.toast.success('OTP Verified');
          this.step = 3;
        },
        error: (err) => {
          this.toast.error(err?.error?.message || 'Invalid or expired OTP');
        },
      });
  }

  // STEP 3: Change Password
  submitNewPassword() {
    const passwordPattern =
      /^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9])[A-Za-z\d\S]{8,15}$/;

    if (!passwordPattern.test(this.newPassword)) {
      this.toast.error(
        'Password must be 8-15 characters, include 1 uppercase letter, 1 number, and 1 special character.'
      );
      return;
    }

    if (this.newPassword !== this.confirmPassword) {
      this.toast.error('Passwords do not match');
      return;
    }

    this.auth
      .resetPasswordWithOtp(
        this.username,
        this.email,
        this.resetToken,
        this.newPassword
      )
      .subscribe({
        next: () => {
          this.toast.success('Password Updated Successfully');
          this.closePopup();
        },
        error: (err) => {
          this.toast.error(
            err?.error?.message || 'Failed to update password'
          );
        },
      });
  }
}
