import { OFFBOARDING_ACCESS } from '../offboarding/offboarding-access';

/**
 * Who may open the candidate screens — mirror of rh-service `PipelineController` /
 * `CandidateController` (permissions review). Change both together.
 */
export const CANDIDATE_ACCESS = {
  /**
   * The « Candidats » page /rh/candidates (kanban + its tabs), its sidebar entry and guide —
   * review RH-004: the codes the page uses (read, « Nouveau candidat », the offer actions,
   * onboarding). EDIT_CANDIDATE is used by nothing on it.
   */
  PAGE: ['VIEW_CANDIDATES', 'CREATE_CANDIDATE', 'RH_HIRE_CANDIDATE', 'HR_ONBOARDING'],
  /**
   * /rh/candidates/:id — the candidate page (RH-009): every code one of its elements uses.
   * Mirror of rh-service InterviewAccess.DETAIL_READERS.
   */
  DETAIL: [
    'VIEW_CANDIDATES', 'HR_ONBOARDING', 'IT_PROVISIONING', 'RH_HIRE_CANDIDATE', 'ACCEPT_REJECT_CANDIDATE',
    'RH_MANAGE_INTERVIEWS', 'RH_VALIDATE_INTERVIEW', 'RH_VIEW_INTERVIEW_REPORTS',
    'APPROVE_HIRING_COST',   // Approuver / Refuser of the Offre tab
  ],
  /** Budget decision on an offer (Offre tab) — what POST /cost-approvals/{id}/approve|reject checks. */
  DECIDE_COST: ['APPROVE_HIRING_COST'],
  /** Entretiens tab of the candidate page — what GET /candidates/{id}/interviews accepts (RH-009). */
  INTERVIEWS: ['RH_MANAGE_INTERVIEWS', 'RH_VALIDATE_INTERVIEW', 'RH_VIEW_INTERVIEW_REPORTS'],
  /** /rh/candidates/new — the creation wizard (RH-008): what POST /api/hr/candidates checks. */
  CREATE: ['CREATE_CANDIDATE'],
  /**
   * « Pipeline RH » /rh/recrutement, its menu entry and guide (RH-010): the union of the codes
   * of its columns — Candidat (= PAGE), Provisioning IT, Onboarding, Passage en CDI, Offboarding.
   */
  PIPELINE: [
    'VIEW_CANDIDATES', 'CREATE_CANDIDATE', 'RH_HIRE_CANDIDATE', 'HR_ONBOARDING', 'IT_PROVISIONING',
    'RH_REQUEST_CDI_CONVERSION', 'RH_VALIDATE_CDI_CONVERSION', 'RH_ARBITRATE_CDI_CONVERSION',
    'RH_MANAGE_LIFECYCLE', 'RH_VIEW_CONTRACTS',
    ...OFFBOARDING_ACCESS.PAGE,   // Offboarding column (RH-022)
  ],
  /** « Liste » view of Pipeline RH — what GET /api/hr/candidates accepts, minus ADMIN_ROLES (RH-010). */
  LIST_VIEW: ['VIEW_CANDIDATES', 'HR_ONBOARDING', 'IT_PROVISIONING'],
  /** Offer card of the kanban: salaries + Envoyer / Accepter / Renégocier / Refuser (RH-004). */
  HIRE: ['RH_HIRE_CANDIDATE'],
} as const satisfies Record<string, readonly string[]>;
