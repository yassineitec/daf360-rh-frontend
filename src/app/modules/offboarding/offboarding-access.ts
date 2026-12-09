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
} as const satisfies Record<string, readonly string[]>;
