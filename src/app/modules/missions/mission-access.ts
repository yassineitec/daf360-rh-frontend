import { Mission } from './mission.model';

/** Permission codes of the missions module (same as rh-service's PermissionCatalog). */
export const MISSION_PERMS = {
  CREATE:   'RH_CREATE_MISSION',
  VIEW:     'RH_VIEW_MISSIONS',
  VIEW_ALL: 'RH_VIEW_ALL_MISSIONS',
  EDIT:     'RH_EDIT_MISSION',
  VALIDATE: 'RH_VALIDATE_MISSION',
  REFUSE:   'RH_REFUSE_MISSION',
  POSTPONE: 'RH_POSTPONE_MISSION',
  EXPENSES: 'RH_MANAGE_MISSION_BILLETERIE',
} as const;

/** « Gestion des missions » and « Historique des missions » open with any of these. */
export const MISSIONS_PAGE: string[] = [MISSION_PERMS.CREATE, MISSION_PERMS.VIEW, MISSION_PERMS.VIEW_ALL];

/** « Frais des missions ». */
export const MISSIONS_EXPENSES_PAGE: string[] = [MISSION_PERMS.EXPENSES];

export interface MissionActions {
  validate: boolean;
  refuse: boolean;
  postpone: boolean;
  edit: boolean;
}

export const NO_MISSION_ACTIONS: MissionActions = { validate: false, refuse: false, postpone: false, edit: false };

/** Actions offered on a mission, from the rights AND the status (the server re-checks everything). */
export function missionActions(
  m: Pick<Mission, 'status'> & Partial<Pick<Mission, 'expenseStatus'>>,
  has: (code: string) => boolean,
): MissionActions {
  const pending = m.status === 'PENDING_VALIDATION';
  const validated = m.status === 'VALIDATED';
  return {
    validate: pending && has(MISSION_PERMS.VALIDATE),
    // Expenses already validated by finance: the server always rejects the refusal.
    refuse:   pending && m.expenseStatus !== 'FINANCE_VALIDATED' && has(MISSION_PERMS.REFUSE),
    postpone: (pending || validated) && has(MISSION_PERMS.POSTPONE),
    edit:     (pending || validated) && has(MISSION_PERMS.EDIT),
  };
}
