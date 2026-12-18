import { BadgeVariant } from '@khalilrebhiitec/daf360';
import { TranslateService } from '@ngx-translate/core';
import { profilePhotoUrl } from '../../shared/utils/avatar.utils';

import {
  Mission, MissionExpenseCategory, MissionExpenseLine, MissionExpenseStatus, MissionHistoryEntry,
  MissionStatus,
} from './mission.model';

/**
 * Display helpers shared by the three RH mission screens — so none of them can disagree on
 * a badge colour, a label key or what a mission's destination reads like. Some formatters
 * (dates, amounts, error message) are also reused by the CDI conversion screens.
 *
 * Labels are NOT here: they are i18n keys resolved by the templates (`MISSIONS.STATUS.*`,
 * `MISSIONS.EXPENSE_STATUS.*`, …).
 */

// ── Statuts ───────────────────────────────────────────────────────────────────

/**
 * v3 statuses, plus the v1/v2 codes still found in `mission_status_history` for old
 * missions — labelled « (ancien circuit) », never shown raw.
 */
const STATUS_VARIANTS: Record<string, BadgeVariant> = {
  PENDING_VALIDATION: 'warning',
  VALIDATED:          'success',
  REFUSED:            'danger',
  COMPLETED:          'neutral',
  // Legacy (v1/v2) — history only.
  PENDING_HR:         'warning',
  PENDING_FINANCE:    'info',
  APPROVED:           'success',
  REJECTED_HR:        'danger',
  REJECTED_FINANCE:   'danger',
  CANCELLED:          'neutral',
};

export function statusVariant(status: string): BadgeVariant {
  return STATUS_VARIANTS[status] ?? 'neutral';
}

/** i18n key of a mission status label (legacy codes included, under `MISSIONS.STATUS`). */
export function statusKey(status: string): string {
  return `MISSIONS.STATUS.${status}`;
}

const EXPENSE_VARIANTS: Record<MissionExpenseStatus, BadgeVariant> = {
  DRAFT:             'neutral',
  PENDING_FINANCE:   'warning',
  FINANCE_VALIDATED: 'success',
};

export function expenseStatusVariant(status: MissionExpenseStatus | null | undefined): BadgeVariant {
  return status ? EXPENSE_VARIANTS[status] ?? 'neutral' : 'neutral';
}

/** i18n key of an expense status — `null` = « Non saisis ». */
export function expenseStatusKey(status: MissionExpenseStatus | string | null | undefined): string {
  return `MISSIONS.EXPENSE_STATUS.${status || 'NONE'}`;
}

/**
 * Label of an expense type in the current language: the type's own labels (Admin › Listes de
 * référence), else the code itself. English only when the UI is in English.
 */
export function categoryLabel(
  code: MissionExpenseCategory | null | undefined,
  labels: { labelFr?: string | null; labelEn?: string | null } | null | undefined,
  lang: string | null | undefined,
): string {
  if (!code) return '—';
  const label = lang?.startsWith('en') ? (labels?.labelEn || labels?.labelFr) : (labels?.labelFr || labels?.labelEn);
  return label || code;
}

export function scopeKey(scope: string): string {
  return `MISSIONS.SCOPE.${scope}`;
}

/**
 * `daf-entity-card`'s status slot has only three looks: grey `inactive`, warning
 * `pending`, green `active`. The four statuses collapse onto them; the precision stays in
 * the label.
 */
export function cardStatus(status: MissionStatus): 'active' | 'inactive' | 'pending' {
  if (status === 'VALIDATED') return 'active';
  if (status === 'PENDING_VALIDATION') return 'pending';
  return 'inactive';
}

/** The card has no danger variant: a refused mission turns its avatar tile red instead. */
export function cardBadgeBg(mission: Pick<Mission, 'status'>): string | undefined {
  return mission.status === 'REFUSED' ? 'bg-danger' : undefined;
}

