import { Routes } from '@angular/router';
import { provideEnvironmentInitializer, inject } from '@angular/core';
import { HrShellComponent } from './layout/hr-shell.component';
import { authGuard } from './core/auth.guard';
import { provideState } from '@ngrx/store';
import { provideEffects } from '@ngrx/effects';
import { rhProfilesReducer } from './store/profiles.reducer';
import { ProfilesEffects } from './store/profiles.effects';
import { TranslateService, TranslateLoader, provideChildTranslateService } from '@ngx-translate/core';
import { permissionGuard, provideDafAccess } from '@khalilrebhiitec/daf360';
import { MISSIONS_EXPENSES_PAGE, MISSIONS_PAGE } from './modules/missions/mission-access';
import { INTERNS_PAGE } from './modules/internships/internship-access';
import { InlineTranslateLoader } from './core/inline-translate.loader';
import { environment } from '../environments/environment';

import { CANDIDATE_ACCESS } from './modules/candidates/candidate-access';
import { OFFBOARDING_ACCESS } from './modules/offboarding/offboarding-access';
import { CDI_CONVERSION_ACCESS } from './modules/cdi-conversions/cdi-conversion-access';
import { REQUESTS_ACCESS } from './modules/requests/requests-access';
import { ADMIN_ACCESS } from './modules/admin/admin-access';
import { HOME_ACCESS } from './modules/home/home-access';
import { rhLandingGuard } from './core/rh-landing.guard';

import en from '@public/assets/i18n/en.json';
import fr from '@public/assets/i18n/fr.json';
import ar from '@public/assets/i18n/ar.json';

// Eagerly populate the RH translate store so translate.instant() works before the
// first use() completes. Because the shell route provides an *isolated* child
// TranslateService (see providers below), this writes to RH's OWN store — it no
// longer merges into (and clobbers) the shell host's singleton store.
function registerTranslations(): void {
  const translate = inject(TranslateService);
  translate.setTranslation('fr', fr, true);
  translate.setTranslation('en', en, true);
  translate.setTranslation('ar', ar, true);
}

