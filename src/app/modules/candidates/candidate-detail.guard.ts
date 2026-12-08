import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { UserStore } from '../../core/user.store';
import { CandidateService } from './candidate.service';
import { CANDIDATE_ACCESS } from './candidate-access';

/**
 * /rh/candidates/:id — every code the page uses (review RH-009, CANDIDATE_ACCESS.DETAIL),
 * the same list the server reads the record with. Otherwise the server is asked
 * (`fullAccess` = the same codes). A seat on an interview panel does not open this page: an
 * interviewer reads the candidate, the CV and writes their PV from the shell's self-service
 * (« Entretiens » tab), never from the RH module. Anyone else goes to the shell's /forbidden,
 * as the permission guard does.
 */
export const candidateDetailGuard: CanActivateFn = route => {
  const userStore = inject(UserStore);
  const router    = inject(Router);
  if (CANDIDATE_ACCESS.DETAIL.some(p => userStore.hasPermission(p))) return true;

  const id = Number(route.paramMap.get('id'));
  if (!id) return router.parseUrl('/forbidden');
  return inject(CandidateService).getAccess(id).pipe(
    map(a => a.fullAccess ? true : router.parseUrl('/forbidden')),
    catchError(() => of(router.parseUrl('/forbidden'))),
  );
};
