import { Routes } from '@angular/router';
// « Listes configurables » is no longer served alone: /admin/lists redirects to
// admin?tab=lists in app.routes.ts (review RH-051).
export const ADMIN_ROUTES: Routes = [
  { path: '', loadComponent: () => import('./admin.component').then(m => m.AdminComponent) },
  {
    path: 'notifications',
    loadComponent: () =>
      import('./notifications/notification-routing.component').then(m => m.NotificationRoutingComponent),
  },
];
