import {
  ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AvatarComponent, ChipGroupComponent, SkeletonComponent } from '@khalilrebhiitec/daf360';
import type { ChipOption } from '@khalilrebhiitec/daf360';

import { InternshipStatus, MeetingStatus, PlanningItem, PlanningMeeting } from '../internship.model';
import { localeDate, localeOf, statusKey } from '../internship-display';
import { meetingLabelKey, wallClockAt } from '../meetings/meeting-schedule';
import { EmptyStateComponent } from '../../../shared/empty-state.component';

export interface CalendarOpen { internId: number; tab: 'meetings' | 'current'; }

/** Background, border, accent (icons) and text colour of one surface. */
interface Tone { bg: string; border: string; accent: string; text: string; }
interface Look { icon: string; card: Tone; bar: Tone; avatarBg: string; }

/** Same palette as the missions calendar: lavender, yellow, pink, grey, plus teal and green. */
const INDIGO: Look = { icon: 'videocam', avatarBg: 'bg-[#4f46e5]',
  card: { bg: '#eef2ff', border: '#c7d2fe', accent: '#4f46e5', text: '#3730a3' },
  bar:  { bg: '#e0e7ff', border: '#c7d2fe', accent: '#4f46e5', text: '#1f2937' } };
const GREEN: Look = { icon: 'task_alt', avatarBg: 'bg-[#059669]',
  card: { bg: '#ecfdf5', border: '#a7f3d0', accent: '#059669', text: '#065f46' },
  bar:  { bg: '#d1fae5', border: '#a7f3d0', accent: '#059669', text: '#1f2937' } };
const GREY: Look = { icon: 'event_busy', avatarBg: 'bg-[#6b7280]',
  card: { bg: '#f3f4f6', border: '#e5e7eb', accent: '#6b7280', text: '#374151' },
  bar:  { bg: '#e5e7eb', border: '#d1d5db', accent: '#6b7280', text: '#1f2937' } };
const TEAL: Look = { icon: 'play_circle', avatarBg: 'bg-[#2d5d6e]',
  card: { bg: '#ecfeff', border: '#a5f3fc', accent: '#0e7490', text: '#164e63' },
  bar:  { bg: '#cffafe', border: '#a5f3fc', accent: '#0e7490', text: '#1f2937' } };
const YELLOW: Look = { icon: 'pause_circle', avatarBg: 'bg-[#d97706]',
  card: { bg: '#fffbeb', border: '#fde68a', accent: '#b45309', text: '#78350f' },
  bar:  { bg: '#fef3c7', border: '#f6c945', accent: '#b45309', text: '#1f2937' } };
const PINK: Look = { icon: 'cancel', avatarBg: 'bg-[#e11d48]',
  card: { bg: '#fff1f2', border: '#fecdd3', accent: '#e11d48', text: '#9f1239' },
  bar:  { bg: '#ffe4e6', border: '#fda4af', accent: '#e11d48', text: '#1f2937' } };

const MEETING_LOOKS: Record<MeetingStatus, Look> = { PLANNED: INDIGO, POSTPONED: { ...INDIGO, icon: 'event_repeat' }, DONE: GREEN, CANCELLED: GREY };
const INTERNSHIP_LOOKS: Record<InternshipStatus, Look> = {
  PREPARATION: { ...INDIGO, icon: 'hourglass_top' }, IN_PROGRESS: TEAL, SUSPENDED: YELLOW,
  COMPLETED: { ...GREY, icon: 'task_alt' }, CANCELLED: PINK,
};

/** Meeting filter: « Tous » or one state. */
type MeetingFilter = 'ALL' | 'UPCOMING' | 'DONE' | 'CANCELLED';
type Kind = 'MEETINGS' | 'INTERNSHIPS';

/** Cards a closed day shows before « + N autres ». */
const MAX_PER_DAY = 3;
const NEWLINE = String.fromCharCode(10);

type CardKind = 'meeting' | 'start' | 'end';

