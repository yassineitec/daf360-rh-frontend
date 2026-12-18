import { Routes } from '@angular/router';
import { permissionGuard } from '@khalilrebhiitec/daf360';

import { INTERNS_MANAGE, INTERNS_PAGE } from './internship-access';

/**
 * `/rh/stages` — the five screens of the RH menu « Stages » (§3) plus the intern dossier.
 * Every page opens with any of the four codes; « Nouveau dossier » needs RH_MANAGE_INTERNS.
 * `stagiaires/nouveau` is declared before `stagiaires/:id`.
 */
export const INTERNSHIPS_ROUTES: Routes = [
  { path: '', pathMatch: 'full', canActivate: [permissionGuard], data: { permissions: INTERNS_PAGE },
    loadComponent: () => import('./dashboard/internships-dashboard.component').then(m => m.InternshipsDashboardComponent) },
  { path: 'stagiaires', pathMatch: 'full', canActivate: [permissionGuard], data: { permissions: INTERNS_PAGE },
    loadComponent: () => import('./list/interns-list.component').then(m => m.InternsListComponent) },
  { path: 'stagiaires/nouveau', canActivate: [permissionGuard], data: { permissions: INTERNS_MANAGE },
    loadComponent: () => import('./form/intern-new-page.component').then(m => m.InternNewPageComponent) },
  { path: 'stagiaires/:id', canActivate: [permissionGuard], data: { permissions: INTERNS_PAGE },
    loadComponent: () => import('./dossier/intern-dossier.component').then(m => m.InternDossierComponent) },
  { path: 'documents', canActivate: [permissionGuard], data: { permissions: INTERNS_PAGE },
    loadComponent: () => import('./documents/intern-documents-page.component').then(m => m.InternDocumentsPageComponent) },
  { path: 'planning', canActivate: [permissionGuard], data: { permissions: INTERNS_PAGE },
    loadComponent: () => import('./planning/internships-planning.component').then(m => m.InternshipsPlanningComponent) },
];
