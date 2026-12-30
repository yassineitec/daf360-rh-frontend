import { Routes } from '@angular/router';
import { absenceLegacyRoutes, congesMovedTabGuard, congesMovedTabRoutes } from '../../shared/absence-tabs/absence-tabs';

/**
 * Congés, inside the RH module — ONE page, its screens are tabs of it (`?tab=`), see
 * shared/absence-tabs. Each tab is shown only to whom holds one of its codes (the codes its
 * former route demanded, the ones its API enforces); the parent route in app.routes carries
 * their union.
 *
 * The employee's own REQUEST FORM is not here: it lives on the shell's self-service page,
 * which is where an employee looks for things they do rather than things they administer.
 */
export const CONGES_ROUTES: Routes = [
  {
    path: '',
    pathMatch: 'full',
    // `?tab=settle|modif-manager|modif-hr` → /rh/regularisations (onglets déplacés le 2026-12-30).
    canActivate: [congesMovedTabGuard],
    data: { family: 'conges' },
    loadComponent: () =>
      import('../../shared/absence-tabs/absence-page.component').then(m => m.AbsencePageComponent),
  },
  // Former per-screen URLs (notifications, home shortcuts, guides) → the page, on that tab.
  ...absenceLegacyRoutes('conges'),
  // settle, modifications/manager, modifications/hr — now tabs of /rh/regularisations.
  ...congesMovedTabRoutes(),
];
