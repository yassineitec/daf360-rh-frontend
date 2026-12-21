import { Routes } from '@angular/router';
import { permissionGuard } from '@khalilrebhiitec/daf360';

import { INTERNS_MANAGE, INTERNS_PAGE } from './internship-access';

/**
 * `/rh/stages` — the RH menu « Stages » plus the intern dossier. Every page opens with any of the
 * read codes; « Nouveau dossier » (the list's « Ajouter » button) needs RH_MANAGE_INTERNS.
 * V1.1: the group entry opens the list; the dashboard is no longer routed (its component stays in the
 * repository). The planning is routed again (2026-12-20) with a « Calendrier » view by default.
 * `stagiaires/nouveau` is declared before `stagiaires/:id`.
 */
export const INTERNSHIPS_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'stagiaires' },
  { path: 'stagiaires', pathMatch: 'full', canActivate: [permissionGuard], data: { permissions: INTERNS_PAGE },
    loadComponent: () => import('./list/interns-list.component').then(m => m.InternsListComponent) },
  { path: 'stagiaires/nouveau', canActivate: [permissionGuard], data: { permissions: INTERNS_MANAGE },
    loadComponent: () => import('./form/intern-new-page.component').then(m => m.InternNewPageComponent) },
  { path: 'stagiaires/:id', canActivate: [permissionGuard], data: { permissions: INTERNS_PAGE },
    loadComponent: () => import('./dossier/intern-dossier.component').then(m => m.InternDossierComponent) },
  { path: 'planning', canActivate: [permissionGuard], data: { permissions: INTERNS_PAGE },
    loadComponent: () => import('./planning/internships-planning.component').then(m => m.InternshipsPlanningComponent) },
  { path: 'documents', canActivate: [permissionGuard], data: { permissions: INTERNS_PAGE },
    loadComponent: () => import('./documents/intern-documents-page.component').then(m => m.InternDocumentsPageComponent) },
];
