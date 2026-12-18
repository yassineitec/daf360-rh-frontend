/**
 * The mission contract (v3), mirroring rh-service's `dto/mission` package. Shared by the
 * three RH screens (Gestion, Historique, Frais des missions); the finance remote and the
 * shell keep their own narrower copies of what they actually read.
 *
 * Dates are ISO `yyyy-mm-dd`, instants ISO date-times.
 */

/** Statut de la mission (§8.2). */
export type MissionStatus = 'PENDING_VALIDATION' | 'VALIDATED' | 'REFUSED' | 'COMPLETED';

/** Statut des frais — `null` sur la mission = « Non saisis ». */
export type MissionExpenseStatus = 'DRAFT' | 'PENDING_FINANCE' | 'FINANCE_VALIDATED';

export type MissionScope = 'NATIONAL' | 'INTERNATIONAL';

/**
 * Code of a mission expense type. Configurable since V156 (Admin › Listes de référence ›
 * Types de dépense mission): no fixed list on the front any more.
 */
export type MissionExpenseCategory = string;

export const MISSION_STATUSES: MissionStatus[] = ['PENDING_VALIDATION', 'VALIDATED', 'REFUSED', 'COMPLETED'];
export const MISSION_EXPENSE_STATUSES: MissionExpenseStatus[] = ['DRAFT', 'PENDING_FINANCE', 'FINANCE_VALIDATED'];
export const MISSION_SCOPES: MissionScope[] = ['NATIONAL', 'INTERNATIONAL'];
/** Same list as the backend's `@Pattern(TND|EUR|USD|EGP)`. */
export const MISSION_CURRENCIES = ['TND', 'EUR', 'USD', 'EGP'] as const;

export interface MissionEligibleEmployee {
  id: number;
  fullName: string;
  email: string | null;
  roleName: string | null;
  paysId: number | null;
}

export interface MissionExpenseLine {
  id: number | null;
  category: MissionExpenseCategory;
  /** Labels of the type, sent by the server (V156). */
  categoryLabelFr?: string | null;
  categoryLabelEn?: string | null;
  /** Optional sub-expense of the type (Hébergement › Hôtel…), V157, and its labels. */
  subcategoryId?: number | null;
  subcategoryLabelFr?: string | null;
  subcategoryLabelEn?: string | null;
  description: string | null;
  amount: number;
  expenseDate: string;
  comment: string | null;
  attachmentName: string | null;
  hasAttachment: boolean;
}

export interface MissionHistoryEntry {
  id: number;
  /** `MISSION` or `EXPENSES` (V155). Old rows carry v1/v2 status codes (PENDING_HR, APPROVED…). */
  kind: 'MISSION' | 'EXPENSES' | string;
  fromStatus: string | null;
  toStatus: string;
  actorUserId: number | null;
  actorName: string | null;
  notes: string | null;
  createdAt: string;
}

/** One field-level change (RG02, RG10). `field` = the backend's tracked field name. */
export interface MissionChange {
  id: number;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  actorUserId: number | null;
  actorName: string | null;
  createdAt: string;
}

export interface Mission {
  id: number;
  paysId: number | null;
  /** Pays de rattachement du collaborateur (libellé). */
  employeePaysName: string | null;
  employeeUserId: number;
  employeeName: string | null;
  /** Face of the employee: profile photo when there is one, else initials. */
  employeeProfileId?: number | null;
  employeePhotoUrl?: string | null;
  employeeGender?: string | null;
  employeeRoleName: string | null;
  createdBy: number;
  createdByName: string | null;

  title: string;
  details: string | null;
  startDate: string;
  endDate: string;
  durationDays: number;

  scope: MissionScope;
  destinationPaysId: number | null;
  countryLabel: string | null;
  city: string;
  /** « Ville, Pays », computed by the server. */
  destinationLabel: string | null;

  status: MissionStatus;
  decidedBy: number | null;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionReason: string | null;

  expenseStatus: MissionExpenseStatus | null;
  expenseCurrency: string | null;
  /** Sum of the lines — null when no line exists. */
  expenseTotal: number | null;
  expenseSubmittedBy: number | null;
  expenseSubmittedByName: string | null;
  expenseSubmittedAt: string | null;
  /** Reason of the last finance refusal. Detail only. */
  lastFinanceRefusal: string | null;
  financeDecidedBy: number | null;
  financeDecidedByName: string | null;
  financeDecidedAt: string | null;
  financeNotes: string | null;

  createdAt: string;
  updatedAt: string | null;

  /** Detail only (null / absent on lists). */
  expenseLines?: MissionExpenseLine[] | null;
  changes?: MissionChange[] | null;
  history?: MissionHistoryEntry[] | null;
}

/** Create and edit payload — `CreateMissionRequest`. */
export interface MissionPayload {
  employeeUserId: number;
  title: string;
  details: string | null;
  startDate: string;
  endDate: string;
  scope: MissionScope;
  destinationPaysId: number | null;
  countryLabel: string | null;
  city: string;
}

/** Filters of « Gestion des missions » / « Historique » / calendar (all optional). */
export interface MissionFilter {
  /** Navbar flags, `179,64`. */
  paysId?: string;
  employeeId?: number;
  scope?: MissionScope;
  from?: string;
  to?: string;
  status?: MissionStatus[];
}

export interface MissionCalendarEvent {
  id: number;
  title: string;
  startDate: string;
  endDate: string;
  scope: MissionScope;
  status: MissionStatus;
  city: string | null;
  countryLabel: string | null;
  destinationLabel: string | null;
  employeeUserId: number | null;
  employeeName: string | null;
  /** Face of the employee: profile photo when there is one, else initials. */
  employeeProfileId?: number | null;
  employeePhotoUrl?: string | null;
  employeeGender?: string | null;
  /** Postponed, waiting for a new validation (PENDING_VALIDATION with an RH decision). */
  postponed?: boolean;
}

export interface PostponeMissionPayload {
  startDate: string;
  endDate: string;
  reason: string;
}

export type MissionExpenseLinePayload = Omit<MissionExpenseLine, 'attachmentName' | 'hasAttachment'>;

export interface SaveMissionExpensesPayload {
  currency: string;
  lines: MissionExpenseLinePayload[];
}

/** One row under « Ville de destination » (GET /api/hr/missions/cities). */
export interface CitySuggestion {
  name: string;
  /** Region / state, to tell two cities of the same name apart; null when the provider has none. */
  region: string | null;
}

/** A pays of the group (`GET /api/hr/ref/pays`) — destination picker and labels. */
export interface MissionPaysOption {
  id: number;
  isoCode: string | null;
  frenchLabel: string | null;
}
