import { PROFILE_ACCESS } from '../profiles/profile-access';
import { CANDIDATE_ACCESS } from '../candidates/candidate-access';
import { REQUESTS_ACCESS } from '../requests/requests-access';

/**
 * Accueil RH (/rh/accueil) — review RH-030. The page needs VIEW_DASHBOARD (since 2026-12-11);
 * each block then follows the code of the data it shows, and rh-service
 * `DashboardController` checks the same lists. Change both together.
 */
export const HOME_ACCESS = {
  /**
   * The page itself, its sidebar entry and the birthdays (GET /dashboard/anniversaires) —
   * decision of 2026-12-11 (V151): a dedicated code, the existing VIEW_DASHBOARD
   * « Tableau de bord RH ». Each block below still needs its own code on top.
   * Without it, /rh lands on the first sidebar entry the user may open (rh-landing.guard).
   */
  PAGE: ['VIEW_DASHBOARD'],

  // ── Overview / joiners — mirrored by DashboardController @PreAuthorize ───
  /** Effectifs, Ingénieurs / Projeteurs, Ancienneté, Complétion, Derniers arrivés, Nouveaux employés
   *  (/dashboard/stats, /workforce, /completion, /nouveaux-employes): the profile list readers. */
  //  Kept on the three RH-030 codes (DashboardController LIST) — NOT PROFILE_ACCESS.LIST,
  //  which since 2026-12-10 also lets IT / contract / pay codes into the « Profils » list.
  LIST: ['RH_VIEW_PROFILES', 'HR_CREATE_PROFILE', 'HR_UPDATE_PROFILE'],
  /** Documents manquants (/dashboard/missing-documents): the readers of the dossier's Documents tab. */
  DOCUMENTS: [...PROFILE_ACCESS.DOCUMENTS],
  /** Fin de période d'essai / de contrat (/dashboard/fin-periode-essai, /fin-contrat): the readers of the Contrats tab. */
  CONTRACTS: [...PROFILE_ACCESS.CONTRACTS],
  /** Onboarding progress bars inside the joiner cards. */
  ONBOARDING_PROGRESS: ['HR_ONBOARDING'],
  // Anniversaires: open to every user — the server sends day and month only, never the year.

  // ── Quick actions = the guard of the route each one opens ────────────────
  /** /rh/requests — same list as its route guard (RH-017). */
  REQUESTS: REQUESTS_ACCESS.PAGE,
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