/**
 * The event a history row stands for — the key under `MISSIONS.ACTIVITY.EVENTS`.
 *
 * - MISSION rows: `CREATED` (no previous status), `POSTPONED` (back to PENDING_VALIDATION
 *   from a status), otherwise the reached status (`VALIDATED`, `REFUSED`, `COMPLETED`).
 * - EXPENSES rows: `EXP_RETURNED` (finance refusal or postponement: PENDING_FINANCE → DRAFT),
 *   `EXP_REOPENED` (FINANCE_VALIDATED → DRAFT), otherwise `EXP_<reached status>`.
 * - Legacy v1/v2 rows keep their own code (`PENDING_HR`, `APPROVED`…), labelled
 *   « (ancien circuit) ».
 */
export function historyEventType(e: Pick<MissionHistoryEntry, 'kind' | 'fromStatus' | 'toStatus'>): string {
  if (e.kind === 'EXPENSES') {
    if (e.fromStatus === 'PENDING_FINANCE' && e.toStatus === 'DRAFT') return 'EXP_RETURNED';
    if (e.fromStatus === 'FINANCE_VALIDATED' && e.toStatus === 'DRAFT') return 'EXP_REOPENED';
    return `EXP_${e.toStatus}`;
  }
  if (!e.fromStatus) return 'CREATED';
  if (e.toStatus === 'PENDING_VALIDATION') return 'POSTPONED';
  return e.toStatus;
}

// ── Mission ───────────────────────────────────────────────────────────────────

/** Local calendar day as `yyyy-mm-dd` — compared to the missions' ISO dates as strings. */
export function todayIso(): string {
  return toIsoDay(new Date());
}

export function toIsoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Validated and still to come. */
export function isUpcoming(mission: Pick<Mission, 'status' | 'startDate'>, today = todayIso()): boolean {
  return mission.status === 'VALIDATED' && mission.startDate > today;
}

/** Still waiting for the RH decision although the departure date has passed. */
export function isLate(mission: Pick<Mission, 'status' | 'startDate'>, today = todayIso()): boolean {
  return mission.status === 'PENDING_VALIDATION' && mission.startDate < today;
}

/** Whole days between today and the departure. Negative once it has started. */
export function daysUntil(startIso: string, today = new Date()): number {
  const start = parseIsoDate(startIso);
  if (!start) return 0;
  return Math.round((start.getTime() - startOfDay(today).getTime()) / 86_400_000);
}

/** « Ville, Pays » — the server's label, else rebuilt from the fields. */
export function destination(m: Pick<Mission, 'destinationLabel' | 'city' | 'countryLabel'>): string {
  if (m.destinationLabel) return m.destinationLabel;
  return m.countryLabel ? `${m.city}, ${m.countryLabel}` : m.city;
}

/** Expenses may be written: mission validated / completed, and not waiting for finance (locked). */
export function expensesEditable(m: Pick<Mission, 'status' | 'expenseStatus'>): boolean {
  return (m.status === 'VALIDATED' || m.status === 'COMPLETED') && m.expenseStatus !== 'PENDING_FINANCE';
}

/** Live total of the editor — the server's `expenseTotal` is the same sum. */
export function sumLines(lines: Pick<MissionExpenseLine, 'amount'>[]): number {
  return lines.reduce((sum, l) => sum + (Number.isFinite(l.amount) ? l.amount : 0), 0);
}

/** Inclusive day count, from the dates alone — used before the server sends `durationDays`. */
export function durationDays(startIso: string, endIso: string): number {
  const start = parseIsoDate(startIso);
  const end = parseIsoDate(endIso);
  if (!start || !end) return 0;
  return Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
}

// ── Formatage ─────────────────────────────────────────────────────────────────

/**
 * The BCP-47 tag for the active UI language. Arabic falls back to French formatting
 * deliberately — `ar-*` would switch to Arabic-Indic digits, which nothing else does.
 */
export function localeOf(lang: string | null | undefined): string {
  return lang === 'en' ? 'en-GB' : 'fr-FR';
}

export function localeDate(iso: string | null, locale = 'fr-FR'): string {
  if (!iso) return '—';
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? parseIsoDate(iso) ?? new Date(iso) : new Date(iso);
  return isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString(locale, { day: '2-digit', month: 'short', year: 'numeric' });
}

export function localeDateTime(iso: string | null, locale = 'fr-FR'): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return isNaN(d.getTime())
    ? iso
    : d.toLocaleString(locale, {
        day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
      });
}

