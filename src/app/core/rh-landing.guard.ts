import { inject } from '@angular/core';
import { CanActivateFn, Router, UrlTree } from '@angular/router';
import { PermissionService } from '@khalilrebhiitec/daf360';
import { APP_NAV_DEFS, type AppNavDef } from '../layout/hr-shell.component';

/**
 * Where entering RH lands (`/rh`, and any unknown /rh/... URL).
 *
 * Was a plain `redirectTo: 'accueil'`, when the Accueil was open to everyone. Since
 * 2026-12-11 it needs VIEW_DASHBOARD, so the landing is the FIRST sidebar entry the user may
 * open, in sidebar order (Accueil first, then Profils, Pipeline RH, Lifecycle…). The sidebar
 * and this guard read the same list, so the user always lands on something they can see.
 *
 * A guard and not a `redirectTo` function: redirects run while the URL is recognised, BEFORE
 * any guard — the parent `authGuard` would not have loaded /api/me yet on a first visit, and
 * every permission would read as missing. Child guards run after the parent's.
 *
 * No entry at all → the shell's « Accès refusé », as for any refused page.
 */
export const rhLandingGuard: CanActivateFn = (): UrlTree => {
  const perms = inject(PermissionService);
  const router = inject(Router);
  const route = firstAllowedRoute(APP_NAV_DEFS, codes => codes.length === 0 || perms.hasAny(codes));
  // Relative to the RH root: '/rh/...' inside the shell, '/...' standalone. The landing
  // route is the RH root itself, so resolve against the current navigation's base.
  return route ? router.createUrlTree([rhBase(router), ...route.split('/')]) : router.parseUrl('/forbidden');
};

/** First leaf route (groups opened, headings skipped) whose codes — and its group's — are held. */
function firstAllowedRoute(defs: AppNavDef[], allowed: (codes: string[]) => boolean): string | null {
  for (const def of defs) {
    if (def.heading || !allowed(def.permissions)) continue;
    if (def.children?.length) {
      const child = firstAllowedRoute(def.children, allowed);
      if (child) return child;
    } else if (def.route) {
      return def.route;
    }
  }
  return null;
}

/**
 * '/rh' when RH is mounted in the shell, '/' when it runs standalone. Read from the URL being
 * navigated to, whose first segment is 'rh' inside the shell.
 */
function rhBase(router: Router): string {
  const nav = router.getCurrentNavigation();
  const url = (nav?.finalUrl ?? nav?.extractedUrl)?.toString() ?? router.url;
  return /^\/rh(\/|$|\?|#)/.test(url) ? '/rh' : '/';
}
