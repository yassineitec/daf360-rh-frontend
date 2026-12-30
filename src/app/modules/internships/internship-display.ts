import { BadgeVariant } from '@khalilrebhiitec/daf360';

import { InternshipStatus } from './internship.model';

/**
 * Display helpers shared by the « Stages » screens. The generic formatters (dates, amounts,
 * ProblemDetail error message) are the missions' ones, re-exported — never copied.
 */
export {
  errorMessage, blobErrorMessage, parseIsoDate, toIsoDay, todayIso, localeDate, localeDateTime, localeOf,
  formatAmount, initialsOf,
} from '../missions/mission-display';

export const STATUS_VARIANTS: Record<InternshipStatus, BadgeVariant> = {
  PREPARATION: 'info',
  IN_PROGRESS: 'success',
  COMPLETED: 'neutral',
  SUSPENDED: 'warning',
  CANCELLED: 'danger',
};

/** Bar / dot colour of a status (planning timeline, legend, dashboard). */
export const STATUS_COLORS: Record<InternshipStatus, string> = {
  PREPARATION: 'bg-info',
  IN_PROGRESS: 'bg-success',
  COMPLETED: 'bg-outline',
  SUSPENDED: 'bg-warning',
  CANCELLED: 'bg-danger',
};

/** Order of the « Par statut » columns (§4.4). */
export const PLANNING_COLUMN_ORDER: InternshipStatus[] = ['PREPARATION', 'IN_PROGRESS', 'SUSPENDED', 'COMPLETED', 'CANCELLED'];

export function statusVariant(status: InternshipStatus | null | undefined): BadgeVariant {
  return status ? STATUS_VARIANTS[status] ?? 'neutral' : 'neutral';
}

export function statusKey(status: InternshipStatus | string | null | undefined): string {
  return `INTERNSHIPS.STATUS.${status || 'NONE'}`;
}

/** « Prénom Nom ». */
export function fullName(first: string | null | undefined, last: string | null | undefined): string {
  return [first, last].map(s => (s ?? '').trim()).filter(Boolean).join(' ');
}

/** « 820 o », « 12 Ko », « 1,2 Mo » (French units, the server's limit reads « 10 Mo »). */
export function formatSize(bytes: number | null | undefined, locale = 'fr-FR'): string {
  const b = Number(bytes ?? 0);
  const en = locale.startsWith('en');
  if (b < 1024) return `${b} ${en ? 'B' : 'o'}`;
  const fmt = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n);
  if (b < 1024 * 1024) return `${fmt(b / 1024)} ${en ? 'KB' : 'Ko'}`;
  return `${fmt(b / (1024 * 1024))} ${en ? 'MB' : 'Mo'}`;
}

/** rh-service InternDocumentStore: 10 Mo, pdf/jpg/png/doc/docx. */
export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const DOCUMENT_ACCEPT = '.pdf,.jpg,.jpeg,.png,.doc,.docx';

export function acceptedDocument(name: string): boolean {
  return /\.(pdf|jpe?g|png|docx?)$/i.test(name);
}

/** University year in progress: September switches to the next one (« 2026-2027 »). */
export function currentAcademicYear(today = new Date()): string {
  const y = today.getMonth() >= 8 ? today.getFullYear() : today.getFullYear() - 1;
  return `${y}-${y + 1}`;
}

/** Choices of the « Année universitaire » select: current − 1 to current + 2. */
export function academicYearOptions(today = new Date()): string[] {
  const start = Number(currentAcademicYear(today).slice(0, 4));
  return [-1, 0, 1, 2].map(d => `${start + d}-${start + d + 1}`);
}

/** Same rules as rh-service InternRules (email, academic year). */
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const ACADEMIC_YEAR_PATTERN = /^(\d{4})-(\d{4})$/;

export function validAcademicYear(value: string | null | undefined): boolean {
  const m = ACADEMIC_YEAR_PATTERN.exec((value ?? '').trim());
  return !!m && Number(m[2]) === Number(m[1]) + 1;
}

/** rh-service limits (InternRules). */
export const REASON_MAX = 900;
export const APPRAISAL_MAX = 4000;

/** Absolute links of the module (the RH remote is mounted under `/rh`, like the missions). */
export const STAGES_BASE = '/rh/stages';
export function dossierLink(internId: number): (string | number)[] {
  return [STAGES_BASE, 'stagiaires', internId];
}

/** A screen-side check failure: an i18n key, `params.field` = a key under `INTERNSHIPS.FORM`. */
export interface FormError { key: string; params?: { field?: string } & Record<string, unknown>; }

export function translateErrors(errors: FormError[], t: (key: string, params?: object) => string): string[] {
  return errors.map(e => t(e.key, e.params?.field ? { ...e.params, field: t(`INTERNSHIPS.FORM.${e.params.field}`) } : e.params));
}

/**
 * Department filter options: only the departments of the navbar flags (`179,64`; none = the
 * whole scope). When they span several countries, the country id disambiguates same-named ones.
 */
export function departmentFilterOptions(
  departments: { id: number; paysId?: number; labelFr: string; labelEn: string }[],
  headerPays: string | undefined,
  label: (d: { labelFr: string; labelEn: string }) => string,
  paysName: (paysId: number) => string | null = () => null,
): { value: string; label: string }[] {
  const flags = headerPays ? headerPays.split(',') : null;
  const kept = departments.filter(d => !flags || (d.paysId != null && flags.includes(String(d.paysId))));
  const several = new Set(kept.map(d => d.paysId)).size > 1;
  return kept.map(d => ({
    value: String(d.id),
    label: several && d.paysId != null ? `${label(d)} (${paysName(d.paysId) ?? '#' + d.paysId})` : label(d),   // '#id' only if the name is unknown
  })).sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * Valeur d'un filtre à choix multiple (2026-12-29) en tableau propre : lit aussi une chaîne seule
 * (ancien état mémorisé, ou `daf-filter` qui renvoie parfois une chaîne).
 */
export function many(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string' && x !== '');
  return typeof v === 'string' && v !== '' ? [v] : [];
}

/** Identifiants cochés d'un filtre multiple, en nombres (les valeurs illisibles sont ignorées). */
export function manyIds(v: unknown): number[] {
  return many(v).map(Number).filter(n => Number.isFinite(n) && n > 0);
}
