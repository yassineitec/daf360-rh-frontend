import {
  ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  AvatarComponent, ChipGroupComponent, SkeletonComponent, deriveInitials,
} from '@khalilrebhiitec/daf360';
import type { ChipOption } from '@khalilrebhiitec/daf360';

import { MissionCalendarEvent, MissionScope, MissionStatus } from './mission.model';
import { durationDays, localeDate, localeOf, statusKey, toIsoDay } from './mission-display';
import { EmptyStateComponent } from '../../shared/empty-state.component';
import { profilePhotoUrl } from '../../shared/utils/avatar.utils';

/** Tooltip line separator. */
const NEWLINE = String.fromCharCode(10);

/** Entries a closed day shows before « + N autres ». */
const MAX_PER_DAY = 3;

/**
 * Look of a status: icon (the calendar says the status with it, no text) and the lib's theme
 * token — the same mapping as the status badges of the cards and the table (`statusVariant`:
 * warning / success / neutral / danger), so a mission has one colour on every view.
 */
interface StatusLook {
  status: MissionStatus;
  icon: string;
  /** Accent (status icon, type icon, « Consulter ») — the card's. */
  color: string;
  /** Tailwind literal for the avatar tile (`daf-avatar` badgeBg) — whole class names only. */
  avatarBg: string;
  /** Exact surfaces of the mock-up: the card (first day) and the bar (the period). */
  card: Tone;
  bar: Tone;
}

/** Background, border, accent (icons) and text colour of one surface. */
interface Tone {
  bg: string;
  border: string;
  accent: string;
  text: string;
}

/**
 * ORDER MATTERS for the status filters (COMPLETED has no filter). Colours of the mock-up:
 * pending = yellow; validated (« En cours ») = lavender; refused / postponed = pink; completed = grey.
 */
const STATUS_LOOKS: StatusLook[] = [
  { status: 'PENDING_VALIDATION', icon: 'hourglass_top', color: '#b45309', avatarBg: 'bg-[#d97706]',
    card: { bg: '#fffbeb', border: '#fde68a', accent: '#b45309', text: '#78350f' },
    bar:  { bg: '#fef3c7', border: '#f6c945', accent: '#b45309', text: '#1f2937' } },
  { status: 'VALIDATED',          icon: 'check_circle',  color: '#4f46e5', avatarBg: 'bg-[#4f46e5]',
    card: { bg: '#eef2ff', border: '#c7d2fe', accent: '#4f46e5', text: '#3730a3' },
    bar:  { bg: '#e0e7ff', border: '#c7d2fe', accent: '#4f46e5', text: '#1f2937' } },
  { status: 'COMPLETED',          icon: 'task_alt',      color: '#6b7280', avatarBg: 'bg-[#6b7280]',
    card: { bg: '#f3f4f6', border: '#e5e7eb', accent: '#6b7280', text: '#374151' },
    bar:  { bg: '#e5e7eb', border: '#d1d5db', accent: '#6b7280', text: '#1f2937' } },
  { status: 'REFUSED',            icon: 'cancel',        color: '#e11d48', avatarBg: 'bg-[#e11d48]',
    card: { bg: '#fff1f2', border: '#fecdd3', accent: '#e11d48', text: '#9f1239' },
    bar:  { bg: '#ffe4e6', border: '#fda4af', accent: '#e11d48', text: '#1f2937' } },
];

/**
 * A postponed mission waiting for a new validation: red like a refusal, with the « reporté »
 * icon. Its chip is « Refusée / Reportée » (key REFUSED), not « En attente ».
 */
const POSTPONED_LOOK: StatusLook = { ...STATUS_LOOKS[3], icon: 'event_repeat' };

/** The chip that shows / hides an event: refused and postponed missions share « Refusée / Reportée ». */
export function chipOf(ev: Pick<MissionCalendarEvent, 'status' | 'postponed'>): MissionStatus {
  return ev.postponed || ev.status === 'REFUSED' ? 'REFUSED' : ev.status;
}

/** Wording of the calendar where it differs from the status label of the other screens. */
const CALENDAR_STATUS_KEYS: Partial<Record<MissionStatus, string>> = {
  PENDING_VALIDATION: 'MISSIONS.CALENDAR.STATUS_PENDING',
  VALIDATED: 'MISSIONS.CALENDAR.STATUS_VALIDATED',
};

/** Icon of a mission type. */
const SCOPE_ICONS: Record<MissionScope, string> = {
  NATIONAL: 'directions_car',
  INTERNATIONAL: 'flight_takeoff',
};

/**
 * What a day shows for one mission: the full card on its first day (or on the 1st of the
 * month when it started before), a thin ribbon on the days after.
 */
