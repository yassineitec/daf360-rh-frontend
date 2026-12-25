// ─────────────────────────────────────────────────────────────────────────────
// Role & permissions
// ─────────────────────────────────────────────────────────────────────────────
export interface Role {
  id:           number;
  frenchName:   string;
  englishName:  string;
  parentRoleId: number | null;
  showAll:      boolean | null;
  permissions:  string[];
}

/**
 * The 46 allowed permission values from CK_RolePermissions_Permission.
 * Grouped for UI display. Must stay in sync with the DB constraint.
 */
export const PERMISSION_GROUPS: { label: string; permissions: string[] }[] = [
  { label: 'Événements',        permissions: ['MANAGE_EVENTS'] },
  { label: 'Utilisateurs',      permissions: ['CREATE_USER','GET_USERS','UPDATE_USER','DELETE_USER'] },
  { label: 'Pays',              permissions: ['GET_PAYS','CREATE_PAYS','UPDATE_PAYS','DELETE_PAYS'] },
  { label: 'Jours fériés',      permissions: ['GET_HOLIDAYS','CREATE_HOLIDAY','UPDATE_HOLIDAY','DELETE_HOLIDAY'] },
  { label: 'Rôles & Permissions',permissions: ['GET_PERMISSIONS','GET_ROLES','CREATE_ROLE','UPDATE_ROLE','DELETE_ROLE'] },
  { label: 'Congés',            permissions: ['GET_LEAVES','ADD_LEAVE','RESPONSE_LEAVE','GET_GLOBAL_LEAVES','SETTLE_LEAVES'] },
  { label: 'Catégories',        permissions: ['GET_CATEGORIES','CREATE_CATEGORY','UPDATE_CATEGORY','DELETE_CATEGORY'] },
  { label: 'Timesheets',        permissions: ['GET_TSR','CREATE_TSR','RESPOND_TSR','GET_GLOBAL_TSR'] },
  { label: 'Dashboard',         permissions: ['VIEW_DASHBOARD'] },
  { label: 'Consultation',      permissions: ['VIEW_CANDIDATES','VIEW_WORKFLOW','VIEW_NOTIFICATIONS'] },
  { label: 'Module RH',         permissions: ['HR_CREATE_PROFILE','HR_UPDATE_PROFILE','HR_ARCHIVE_PROFILE','HR_ONBOARDING','CREATE_CANDIDATE','EDIT_CANDIDATE','ACCEPT_REJECT_CANDIDATE'] },
  { label: 'Module IT',         permissions: ['IT_PROVISIONING'] },
  { label: 'Administration',    permissions: ['HR_ADMIN_ROLES','ADMIN_EVENTS','ADMIN_LISTS','ADMIN_NOTIFICATIONS','ADMIN_ROLES','ADMIN_REGIMES','ADMIN_BREAKS'] },
];

export const ALL_PERMISSIONS: string[] =
  PERMISSION_GROUPS.flatMap(g => g.permissions);

// ─────────────────────────────────────────────────────────────────────────────
// Permission checklist store — pure class, no Angular deps → fully unit-testable
// ─────────────────────────────────────────────────────────────────────────────
export class PermissionChecklistStore {
  private _selected: Set<string>;

  constructor(initial: string[] = []) {
    this._selected = new Set(initial);
  }

  init(perms: string[]): void      { this._selected = new Set(perms); }
  toggle(p: string): void          { this._selected.has(p) ? this._selected.delete(p) : this._selected.add(p); }
  selectAll(perms: string[]): void { perms.forEach(p => this._selected.add(p)); }
  clearAll(): void                 { this._selected.clear(); }
  isSelected(p: string): boolean   { return this._selected.has(p); }
  getSelected(): string[]          { return Array.from(this._selected).sort(); }
  count(): number                  { return this._selected.size; }

