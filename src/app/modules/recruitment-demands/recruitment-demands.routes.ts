import { Routes } from '@angular/router';
import { permissionGuard } from '@khalilrebhiitec/daf360';
import { REQUESTS_ACCESS } from '../requests/requests-access';

export const RECRUITMENT_DEMANDS_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./recruitment-demand-list.component').then(m => m.RecruitmentDemandListComponent),
  },
  {
    path: ':id',
    // Review RH-020 / RH-021: the history page also opens to HR_UPDATE_PROFILE (HR requests tab);
    // a recruitment demand page stays on the recruitment codes.
    canActivate: [permissionGuard],
    data: { permissions: [...REQUESTS_ACCESS.RECRUITMENT_READ] },
    loadComponent: () =>
      import('./recruitment-demand-detail.component').then(m => m.RecruitmentDemandDetailComponent),
  },
];