/** One card of a day: a follow-up meeting, or an internship's arrival / end. */
interface DayCard {
  key: string;
  kind: CardKind;
  internId: number;
  internName: string;
  look: Look;
  /** Left of the name: the time for a meeting, an icon for an arrival / end. */
  time: string;
  short: string;
  /** Status icon (right). */
  statusIcon: string;
  statusLabel: string;
  /** Lines of the opened card (icon + text). */
  lines: { icon: string; text: string }[];
  joinUrl: string | null;
  cancelled: boolean;
  /** Sort inside the day: arrivals first, meetings by time, ends last. */
  order: string;
  tooltip: string;
}

interface CalendarDay { iso: string; day: number; inMonth: boolean; today: boolean; cards: DayCard[]; }

interface CalendarWeek { days: CalendarDay[]; }

const pad = (n: number) => String(n).padStart(2, '0');
const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** « Abir AYACHI » → « Abir A. ». */
function shortName(full: string | null | undefined): string {
  const words = (full ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '—';
  const [first, ...rest] = words;
  return [first, ...rest.map(w => w.charAt(0).toUpperCase() + '.')].join(' ');
}

/**
 * « Calendrier » view of the internships planning — same look and gestures as the missions
 * calendar (/rh/missions): a white panel, ‹ month › box + « Aujourd'hui » + count, plain
 * segmented filters, then one grid per week.
 *
 * - A follow-up meeting is a CARD on its day (wall clock of the intern's country): title + state
 *   icon; a click opens it in place (intern, time slot, reference, « Rejoindre », « Consulter »
 *   → dossier, meetings tab). A day shows three cards, then « + N autres ».
 * - An internship shows on two days only: its ARRIVAL card on the start day and its END card on the
 *   (effective) end day — in its status colour; opened in place, « Consulter » → dossier.
 * Stateless towards the page: it owns the month and the data.
 */
@Component({
  selector: 'rh-planning-calendar',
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
    .cal-card--open { box-shadow: 0 0 0 2px var(--ev-color), 0 4px 10px rgba(16,24,40,.10); }
    .cal-card:hover { box-shadow: 0 4px 10px rgba(16,24,40,.10); transform: translateY(-1px); }
    .cal-card:focus-visible { outline: 2px solid var(--ev-color); outline-offset: 1px; }
    .cal-card-title { font-size: 12px; font-weight: 600; line-height: 1.3; color: var(--ev-text, #1d2b3e);
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cal-card-time { font-size: 11px; font-weight: 700; color: var(--ev-color); flex-shrink: 0; }
    .cal-card-name { font-size: 10px; font-weight: 500; line-height: 1.3; color: var(--color-on-surface, #1d2b3e); }
    .cal-card-meta { display: flex; min-width: 0; align-items: center; gap: 4px;
      font-size: 10px; line-height: 1.3; color: var(--color-on-surface-variant, #44474e); }
    .cal-card-meta > span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cal-card-meta .material-symbols-outlined, .cal-detail-btn .material-symbols-outlined { font-size: 10px !important; line-height: 1; }
    .cal-kind-icon { flex-shrink: 0; font-size: 14px !important; line-height: 1; color: var(--ev-color); }
    .cal-status { flex-shrink: 0; font-size: 17px !important; line-height: 1; color: var(--ev-color); font-variation-settings: 'FILL' 1; }
    .cal-detail-btn {
      display: inline-flex; align-items: center; gap: 2px; padding: 2px 8px; border: 0; border-radius: 999px; cursor: pointer;
      font-size: 10px; font-weight: 700; color: var(--ev-color); background: color-mix(in srgb, var(--ev-color) 14%, white);
      text-decoration: none;
    }
    .cal-detail-btn:hover { background: color-mix(in srgb, var(--ev-color) 24%, white); }

    .cal-week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); position: relative; }
    .cal-col { grid-row: 1 / -1; }
    .cal-week > .cal-cell { grid-row: 1; min-height: 92px; position: relative; z-index: 1; }

    .cal-bar {
      position: relative; z-index: 1; display: flex; align-items: center; gap: 6px; min-width: 0;
      margin: 2px 4px; padding: 0 8px; border-radius: 6px; cursor: pointer; text-align: left;
      border: 1px solid var(--ev-border); background: var(--ev-bg); white-space: nowrap; overflow: hidden;
    }
    .cal-bar:hover { filter: brightness(.97); }
    .cal-bar:focus-visible { outline: 2px solid var(--ev-color); outline-offset: 1px; }
    .cal-bar--from-before { margin-left: 0; border-left-width: 0; border-top-left-radius: 0; border-bottom-left-radius: 0; }
    .cal-bar--goes-on { margin-right: 0; border-right-width: 0; border-top-right-radius: 0; border-bottom-right-radius: 0; }
    .cal-bar-icon { font-size: 14px !important; line-height: 1; color: var(--ev-color); font-weight: 300 !important; }
    .cal-bar-name { font-size: 10px; font-weight: 600; color: var(--ev-text, #1d2b3e); flex-shrink: 0; }
    .cal-bar-meta { font-size: 9.5px; color: var(--ev-color); overflow: hidden; text-overflow: ellipsis; min-width: 0; }
    .cal-bar-status { margin-left: auto; flex-shrink: 0; font-size: 13px !important; line-height: 1; color: var(--ev-color); font-variation-settings: 'FILL' 1; }

    .cal-nav { display: inline-flex; align-items: center; gap: 4px; padding: 3px;
      border: 1px solid var(--color-outline-variant, #c4c6cd); border-radius: 10px; background: #fff; }
    .cal-nav-btn { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px;
      border: 0; border-radius: 8px; background: transparent; cursor: pointer; color: var(--color-on-surface, #1d2b3e); }
    .cal-nav-btn:hover { background: var(--color-surface-container-low, #f3f4f6); }
    .cal-nav-btn .material-symbols-outlined { font-size: 20px; }
    .cal-nav-month { min-width: 140px; margin: 0; text-align: center; font-size: 15px; font-weight: 700; color: var(--color-on-surface, #1d2b3e); }
    .cal-today-btn { height: 38px; padding: 0 14px; border-radius: 10px; cursor: pointer; background: #fff;
      border: 1px solid var(--color-outline-variant, #c4c6cd); font-size: 13px; font-weight: 600; color: var(--color-on-surface, #1d2b3e); }
    .cal-today-btn:hover { background: var(--color-surface-container-low, #f3f4f6); }

    /* Segmented filters, restyled from daf-chip-group's markup — same rules as the missions calendar. */
    .seg-chips ::ng-deep .flex-wrap { gap: 2px !important; padding: 3px; border-radius: 10px; }
    .seg-chips ::ng-deep button {
      border: 1.5px solid transparent !important; border-radius: 8px !important; padding: 5px 12px !important; gap: 6px !important;
      background: transparent !important; box-shadow: none !important; font-size: 13px !important; font-weight: 500 !important;
      color: var(--color-on-surface-variant, #44474e) !important;
    }
    .seg-chips ::ng-deep button:hover { color: var(--color-on-surface, #1d2b3e) !important; }
    .seg-chips ::ng-deep button .material-symbols-outlined { display: none; }
    .seg-status ::ng-deep .flex-wrap { background: var(--color-surface-container-low, #f1f3f5); }
    .seg-status ::ng-deep button.bg-tertiary-container {
      background: #fff !important; font-weight: 600 !important; color: var(--color-on-surface, #1d2b3e) !important;
      border-color: var(--color-on-surface, #1d2b3e) !important;
    }
    .seg-kind ::ng-deep .flex-wrap { background: #fff; border: 1px solid var(--color-outline-variant, #e2e4e8); }
    .seg-kind ::ng-deep button { color: var(--color-outline, #9ca3af) !important; }
    .seg-kind ::ng-deep button.bg-tertiary-container { color: var(--color-on-surface, #1d2b3e) !important; font-weight: 600 !important; }
    .seg-kind ::ng-deep button .material-symbols-outlined { display: inline-block; font-size: 16px !important; }
  `],
  template: `
    <div class="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-sm">

      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-2">
          <div class="cal-nav">
            <button type="button" class="cal-nav-btn" [attr.aria-label]="'INTERNSHIPS.PLANNING.PREV' | translate"
                    [title]="'INTERNSHIPS.PLANNING.PREV' | translate" (click)="shift(-1)">
              <span class="material-symbols-outlined">chevron_left</span>
            </button>
            <h2 class="cal-nav-month capitalize">{{ monthLabel() }}</h2>
            <button type="button" class="cal-nav-btn" [attr.aria-label]="'INTERNSHIPS.PLANNING.NEXT' | translate"
                    [title]="'INTERNSHIPS.PLANNING.NEXT' | translate" (click)="shift(1)">
              <span class="material-symbols-outlined">chevron_right</span>
            </button>
          </div>
          <button type="button" class="cal-today-btn" (click)="goToday()">{{ 'INTERNSHIPS.PLANNING.TODAY' | translate }}</button>
          <span class="ml-1 text-[13px] font-semibold text-teal">
            {{ 'INTERNSHIPS.PLANNING.CAL.COUNT' | translate:{ meetings: meetingCount(), arrivals: edgeCount().arrivals, ends: edgeCount().ends } }}
          </span>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <daf-chip-group class="seg-chips seg-status"
            [options]="statusChips()" [config]="{ multiple: false }"
            [selected]="[meetingFilter()]" (selectedChange)="onStatusChips($event)" />
          <daf-chip-group class="seg-chips seg-kind"
            [options]="kindChips()" [config]="{ multiple: true }"
            [selected]="kindList()" (selectedChange)="onKindChips($event)" />
        </div>
      </div>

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
            <div class="cal-week border-b border-outline-variant/30 last:border-b-0" style="grid-template-rows: auto 6px">
              @for (day of week.days; track day.iso; let c = $index) {
                <div class="cal-col border-outline-variant/30" [class.border-r]="c < 6"
                     [class.bg-surface-container-low]="!day.inMonth" [style.grid-column]="c + 1"></div>
              }
              @for (day of week.days; track day.iso; let c = $index) {
                <div class="cal-cell flex min-w-0 flex-col gap-1.5 px-2 pb-1 pt-1.5" [style.grid-column]="c + 1">
                  <div class="flex justify-end text-[12px]" [class.text-outline]="!day.inMonth" [class.text-on-surface]="day.inMonth">
                    <span [class.cal-today-num]="day.today">{{ day.day }}</span>
                  </div>

                  @for (e of visibleCards(day); track e.key) {
                    <div class="cal-card" role="button" tabindex="0"
                         [class.cal-card--open]="openId() === e.key"
                         [attr.aria-expanded]="openId() === e.key"
                         [style.--ev-color]="e.look.card.accent" [style.--ev-bg]="e.look.card.bg"
                         [style.--ev-border]="e.look.card.border" [style.--ev-text]="e.look.card.text"
                         [title]="e.tooltip"
                         (click)="toggle(e.key)" (keydown.enter)="toggle(e.key)"
                         (keydown.space)="$event.preventDefault(); toggle(e.key)">
                      <span class="flex min-w-0 items-center gap-1.5">
                        @if (e.kind === 'meeting') {
                          <span class="cal-card-time">{{ e.time }}</span>
                        } @else {
                          <span class="material-symbols-outlined cal-kind-icon">{{ e.kind === 'start' ? 'login' : 'logout' }}</span>
                        }
                        <span class="cal-card-title min-w-0 flex-1" [class.line-through]="e.cancelled">{{ e.short }}</span>
                        <span class="material-symbols-outlined cal-status" [attr.aria-label]="e.statusLabel" role="img">{{ e.statusIcon }}</span>
                      </span>
                      @if (openId() === e.key) {
                        <span class="flex min-w-0 items-center gap-1.5">
                          <daf-avatar size="xs" [data]="{ name: e.internName || '—' }" [badgeBg]="e.look.avatarBg" [showTooltip]="false" />
                          <span class="cal-card-name truncate">{{ e.internName }}</span>
                        </span>
                        @for (l of e.lines; track $index) {
                          <span class="cal-card-meta">
                            <span class="material-symbols-outlined" [style.color]="e.look.card.accent">{{ l.icon }}</span>
                            <span>{{ l.text }}</span>
                          </span>
                        }
                        <span class="mt-0.5 flex flex-wrap justify-end gap-1">
                          @if (e.joinUrl) {
                            <a class="cal-detail-btn" [href]="e.joinUrl" target="_blank" rel="noopener" (click)="$event.stopPropagation()">
                              <span>{{ 'INTERNSHIPS.MEETINGS.JOIN' | translate }}</span>
                              <span class="material-symbols-outlined">videocam</span>
                            </a>
                          }
                          <button type="button" class="cal-detail-btn"
                                  (click)="$event.stopPropagation(); openIntern.emit({ internId: e.internId, tab: e.kind === 'meeting' ? 'meetings' : 'current' })"
                                  (keydown.enter)="$event.stopPropagation()">
                            <span>{{ 'INTERNSHIPS.PLANNING.CAL.VIEW' | translate }}</span>
                            <span class="material-symbols-outlined">arrow_forward</span>
                          </button>
                        </span>
                      }
                    </div>
                  }

                  @if (day.cards.length > maxPerDay) {
                    <button type="button" class="self-start rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-primary hover:bg-primary/5"
                            (click)="toggleDay(day.iso)">
                      @if (openDays().has(day.iso)) {
                        {{ 'INTERNSHIPS.PLANNING.CAL.LESS' | translate }}
                      } @else {
                        {{ 'INTERNSHIPS.PLANNING.CAL.MORE' | translate:{ n: day.cards.length - maxPerDay } }}
                      }
                    </button>
                  }
                </div>
              }

            </div>
          }
        }
      </div>

      @if (!loading() && meetingCount() === 0 && edgeCount().arrivals === 0 && edgeCount().ends === 0) {
        <rh-empty-state compact icon="event_busy" [message]="'INTERNSHIPS.PLANNING.CAL.EMPTY' | translate" />
      }
    </div>
  `,
})
export class PlanningCalendarComponent {
  private translate = inject(TranslateService);

  readonly month = input.required<Date>();
  readonly items = input<PlanningItem[]>([]);
  readonly meetings = input<PlanningMeeting[]>([]);
  readonly loading = input(false);

  readonly monthChange = output<Date>();
  readonly openIntern = output<CalendarOpen>();

  protected readonly maxPerDay = MAX_PER_DAY;
  protected readonly meetingFilter = signal<MeetingFilter>('ALL');
  private readonly kinds = signal<Set<Kind>>(new Set<Kind>(['MEETINGS', 'INTERNSHIPS']));
  protected readonly kindList = computed(() => [...this.kinds()]);
  /** Meeting opened in place. */
  protected readonly openId = signal<string | null>(null);
  /** Days opened past « + N autres ». */
  protected readonly openDays = signal<Set<string>>(new Set());

  private readonly locale = computed(() => localeOf(this.translate.currentLang()));

  constructor() {
    effect(() => {
      this.month();
      untracked(() => { this.openDays.set(new Set()); this.openId.set(null); });
    });
  }

  protected readonly monthLabel = computed(() =>
    this.month().toLocaleDateString(this.locale(), { month: 'long', year: 'numeric' }));

  protected readonly weekdayLabels = computed(() => {
    const monday = new Date(2024, 0, 1);
    return Array.from({ length: 7 }, (_, i) => addDays(monday, i).toLocaleDateString(this.locale(), { weekday: 'short' }));
  });

  protected readonly statusChips = computed<ChipOption[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return [
      { value: 'ALL', label: t('INTERNSHIPS.PLANNING.CAL.ALL') },
      { value: 'UPCOMING', label: t('INTERNSHIPS.PLANNING.CAL.UPCOMING') },
      { value: 'DONE', label: t('INTERNSHIPS.PLANNING.CAL.DONE') },
      { value: 'CANCELLED', label: t('INTERNSHIPS.PLANNING.CAL.CANCELLED') },
    ];
  });

  protected readonly kindChips = computed<ChipOption[]>(() => {
    this.translate.currentLang();
    return [
      { value: 'MEETINGS', label: this.translate.instant('INTERNSHIPS.PLANNING.CAL.KIND_MEETINGS'), icon: 'videocam' },
      { value: 'INTERNSHIPS', label: this.translate.instant('INTERNSHIPS.PLANNING.CAL.KIND_INTERNSHIPS'), icon: 'school' },
    ];
  });

  protected onStatusChips(values: string[]): void {
    this.meetingFilter.set((values[0] as MeetingFilter | undefined) ?? 'ALL');
  }

  protected onKindChips(values: string[]): void {
    this.kinds.set(new Set(values as Kind[]));
  }

  private readonly monthBounds = computed(() => {
    const m = this.month();
    return { first: isoOf(new Date(m.getFullYear(), m.getMonth(), 1)), last: isoOf(new Date(m.getFullYear(), m.getMonth() + 1, 0)) };
  });

  /** Meetings kept by the filters, with their wall-clock day. */
  private readonly shownMeetings = computed(() => {
    if (!this.kinds().has('MEETINGS')) return [];
    const f = this.meetingFilter();
    return this.meetings()
      .filter(m => f === 'ALL'
        || (f === 'UPCOMING' && (m.status === 'PLANNED' || m.status === 'POSTPONED'))
        || m.status === f)
      .map(m => {
        const start = wallClockAt(new Date(m.startAt), m.timeZone);
        const end = wallClockAt(new Date(m.endAt), m.timeZone);
        const iso = `${start.getUTCFullYear()}-${pad(start.getUTCMonth() + 1)}-${pad(start.getUTCDate())}`;
        return { m, iso, start, end };
      });
  });

  private readonly shownItems = computed(() => this.kinds().has('INTERNSHIPS') ? this.items() : []);

  protected readonly meetingCount = computed(() => {
    const { first, last } = this.monthBounds();
    return this.shownMeetings().filter(x => x.iso >= first && x.iso <= last).length;
  });

  /** Arrivals and internship ends falling in the month. */
  protected readonly edgeCount = computed(() => {
    const { first, last } = this.monthBounds();
    const inMonth = (iso: string | null) => !!iso && iso >= first && iso <= last;
    const items = this.shownItems();
    return {
      arrivals: items.filter(i => inMonth(i.startDate)).length,
      ends: items.filter(i => inMonth(i.effectiveEndDate || i.endDate)).length,
    };
  });

  protected readonly weeks = computed<CalendarWeek[]>(() => {
    this.translate.currentLang();
    const t = (k: string, p?: object) => this.translate.instant(k, p);
    const month = this.month();
    const firstDay = new Date(month.getFullYear(), month.getMonth(), 1);
    const lastDay = new Date(month.getFullYear(), month.getMonth() + 1, 0);
    const from = addDays(firstDay, -((firstDay.getDay() + 6) % 7));
    const to = addDays(lastDay, 6 - ((lastDay.getDay() + 6) % 7));
    const today = isoOf(new Date());
    const loc = this.locale();

    const byDay = new Map<string, DayCard[]>();
    const push = (iso: string, c: DayCard) => { const l = byDay.get(iso); if (l) l.push(c); else byDay.set(iso, [c]); };
    const hhmm = (d: Date) => `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;

    for (const x of this.shownMeetings()) {
      const title = t(meetingLabelKey(x.m), { n: x.m.seq });
      const statusLabel = t(`INTERNSHIPS.MEETINGS.STATUS.${x.m.status}`);
      const slot = `${hhmm(x.start)} – ${hhmm(x.end)}`;
      const look = MEETING_LOOKS[x.m.status] ?? INDIGO;
      push(x.iso, {
        key: 'm' + x.m.id, kind: 'meeting', internId: x.m.internId, internName: x.m.internName, look,
        time: hhmm(x.start), short: shortName(x.m.internName), statusIcon: look.icon, statusLabel,
        lines: [{ icon: 'event', text: title }, { icon: 'schedule', text: slot }, { icon: 'school', text: x.m.reference }],
        joinUrl: x.m.joinUrl && (x.m.status === 'PLANNED' || x.m.status === 'POSTPONED') ? x.m.joinUrl : null,
        cancelled: x.m.status === 'CANCELLED', order: '1' + hhmm(x.start),
        tooltip: [x.m.internName, `${title} · ${x.m.reference}`, slot, statusLabel].join(NEWLINE),
      });
    }

    for (const item of this.shownItems()) {
      const end = item.effectiveEndDate || item.endDate;
      const statusLabel = t(statusKey(item.status));
      const look = INTERNSHIP_LOOKS[item.status] ?? TEAL;
      const period = `${localeDate(item.startDate, loc)} → ${localeDate(end, loc)}`;
      const base = {
        internId: item.internId, internName: item.internName, look, time: '', short: shortName(item.internName),
        statusIcon: look.icon, statusLabel, joinUrl: null, cancelled: item.status === 'CANCELLED',
      };
      const lines = (label: string) => [
        { icon: 'event', text: label }, { icon: 'school', text: `${item.typeLabel ?? '—'} · ${item.reference}` },
        { icon: 'date_range', text: period }, ...(item.supervisorName ? [{ icon: 'supervisor_account', text: item.supervisorName }] : []),
      ];
      const tip = (label: string) => [item.internName, `${label} · ${item.reference}`, period, statusLabel].join(NEWLINE);
      const arrival = t('INTERNSHIPS.PLANNING.CAL.START'), ending = t('INTERNSHIPS.PLANNING.CAL.END');
      push(item.startDate.slice(0, 10), { ...base, key: 's' + item.internshipId, kind: 'start', lines: lines(arrival), order: '0', tooltip: tip(arrival) });
      if (end) push(end.slice(0, 10), { ...base, key: 'e' + item.internshipId, kind: 'end', lines: lines(ending), order: '2', tooltip: tip(ending) });
    }
    for (const l of byDay.values()) l.sort((a, b) => a.order.localeCompare(b.order) || a.internName.localeCompare(b.internName));

    const weeks: CalendarWeek[] = [];
    for (let start = from; start <= to; start = addDays(start, 7)) {
      const days: CalendarDay[] = Array.from({ length: 7 }, (_, i) => {
        const d = addDays(start, i);
        const iso = isoOf(d);
        const inMonth = d.getMonth() === month.getMonth();
        return { iso, day: d.getDate(), inMonth, today: iso === today, cards: inMonth ? byDay.get(iso) ?? [] : [] };
      });
      weeks.push({ days });
    }
    return weeks;
  });

  protected visibleCards(day: CalendarDay): DayCard[] {
    return this.openDays().has(day.iso) ? day.cards : day.cards.slice(0, MAX_PER_DAY);
  }

  protected toggle(id: string): void { this.openId.set(this.openId() === id ? null : id); }

  protected toggleDay(iso: string): void {
    const next = new Set(this.openDays());
    if (next.has(iso)) next.delete(iso); else next.add(iso);
    this.openDays.set(next);
  }

  protected shift(months: number): void {
    const m = this.month();
    this.monthChange.emit(new Date(m.getFullYear(), m.getMonth() + months, 1));
  }

  protected goToday(): void {
    const now = new Date();
    this.monthChange.emit(new Date(now.getFullYear(), now.getMonth(), 1));
  }
}
