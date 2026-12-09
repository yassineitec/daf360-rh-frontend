import { Routes } from '@angular/router';
// « Listes configurables » and « Notifications & Emails » are no longer served alone:
// /admin/lists and /admin/notifications redirect to their Administration tab in
// app.routes.ts (reviews RH-051 / RH-052).
export const ADMIN_ROUTES: Routes = [
  { path: '', loadComponent: () => import('./admin.component').then(m => m.AdminComponent) },
];
