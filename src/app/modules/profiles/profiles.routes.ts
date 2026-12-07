import { Routes } from '@angular/router';
import { permissionGuard } from '@khalilrebhiitec/daf360';
import { PROFILE_ACCESS } from './profile-access';

export const PROFILES_ROUTES: Routes = [
  {
    // Each route has its own guard (no parent guard): the list opens on the codes its
    // actions use (review RH-001), the dossier on the codes its sections use (RH-002).
    path: '',
    canActivate: [permissionGuard],
    data: { permissions: [...PROFILE_ACCESS.LIST] },
    loadComponent: () =>
      import('./profile-list.component').then(m => m.ProfileListComponent),
  },
  {
    // Keyed by USER id, not profile id — the point is the people who have no profile id.
    // Must stay above ':id': that pattern would otherwise swallow 'user' and ask the
    // backend for a profile named "user".
    path: 'user/:userId',
    canActivate: [permissionGuard],
    data: { permissions: [...PROFILE_ACCESS.CREATE] },   // review RH-003
    loadComponent: () =>
      import('./profile-create.component').then(m => m.ProfileCreateComponent),
  },
  {
    path: ':id',
    canActivate: [permissionGuard],
    data: { permissions: [...PROFILE_ACCESS.DETAIL] },
    loadComponent: () =>
      import('./profile-detail.component').then(m => m.ProfileDetailComponent),
  },
];