export function formatAmount(
  value: number | null | undefined,
  currency: string | null,
  locale = 'fr-FR',
): string {
  if (value === null || value === undefined) return '—';
  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 0, maximumFractionDigits: 3,
  }).format(value);
  return currency ? `${formatted} ${currency}` : formatted;
}

/**
 * The backend's own message when it sent one — it carries the useful detail (which dates
 * clash, why a transition is refused). Status-specific fallbacks otherwise.
 */
export function errorMessage(err: unknown, translate: TranslateService): string {
  const e = err as { status?: number; error?: { detail?: string; message?: string } | null } | null;
  // rh-service answers with a Spring ProblemDetail: the readable text is `detail`.
  const body = e?.error && typeof e.error === 'object' ? e.error : null;
  const text = body?.detail ?? body?.message;
  if (text) return text;
  if (e?.status === 404) return translate.instant('MISSIONS.COMMON.ERROR_404');
  if (e?.status === 403) return translate.instant('MISSIONS.COMMON.ERROR_403');
  return translate.instant('MISSIONS.COMMON.ERROR');
}

/**
 * Same as {@link errorMessage} for a `responseType: 'blob'` request, whose error body is a
 * Blob: its text is read and parsed as the ProblemDetail JSON.
 */
export async function blobErrorMessage(err: unknown, translate: TranslateService): Promise<string> {
  const e = err as { status?: number; error?: unknown } | null;
  if (e?.error instanceof Blob) {
    try {
      const body = JSON.parse(await e.error.text()) as { detail?: string; message?: string };
      return errorMessage({ status: e.status, error: body }, translate);
    } catch {
      return errorMessage({ status: e.status }, translate);
    }
  }
  return errorMessage(err, translate);
}

export function initialsOf(fullName: string | null): string {
  const parts = (fullName ?? '').trim().split(/\s+/);
  const from = (parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '');
  return from ? from.toUpperCase() : '—';
}

/**
 * `YYYY-MM-DD` as a LOCAL date. `new Date('2026-08-21')` is parsed as UTC midnight, which
 * renders (and compares) as the previous day west of Greenwich.
 */
export function parseIsoDate(iso: string | null): Date | undefined {
  if (!iso) return undefined;
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return undefined;
  const date = new Date(y, m - 1, d);
  return isNaN(date.getTime()) ? undefined : date;
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

// ── Filtres de liste ──────────────────────────────────────────────────────────

/** True when the mission's period overlaps the picked range; no range = no filter. */
export function matchesPeriod(mission: Pick<Mission, 'startDate' | 'endDate'>, range: Date[] | null): boolean {
  if (!range?.length) return true;
  const from = startOfDay(range[0]);
  const to = startOfDay(range[1] ?? range[0]);
  const start = parseIsoDate(mission.startDate);
  const end = parseIsoDate(mission.endDate) ?? start;
  if (!start || !end) return true;
  return start.getTime() <= to.getTime() && end.getTime() >= from.getTime();
}

/** One option per distinct value found in the list, sorted by label. */
function distinctOptions<T>(
  items: T[],
  pick: (m: T) => { value: string; label: string } | null,
): { value: string; label: string }[] {
  const byValue = new Map<string, string>();
  for (const m of items) {
    const opt = pick(m);
    if (opt && !byValue.has(opt.value)) byValue.set(opt.value, opt.label);
  }
  return [...byValue].map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** The employees present in the list (plus, optionally, the eligible ones). */
export function employeeOptions(
  missions: Pick<Mission, 'employeeUserId' | 'employeeName'>[],
  extra: { id: number; fullName: string }[] = [],
): { value: string; label: string }[] {
  const all = [
    ...missions.map(m => ({ id: m.employeeUserId, name: m.employeeName || `#${m.employeeUserId}` })),
    ...extra.map(e => ({ id: e.id, name: e.fullName })),
  ];
  return distinctOptions(all, e => ({ value: String(e.id), label: e.name }));
}

/** The employee's profile photo (small variant), or undefined: avatars then show the initials. */
export function missionPhoto(m: { employeeProfileId?: number | null; employeePhotoUrl?: string | null }): string | undefined {
  return profilePhotoUrl(m.employeeProfileId, m.employeePhotoUrl, 'sm') ?? undefined;
}
