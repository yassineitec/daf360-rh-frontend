import { Routes } from '@angular/router';

/**
 * Régularisation (/rh/regularisations) — sous Congés dans le sidebar depuis le 2026-12-30 :
 * « Régularisations », « Modifications à valider » et « Modifications — RH », qui étaient des
 * onglets de la page Congés. Même page hôte que les familles d'absences (`?tab=`), voir
 * shared/absence-tabs. Les anciens chemins sous /rh/conges redirigent ici (conges.routes).
 */
export const REGULARISATIONS_ROUTES: Routes = [
  {
    path: '',
    pathMatch: 'full',
    data: { family: 'regularisations' },
    loadComponent: () =>
      import('../../shared/absence-tabs/absence-page.component').then(m => m.AbsencePageComponent),
  },
];