  isDirty(original: string[]): boolean {
    const orig = new Set(original);
    if (orig.size !== this._selected.size) return true;
    for (const p of this._selected) if (!orig.has(p)) return true;
    return false;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Parameter sets
// ─────────────────────────────────────────────────────────────────────────────
export interface ParameterSet {
  id:          number;
  paysId:      number;
  cle:         string;
  valeur:      string;
  description: string | null;
  updatedAt:   string;
}

export interface ParameterDto {
  paysId:      number;
  cle:         string;
  valeur:      string;
  description?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Holidays
// ─────────────────────────────────────────────────────────────────────────────
export interface Holiday {
  id:           number;
  paysId:       number;
  dateHoliday:  string;
  frenchLabel:  string;
  englishLabel: string;
  isRecurring:  boolean;
}

export interface HolidayDto {
  paysId:       number;
  dateHoliday:  string;
  frenchLabel:  string;
  englishLabel: string;
  isRecurring?: boolean;
}

/**
 * Display settings for the "Jours fériés" calendar badge (flag + "JF"), per pays.
 * Stored front-side only, as one JSON row of `parameter_sets` under
 * {@link HOLIDAY_CALENDAR_CONFIG_KEY} — no dedicated backend table or endpoint.
 * A `null` field means "use the built-in default", so an unconfigured pays renders
 * exactly as before this setting existed.
 */
export interface HolidayCalendarConfig {
  /** Show the flag on the left of the badge. */
  showFlag:    boolean;
  /** Lowercase ISO 3166-1 alpha-2 of the flag to draw; `null` → the entity's own pays. */
  flagIsoCode: string | null;
  /** Badge text; `null` → the translated default ("JF" / "PH"). */
  abbrev:      string | null;
  /** Badge colour as `#rrggbb`; `null` → the default amber. */
  color:       string | null;
}

export const HOLIDAY_CALENDAR_CONFIG_KEY = 'HOLIDAY_CALENDAR_CONFIG';

export const DEFAULT_HOLIDAY_CALENDAR_CONFIG: HolidayCalendarConfig = {
  showFlag:    true,
  flagIsoCode: null,
  abbrev:      null,
  color:       null,
};

// ─────────────────────────────────────────────────────────────────────────────
// Request type catalog
// ─────────────────────────────────────────────────────────────────────────────
export interface RequestTypeCatalog {
  id:                  number;
  paysId:              number;
  typeCode:            string;
  displayNameFr:       string;
  displayNameEn:       string;
  description:         string | null;
  /** English description; null when none (the French one is the fallback). */
  descriptionEn?:      string | null;
  category:            string;
  approvalLevel:       'L1' | 'L2';
  defaultSlaDays:      number;
  documentTemplateUrl: string | null;
  isActive:            boolean;
  /** What accepting a request of this type does (V167). */
  acceptanceAction?:   RequestAcceptanceAction;
  /** Profile fields it changes — UPDATE_PROFILE only. */
  targetFields?:       string[] | null;
}

export type RequestAcceptanceAction = 'UPDATE_PROFILE' | 'PROVIDE_DOCUMENT' | 'REPLY';

export interface RequestTypeDto {
  paysId:       number;
  typeCode:     string;
  displayNameFr: string;
  displayNameEn: string;
  description?:  string;
  /** '' clears it on update (the backend stores null). */
  descriptionEn?: string;
  category:     string;
  approvalLevel: 'L1' | 'L2';
  defaultSlaDays: number;
  /** Absent = unchanged. */
  acceptanceAction?: RequestAcceptanceAction;
  targetFields?:     string[];
}

// ─────────────────────────────────────────────────────────────────────────────
// Working time regime
// ─────────────────────────────────────────────────────────────────────────────
export interface WorkingTimeRegime {
  id:           number;
  paysId:       number;
  code:         string;
  labelFr:      string;
  labelEn:      string;
  hoursPerWeek: number;
  daysPerWeek:  number;
  startTime:    string | null;
  endTime:      string | null;
  isFlexible:   boolean;
  isDefault:    boolean;
  isActive:     boolean;
}

export interface RegimeDto {
  paysId:       number;
  code:         string;
  labelFr:      string;
  labelEn:      string;
  hoursPerWeek: number;
  daysPerWeek:  number;
  startTime?:   string;
  endTime?:     string;
  isFlexible?:  boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// Admin tabs
// ─────────────────────────────────────────────────────────────────────────────
export type AdminTab = 'roles' | 'parameters' | 'holidays' | 'request-types' | 'regimes' | 'lists' | 'notifications' | 'breaks' | 'ref-data' | 'overtime' | 'interview-types' | 'offboarding-catalog' | 'document-templates' | 'document-signatories' | 'sharepoint' | 'users' | 'absence-types' | 'pays-calendar' | 'autorisation-rules' | 'teletravail-rules' | 'contract-alerts' | 'help-faq' | 'document-types' | 'candidate-emails' | 'audit' | 'internships';

// ─────────────────────────────────────────────────────────────────────────────
// Offboarding task catalog
// ─────────────────────────────────────────────────────────────────────────────
// Was a hardcoded literal union backed by a fixed array; now sourced per-country from the
// CONTRACT_TYPE configurable list (its `valueCode`, see offboarding-catalog-admin). Widened to plain
// `string` — the narrower union is gone, but every existing consumer (employee.model.ts's
// `contractType` field, employee-form.component.ts's literal array) still type-checks fine
// against `string`, so this is a safe, non-breaking widening for the two untouched callers.
export type ContractType = string;

export interface OffboardingCatalogTask {
  id:             number;
  paysId:         number;
  contractType:   string;
  taskCode:       string;
  taskLabel:      string;
  ownerRole:      string;
  isMandatory:    boolean;
  isBlocking:     boolean;
  slaWorkingDays: number;
  orderIndex:     number;
  isActive:       boolean;
  createdAt:      string;
}

/**
 * The role designated to give the RH validation of a departure in one country (V66).
 *
 * A row rather than a permission grant: `RH_VALIDATE_OFFBOARDING` is held globally by DRH and
 * Administrateur, and a permission belongs to a role, which has no pays — so "the country
 * director validates their own country's departures" cannot be expressed as one. A pays with no
 * row keeps the permission-only rule.
 */
export interface OffboardingValidator {
  id:       number;
  paysId:   number;
  roleId:   number;
  roleName: string | null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Document templates
// ─────────────────────────────────────────────────────────────────────────────
export const TEMPLATE_CATEGORIES = ['ATTESTATION', 'CONTRACT', 'LETTRE', 'ENTRETIEN', 'AUTRE'] as const;
export type TemplateCategory = typeof TEMPLATE_CATEGORIES[number];

export interface VariableDef {
  key:     string;
  labelFr: string;
  group:   string;
}

export interface DocumentTemplate {
  id:                  number;
  paysId:              number;
  category:            string;
  name:                string;
  description:         string | null;
  htmlContent:         string;
  variables:           string[] | null;
  pageSize:            string;
  sharepointLocation:  string | null;
  isActive:            boolean;
  createdAt:           string;
  updatedAt:           string | null;
}

export interface SaveDocumentTemplateRequest {
  paysId:              number;
  category:            string;
  name:                string;
  description?:        string;
  htmlContent:         string;
  pageSize?:           string;
  sharepointLocation?: string;
}

export interface SaveCatalogTaskRequest {
  paysId:         number;
  contractType:   string;
  taskCode:       string;
  taskLabel:      string;
  ownerRole:      string;
  isMandatory:    boolean;
  isBlocking:     boolean;
  slaWorkingDays: number;
  orderIndex:     number;
}
