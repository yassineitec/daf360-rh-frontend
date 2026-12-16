import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ButtonComponent, SkeletonComponent } from '@khalilrebhiitec/daf360';

import { MissionCalendarEvent } from './mission.model';
import { localeDate, localeOf, parseIsoDate, statusKey, toIsoDay } from './mission-display';

/** Tooltip line separator. */
const NEWLINE = String.fromCharCode(10);

/** One bar of one week: a mission cut to the week's edges. */
interface WeekBar {
  event: MissionCalendarEvent;
  /** 1-based grid columns (1 = Monday), end exclusive. */
  colStart: number;
  colEnd: number;
  /** Row inside the week, under the day numbers (0-based). */
  lane: number;
  /** The real first / last day falls in this week — only those ends are rounded. */
  startsHere: boolean;
  endsHere: boolean;
  label: string;
  tooltip: string;
}

interface CalendarDay {
  iso: string;
  day: number;
  inMonth: boolean;
  today: boolean;
}

interface CalendarWeek {
  days: CalendarDay[];
  bars: WeekBar[];
  lanes: number;
}

/** First day shown (Monday on or before the 1st) and last day shown (Sunday on or after the last). */
export function calendarRange(month: Date): { from: Date; to: Date } {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const from = addDays(first, -((first.getDay() + 6) % 7));
  const to = addDays(last, 6 - ((last.getDay() + 6) % 7));
  return { from, to };
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/**
 * Month grid of « Gestion des missions » (§3.4) — home-made, no calendar dependency.
 *
 * Seven columns, Monday → Sunday, one row per week shown. Each mission is drawn as one bar
 * per week it covers, cut at the week's edges, rounded only at its real first / last day.
 * Bars are stacked in lanes (greedy, by start date) so two overlapping missions never
 * cover each other. Colour = national / international; a refused mission is struck
 * through and faded.
 *
 * Stateless: the page owns the month and the events, this only draws and emits.
 */
@Component({
  selector: 'rh-missions-calendar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonComponent, SkeletonComponent, TranslatePipe],
  host: { class: 'block' },
  styles: [`
    :host {
      --mission-national: var(--color-primary, #1d2b3e);
      --mission-international: var(--color-tertiary, #00c1ad);
    }
    .week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); position: relative; }
    .bar {
      height: 22px; margin: 2px 0; padding: 0 8px;
      display: flex; align-items: center; gap: 4px;
      font-size: 12px; font-weight: 600; line-height: 1; color: #fff;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      cursor: pointer; border: 0; text-align: left; min-width: 0;
    }
    .bar:focus-visible { outline: 2px solid var(--color-secondary, #4648d4); outline-offset: 1px; }
    .bar.national { background: var(--mission-national); }
    .bar.international { background: var(--mission-international); }
    .bar.start { border-top-left-radius: 8px; border-bottom-left-radius: 8px; margin-left: 4px; }
    .bar.end { border-top-right-radius: 8px; border-bottom-right-radius: 8px; margin-right: 4px; }
    .bar.refused { opacity: .45; text-decoration: line-through; }
    .bar.pending { background-image: repeating-linear-gradient(135deg, rgba(255,255,255,.18) 0 6px, transparent 6px 12px); }
    .bar span { overflow: hidden; text-overflow: ellipsis; }
    .dot { width: 10px; height: 10px; border-radius: 3px; display: inline-block; }
  `],
  template: `
    <div class="flex flex-col gap-4">
      <!-- Navigation -->
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-title-md font-bold capitalize text-on-surface">{{ monthLabel() }}</h2>
        <div class="flex items-center gap-2">
          <daf-button
            [options]="{ variant: 'secondary', size: 'sm', iconStart: 'chevron_left', label: ('MISSIONS.CALENDAR.PREV' | translate) }"
            (onClick)="shift(-1)" />
          <daf-button
            [options]="{ variant: 'ghost', size: 'sm', label: ('MISSIONS.CALENDAR.TODAY' | translate) }"
            (onClick)="goToday()" />
          <daf-button
            [options]="{ variant: 'secondary', size: 'sm', iconEnd: 'chevron_right', label: ('MISSIONS.CALENDAR.NEXT' | translate) }"
            (onClick)="shift(1)" />
        </div>
      </div>

      <!-- Legend -->
      <div class="flex flex-wrap items-center gap-4 text-body-sm text-on-surface-variant">
        <span class="flex items-center gap-1.5"><span class="dot" style="background: var(--color-primary, #1d2b3e)"></span>{{ 'MISSIONS.SCOPE.NATIONAL' | translate }}</span>
        <span class="flex items-center gap-1.5"><span class="dot" style="background: var(--color-tertiary, #00c1ad)"></span>{{ 'MISSIONS.SCOPE.INTERNATIONAL' | translate }}</span>
        <span class="flex items-center gap-1.5"><span class="dot" style="background: repeating-linear-gradient(135deg, #9aa0a6 0 3px, #c9cdd2 3px 6px)"></span>{{ 'MISSIONS.STATUS.PENDING_VALIDATION' | translate }}</span>
        <span class="flex items-center gap-1.5 line-through opacity-60">{{ 'MISSIONS.STATUS.REFUSED' | translate }}</span>
      </div>

      <div class="overflow-hidden rounded-xl border border-outline-variant/40 bg-surface">
        <!-- Weekday header -->
        <div class="week border-b border-outline-variant/40 bg-surface-container-low">
          @for (d of weekdayLabels(); track $index) {
            <div class="px-2 py-2 text-label-caps text-outline">{{ d }}</div>
          }
        </div>

        @if (loading()) {
          <div class="p-4"><daf-skeleton variant="block" radius="xl" width="100%" height="360px" /></div>
        } @else {
          @for (week of weeks(); track week.days[0].iso) {
            <div class="week min-h-[92px] border-b border-outline-variant/20 last:border-b-0"
                 [style.grid-template-rows]="'26px repeat(' + week.lanes + ', 26px) 1fr'">
              @for (day of week.days; track day.iso; let c = $index) {
                <div class="border-outline-variant/20 px-2 pt-1 text-body-sm"
                     [class.border-r]="c < 6"
                     [class.bg-surface-container-low]="!day.inMonth"
                     [style.grid-column]="(c + 1) + ' / ' + (c + 2)"
                     [style.grid-row]="'1 / -1'">
                  <span class="inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1"
                        [class.text-outline]="!day.inMonth"
                        [class.text-on-surface]="day.inMonth && !day.today"
                        [class.bg-teal]="day.today"
                        [class.text-white]="day.today"
                        [class.font-bold]="day.today">{{ day.day }}</span>
                </div>
              }
              @for (bar of week.bars; track bar.event.id) {
                <button type="button" class="bar"
                        [class.national]="bar.event.scope === 'NATIONAL'"
                        [class.international]="bar.event.scope === 'INTERNATIONAL'"
                        [class.start]="bar.startsHere"
                        [class.end]="bar.endsHere"
                        [class.refused]="bar.event.status === 'REFUSED'"
                        [class.pending]="bar.event.status === 'PENDING_VALIDATION'"
                        [style.grid-column]="bar.colStart + ' / ' + bar.colEnd"
                        [style.grid-row]="(bar.lane + 2) + ' / ' + (bar.lane + 3)"
                        [attr.title]="bar.tooltip"
                        [attr.aria-label]="bar.tooltip"
                        (click)="openMission.emit(bar.event.id)">
                  <span>{{ bar.label }}</span>
                </button>
              }
            </div>
          }
        }
      </div>

      @if (!loading() && events().length === 0) {
        <p class="text-center text-body-md text-on-surface-variant">{{ 'MISSIONS.CALENDAR.EMPTY' | translate }}</p>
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

  readonly openMission = output<number>();
  readonly monthChange = output<Date>();

  private readonly locale = computed(() => localeOf(this.translate.currentLang()));

  protected readonly monthLabel = computed(() =>
    this.month().toLocaleDateString(this.locale(), { month: 'long', year: 'numeric' }));

  /** Monday → Sunday, short names in the UI language. */
  protected readonly weekdayLabels = computed(() => {
    const monday = new Date(2024, 0, 1); // a Monday
    return Array.from({ length: 7 }, (_, i) =>
      addDays(monday, i).toLocaleDateString(this.locale(), { weekday: 'short' }));
  });

  protected readonly weeks = computed<CalendarWeek[]>(() => {
    this.translate.currentLang();
    const month = this.month();
    const { from, to } = calendarRange(month);
    const today = toIsoDay(new Date());
    const loc = this.locale();
    const events = this.events();

    const weeks: CalendarWeek[] = [];
    for (let start = from; start <= to; start = addDays(start, 7)) {
      const days: CalendarDay[] = Array.from({ length: 7 }, (_, i) => {
        const d = addDays(start, i);
        return { iso: toIsoDay(d), day: d.getDate(), inMonth: d.getMonth() === month.getMonth(), today: toIsoDay(d) === today };
      });
      const layout = layoutWeek(start, events);
      const bars: WeekBar[] = layout.bars.map(b => {
        const ev = b.event;
        const who = ev.employeeName ?? '—';
        const where = ev.destinationLabel ?? ev.city ?? '';
        return {
          ...b,
          label: where ? `${who} — ${where}` : who,
          tooltip: [
            `${who} — ${where}`,
            ev.title,
            `${localeDate(ev.startDate, loc)} → ${localeDate(ev.endDate, loc)}`,
            `${this.translate.instant('MISSIONS.SCOPE.' + ev.scope)} · ${this.translate.instant(statusKey(ev.status))}`,
          ].join(NEWLINE),
        };
      });
      weeks.push({ days, bars, lanes: layout.lanes });
    }
    return weeks;
  });

  protected shift(months: number): void {
    const m = this.month();
    this.monthChange.emit(new Date(m.getFullYear(), m.getMonth() + months, 1));
  }

  protected goToday(): void {
    const now = new Date();
    this.monthChange.emit(new Date(now.getFullYear(), now.getMonth(), 1));
  }
}

/** One bar of one week, before labels: grid columns, lane and rounded ends. */
export interface WeekBarLayout {
  event: MissionCalendarEvent;
  colStart: number;
  colEnd: number;
  lane: number;
  startsHere: boolean;
  endsHere: boolean;
}

/**
 * Lays out the missions overlapping the week starting on `weekStart` (a Monday): each is
 * cut to the week's edges (1-based columns, end exclusive) and put in the first lane free
 * from its first column on — greedy by start date, longest first — so bars never overlap.
 */
export function layoutWeek(weekStart: Date, events: MissionCalendarEvent[]): { bars: WeekBarLayout[]; lanes: number } {
  const first = toIsoDay(weekStart);
  const last = toIsoDay(addDays(weekStart, 6));
  const sorted = [...events].sort((a, b) =>
    a.startDate.localeCompare(b.startDate) || b.endDate.localeCompare(a.endDate));
  const laneEnds: number[] = []; // last column used per lane
  const bars: WeekBarLayout[] = [];
  for (const ev of sorted) {
    if (ev.endDate < first || ev.startDate > last) continue;
    const s = ev.startDate < first ? first : ev.startDate;
    const e = ev.endDate > last ? last : ev.endDate;
    const colStart = dayIndex(weekStart, s) + 1;
    const colEnd = dayIndex(weekStart, e) + 2;
    let lane = laneEnds.findIndex(end => end < colStart);
    if (lane === -1) { lane = laneEnds.length; laneEnds.push(colEnd - 1); }
    else laneEnds[lane] = colEnd - 1;
    bars.push({ event: ev, colStart, colEnd, lane, startsHere: ev.startDate >= first, endsHere: ev.endDate <= last });
  }
  return { bars, lanes: laneEnds.length };
}

/** 0-based column of an ISO day within the week starting at `weekStart`. */
function dayIndex(weekStart: Date, iso: string): number {
  const d = parseIsoDate(iso);
  if (!d) return 0;
  return Math.round((d.getTime() - weekStart.getTime()) / 86_400_000);
}
