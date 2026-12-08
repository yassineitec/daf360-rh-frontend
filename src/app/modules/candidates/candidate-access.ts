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
  /** /rh/candidates/new — the creation wizard (RH-008): what POST /api/hr/candidates checks. */
  CREATE: ['CREATE_CANDIDATE'],
  /** Offer card of the kanban: salaries + Envoyer / Accepter / Renégocier / Refuser (RH-004). */
  HIRE: ['RH_HIRE_CANDIDATE'],
} as const satisfies Record<string, readonly string[]>;
