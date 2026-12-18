import { AdminTab } from './models/admin.model';

/**
 * Who opens each /rh/admin card — permissions review RH-050. Each card = the code(s) its
 * screen's server endpoints check, no isAdmin / isHrManager shortcut. Change together with
 * rh-service (controllers named on each line).
 */
export const ADMIN_TAB_ACCESS = {
  /** RoleController reads (GET_ROLES | ADMIN_ROLES | HR_ADMIN_ROLES). */
  'roles':               ['GET_ROLES', 'ADMIN_ROLES', 'HR_ADMIN_ROLES'],
  /** AdminUserController#list / stats. */
  'users':               ['GET_USERS'],
  /** Payroll rates — code left as today, pending the payroll question (RH-009). */
  'parameters':          ['GET_PAYS'],
  /** Read open to all (calendars); the card = any holiday code. */
  'holidays':            ['GET_HOLIDAYS', 'CREATE_HOLIDAY', 'UPDATE_HOLIDAY', 'DELETE_HOLIDAY'],
  /** RequestTypeCatalogController writes (ADMIN_LISTS, was HR_ADMIN_ROLES). */
  'request-types':       ['ADMIN_LISTS'],
  /** WorkingTimeRegimeController detail / assignments / overview. */
  'regimes':             ['ADMIN_REGIMES'],
  'lists':               ['ADMIN_LISTS'],
  'notifications':       ['ADMIN_NOTIFICATIONS'],
  'breaks':              ['ADMIN_BREAKS'],
  'ref-data':            ['ADMIN_LISTS'],
  /** ParametrageHSController: GET_PAYS reads, UPDATE_PAYS writes. */
  'overtime':            ['GET_PAYS', 'UPDATE_PAYS'],
  'interview-types':     ['RH_ADMIN_INTERVIEW_TYPES'],
  'candidate-emails':    ['RH_ADMIN_INTERVIEW_TYPES'],
  'offboarding-catalog': ['RH_MANAGE_OFFBOARDING'],
  /** DocumentTemplateController (new code, RH-050). */
  'document-templates':  ['RH_ADMIN_DOCUMENT_TEMPLATES'],
  /** DG_* / GERANT_* / COMPANY_NAME rows of ParameterSetController — its write code (HR_ADMIN_ROLES);
   *  its GET also takes HR_UPDATE_PROFILE, so a template-only holder could not even read them. */
  'document-signatories': ['HR_ADMIN_ROLES'],
  'sharepoint':          ['ADMIN_SHAREPOINT'],
  /** /api/hr/sharepoint/document-types* — SharePointAdminController. */
  'document-types':      ['ADMIN_SHAREPOINT'],
  'absence-types':       ['CREATE_ABSENCE_TYPE'],
  'pays-calendar':       ['ADMIN_REGIMES'],
  'autorisation-rules':  ['ADMIN_REGIMES'],
  'teletravail-rules':   ['ADMIN_REGIMES'],
  /** EmployeeLifecycleService configs + POST /lifecycle/alerts/process. */
  'contract-alerts':     ['RH_MANAGE_ALERTS'],
  /** HelpFaqService (new code, RH-050). */
  'help-faq':            ['RH_ADMIN_HELP_FAQ'],
  /** AuditController (new code, RH-050). */
  'audit':               ['RH_VIEW_AUDIT_LOG'],
  /** InternshipController PUT /settings (horizon « prochainement » des stages). */
  'internships':         ['ADMIN_LISTS'],
} as const satisfies Record<AdminTab, readonly string[]>;

/**
 * /rh/admin route guard, « Administration » menu entry and its guide: the OR of every card's
 * codes (rule RH-001), so whoever holds one card's code reaches the page.
 */
export const ADMIN_ACCESS: readonly string[] = [...new Set(Object.values(ADMIN_TAB_ACCESS).flat())];

/** Write codes of the screens, mirror of the server checks (RH-050). */
export const ADMIN_WRITE = {
  /** RoleController create / update / delete / permissions / users / pays-scope. */
  ROLES: ['ADMIN_ROLES', 'HR_ADMIN_ROLES'],
  /** ParameterSetController writes (payroll — left as the server has it). */
  PARAMETERS: ['HR_ADMIN_ROLES'],
  /** ParametrageHSController writes. */
  OVERTIME: ['UPDATE_PAYS'],
} as const satisfies Record<string, readonly string[]>;
