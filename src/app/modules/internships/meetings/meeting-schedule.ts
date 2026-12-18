import type { BadgeVariant } from '@khalilrebhiitec/daf360';

import { InternshipMeeting, MeetingFrequency, MeetingStatus, MeetingSyncStatus } from '../internship.model';

/** Same bound as MeetingSchedule.MAX_MEETINGS (rh-service). */
export const MAX_MEETINGS = 60;
/** Durations offered (minutes) — the server accepts 15 to 480 (MeetingRules). */
export const DURATION_OPTIONS = [15, 30, 45, 60, 90, 120, 180];
/** Optional cancel reason — same bound as the internship reasons (InternRules.reason). */
export const CANCEL_REASON_MAX = 900;

export const MEETING_STATUS_VARIANTS: Record<MeetingStatus, BadgeVariant> = {
  PLANNED: 'info', POSTPONED: 'warning', DONE: 'success', CANCELLED: 'neutral',
};
export const SYNC_VARIANTS: Record<MeetingSyncStatus, BadgeVariant> = {
  OK: 'success', PENDING: 'info', FAILED: 'danger', DISABLED: 'neutral',
};

// ── Wall clock of the intern's country ──────────────────────────────────────
// A meeting is planned in the WALL-CLOCK time of the intern's country (InternshipClock.zone on the
// server): a weekly 10:00 meeting stays at 10:00 across a DST change. Wall-clock values are carried
// as « naive » Dates whose UTC fields ARE the wall clock (never read with local getters), and turned
// into real instants for one zone only when sent.

/** The browser's zone — fallback when the server gives none. */
export function browserZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/** A naive wall-clock value (month 1..12). */
export function naive(y: number, m: number, d: number, h = 0, min = 0): Date {
  return new Date(Date.UTC(y, m - 1, d, h, min));
}

/** A date picked in a picker (local fields) + « HH:mm » → the naive wall clock. */
export function atTime(day: Date, hours: number, minutes: number): Date {
  return naive(day.getFullYear(), day.getMonth() + 1, day.getDate(), hours, minutes);
}

const partsFormatters = new Map<string, Intl.DateTimeFormat>();
function partsFormatter(zone: string): Intl.DateTimeFormat {
  let f = partsFormatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    partsFormatters.set(zone, f);
  }
  return f;
}

/** The wall clock of `zone` at `instant`, as a naive Date. */
export function wallClockAt(instant: Date, zone: string): Date {
  const p: Record<string, number> = {};
  for (const x of partsFormatter(zone).formatToParts(instant)) if (x.type !== 'literal') p[x.type] = Number(x.value);
  return new Date(Date.UTC(p['year'], p['month'] - 1, p['day'], p['hour'] % 24, p['minute'], p['second']));
}

/** The instant at which `zone` shows the wall clock `wall` (a skipped DST time moves forward, like java.time). */
export function zonedInstant(wall: Date, zone: string): Date {
  const guess = wall.getTime();
  const offset1 = wallClockAt(new Date(guess), zone).getTime() - guess;
  let instant = guess - offset1;
  const offset2 = wallClockAt(new Date(instant), zone).getTime() - instant;
  if (offset2 !== offset1) instant = guess - offset2;
  return new Date(instant);
}

/** Today in `zone`, as a LOCAL Date (for a date picker's `minDate`). */
export function todayIn(zone: string, now = new Date()): Date {
  const w = wallClockAt(now, zone);
  return new Date(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate());
}

/** `yyyymmdd` of a naive wall clock. */
function dayKey(d: Date): number { return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); }
/** `yyyymmdd` of an ISO local date. */
function isoKey(iso: string): number { return Number(iso.slice(0, 10).replaceAll('-', '')); }

/** Same day of the month as `first` (k months later), last day of the month when absent; wall clock kept. */
export function addMonthsClamped(first: Date, k: number): Date {
  const y = first.getUTCFullYear(), m = first.getUTCMonth() + k;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(first.getUTCDate(), last), first.getUTCHours(), first.getUTCMinutes()));
}

/**
 * Preview of a planning, in naive wall clock — same rule as MeetingSchedule.java (WEEKLY +7 d,
 * BIWEEKLY +14 d, MONTHLY always from the 1st date, CUSTOM sorted without duplicates; up to the ISO
 * day `untilIso` included). Stops past MAX_MEETINGS + 1 (the screen then says « 60 at most »).
 */
export function previewSchedule(freq: MeetingFrequency, first: Date | null, untilIso: string, custom: Date[] = []): Date[] {
  if (freq === 'CUSTOM') {
    const seen = new Set<number>();
    return [...custom].filter(d => !seen.has(d.getTime()) && !!seen.add(d.getTime())).sort((a, b) => a.getTime() - b.getTime());
  }
  if (!first) return [];
  const until = isoKey(untilIso);
  const step = freq === 'WEEKLY' ? 7 : 14;
  const out: Date[] = [];
  for (let k = 0; out.length <= MAX_MEETINGS; k++) {
    const d = freq === 'MONTHLY' ? addMonthsClamped(first, k)
      : new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), first.getUTCDate() + k * step,
                          first.getUTCHours(), first.getUTCMinutes()));
    if (dayKey(d) > until) break;
    out.push(d);
  }
  return out;
}

/**
 * Screen-side checks of a planning (the server re-checks): days against the internship's ISO period,
 * « in the past » against the real instant in the country's zone. i18n keys under INTERNSHIPS.MEETINGS.
 */
export function scheduleErrors(walls: Date[], startIso: string, endIso: string, zone: string, now = new Date()): string[] {
  const errors: string[] = [];
  if (!walls.length) errors.push('INTERNSHIPS.MEETINGS.NO_DATE');
  if (walls.length > MAX_MEETINGS) errors.push('INTERNSHIPS.MEETINGS.TOO_MANY');
  if (walls.some(d => zonedInstant(d, zone).getTime() <= now.getTime())) errors.push('INTERNSHIPS.MEETINGS.IN_PAST');
  if (walls.some(d => dayKey(d) < isoKey(startIso))) errors.push('INTERNSHIPS.MEETINGS.BEFORE_START');
  if (walls.some(d => dayKey(d) > isoKey(endIso))) errors.push('INTERNSHIPS.MEETINGS.AFTER_END');
  return errors;
}

/** Date + time of an instant (ISO) in `zone`. */
export function formatInZone(iso: string | null, zone: string, locale = 'fr-FR'): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString(locale, {
    timeZone: zone, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

/** Date + time of a naive wall clock. */
export function formatWall(wall: Date, locale = 'fr-FR'): string {
  return formatInZone(wall.toISOString(), 'UTC', locale);
}

/** i18n key of a meeting's label: « Réunion de clôture » or « Réunion n° {{n}} ». */
export function meetingLabelKey(m: Pick<InternshipMeeting, 'isFinal'>): string {
  return m.isFinal ? 'INTERNSHIPS.MEETINGS.FINAL' : 'INTERNSHIPS.MEETINGS.NUMBER';
}
