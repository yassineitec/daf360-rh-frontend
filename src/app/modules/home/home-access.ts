import { PROFILE_ACCESS } from '../profiles/profile-access';
import { CANDIDATE_ACCESS } from '../candidates/candidate-access';

/**
 * Accueil RH (/rh/accueil) — review RH-030. The page itself stays open (it is where /rh
 * lands); each block follows the code of the data it shows, and rh-service
 * `DashboardController` checks the same lists. Change both together.
 */
export const HOME_ACCESS = {
  // ── Overview / joiners — mirrored by DashboardController @PreAuthorize ───
  /** Effectifs, Ingénieurs / Projeteurs, Ancienneté, Complétion, Derniers arrivés, Nouveaux employés
   *  (/dashboard/stats, /workforce, /completion, /nouveaux-employes): the profile list readers. */
  LIST: [...PROFILE_ACCESS.LIST],
  /** Documents manquants (/dashboard/missing-documents): the readers of the dossier's Documents tab. */
  DOCUMENTS: [...PROFILE_ACCESS.DOCUMENTS],
  /** Fin de période d'essai (/dashboard/fin-periode-essai): the readers of the Contrats tab. */
  CONTRACTS: [...PROFILE_ACCESS.CONTRACTS],
  /** Onboarding progress bars inside the joiner cards. */
  ONBOARDING_PROGRESS: ['HR_ONBOARDING'],
  // Anniversaires: open to every user — the server sends day and month only, never the year.

  // ── Quick actions = the guard of the route each one opens ────────────────
  /** /rh/requests — the route guard as set by review RH-017 (requests-access.ts on that branch;
   *  import it from there once merged). HR_ADMIN_ROLES no longer opens it. */
  REQUESTS: ['HR_UPDATE_PROFILE', 'RH_APPROVE_RECRUITMENT_DEMAND'],
  /** /rh/onboarding */
  ONBOARDING: ['HR_ONBOARDING'],
  /** /rh/conges/inbox */
  LEAVES: ['GET_LEAVES', 'RESPONSE_LEAVE'],
  /** /rh/recrutement (RH-010) */
  RECRUITMENT: [...CANDIDATE_ACCESS.PIPELINE],
} as const satisfies Record<string, readonly string[]>;

/** What the signed-in user may see on the page — computed once from HOME_ACCESS. */
export interface HomeVisibility {
  list:       boolean;
  documents:  boolean;
  contracts:  boolean;
  onboarding: boolean;
}

export function homeVisibility(has: (code: string) => boolean): HomeVisibility {
  const any = (codes: readonly string[]) => codes.some(has);
  return {
    list:       any(HOME_ACCESS.LIST),
    documents:  any(HOME_ACCESS.DOCUMENTS),
    contracts:  any(HOME_ACCESS.CONTRACTS),
    onboarding: any(HOME_ACCESS.ONBOARDING_PROGRESS),
  };
}
