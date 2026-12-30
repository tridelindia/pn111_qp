import {
  HttpErrorResponse,
  HttpInterceptorFn,
  HttpRequest,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, switchMap, throwError } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthService } from './auth.service';

const PUBLIC_AUTH_PATHS = [
  '/auth/login',
  '/auth/refresh',
  '/auth/logout',
  '/auth/forgot-password/',
  '/users/login',
];

function isApiRequest(url: string): boolean {
  if (!url) return false;
  return (
    url.startsWith(environment.apiUrl) ||
    url.startsWith('/api') ||
    url.includes('/api/')
  );
}

function isPublicAuthEndpoint(url: string): boolean {
  return PUBLIC_AUTH_PATHS.some((path) => url.includes(path));
}

function attachAuthHeaders(
  req: HttpRequest<unknown>,
  token: string | null
): HttpRequest<unknown> {
  const headers: Record<string, string> = {};
  if (token && !isPublicAuthEndpoint(req.url)) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (req.url.includes('/auth/')) {
    headers['X-Requested-With'] = 'XMLHttpRequest';
  }

  return req.clone({
    withCredentials: req.url.includes('/auth/') ? true : req.withCredentials,
    setHeaders: headers,
  });
}

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!isApiRequest(req.url)) {
    return next(req);
  }

  const authService = inject(AuthService);
  const authedReq = attachAuthHeaders(req, authService.getAccessToken());

  return next(authedReq).pipe(
    catchError((error: unknown) => {
      if (
        error instanceof HttpErrorResponse &&
        error.status === 401 &&
        !isPublicAuthEndpoint(req.url)
      ) {
        return authService.refreshAccessToken().pipe(
          switchMap((newToken) => {
            const retriedReq = attachAuthHeaders(req, newToken);
            return next(retriedReq);
          }),
          catchError((refreshErr) => throwError(() => refreshErr))
        );
      }

      return throwError(() => error);
    })
  );
};