export type DayEntryKind = 'card' | 'ribbon';

export interface DayEntry {
  kind: DayEntryKind;
  event: MissionCalendarEvent;
}

interface ShownEntry extends DayEntry {
  icon: string;
  look: StatusLook;
  short: string;
  /** Return date, in the UI language (shown on the open card). */
  endLabel: string;
  /** Profile photo (small variant), or undefined: the avatar then shows the initials. */
  photo: string | undefined;
  where: string;
  days: number;
  statusLabel: string;
  tooltip: string;
  /** The mission goes on the next day (the ribbon's right end stays open). */
  continues: boolean;
}

/**
 * One mission's bar in one week: from its first to its last day inside the week (and the
 * month), on a lane of its own so bars never overlap — as one continuous strip.
 */
interface WeekBar {
  entry: ShownEntry;
  /** 1-based grid column of the first day, and the number of days covered. */
  col: number;
  span: number;
  /** 0-based lane (row under the cards). */
  lane: number;
  /** Starts before / ends after this week: that end stays square. */
  fromBefore: boolean;
  goesOn: boolean;
  /** « 15–19 déc. » — the whole mission, in the UI language. */
  period: string;
  /** « National » / « International ». */
  scopeLabel: string;
}

interface CalendarWeek {
  days: CalendarDay[];
  bars: WeekBar[];
  lanes: number;
}

interface CalendarDay {
  iso: string;
  day: number;
  inMonth: boolean;
  today: boolean;
  entries: ShownEntry[];
}

/** First day shown (Monday on or before the 1st) and last day shown (Sunday on or after the last). */
export function calendarRange(month: Date): { from: Date; to: Date } {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const from = addDays(first, -((first.getDay() + 6) % 7));
  const to = addDays(last, 6 - ((last.getDay() + 6) % 7));
  return { from, to };
}

/** The missions running on `iso` (first and last day included), by start date then name. */
export function missionsOnDay(iso: string, events: MissionCalendarEvent[]): MissionCalendarEvent[] {
  return events
    .filter(e => e.startDate <= iso && iso <= e.endDate)
    .sort((a, b) => a.startDate.localeCompare(b.startDate)
      || (a.employeeName ?? '').localeCompare(b.employeeName ?? ''));
}

/**
 * The entries of one day of the month starting on `monthFirstIso`: a card where the mission
 * starts — or on the 1st when it started earlier, so every mission of the month has its card
 * — and a ribbon on its other days. Cards first (what starts today), then ribbons.
 */
export function dayEntries(iso: string, monthFirstIso: string, events: MissionCalendarEvent[]): DayEntry[] {
  const entries = missionsOnDay(iso, events).map<DayEntry>(event => ({
    kind: event.startDate === iso || (iso === monthFirstIso && event.startDate < iso) ? 'card' : 'ribbon',
    event,
  }));
  return [...entries.filter(e => e.kind === 'card'), ...entries.filter(e => e.kind === 'ribbon')];
}

