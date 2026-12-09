/**
 * Who may open the offboarding screens — mirror of rh-service `OffboardingController`'s
 * class-level @PreAuthorize (permissions review RH-022 / RH-023 / RH-024). Change both together.
 */
export const OFFBOARDING_ACCESS = {
  /**
   * /rh/offboarding (list, per-reason list, departure file), its sidebar entry, its guides and
   * the Offboarding column of Pipeline RH: every code an element of the departure file uses.
   * RH_VIEW_CONTRACTS / RH_MANAGE_LIFECYCLE are contract codes and no longer open it (RH-022).
   */
  PAGE: [
    'RH_MANAGE_OFFBOARDING', 'RH_VALIDATE_OFFBOARDING', 'RH_CONDUCT_EXIT_INTERVIEW',
    'RH_OFFBOARDING_STAGE_HANDOVER', 'RH_OFFBOARDING_STAGE_IT', 'RH_OFFBOARDING_STAGE_PAYROLL',
  ],
  /**
   * Valider / Réouvrir / Archiver the file (header and stage 7) — what POST …/validate,
   * …/reopen and …/archive check (RH-024: the screen follows the server, MANAGE alone no longer shows them).
   */
  VALIDATE: ['RH_VALIDATE_OFFBOARDING'],
  /** Reading the exit interview — GET …/{id}/exit-interview (RH-024). */
  EXIT_INTERVIEW: ['RH_CONDUCT_EXIT_INTERVIEW', 'RH_MANAGE_OFFBOARDING'],
} as const satisfies Record<string, readonly string[]>;
