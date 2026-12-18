import { Internship, InternshipStatus } from './internship.model';

/** Permission codes of the internships module (rh-service PermissionCatalog / InternAccess). */
export const INTERN_PERMS = {
  VIEW: 'RH_VIEW_INTERNS',
  MANAGE: 'RH_MANAGE_INTERNS',
  DELETE_DOCS: 'RH_DELETE_INTERN_DOCUMENTS',
  END_DATE: 'RH_SET_INTERNSHIP_END_DATE',
  /** V1.1 — plan / add / cancel / resync follow-up meetings; also opens the read access. */
  MEETINGS: 'RH_MANAGE_INTERN_MEETINGS',
} as const;

/** Every « Stages » page opens with any of the five codes (read access, design decision 4 + V1.1 decision 16). */
export const INTERNS_PAGE: string[] = Object.values(INTERN_PERMS);
/** « Nouveau dossier stagiaire » and every write. */
export const INTERNS_MANAGE: string[] = [INTERN_PERMS.MANAGE];
/** Follow-up meetings (V1.1). */
export const INTERNS_MEETINGS: string[] = [INTERN_PERMS.MEETINGS];
/** Admin card « Stages » (horizon) — same right as the configurable lists (PUT /settings). */
export const INTERNS_ADMIN: string[] = ['ADMIN_LISTS'];

export interface InternshipActions {
  edit: boolean; suspend: boolean; cancel: boolean; resume: boolean; close: boolean; reopen: boolean;
  endDate: boolean; hrAppraisal: boolean;
}

export const NO_INTERNSHIP_ACTIONS: InternshipActions = {
  edit: false, suspend: false, cancel: false, resume: false, close: false, reopen: false, endDate: false, hrAppraisal: false,
};

const ACTIVE: InternshipStatus[] = ['PREPARATION', 'IN_PROGRESS'];

/**
 * Actions offered on an internship, from the rights AND the status — same rules as
 * InternshipService (design decision 9); the server re-checks everything.
 * - suspend: computed status En préparation / En cours;
 * - cancel: those + Suspendu;
 * - resume: a manual status is set;
 * - close: no manual status and not closed yet; reopen: closed.
 * An archived dossier is read-only (only « Désarchiver », on the dossier itself).
 */
export function internshipActions(s: Pick<Internship, 'status' | 'manualStatus' | 'closed'>, archived: boolean,
                                  has: (code: string) => boolean): InternshipActions {
  const manage = !archived && has(INTERN_PERMS.MANAGE);
  return {
    edit: manage,
    suspend: manage && ACTIVE.includes(s.status),
    cancel: manage && [...ACTIVE, 'SUSPENDED'].includes(s.status),
    resume: manage && !!s.manualStatus,
    close: manage && !s.manualStatus && !s.closed,
    reopen: manage && s.closed,
    endDate: !archived && has(INTERN_PERMS.END_DATE),
    hrAppraisal: manage,
  };
}

/** Plan / add / cancel meetings: dedicated right, dossier not archived, internship neither cancelled nor closed. */
export function canManageMeetings(s: Pick<Internship, 'manualStatus' | 'closed'>, archived: boolean,
                                  has: (code: string) => boolean): boolean {
  return !archived && has(INTERN_PERMS.MEETINGS) && s.manualStatus !== 'CANCELLED' && !s.closed;
}

/** Archiving warns when the current internship is still alive (design decision 8). */
export function archiveNeedsWarning(status: InternshipStatus | null | undefined): boolean {
  return status === 'PREPARATION' || status === 'IN_PROGRESS' || status === 'SUSPENDED';
}