/** « Abir AYACHI » → « Abir A. », « Wissem BEN SALAH » → « Wissem B. S. ». */
export function shortName(full: string | null | undefined): string {
  const words = (full ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '—';
  const [first, ...rest] = words;
  return [first, ...rest.map(w => w.charAt(0).toUpperCase() + '.')].join(' ');
}

/** « 15–19 déc. », « 28 déc. – 3 janv. » — the whole mission, short, in the UI language. */
export function periodLabel(startIso: string, endIso: string, locale: string): string {
  const d = (iso: string) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  const a = d(startIso), b = d(endIso);
  const fmt = (x: Date, o: Intl.DateTimeFormatOptions) => x.toLocaleDateString(locale, o);
  if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) {
    return startIso === endIso
      ? fmt(b, { day: 'numeric', month: 'short' })
      : a.getDate() + '–' + fmt(b, { day: 'numeric', month: 'short' });
  }
  return fmt(a, { day: 'numeric', month: 'short' }) + ' – ' + fmt(b, { day: 'numeric', month: 'short' });
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/**
 * Month grid of « Gestion des missions » (§3.4).
 *
 * Seven columns, Monday → Sunday. A mission is a card on its first day (objet + status icon,
 * opened in place by a click: employee, destination, return date, « Consulter » → drawer) and,
 * under the days of each week, a bar from its first to its last day (type icon, name,
 * National / International, dates, status icon) packed on lanes like a planning. Refused
 * missions keep their card only. A day shows {@link MAX_PER_DAY} cards, then « + N autres ».
 * The status pills hide / show a status.
 *
 * Stateless towards the page: it owns the month and the events, this draws, filters by the
 * pills and emits.
 */
@Component({
  selector: 'rh-missions-calendar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EmptyStateComponent, AvatarComponent, ChipGroupComponent, SkeletonComponent, TranslatePipe],
  host: { class: 'block' },
  styles: [`
    .cal-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
    .cal-today-num {
      display: inline-flex; align-items: center; justify-content: center;
      min-width: 22px; height: 22px; padding: 0 6px; border-radius: 999px;
      background: var(--color-teal, #2D5D6E); color: #fff; font-weight: 700;
    }

    .cal-card {
      display: flex; flex-direction: column; gap: 6px; width: 100%; text-align: left;
      padding: 7px 8px; border-radius: 10px;
      border: 1px solid var(--ev-border); background: var(--ev-bg); cursor: pointer;
      box-shadow: 0 1px 2px rgba(16,24,40,.06), 0 1px 3px rgba(16,24,40,.06);
      transition: box-shadow .15s ease, transform .15s ease;
    }
    /* Type icon (avion / voiture): thin outline, whatever the weight of the text around it
       (the open ribbon is bold, and font-weight drives the icon font's weight axis). */
    .cal-type-icon { font-weight: 300 !important; font-variation-settings: 'FILL' 0, 'wght' 300, 'GRAD' -25, 'opsz' 20 !important; }
    .cal-detail-btn {
      display: inline-flex; align-self: flex-end; align-items: center; gap: 2px; margin-top: 2px;
      padding: 2px 8px; border: 0; border-radius: 999px; cursor: pointer;
      font-size: 10px; font-weight: 700; color: var(--ev-color);
      background: color-mix(in srgb, var(--ev-color) 14%, white);
    }
    .cal-detail-btn:hover { background: color-mix(in srgb, var(--ev-color) 24%, white); }
    .cal-card--open { box-shadow: 0 0 0 2px var(--ev-color), 0 4px 10px rgba(16,24,40,.10); }
    .cal-card:hover { box-shadow: 0 4px 10px rgba(16,24,40,.10); transform: translateY(-1px); }
    .cal-card:focus-visible { outline: 2px solid var(--ev-color); outline-offset: 1px; }
    .cal-card-title {
      font-size: 12px; font-weight: 600; line-height: 1.3; color: var(--ev-text, #1d2b3e);
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
    }
    /* Card sizes: the objet at 12px, everything else (name, destination, return date,
       duration, « Consulter ») and the icons at 10px. Component styles, not Tailwind
       utilities, so the sizes hold in the remote's own stylesheet. */
    .cal-card-name { font-size: 10px; font-weight: 500; line-height: 1.3; color: var(--color-on-surface, #1d2b3e); }
    .cal-card-meta {
      display: flex; min-width: 0; align-items: center; gap: 4px;
      font-size: 10px; line-height: 1.3; color: var(--color-on-surface-variant, #44474e);
    }
    .cal-card-meta > span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cal-card-meta .material-symbols-outlined, .cal-detail-btn .material-symbols-outlined {
      font-size: 10px !important; line-height: 1;
    }
    .cal-status {
      flex-shrink: 0; font-size: 17px !important; line-height: 1; color: var(--ev-color);
      font-variation-settings: 'FILL' 1;
    }
    .cal-days {
      flex-shrink: 0; padding: 1px 6px; border-radius: 999px; font-size: 10px; font-weight: 700;
      color: var(--ev-color); background: color-mix(in srgb, var(--ev-color) 14%, white);
    }

    /* Week grid: 7 columns; rows = the days, then the lanes of bars (template-rows inline). */
    .cal-week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); position: relative; }
    .cal-col { grid-row: 1 / -1; }
    .cal-week > .cal-cell { grid-row: 1; min-height: 92px; position: relative; z-index: 1; }

    /* A mission's period: one strip across its days, tinted and bordered in its status colour. */
    .cal-bar {
      position: relative; z-index: 1; display: flex; align-items: center; gap: 6px; min-width: 0;
      margin: 2px 4px; padding: 0 8px; border-radius: 6px; cursor: pointer; text-align: left;
      border: 1px solid var(--ev-border); background: var(--ev-bg);
      white-space: nowrap; overflow: hidden;
    }
    .cal-bar:hover { filter: brightness(.97); }
    .cal-bar:focus-visible { outline: 2px solid var(--ev-color); outline-offset: 1px; }
    /* The mission opened (in place or in the drawer): a deeper tint. */
    .cal-bar--active { box-shadow: inset 0 0 0 1px var(--ev-color); filter: brightness(.95); }
    /* Begun last week / going on next week: that end runs into the edge, square. */
    .cal-bar--from-before { margin-left: 0; border-left-width: 0; border-top-left-radius: 0; border-bottom-left-radius: 0; }
    .cal-bar--goes-on { margin-right: 0; border-right-width: 0; border-top-right-radius: 0; border-bottom-right-radius: 0; }
    .cal-bar-icon { font-size: 14px !important; line-height: 1; color: var(--ev-color); }
    .cal-bar-name { font-size: 10px; font-weight: 600; color: var(--ev-text, #1d2b3e); flex-shrink: 0; }
    .cal-bar-meta { font-size: 9.5px; color: var(--ev-color); overflow: hidden; text-overflow: ellipsis; min-width: 0; }
    .cal-bar-status { margin-left: auto; flex-shrink: 0; font-size: 13px !important; line-height: 1; color: var(--ev-color); font-variation-settings: 'FILL' 1; }


    /* Header: ‹ month › box and « Aujourd'hui », bordered, white. */
    .cal-nav {
      display: inline-flex; align-items: center; gap: 4px; padding: 3px;
      border: 1px solid var(--color-outline-variant, #c4c6cd); border-radius: 10px; background: #fff;
    }
    .cal-nav-btn {
      display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px;
      border: 0; border-radius: 8px; background: transparent; cursor: pointer; color: var(--color-on-surface, #1d2b3e);
    }
    .cal-nav-btn:hover { background: var(--color-surface-container-low, #f3f4f6); }
    .cal-nav-btn .material-symbols-outlined { font-size: 20px; }
    .cal-nav-month {
      min-width: 140px; margin: 0; text-align: center;
      font-size: 15px; font-weight: 700; color: var(--color-on-surface, #1d2b3e);
    }
    .cal-today-btn {
      height: 38px; padding: 0 14px; border-radius: 10px; cursor: pointer; background: #fff;
      border: 1px solid var(--color-outline-variant, #c4c6cd);
      font-size: 13px; font-weight: 600; color: var(--color-on-surface, #1d2b3e);
    }
    .cal-today-btn:hover { background: var(--color-surface-container-low, #f3f4f6); }

    /* Filters restyled from daf-chip-group's markup (a .flex-wrap row of <button>,
       "bg-tertiary-container" when selected); if the lib changes it, the chips fall back to the
       lib's own look — nothing breaks. */
    .seg-chips ::ng-deep .flex-wrap { gap: 2px !important; padding: 3px; border-radius: 10px; }
    .seg-chips ::ng-deep button {
      border: 1.5px solid transparent !important; border-radius: 8px !important;
      padding: 5px 12px !important; gap: 6px !important;
      background: transparent !important; box-shadow: none !important;
      font-size: 13px !important; font-weight: 500 !important;
      color: var(--color-on-surface-variant, #44474e) !important;
    }
    .seg-chips ::ng-deep button:hover { color: var(--color-on-surface, #1d2b3e) !important; }
    .seg-chips ::ng-deep button .material-symbols-outlined { display: none; }

    /* Status: one choice (« Tous » or a status) on a light grey track; the chosen one white,
       outlined in dark. */
    .seg-status ::ng-deep .flex-wrap { background: var(--color-surface-container-low, #f1f3f5); }
    .seg-status ::ng-deep button.bg-tertiary-container {
      background: #fff !important; font-weight: 600 !important;
      color: var(--color-on-surface, #1d2b3e) !important;
      border-color: var(--color-on-surface, #1d2b3e) !important;
    }

    /* Type: white, outlined group; the types shown in dark, a type switched off in light grey. */
    .seg-scope ::ng-deep .flex-wrap { background: #fff; border: 1px solid var(--color-outline-variant, #e2e4e8); }
    .seg-scope ::ng-deep button { color: var(--color-outline, #9ca3af) !important; }
    .seg-scope ::ng-deep button.bg-tertiary-container {
      color: var(--color-on-surface, #1d2b3e) !important; font-weight: 600 !important;
    }
    .seg-scope ::ng-deep button .material-symbols-outlined { display: inline-block; font-size: 16px !important; }
  `],
  template: `
    <div class="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-sm">

      <!-- Header: ‹ month › · Aujourd'hui · count (left) — status and type filters (right),
           plain segmented controls (no colours). -->
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-2">
          <div class="cal-nav">
            <button type="button" class="cal-nav-btn"
                    [attr.aria-label]="'MISSIONS.CALENDAR.PREV' | translate" [title]="'MISSIONS.CALENDAR.PREV' | translate"
                    (click)="shift(-1)">
              <span class="material-symbols-outlined">chevron_left</span>
            </button>
            <h2 class="cal-nav-month capitalize">{{ monthLabel() }}</h2>
            <button type="button" class="cal-nav-btn"
                    [attr.aria-label]="'MISSIONS.CALENDAR.NEXT' | translate" [title]="'MISSIONS.CALENDAR.NEXT' | translate"
                    (click)="shift(1)">
              <span class="material-symbols-outlined">chevron_right</span>
            </button>
          </div>
          <button type="button" class="cal-today-btn" (click)="goToday()">{{ 'MISSIONS.CALENDAR.TODAY' | translate }}</button>
          <span class="ml-1 text-[13px] font-semibold text-teal">{{ 'MISSIONS.CALENDAR.COUNT' | translate:{ count: monthCount() } }}</span>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <!-- Status filter: « Tous » (default) or one status. -->
          <daf-chip-group class="seg-chips seg-status"
            [options]="statusChips()"
            [config]="{ multiple: false }"
            [selected]="[statusFilter()]"
            (selectedChange)="onStatusChips($event)" />
          <!-- Type filter: Nationale / Internationale (both by default), with their icon. -->
          <daf-chip-group class="seg-chips seg-scope"
            [options]="scopeChips()"
            [config]="{ multiple: true }"
            [selected]="scopeList()"
            (selectedChange)="onScopeChips($event)" />
        </div>
      </div>

      <!-- Month grid -->
      <div class="overflow-hidden rounded-xl border border-outline-variant/40">
        <div class="cal-grid border-b border-outline-variant/40 bg-surface-container-low">
          @for (d of weekdayLabels(); track $index) {
            <div class="py-2 text-center text-[12px] font-semibold capitalize text-on-surface-variant">{{ d }}</div>
          }
        </div>

        @if (loading()) {
          <div class="p-4"><daf-skeleton variant="block" radius="xl" width="100%" height="420px" /></div>
        } @else {
          @for (week of weeks(); track week.days[0].iso) {
            <!-- One grid per week: row 1 = the days (number + cards), then one row per lane of
                 bars; the 7 column fillers span every row so the day borders run through. -->
            <div class="cal-week border-b border-outline-variant/30 last:border-b-0"
                 [style.grid-template-rows]="'auto' + (week.lanes ? ' repeat(' + week.lanes + ', 26px)' : '') + ' 10px'">
              @for (day of week.days; track day.iso; let c = $index) {
                <div class="cal-col border-outline-variant/30"
                     [class.border-r]="c < 6"
                     [class.bg-surface-container-low]="!day.inMonth"
                     [style.grid-column]="c + 1"></div>
              }
              @for (day of week.days; track day.iso; let c = $index) {
                <div class="cal-cell flex min-w-0 flex-col gap-1.5 px-2 pb-1 pt-1.5" [style.grid-column]="c + 1">
                  <div class="flex justify-end text-[12px]"
                       [class.text-outline]="!day.inMonth"
                       [class.text-on-surface]="day.inMonth">
                    <span [class.cal-today-num]="day.today">{{ day.day }}</span>
                  </div>

                  @for (e of visibleEntries(day); track e.event.id) {
                    <!-- Closed by default (objet + status). 1st click opens it in place (details +
                         « Consulter »), « Consulter » opens the drawer; a click on an open card closes it. -->
                    <div class="cal-card" role="button" tabindex="0"
                            [class.cal-card--open]="isOpenMission(e.event.id)"
                            [attr.aria-expanded]="isOpenMission(e.event.id)"
                            [style.--ev-color]="e.look.card.accent"
                            [style.--ev-bg]="e.look.card.bg"
                            [style.--ev-border]="e.look.card.border"
                            [style.--ev-text]="e.look.card.text"
                            [title]="e.tooltip"
                            (click)="toggleMission(e.event.id)"
                            (keydown.enter)="toggleMission(e.event.id)"
                            (keydown.space)="$event.preventDefault(); toggleMission(e.event.id)">
                      <span class="flex items-start gap-1.5">
                        <span class="cal-card-title min-w-0 flex-1">{{ e.event.title }}</span>
                        <span class="material-symbols-outlined cal-status" [attr.aria-label]="e.statusLabel" role="img">{{ e.look.icon }}</span>
                      </span>
                      @if (isOpenMission(e.event.id)) {
                      <span class="flex min-w-0 items-center gap-1.5">
                        <daf-avatar size="xs" [data]="{ name: e.event.employeeName || '—', avatarUrl: e.photo }"
                                    [badgeBg]="e.look.avatarBg" [showTooltip]="false" />
                        <span class="cal-card-name truncate">{{ e.short }}</span>
                        <span class="cal-days ml-auto">{{ 'MISSIONS.CALENDAR.DAYS' | translate:{ days: e.days } }}</span>
                      </span>
                      @if (e.where) {
                        <span class="cal-card-meta">
                          <span class="material-symbols-outlined cal-type-icon" [style.color]="e.look.color">{{ e.icon }}</span>
                          <span class="truncate">{{ e.where }}</span>
                        </span>
                      }
                      <span class="cal-card-meta">
                        <span class="material-symbols-outlined" [style.color]="e.look.color">event</span>
                        <span class="truncate">{{ 'MISSIONS.CALENDAR.END_ON' | translate:{ date: e.endLabel } }}</span>
                      </span>
                      <button type="button" class="cal-detail-btn"
                              (click)="$event.stopPropagation(); openMission.emit(e.event.id)"
                              (keydown.enter)="$event.stopPropagation()">
                        <span>{{ 'MISSIONS.ACTIONS.VIEW' | translate }}</span>
                        <span class="material-symbols-outlined">arrow_forward</span>
                      </button>
                      }
                    </div>
                  }

                  @if (day.entries.length > maxPerDay) {
                    <button type="button"
                            class="self-start rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-primary hover:bg-primary/5"
                            (click)="toggleDay(day)">
                      @if (isOpen(day)) {
                        {{ 'MISSIONS.CALENDAR.LESS' | translate }}
                      } @else {
                        {{ 'MISSIONS.CALENDAR.MORE' | translate:{ count: day.entries.length - maxPerDay } }}
                      }
                    </button>
                  }
                </div>
              }

              <!-- The period of every mission: one strip from its first to its last day of the week
                   (type icon · name · National / International · dates · status icon). -->
              @for (b of week.bars; track b.entry.event.id) {
                <button type="button" class="cal-bar"
                        [class.cal-bar--active]="isOpenMission(b.entry.event.id)"
                        [class.cal-bar--from-before]="b.fromBefore"
                        [class.cal-bar--goes-on]="b.goesOn"
                        [style.--ev-color]="b.entry.look.bar.accent"
                        [style.--ev-bg]="b.entry.look.bar.bg"
                        [style.--ev-border]="b.entry.look.bar.border"
                        [style.--ev-text]="b.entry.look.bar.text"
                        [style.grid-column]="b.col + ' / span ' + b.span"
                        [style.grid-row]="b.lane + 2"
                        [title]="b.entry.tooltip"
                        [attr.aria-label]="b.entry.tooltip"
                        (click)="toggleMission(b.entry.event.id)">
                  <span class="material-symbols-outlined cal-type-icon cal-bar-icon">{{ b.entry.icon }}</span>
                  <span class="cal-bar-name">{{ b.entry.short }}</span>
                  <span class="cal-bar-meta">• {{ b.scopeLabel }} · {{ b.period }}</span>
                  <span class="material-symbols-outlined cal-bar-status" [attr.aria-label]="b.entry.statusLabel" role="img">{{ b.entry.look.icon }}</span>
                </button>
              }
            </div>
          }
        }
      </div>

      @if (!loading() && monthCount() === 0) {
        <rh-empty-state compact icon="event_busy" [message]="'MISSIONS.CALENDAR.EMPTY' | translate" />
      }
    </div>
  `,
})
export class MissionsCalendarComponent {
  private translate = inject(TranslateService);

  /** Any day of the month shown. */
  readonly month   = input.required<Date>();
  readonly events  = input<MissionCalendarEvent[]>([]);
  readonly loading = input(false);
  /** The mission open in the drawer: its ribbon shows in full, with the name. */
  readonly selectedId = input<number | null>(null);

  readonly openMission = output<number>();
  readonly monthChange = output<Date>();

  protected readonly statusLooks = STATUS_LOOKS;
  protected readonly maxPerDay = MAX_PER_DAY;

  /** Statuses shown — every one by default; the pills switch them off and on. */
  /** « Tous » (default) or the one status shown (REFUSED = refused + postponed). */
  protected readonly statusFilter = signal<'ALL' | MissionStatus>('ALL');
  /** Statuses shown: every one for « Tous » (completed included), else the chosen one. */
  private readonly shown = computed<Set<MissionStatus>>(() => {
    const f = this.statusFilter();
    return f === 'ALL' ? new Set(STATUS_LOOKS.map(l => l.status)) : new Set([f]);
  });
  /** Mission opened in place by a click on its card / chip (not yet in the drawer). */
  private readonly expandedId = signal<number | null>(null);

  /** Open in place, or open in the drawer (the page's selection). */
  protected isOpenMission(id: number): boolean {
    return this.expandedId() === id || this.selectedId() === id;
  }

  /** 1st click opens the mission in place, a 2nd one closes it; the drawer is « Consulter ». */
  protected toggleMission(id: number): void {
    this.expandedId.set(this.expandedId() === id ? null : id);
  }

  /** Days opened past « + N autres » (ISO). */
  private readonly openDays = signal<Set<string>>(new Set());

  private readonly locale = computed(() => localeOf(this.translate.currentLang()));

  constructor() {
    // Another month: the opened days and the opened mission belonged to the previous one.
    effect(() => {
      this.month();
      untracked(() => { this.openDays.set(new Set()); this.expandedId.set(null); });
    });
  }

  protected readonly monthLabel = computed(() =>
    this.month().toLocaleDateString(this.locale(), { month: 'long', year: 'numeric' }));

  /** Monday → Sunday, short names in the UI language. */
  protected readonly weekdayLabels = computed(() => {
    const monday = new Date(2024, 0, 1); // a Monday
    return Array.from({ length: 7 }, (_, i) =>
      addDays(monday, i).toLocaleDateString(this.locale(), { weekday: 'short' }));
  });

  /** Types shown — both by default; the « Nationale / Internationale » chips switch them. */
  private readonly shownScopes = signal<Set<MissionScope>>(new Set<MissionScope>(['NATIONAL', 'INTERNATIONAL']));

  protected readonly scopeChips = computed<ChipOption[]>(() => {
    this.translate.currentLang();
    return (['NATIONAL', 'INTERNATIONAL'] as MissionScope[]).map(scope => ({
      value: scope, label: this.translate.instant('MISSIONS.SCOPE.' + scope), icon: SCOPE_ICONS[scope],
    }));
  });

  protected readonly scopeList = computed(() => [...this.shownScopes()]);

  protected onScopeChips(values: string[]): void {
    this.shownScopes.set(new Set(values as MissionScope[]));
  }

  private readonly shownEvents = computed(() => {
    const shown = this.shown();
    const scopes = this.shownScopes();
    return this.events().filter(e => shown.has(chipOf(e)) && scopes.has(e.scope));
  });

  /** Missions of the shown statuses that touch the month. */
  protected readonly monthCount = computed(() => {
    const m = this.month();
    const first = toIsoDay(new Date(m.getFullYear(), m.getMonth(), 1));
    const last = toIsoDay(new Date(m.getFullYear(), m.getMonth() + 1, 0));
    return this.shownEvents().filter(e => e.startDate <= last && e.endDate >= first).length;
  });

  protected readonly weeks = computed<CalendarWeek[]>(() => {
    this.translate.currentLang();
    const month = this.month();
    const monthFirst = toIsoDay(new Date(month.getFullYear(), month.getMonth(), 1));
    const monthLast = toIsoDay(new Date(month.getFullYear(), month.getMonth() + 1, 0));
    const { from, to } = calendarRange(month);
    const today = toIsoDay(new Date());
    const loc = this.locale();
    const events = this.shownEvents();

    const weeks: CalendarWeek[] = [];
    for (let start = from; start <= to; start = addDays(start, 7)) {
      const days: CalendarDay[] = Array.from({ length: 7 }, (_, i) => {
        const d = addDays(start, i);
        const iso = toIsoDay(d);
        const inMonth = d.getMonth() === month.getMonth();
        return {
          iso, day: d.getDate(), inMonth, today: iso === today,
          // Cards only (first day, or the 1st for a mission begun earlier); the period is the bar
          // below. The neighbouring months' days stay empty: they belong to their own month.
          entries: inMonth
            ? dayEntries(iso, monthFirst, events).filter(e => e.kind === 'card').map(e => this.toShown(e, loc, false))
            : [],
        };
      });
      weeks.push({ days, ...this.weekBars(days, monthFirst, monthLast, events, loc) });
    }
    return weeks;
  });

  /**
   * The bars of one week: every shown mission but the refused ones (they will not happen),
   * clipped to the week and the month, packed on lanes — first free lane, by first day then
   * employee — so each mission is one continuous strip, as in a planning.
   */
  private weekBars(days: CalendarDay[], monthFirst: string, monthLast: string,
                   events: MissionCalendarEvent[], loc: string): { bars: WeekBar[]; lanes: number } {
    const weekFirst = days[0].iso < monthFirst ? monthFirst : days[0].iso;
    const weekLast = days[6].iso > monthLast ? monthLast : days[6].iso;
    if (weekFirst > weekLast) return { bars: [], lanes: 0 };
    const laneEnds: number[] = [];
    const bars: WeekBar[] = [];
    const runs = events
      .filter(e => e.status !== 'REFUSED' && e.startDate <= weekLast && e.endDate >= weekFirst)
      .sort((a, b) => a.startDate.localeCompare(b.startDate)
        || (a.employeeName ?? '').localeCompare(b.employeeName ?? ''));
    for (const ev of runs) {
      const first = ev.startDate > weekFirst ? ev.startDate : weekFirst;
      const last = ev.endDate < weekLast ? ev.endDate : weekLast;
      const col = days.findIndex(d => d.iso === first) + 1;
      const end = days.findIndex(d => d.iso === last) + 1;
      if (col < 1 || end < col) continue;
      let lane = laneEnds.findIndex(e => e < col);
      if (lane < 0) { lane = laneEnds.length; laneEnds.push(end); } else { laneEnds[lane] = end; }
      bars.push({
        entry: this.toShown({ kind: 'ribbon', event: ev }, loc, ev.endDate > last),
        col, span: end - col + 1, lane,
        fromBefore: ev.startDate < first,
        goesOn: ev.endDate > last,
        period: periodLabel(ev.startDate, ev.endDate, loc),
        scopeLabel: this.translate.instant('MISSIONS.SCOPE.' + ev.scope),
      });
    }
    return { bars, lanes: laneEnds.length };
  }

  protected visibleEntries(day: CalendarDay): ShownEntry[] {
    return this.isOpen(day) ? day.entries : day.entries.slice(0, MAX_PER_DAY);
  }

  protected isOpen(day: CalendarDay): boolean {
    return this.openDays().has(day.iso);
  }

  protected toggleDay(day: CalendarDay): void {
    const next = new Set(this.openDays());
    next.has(day.iso) ? next.delete(day.iso) : next.add(day.iso);
    this.openDays.set(next);
  }

  /** Calendar wording: « En attente de validation », « En cours » for a validated mission. */
  protected statusLabel(status: MissionStatus): string {
    this.translate.currentLang();
    const key = CALENDAR_STATUS_KEYS[status] ?? statusKey(status);
    return this.translate.instant(key);
  }

  /** « Tous », then En cours · En attente de validation · Refusée / Reportée (order of the mock-up). */
  protected readonly statusChips = computed<ChipOption[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return [
      { value: 'ALL', label: t('MISSIONS.CALENDAR.ALL') },
      { value: 'VALIDATED', label: this.statusLabel('VALIDATED') },
      { value: 'PENDING_VALIDATION', label: this.statusLabel('PENDING_VALIDATION') },
      { value: 'REFUSED', label: t('MISSIONS.CALENDAR.STATUS_REFUSED_POSTPONED') },
    ];
  });

  /** One choice; clicking the chosen one again (nothing selected) goes back to « Tous ». */
  protected onStatusChips(values: string[]): void {
    this.statusFilter.set((values[0] as 'ALL' | MissionStatus | undefined) ?? 'ALL');
  }

  protected shift(months: number): void {
    const m = this.month();
    this.monthChange.emit(new Date(m.getFullYear(), m.getMonth() + months, 1));
  }

  protected goToday(): void {
    const now = new Date();
    this.monthChange.emit(new Date(now.getFullYear(), now.getMonth(), 1));
  }

  private toShown(entry: DayEntry, loc: string, continues: boolean): ShownEntry {
    const ev = entry.event;
    const look = ev.postponed ? POSTPONED_LOOK : (STATUS_LOOKS.find(l => l.status === ev.status) ?? STATUS_LOOKS[0]);
    const who = ev.employeeName ?? '—';
    const where = ev.destinationLabel ?? ev.city ?? '';
    const status = ev.postponed
      ? this.translate.instant('MISSIONS.CALENDAR.STATUS_POSTPONED')
      : this.statusLabel(ev.status);
    return {
      ...entry,
      icon: SCOPE_ICONS[ev.scope] ?? 'work',
      look,
      short: shortName(ev.employeeName),
      photo: profilePhotoUrl(ev.employeeProfileId, ev.employeePhotoUrl, 'sm') ?? undefined,
      where,
      days: durationDays(ev.startDate, ev.endDate),
      endLabel: localeDate(ev.endDate, loc),
      statusLabel: status,
      continues,
      tooltip: [
        where ? `${who} — ${where}` : who,
        ev.title,
        `${localeDate(ev.startDate, loc)} → ${localeDate(ev.endDate, loc)}`,
        `${this.translate.instant('MISSIONS.SCOPE.' + ev.scope)} · ${status}`,
      ].join(NEWLINE),
    };
  }
}
