export interface RefDataItem {
  id: number;
  paysId?: number;
  code?: string;
  labelFr: string;
  labelEn: string;
  sortOrder?: number;
  isActive: boolean;
  swiftCode?: string;
  parentId?: number;
  /**
   * Grades only — the DEFAULT préavis in calendar days a negotiation starts from (V64).
   * `null`/absent means the grade has no default: show it as unset, never as 0. The figure
   * that actually applies to an employee is frozen on their contract, not here.
   */
  noticePeriodDays?: number | null;
}

/**
 * One selectable IANA timezone. `label` carries the offset that applies right now
 * ("Africa/Tunis (UTC+01:00)") — computed server-side for display; only `id` is persisted,
 * because an offset changes with DST while a zone id does not.
 */
export interface TimezoneOption {
  id: string;
  label: string;
  offsetSeconds: number;
}

/**
 * An entity and the clock its employees work on. A null `timezone` means the entity is
 * NOT configured and its pointage automation is disabled — surface it as a warning.
 */
export interface PaysTimezone {
  id: number;
  isoCode: string;
  frenchLabel: string;
  timezone: string | null;
  offsetLabel: string | null;
}

export interface CreateRefDataRequest {
  paysId?: number;
  code?: string;
  labelFr: string;
  labelEn?: string;
  sortOrder?: number;
  swiftCode?: string;
  parentId?: number;
  /** Grades only — default préavis in calendar days. */
  noticePeriodDays?: number | null;
}

/** A sub-expense of a mission expense type (Hébergement › Hôtel…), V157. */
export interface MissionExpenseSub {
  id: number;
  code: string;
  labelFr: string;
  labelEn: string;
  sortOrder?: number;
  isActive: boolean;
}

/** A mission expense type with its sub-expenses (Admin › Listes de référence, V156 / V157). */
export interface MissionExpenseType extends RefDataItem {
  subcategories: MissionExpenseSub[];
}

/** Add / edit form: the whole wanted sub-expense list, in order (one left out is deactivated). */
export interface SaveMissionExpenseTypeRequest {
  code?: string | null;
  labelFr: string;
  labelEn?: string | null;
  sortOrder?: number | null;
  subcategories: { id: number | null; labelFr: string; labelEn?: string | null }[];
}
