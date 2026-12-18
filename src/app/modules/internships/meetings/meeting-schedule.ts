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

/** Same day of the month as `first` (k months later), last day of the month when absent; wall-clock time kept. */
export function addMonthsClamped(first: Date, k: number): Date {
  const y = first.getFullYear(), m = first.getMonth() + k;
  const last = new Date(y, m + 1, 0).getDate();
  return new Date(y, m, Math.min(first.getDate(), last), first.getHours(), first.getMinutes());
}

function dayKey(d: Date): number { return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); }

/**
 * Preview of a planning — same rule as MeetingSchedule.java (WEEKLY +7 d, BIWEEKLY +14 d,
 * MONTHLY always from the 1st date, CUSTOM sorted without duplicates; up to the day `until`
 * included). Computed in the browser's time: the server recomputes it in the country's zone
 * and has the last word. Stops past MAX_MEETINGS + 1 (the screen then says « 60 at most »).
 */
export function previewSchedule(freq: MeetingFrequency, first: Date | null, until: Date, custom: Date[] = []): Date[] {
  if (freq === 'CUSTOM') {
    const seen = new Set<number>();
    return [...custom].filter(d => !seen.has(d.getTime()) && !!seen.add(d.getTime())).sort((a, b) => a.getTime() - b.getTime());
  }
  if (!first) return [];
  const out: Date[] = [];
  for (let k = 0; out.length <= MAX_MEETINGS; k++) {
    const d = freq === 'MONTHLY' ? addMonthsClamped(first, k)
      : new Date(first.getFullYear(), first.getMonth(), first.getDate() + k * (freq === 'WEEKLY' ? 7 : 14),
                 first.getHours(), first.getMinutes());
    if (dayKey(d) > dayKey(until)) break;
    out.push(d);
  }
  return out;
}

/** Screen-side checks of a planning (the server re-checks): i18n keys under INTERNSHIPS.MEETINGS. */
export function scheduleErrors(dates: Date[], startDay: Date, endDay: Date, now = new Date()): string[] {
  const errors: string[] = [];
  if (!dates.length) errors.push('INTERNSHIPS.MEETINGS.NO_DATE');
  if (dates.length > MAX_MEETINGS) errors.push('INTERNSHIPS.MEETINGS.TOO_MANY');
  if (dates.some(d => d.getTime() <= now.getTime())) errors.push('INTERNSHIPS.MEETINGS.IN_PAST');
  if (dates.some(d => dayKey(d) < dayKey(startDay))) errors.push('INTERNSHIPS.MEETINGS.BEFORE_START');
  if (dates.some(d => dayKey(d) > dayKey(endDay))) errors.push('INTERNSHIPS.MEETINGS.AFTER_END');
  return errors;
}

/** A local day + « HH:mm » → the instant (browser time). */
export function atTime(day: Date, hours: number, minutes: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), hours, minutes);
}

/** i18n key of a meeting's label: « Réunion de clôture » or « Réunion n° {{n}} ». */
export function meetingLabelKey(m: Pick<InternshipMeeting, 'isFinal'>): string {
  return m.isFinal ? 'INTERNSHIPS.MEETINGS.FINAL' : 'INTERNSHIPS.MEETINGS.NUMBER';
}
