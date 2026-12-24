import { EmployeeRequest } from './models/request.model';

/**
 * Who may open the « Demandes » screens — mirror of rh-service `EmployeeRequestController` and
 * `RecruitmentDemandController` (permissions review RH-017 … RH-021). Change both together.
 */
export const REQUESTS_ACCESS = {
  /**
   * HR requests (employee_requests): the « Demande RH » tab, its KPIs and the request page
   * /rh/requests/:id (RH-017 / RH-019). HR_ADMIN_ROLES no longer opens them. The second approver
   * alone sees the two-approval requests only (the server filters). WHO DECIDES is stepCode().
   */
  HR_REQUESTS: ['HR_UPDATE_PROFILE', 'RH_APPROVE_SENSITIVE_REQUESTS'],
  /** Prendre en charge, and the first decision (POST /requests/{id}/take-charge, /process). */
  HR_DESK: 'HR_UPDATE_PROFILE',
  /** The second approval (POST /requests/{id}/process at PENDING_L2). */
  SECOND_APPROVAL: 'RH_APPROVE_SENSITIVE_REQUESTS',
  /** « Demande de recrutement » tab: validating hiring requests (POST /recruitment-demands/{id}/review). */
  RECRUITMENT_REVIEW: ['RH_APPROVE_RECRUITMENT_DEMAND'],
  /**
   * /rh/requests (« Demandes › Boîte de réception »), its sidebar entry and guide: the OR of the
   * two tabs, so a recruitment approver alone reaches the tab made for him (RH-017).
   */
  PAGE: ['HR_UPDATE_PROFILE', 'RH_APPROVE_SENSITIVE_REQUESTS', 'RH_APPROVE_RECRUITMENT_DEMAND'],
  /**
   * Recruitment demands: their history tab and the demand page /rh/requests-history/:id.
   * RH_CREATE_RECRUITMENT_DEMAND alone reads only the caller's own demands (RH-020 / RH-021).
   */
  RECRUITMENT_READ: ['RH_VIEW_RECRUITMENT_DEMAND', 'RH_CREATE_RECRUITMENT_DEMAND', 'RH_APPROVE_RECRUITMENT_DEMAND'],
  /** Every demand of the caller's entities (GET /api/hr/recruitment-demands); otherwise GET /mine. */
  RECRUITMENT_ALL: ['RH_VIEW_RECRUITMENT_DEMAND', 'RH_APPROVE_RECRUITMENT_DEMAND'],
  /**
   * « Historique des demandes » /rh/requests-history, its menu entry and guide (RH-020): the
   * OR of its two tabs — HR requests (HR_REQUESTS) and recruitment demands.
   */
  HISTORY: ['HR_UPDATE_PROFILE', 'RH_APPROVE_SENSITIVE_REQUESTS', 'RH_VIEW_RECRUITMENT_DEMAND', 'RH_CREATE_RECRUITMENT_DEMAND', 'RH_APPROVE_RECRUITMENT_DEMAND'],
} as const satisfies Record<string, string | readonly string[]>;

/** Why the caller may, or may not, decide on a request — what the server checks (V167). */
export type DecisionAccess = 'OK' | 'CLOSED' | 'OWN' | 'SAME_APPROVER' | 'NO_RIGHT';

export function decisionAccess(
  r: EmployeeRequest,
  me: { userId: number; profileId: number; has: (code: string) => boolean },
): DecisionAccess {
  if (r.status !== 'SUBMITTED' && r.status !== 'IN_REVIEW' && r.status !== 'PENDING_L2') return 'CLOSED';
  if (r.employeeProfileId === me.profileId) return 'OWN';
  if (r.status !== 'PENDING_L2') return me.has(REQUESTS_ACCESS.HR_DESK) ? 'OK' : 'NO_RIGHT';
  if (!me.has(REQUESTS_ACCESS.SECOND_APPROVAL)) return 'NO_RIGHT';
  return r.approvals?.some(a => a.decision === 'APPROVED' && a.approverId === me.userId) ? 'SAME_APPROVER' : 'OK';
}
