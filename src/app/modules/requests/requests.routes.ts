import { Routes } from '@angular/router';
import { permissionGuard } from '@khalilrebhiitec/daf360';
import { REQUESTS_ACCESS } from './requests-access';

export const REQUESTS_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./request-list.component').then(m => m.RequestListComponent),
  },
  {
    path: 'inbox',
    loadComponent: () =>
      import('./request-officer-inbox.component').then(m => m.RequestOfficerInboxComponent),
    // Note: canActivate with permission check is handled inline via userStore.isHrManager()
  },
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