export const routes: Routes = [
  // No top-level '' → 'accueil' redirect any more: the empty path falls into the shell route
  // below, whose child '' picks the landing once authGuard has loaded the permissions.

  // Portal redirects here after successful OAuth2 login.
  // This component re-loads /api/me and then navigates into the app.
  {
    path: 'auth/callback',
    loadComponent: () =>
      import('./core/auth-callback.component').then(m => m.AuthCallbackComponent),
  },

  {
    path: '',
    component: HrShellComponent,
    canActivate: [authGuard],
    providers: [
      provideState('rh', rhProfilesReducer),
      provideEffects([ProfilesEffects]),
      // Isolated TranslateService for the whole RH subtree. It keeps its own
      // translation store (so RH keys never overwrite the shell host's), while
      // use()/currentLang delegate to the root — so RH still follows the shell's
      // active language and language switches. Works in both standalone and
      // federated (mounted-in-shell) modes.
      ...provideChildTranslateService({
        loader: { provide: TranslateLoader, useClass: InlineTranslateLoader },
      }),
      // Populate the isolated store up-front (see registerTranslations above).
      provideEnvironmentInitializer(() => registerTranslations()),
      // Feeds the lib permission guard: unauthenticated → shell login; a permission
      // denial → the shell's /forbidden page (federation shares one Router).
      ...provideDafAccess({
        loginRedirect: () => { window.location.href = environment.shellUrl || '/'; },
        forbiddenRoute: '/forbidden',
      }),
    ],
    children: [
      // Landing: the first sidebar entry the user may open (Accueil needs VIEW_DASHBOARD since
      // 2026-12-11). A guard, not a redirectTo — see rh-landing.guard.ts. Never activates.
      { path: '', pathMatch: 'full', canActivate: [rhLandingGuard], children: [] },
      {
        path: 'accueil',
        canActivate: [permissionGuard],
        data: { permissions: [...HOME_ACCESS.PAGE] },   // VIEW_DASHBOARD (V151)
        loadChildren: () =>
          import('./modules/home/home.routes').then(m => m.HOME_ROUTES),
      },
      {
        // The salarié dossier — was open to every logged-in user (V142). Each child route
        // carries its own guard since the permissions review (RH-001 list, RH-002 detail).
        path: 'profiles',
        loadChildren: () =>
          import('./modules/profiles/profiles.routes').then(m => m.PROFILES_ROUTES),
      },
      {
        // No guard here any more (V132): each child carries its own. The list pages keep the
        // permission gate; the candidate page also lets in a member of one of the candidate's
        // interview panels, who holds no RH code (candidateDetailGuard).
        path: 'candidates',
        loadChildren: () =>
          import('./modules/candidates/candidates.routes').then(m => m.candidatesRoutes),
      },
      // « Mes entretiens » moved to the shell's self-service (« Entretiens » tab). The old path
      // stays as a redirect for bookmarks.
      { path: 'mes-entretiens', redirectTo: '/home/self-service?tab=entretiens' },
      {
        path: 'recrutement',
        canActivate: [permissionGuard],
        data: { permissions: [...CANDIDATE_ACCESS.PIPELINE] },   // review RH-010
        loadChildren: () =>
          import('./modules/pipeline/pipeline.routes').then(m => m.pipelineRoutes),
      },
      {
        path: 'it-provisioning',
        canActivate: [permissionGuard],
        data: { permissions: ['IT_PROVISIONING'] },
        loadChildren: () =>
          import('./modules/it-provisioning/it-provisioning.routes').then(m => m.IT_PROVISIONING_ROUTES),
      },
      {
        path: 'onboarding',
        canActivate: [permissionGuard],
        data: { permissions: ['HR_ONBOARDING'] },
        loadChildren: () =>
          import('./modules/onboarding/onboarding.routes').then(m => m.ONBOARDING_ROUTES),
      },
      // The old empty « Gestion des congés » page is gone (review RH-047); its URL lands on the
      // congés inbox, whose own guards (/rh/conges) apply.
      { path: 'leave', redirectTo: 'conges/inbox', pathMatch: 'full' },
      {
        // The six departure codes — same list as OffboardingController's class gate
        // (review RH-022). Contract codes (RH_VIEW_CONTRACTS / RH_MANAGE_LIFECYCLE) no longer open it.
        path: 'offboarding',
        canActivate: [permissionGuard],
        data: { permissions: [...OFFBOARDING_ACCESS.PAGE] },
        loadChildren: () =>
          import('./modules/offboarding/offboarding.routes').then(m => m.OFFBOARDING_ROUTES),
      },
      // CIVP → CDI requests (V119): validator / arbiter / RH desk, and each requester's own
      // list. Same codes as CdiConversionService's read check — and as the shell's
      // notification-display CDI_CONVERSION entry.
      {
        path: 'cdi-conversions',
        canActivate: [permissionGuard],
        data: { permissions: [...CDI_CONVERSION_ACCESS.PAGE] },   // review RH-025
        loadChildren: () =>
          import('./modules/cdi-conversions/cdi-conversions.routes').then(m => m.CDI_CONVERSIONS_ROUTES),
      },
      // Old path — kept so bookmarks and the notification deep links still land.
      { path: 'lifecycle', redirectTo: 'offboarding' },
      { path: 'lifecycle/:id', redirectTo: 'offboarding/:id' },
      // « Missions » (v3): Gestion des missions, Historique des missions and Frais des missions.
      // The parent lets in the union of the three pages; each child route keeps its own gate
      // (missions.routes). Scope and action rights live in rh-service (MissionAccess).
      {
        path: 'missions',
        canActivate: [permissionGuard],
        data: { permissions: [...MISSIONS_PAGE, ...MISSIONS_EXPENSES_PAGE] },
        loadChildren: () =>
          import('./modules/missions/missions.routes').then(m => m.MISSIONS_ROUTES),
      },
      // « Stages » (V1) : tableau de bord, liste, nouveau dossier, dossier, documents, planning. Droits et
      // périmètre pays dans rh-service (InternAccess).
      {
        path: 'stages',
        canActivate: [permissionGuard],
        data: { permissions: [...INTERNS_PAGE] },
        loadChildren: () => import('./modules/internships/internships.routes').then(m => m.INTERNSHIPS_ROUTES),
      },
      // Old « Billeterie / Frais des missions » desk — bookmarks and notification links land on the new page.
      { path: 'billeterie', redirectTo: 'missions/frais', pathMatch: 'full' },
      {
        path: 'requests',
        canActivate: [permissionGuard],
        data: { permissions: [...REQUESTS_ACCESS.PAGE] },   // review RH-017
        loadChildren: () =>
          import('./modules/requests/requests.routes').then(m => m.REQUESTS_ROUTES),
      },
      // The audit log is a tab of Administration now — the old URL lands on it.
      { path: 'audit', redirectTo: 'admin?tab=audit', pathMatch: 'full' },
      // Review RH-051: « Listes configurables » is served by its Administration tab only (shown
      // with ADMIN_LISTS); the standalone route opened to every admin code and answered 403s.
      { path: 'admin/lists', redirectTo: 'admin?tab=lists', pathMatch: 'full' },
      // Review RH-052: same for « Notifications & Emails » (tab shown with ADMIN_NOTIFICATIONS).
      { path: 'admin/notifications', redirectTo: 'admin?tab=notifications', pathMatch: 'full' },
      // Historique des demandes (HR requests + recruitment demands). Was /rh/recruitment-demands —
      // the old URL still redirects, so bookmarks and already-sent notification links keep working.
      { path: 'recruitment-demands', redirectTo: 'requests-history', pathMatch: 'full' },
      { path: 'recruitment-demands/:id', redirectTo: 'requests-history/:id' },
      {
        /**
         * Congés — moved here from the timesheet application (2026-09-28).
         *
         * Separate from `requests` on purpose: those are `employee_requests`, whose whole
         * payload is a free-text comment. A congé has structured dates, is approved by the
         * employee's responsable rather than an HR officer, and debits a balance on approval.
         * Sharing a route tree would have implied a shared model they do not have.
         *
         * The employee's own request form is NOT here — it is a card on the shell's
         * self-service page, which is where employees look for things they do.
         */
        path: 'conges',
        canActivate: [permissionGuard],
        // MUST carry the UNION of every child's codes. The parent guard runs first, so a
        // code listed on a child but not here bounces its own audience to /forbidden before
        // the child guard is ever reached — which is what happened to the two modification
        // pages: they were added to the sidebar's parent and not to this one.
        data: { permissions: ['GET_LEAVES', 'RESPONSE_LEAVE', 'GET_EMPLOYEES_LEAVES', 'GET_GLOBAL_LEAVES', 'SETTLE_LEAVES',
                              'RESPOND_MODIFICATION_MANAGER', 'RESPOND_MODIFICATION_HR'] },
        loadChildren: () =>
          import('./modules/conges/conges.routes').then(m => m.CONGES_ROUTES),
      },
      {
        /**
         * Autorisations — short paid absences in minutes. Beside congés rather than inside
         * them: the two share a workflow and no model, and nesting would imply a type of
         * congé that debits no balance and counts no days.
         *
         * The parent carries the UNION of its children's codes: the guard runs first, so a
         * code on a child and not here bounces its own audience before the child guard runs.
         */
        path: 'autorisations',
        canActivate: [permissionGuard],
        data: { permissions: ['GET_LEAVES', 'ADD_LEAVE', 'RESPONSE_LEAVE',
                              'GET_EMPLOYEES_LEAVES', 'GET_GLOBAL_LEAVES', 'SETTLE_LEAVES'] },
        loadChildren: () =>
          import('./modules/autorisations/autorisations.routes').then(m => m.AUTORISATIONS_ROUTES),
      },
      {
        /**
         * Télétravail — a day or half a day of remote work. Its own tree beside congés and
         * autorisations, for the same reason: a shared workflow, not a shared model.
         * The parent carries the UNION of its children's codes (see autorisations above), and
         * nothing more: SETTLE_LEAVES opened the module while no child accepts it (review RH-043).
         */
        path: 'teletravail',
        canActivate: [permissionGuard],
        data: { permissions: ['GET_LEAVES', 'ADD_LEAVE', 'RESPONSE_LEAVE',
                              'GET_EMPLOYEES_LEAVES', 'GET_GLOBAL_LEAVES'] },
        loadChildren: () =>
          import('./modules/teletravail/teletravail.routes').then(m => m.TELETRAVAIL_ROUTES),
      },
      {
        /**
         * Statistiques des absences — approved congé and maladie days per employee and
         * month. Moved from the timesheet's « Statistiques RH », which only relayed RH's
         * numbers; same permission code. Under « Absences » in the sidebar with the three
         * kinds of leave.
         */
        path: 'absences/statistiques',
        canActivate: [permissionGuard],
        data: { permissions: ['GET_HR_STATS'] },
        loadComponent: () =>
          import('./modules/absences/leave-stats.component').then(m => m.LeaveStatsComponent),
      },
      {
        path: 'requests-history',
        canActivate: [permissionGuard],
        data: { permissions: [...REQUESTS_ACCESS.HISTORY] },   // review RH-020
        loadChildren: () =>
          import('./modules/recruitment-demands/recruitment-demands.routes').then(m => m.RECRUITMENT_DEMANDS_ROUTES),
      },
      {
        path: 'admin',
        canActivate: [permissionGuard],
        // The OR of every card's codes (review RH-050, rule RH-001): whoever holds one card's
        // code reaches the page — the guard used to forget seven of them.
        data: { permissions: [...ADMIN_ACCESS] },
        loadChildren: () =>
          import('./modules/admin/admin.routes').then(m => m.ADMIN_ROUTES),
      },
      {
        // Centre d'aide — open to every user, like the home page it documents.
        path: 'aide',
        loadComponent: () =>
          import('./modules/help/help.component').then(m => m.HelpComponent),
      },
    ],
  },

  // Unknown URL → the RH root, i.e. the landing guard above.
  { path: '**', redirectTo: '' },
];
