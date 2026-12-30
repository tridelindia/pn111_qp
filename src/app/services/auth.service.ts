import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import {
  BehaviorSubject,
  Observable,
  catchError,
  finalize,
  firstValueFrom,
  map,
  of,
  shareReplay,
  tap,
  throwError,
} from 'rxjs';
import { environment } from '../../environments/environment';
import { CurrentUser } from '../user-model/user-model.module';

export interface AuthResponse {
  user: CurrentUser;
  accessToken: string;
  expiresIn: number;
  accessTokenExpiresAt: number;
  sessionExpiresAt: number;
}

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  CurrentUser!: CurrentUser;

  private readonly authUrl = `${environment.apiUrl}/auth`;
  private accessToken: string | null = null;
  private accessTokenExpiresAt = 0;
  private sessionExpiresAt = 0;
  private refreshTimerId: ReturnType<typeof setTimeout> | null = null;
  private sessionExpiryTimerId: ReturnType<typeof setTimeout> | null = null;
  private refreshInFlight$: Observable<string> | null = null;
  private authChannel: BroadcastChannel | null = null;
  private initialized = false;

  private currentUserSubject = new BehaviorSubject<CurrentUser | null>(null);
  public currentUser$ = this.currentUserSubject.asObservable();

  private permissionsSubject = new BehaviorSubject<{ [page: string]: string[] }>({});
  public permissions$ = this.permissionsSubject.asObservable();

  private authStateSubject = new BehaviorSubject<boolean>(false);
  public isAuthenticated$ = this.authStateSubject.asObservable();

  constructor(
    private http: HttpClient,
    private router: Router,
    private toast: ToastrService
  ) {
    this.setupCrossTabSync();
  }

  private get csrfHeaders(): HttpHeaders {
    return new HttpHeaders({ 'X-Requested-With': 'XMLHttpRequest' });
  }

  private setupCrossTabSync(): void {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      this.authChannel = new BroadcastChannel('qp_auth_channel');
      this.authChannel.onmessage = (event) => {
        const type = event?.data?.type;
        if (type === 'LOGOUT' || type === 'SESSION_EXPIRED') {
          this.clearSessionState();
          if (type === 'SESSION_EXPIRED') {
            this.toast.warning(
              'Your 12-hour session has expired. Please log in again.',
              'Session Expired'
            );
          }
          this.router.navigate(['/login']);
        } else if (type === 'LOGIN' && !this.isAuthenticated()) {
          this.refreshAccessToken().subscribe({ error: () => { } });
        }
      };
    } catch {
      // BroadcastChannel unavailable in restricted contexts
    }
  }

  private broadcastAuthEvent(type: 'LOGIN' | 'LOGOUT' | 'SESSION_EXPIRED'): void {
    try {
      this.authChannel?.postMessage({ type });
    } catch {
      // ignore broadcast errors
    }
  }

  async initializeSession(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    this.clearLegacyStorage();

    try {
      const response = await firstValueFrom(
        this.http.post<AuthResponse>(
          `${this.authUrl}/refresh`,
          {},
          { withCredentials: true, headers: this.csrfHeaders }
        )
      );
      this.applyAuthResponse(response);
    } catch {
      this.clearSessionState();
    }
  }

  login(cred: { username: string; password: string }): Observable<CurrentUser> {
    return this.http
      .post<AuthResponse>(`${this.authUrl}/login`, cred, {
        withCredentials: true,
        headers: this.csrfHeaders,
      })
      .pipe(
        tap((response) => {
          this.applyAuthResponse(response);
          this.broadcastAuthEvent('LOGIN');
        }),
        map((response) => response.user)
      );
  }

  refreshAccessToken(): Observable<string> {
    if (this.sessionExpiresAt > 0 && Date.now() >= this.sessionExpiresAt) {
      this.handleSessionExpired();
      return throwError(() => new Error('Session expired after 12 hours'));
    }

    if (this.refreshInFlight$) {
      return this.refreshInFlight$;
    }

    this.refreshInFlight$ = this.http
      .post<AuthResponse>(
        `${this.authUrl}/refresh`,
        {},
        { withCredentials: true, headers: this.csrfHeaders }
      )
      .pipe(
        tap((response) => this.applyAuthResponse(response)),
        map((response) => response.accessToken),
        catchError((err) => {
          this.handleSessionExpired();
          return throwError(() => err);
        }),
        finalize(() => {
          this.refreshInFlight$ = null;
        }),
        shareReplay(1)
      );

    return this.refreshInFlight$;
  }

  private applyAuthResponse(response: AuthResponse): void {
    const user = response.user;
    const permissions =
      user?.permissions && typeof user.permissions === 'object'
        ? user.permissions
        : {};

    this.accessToken = response.accessToken;
    this.accessTokenExpiresAt =
      response.accessTokenExpiresAt ||
      Date.now() + (response.expiresIn || 900) * 1000;
    this.sessionExpiresAt =
      response.sessionExpiresAt || Date.now() + 12 * 60 * 60 * 1000;

    this.CurrentUser = user;
    this.currentUserSubject.next(user);
    this.permissionsSubject.next(permissions);
    this.authStateSubject.next(true);
    this.clearLegacyStorage();
    this.scheduleTimers();
  }

  private scheduleTimers(): void {
    this.clearTimers();

    const now = Date.now();
    const msUntilSessionExpiry = this.sessionExpiresAt - now;

    if (msUntilSessionExpiry <= 0) {
      this.handleSessionExpired();
      return;
    }

    // Hard 12-hour session cutoff: force re-login when refresh token expires
    this.sessionExpiryTimerId = setTimeout(() => {
      this.handleSessionExpired();
    }, msUntilSessionExpiry);

    // Proactively refresh short-lived access token 60s before expiry
    const refreshDelay = Math.max(
      10_000,
      this.accessTokenExpiresAt - now - 60_000
    );
    if (now + refreshDelay < this.sessionExpiresAt - 5_000) {
      this.refreshTimerId = setTimeout(() => {
        if (this.isAuthenticated()) {
          this.refreshAccessToken().subscribe({ error: () => { } });
        }
      }, refreshDelay);
    }
  }

  private clearTimers(): void {
    if (this.refreshTimerId) {
      clearTimeout(this.refreshTimerId);
      this.refreshTimerId = null;
    }
    if (this.sessionExpiryTimerId) {
      clearTimeout(this.sessionExpiryTimerId);
      this.sessionExpiryTimerId = null;
    }
  }

  private clearLegacyStorage(): void {
    localStorage.removeItem('loginTime');
    localStorage.removeItem('username');
    localStorage.removeItem('currentUser');
    localStorage.removeItem('permissions');
  }

  private clearSessionState(): void {
    this.clearTimers();
    this.accessToken = null;
    this.accessTokenExpiresAt = 0;
    this.sessionExpiresAt = 0;
    this.CurrentUser = null!;
    this.currentUserSubject.next(null);
    this.permissionsSubject.next({});
    this.authStateSubject.next(false);
    this.clearLegacyStorage();
  }

  handleSessionExpired(): void {
    const hadActiveSession =
      Boolean(this.accessToken) || Boolean(this.currentUserSubject.value);

    this.clearSessionState();
    this.broadcastAuthEvent('SESSION_EXPIRED');

    this.http
      .post(
        `${this.authUrl}/logout`,
        {},
        { withCredentials: true, headers: this.csrfHeaders }
      )
      .pipe(catchError(() => of(null)))
      .subscribe();

    if (hadActiveSession) {
      this.toast.warning(
        'Your 12-hour session has expired. Please log in again.',
        'Session Expired'
      );
    }

    if (this.router.url !== '/login') {
      this.router.navigate(['/login']);
    }
  }

  getAccessToken(): string | null {
    if (!this.accessToken) return null;
    if (this.sessionExpiresAt > 0 && Date.now() >= this.sessionExpiresAt) {
      return null;
    }
    return this.accessToken;
  }

  getSessionExpiresAt(): number {
    return this.sessionExpiresAt;
  }

  getCurrentUser(): CurrentUser {
    return this.currentUserSubject.value || ({} as CurrentUser);
  }

  getPermissions(): { [page: string]: string[] } {
    return this.permissionsSubject.value || {};
  }

  hasPermission(page: string, action: string): boolean {
    const user = this.currentUserSubject.value;
    if (user?.is_admin || user?.role === 'Admin') {
      return true;
    }
    const perms = this.permissionsSubject.value?.[page];
    return Array.isArray(perms) && perms.includes(action);
  }

  isAuthenticated(): boolean {
    return (
      Boolean(this.accessToken) &&
      this.sessionExpiresAt > Date.now()
    );
  }

  requestPasswordOtp(username: string, email: string): Observable<any> {
    return this.http.post(`${this.authUrl}/forgot-password/request-otp`, {
      username,
      email,
    });
  }

  verifyPasswordOtp(
    username: string,
    email: string,
    otp: string
  ): Observable<{ resetToken: string }> {
    return this.http.post<{ resetToken: string }>(
      `${this.authUrl}/forgot-password/verify-otp`,
      { username, email, otp }
    );
  }

  resetPasswordWithOtp(
    username: string,
    email: string,
    resetToken: string,
    newPassword: string
  ): Observable<any> {
    return this.http.post(`${this.authUrl}/forgot-password/reset`, {
      username,
      email,
      resetToken,
      newPassword,
    });
  }

  resetPassword(username: string, email: string, newPassword: string) {
    return this.http.post(`${environment.apiUrl}/users/resetPassword`, {
      username,
      email,
      newPassword,
    });
  }

  logout(): void {
    this.clearSessionState();
    this.broadcastAuthEvent('LOGOUT');

    this.http
      .post(
        `${this.authUrl}/logout`,
        {},
        { withCredentials: true, headers: this.csrfHeaders }
      )
      .pipe(catchError(() => of(null)))
      .subscribe();

    this.router.navigate(['/login']);
  }
}
