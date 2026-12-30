import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

export const permissionGuard: CanActivateFn = (route, state) => {
  const authService = inject(AuthService);
  const router = inject(Router);

  if (!authService.isAuthenticated()) {
    router.navigate(['/login']);
    return false;
  }

  const requiredPage = route.data['permission'];
  const requiredAction = route.data['action'];

  if (!requiredPage || !requiredAction) {
    return true;
  }

  return authService.hasPermission(requiredPage, requiredAction);
};
