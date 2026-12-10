/**
 * Who may SEE each section of the salarié dossier.
 *
 * Mirror of rh-service `security/ProfileAccess.java` (V142, permissions review RH-001 /
 * RH-002) — change both together. The backend is the real lock; these lists only hide what
 * the server would refuse, so a tab never opens on an empty list or a 403.
 */

/** Codes that edit the dossier itself — each one implies reading it. */
const PROFILE_WRITE = [
  'HR_CREATE_PROFILE', 'HR_UPDATE_PROFILE', 'HR_ARCHIVE_PROFILE', 'HR_ADMIN_ROLES', 'ADMIN_ROLES',
] as const;

/** Contrats tab (RH-002): the contract codes only, no profile-edit or role-admin code. */
const CONTRACTS = [
  'RH_VIEW_CONTRACTS', 'RH_CREATE_CONTRACT', 'RH_MANAGE_LIFECYCLE', 'RH_VALIDATE_TRIAL_PERIOD',
  'RH_REQUEST_CDI_CONVERSION',
] as const;

/** Matériel IT tab (RH-002). */
const IT_ASSETS = ['RH_VIEW_IT_ASSETS', 'RH_MANAGE_IT_ASSETS', 'IT_PROVISIONING'] as const;

/** Rémunération readers — the tab, the « Prétentions » card, every salary amount. */
const SALARY = ['PAYROLL_VIEW_EMPLOYEE_CONFIG', 'PAYROLL_MANAGE_EMPLOYEE_CONFIG'] as const;

/**
 * /rh/profiles/:id — review RH-002: every code one of the page's sections or actions uses.
 * Each section below then filters on its own list, so entering through one code shows
 * only what that code reads (e.g. `IT_PROVISIONING` → header, photo card, Matériel IT).
 */
const DETAIL = [
  'RH_VIEW_PROFILES', 'HR_CREATE_PROFILE', 'HR_UPDATE_PROFILE', 'HR_ARCHIVE_PROFILE', 'HR_ADMIN_ROLES',
  'RH_VIEW_PROFILE_SENSITIVE', 'RH_VIEW_EMPLOYEE_DOCUMENTS', 'RH_VALIDATE_EMPLOYEE_DOCUMENTS',
  ...CONTRACTS, 'RH_VALIDATE_CDI_CONVERSION', 'RH_ARBITRATE_CDI_CONVERSION',
  ...IT_ASSETS, ...SALARY, 'RH_MANAGE_OFFBOARDING', 'ADMIN_REGIMES',
] as const;

export const PROFILE_ACCESS = {
  /**
   * The « Profils » list (/rh/profiles) and its sidebar entry. Since 2026-12-10 the same codes
   * as the dossier (DETAIL): the list is how a holder of one section code (IT, contracts,
   * documents, pay…) finds the dossier it may open. Server: ProfileAccess.DIRECTORY.
   */
  LIST:      [...DETAIL],
  /** « Voir profil » on a list row — opens /rh/profiles/:id, so the dossier's codes. */
  VIEW:      [...DETAIL],
  /** /rh/profiles/user/:userId — profile creation, review RH-003: the only code the page uses. */
  CREATE:    ['HR_CREATE_PROFILE'],
  /** The former single read list of the dossier (V142), kept for reference by other screens. */
  PROFILE:   ['RH_VIEW_PROFILES', ...PROFILE_WRITE],
  /** /rh/profiles/:id — see DETAIL above. */
  DETAIL:    [...DETAIL],
  /** Identité block, Emploi & poste and Contact & Adresse tabs (RH-002). */
  PERSONAL:  ['RH_VIEW_PROFILES', 'HR_UPDATE_PROFILE'],
  /**
   * Bancaire tab, the national id / passport fields, the sensitive document types (CIN,
   * passport, RIB, CNSS, tax form, titre de séjour) and the Historique documents (payslips).
   * The explicit read code ONLY: editing a dossier does not show its sensitive data.
   */
  SENSITIVE: ['RH_VIEW_PROFILE_SENSITIVE'],
  /** « Prétentions & rémunération » card and every salary amount (contract log, attestations). */
  SALARY:    [...SALARY],
  /** Documents tab, the « Documents RH » drawer and its generated documents (RH-002). */
  DOCUMENTS: ['RH_VIEW_EMPLOYEE_DOCUMENTS', 'HR_UPDATE_PROFILE'],
  /** Opening a filed piece, and the « Présents sur SharePoint uniquement » block (RH-002). */
  DOCUMENT_FILES: ['RH_VIEW_EMPLOYEE_DOCUMENTS'],
  /** Uploading, correcting or removing a filed piece (RH-002). */
  DOCUMENT_WRITE: ['RH_VIEW_EMPLOYEE_DOCUMENTS', 'HR_ADMIN_ROLES'],
  /** Valider / Refuser a filed piece — its own code since RH-002. */
  DOCUMENT_VERIFY: ['RH_VALIDATE_EMPLOYEE_DOCUMENTS'],
  /** Contrats tab. */
  CONTRACTS: [...CONTRACTS],
  /** Matériel IT tab (laptops, phones, SIM cards…). */
  IT_ASSETS: [...IT_ASSETS],
  /** Rémunération tab — enforced by payroll-service. */
  REMUNERATION: [...SALARY],
} as const satisfies Record<string, readonly string[]>;

export type ProfileSection = keyof typeof PROFILE_ACCESS;

/** Document types only SENSITIVE readers may open (rh-service ProfileAccess.SENSITIVE_DOCUMENT_TYPES). */
export const SENSITIVE_DOCUMENT_TYPES: readonly string[] =
  ['ID_CARD', 'PASSPORT', 'RESIDENCE_PERMIT', 'RIB', 'CNSS', 'TAX_FORM'];

/** True when `has` grants any code of the section. */
export function canReadSection(section: ProfileSection, has: (code: string) => boolean): boolean {
  return PROFILE_ACCESS[section].some(code => has(code));
}
