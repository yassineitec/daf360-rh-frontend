/**
 * Who may SEE each section of the salarié dossier.
 *
 * Mirror of rh-service `security/ProfileAccess.java` (V142) — change both together. The
 * backend is the real lock; these lists only hide what the server would refuse, so a tab
 * never opens on an empty list or a 403.
 *
 * Rule of thumb: each section has its own read code, and the codes that WRITE a section
 * also read it.
 */

/** Codes that edit the dossier itself — each one implies reading it. */
const PROFILE_WRITE = [
  'HR_CREATE_PROFILE', 'HR_UPDATE_PROFILE', 'HR_ARCHIVE_PROFILE', 'HR_ADMIN_ROLES', 'ADMIN_ROLES',
] as const;

export const PROFILE_ACCESS = {
  /**
   * The « Profils » list (/rh/profiles) and its sidebar entry — review RH-001: the page opens
   * for any code one of its actions uses (Voir profil, Créer le profil RH, Modifier).
   */
  LIST:      ['RH_VIEW_PROFILES', 'HR_CREATE_PROFILE', 'HR_UPDATE_PROFILE'],
  /** « Profils » menu, the /rh/profiles route, the Emploi and Contact tabs. */
  PROFILE:   ['RH_VIEW_PROFILES', ...PROFILE_WRITE],
  /**
   * Bancaire tab, the national id / passport / IBAN / tax id / CNSS fields, the sensitive
   * document types (CIN, passport, RIB, CNSS, tax form, titre de séjour) and the Historique
   * documents (payslips). The explicit read code ONLY: since 2026-12-01 editing a dossier no
   * longer shows its sensitive data.
   */
  SENSITIVE: ['RH_VIEW_PROFILE_SENSITIVE'],
  /**
   * « Prétentions & rémunération » card of the Emploi tab (net salaries). The server nulls
   * the two amounts for anyone else. Rémunération readers ONLY (no edit code, 2026-12-01).
   */
  SALARY:    ['PAYROLL_VIEW_EMPLOYEE_CONFIG', 'PAYROLL_MANAGE_EMPLOYEE_CONFIG'],
  /** Documents and Historique documents tabs. */
  DOCUMENTS: ['RH_VIEW_EMPLOYEE_DOCUMENTS', ...PROFILE_WRITE],
  /** Contrats tab. */
  CONTRACTS: ['RH_VIEW_CONTRACTS', 'RH_MANAGE_LIFECYCLE', 'RH_CREATE_CONTRACT',
              'HR_CREATE_PROFILE', 'HR_UPDATE_PROFILE', 'HR_ADMIN_ROLES', 'ADMIN_ROLES'],
  /** Matériel IT tab (laptops, phones, SIM cards…). */
  IT_ASSETS: ['RH_VIEW_IT_ASSETS', 'RH_MANAGE_IT_ASSETS', 'IT_PROVISIONING',
              'HR_CREATE_PROFILE', 'HR_UPDATE_PROFILE', 'HR_ADMIN_ROLES', 'ADMIN_ROLES'],
  /** Rémunération tab — enforced by payroll-service. */
  REMUNERATION: ['PAYROLL_VIEW_EMPLOYEE_CONFIG', 'PAYROLL_MANAGE_EMPLOYEE_CONFIG'],
} as const satisfies Record<string, readonly string[]>;

export type ProfileSection = keyof typeof PROFILE_ACCESS;

/** Document types only SENSITIVE readers may open (rh-service ProfileAccess.SENSITIVE_DOCUMENT_TYPES). */
export const SENSITIVE_DOCUMENT_TYPES: readonly string[] =
  ['ID_CARD', 'PASSPORT', 'RESIDENCE_PERMIT', 'RIB', 'CNSS', 'TAX_FORM'];

/** True when `has` grants any code of the section. */
export function canReadSection(section: ProfileSection, has: (code: string) => boolean): boolean {
  return PROFILE_ACCESS[section].some(code => has(code));
}
