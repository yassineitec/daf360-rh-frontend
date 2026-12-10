import { Routes } from '@angular/router';
import { permissionGuard } from '@khalilrebhiitec/daf360';
import { REQUESTS_ACCESS } from './requests-access';

export const REQUESTS_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./request-list.component').then(m => m.RequestListComponent),
  },
  // Review RH-018: the old officer inbox duplicated the « Demande RH » tab of /rh/requests
  // (same list, same actions) — removed; the URL lands on the page.
  { path: 'inbox', redirectTo: '', pathMatch: 'full' },
  {
    path: ':id',
    // Review RH-017 / RH-019: the module is open to a recruitment approver alone; an HR
    // request page is HR_UPDATE_PROFILE (what GET /api/hr/requests/{id} accepts besides the requester).
    canActivate: [permissionGuard],
    data: { permissions: [...REQUESTS_ACCESS.HR_REQUESTS] },
    loadComponent: () =>
      import('./request-detail.component').then(m => m.RequestDetailComponent),
  },
];
