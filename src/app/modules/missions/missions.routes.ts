import { Routes } from '@angular/router';
import { permissionGuard } from '@khalilrebhiitec/daf360';

import { MISSIONS_EXPENSES_PAGE, MISSIONS_PAGE } from './mission-access';

/**
 * `/rh/missions` — « Gestion des missions », « Historique des missions » and « Frais des
 * missions ». The parent route (app.routes) lets in the union of the three; each child
 * keeps its own gate, so an expense officer reaches only `frais`.
 */
export const MISSIONS_ROUTES: Routes = [
  {
    path: '',
    pathMatch: 'full',
    canActivate: [permissionGuard],
    data: { permissions: MISSIONS_PAGE },
    loadComponent: () =>
      import('./missions-list.component').then(m => m.MissionsListComponent),
  },
  {
    path: 'historique',
    canActivate: [permissionGuard],
    data: { permissions: MISSIONS_PAGE },
    loadComponent: () =>
      import('./missions-history.component').then(m => m.MissionsHistoryComponent),
  },
  {
    path: 'frais',
    canActivate: [permissionGuard],
    data: { permissions: MISSIONS_EXPENSES_PAGE },
    loadComponent: () =>
      import('./frais/mission-expenses-page.component').then(m => m.MissionExpensesPageComponent),
  },
];
