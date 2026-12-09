/**
 * Who may open the « Demandes » screens — mirror of rh-service `EmployeeRequestController` and
 * `RecruitmentDemandController` (permissions review RH-017 … RH-021). Change both together.
 */
export const REQUESTS_ACCESS = {
  /**
   * HR requests (employee_requests): the « Demande RH » tab, its KPIs, Approuver / Refuser
   * (POST /api/hr/requests/{id}/process) and the request page /rh/requests/:id (RH-017 / RH-019).
   * HR_ADMIN_ROLES no longer opens them.
   */
  HR_REQUESTS: ['HR_UPDATE_PROFILE'],
  /** « Demande de recrutement » tab: validating hiring requests (POST /recruitment-demands/{id}/review). */
  RECRUITMENT_REVIEW: ['RH_APPROVE_RECRUITMENT_DEMAND'],
  /**
   * /rh/requests (« Demandes › Boîte de réception »), its sidebar entry and guide: the OR of the
   * two tabs, so a recruitment approver alone reaches the tab made for him (RH-017).
   */
  PAGE: ['HR_UPDATE_PROFILE', 'RH_APPROVE_RECRUITMENT_DEMAND'],
} as const satisfies Record<string, readonly string[]>;
