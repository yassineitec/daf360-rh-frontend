import {
  ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  ButtonComponent, ChipGroupComponent, MultiDatePickerComponent, TimePickerComponent,
} from '@khalilrebhiitec/daf360';
import type { ChipOption, TimePickerValue } from '@khalilrebhiitec/daf360';

import { DafModalComponent } from '../../../shared/daf-modal.component';
import { NoticeComponent } from '../../../shared/notice.component';
import { NotificationService } from '../../../core/notification.service';
import { InternshipService } from '../internship.service';
import { Internship, InternshipMeeting, MEETING_FREQUENCIES, MeetingFrequency } from '../internship.model';
import { errorMessage, localeOf, parseIsoDate } from '../internship-display';
import {
  atTime, browserZone, formatWall, MAX_MEETINGS, previewSchedule, scheduleErrors, todayIn, zonedInstant,
} from './meeting-schedule';

export type MeetingModalMode = 'plan' | 'add';

interface CustomRow { key: number; day: Date | null; }

const DEFAULT_START: TimePickerValue = { hours: 10, minutes: 0, seconds: 0 };
const DEFAULT_END: TimePickerValue = { hours: 11, minutes: 0, seconds: 0 };
/** Same bounds as the server (MeetingRules.MIN_DURATION / MAX_DURATION). */
const MIN_DURATION = 15, MAX_DURATION = 480;
let nextKey = 1;

/**
 * Plans the follow-up meetings of an internship (RH_MANAGE_INTERN_MEETINGS, design V1.1 §3):
 * - « plan »: a frequency (weekly, every two weeks, monthly, free dates), the 1st date + time
 *   (or the free dates), a duration — previewed up to the internship's effective end, the last
 *   one being the closing meeting. Planning again cancels and replaces the upcoming meetings.
 * - « add »: one more meeting (date + time + duration).
 * Dates and times are the WALL CLOCK of the intern's country (`internship.timeZone`, else the
 * meetings' zone, else the browser's): previewed and checked in that zone, sent as the matching
 * instants. The server recomputes the recurrence in the same zone and has the last word.
 */
@Component({
  selector: 'rh-meeting-plan-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DafModalComponent, NoticeComponent, ButtonComponent, ChipGroupComponent, MultiDatePickerComponent, TimePickerComponent, TranslatePipe],
  template: `
    <app-daf-modal
      [title]="(mode() === 'add' ? 'INTERNSHIPS.MEETINGS.ADD_TITLE' : 'INTERNSHIPS.MEETINGS.PLAN_TITLE') | translate"
      [visible]="!!mode() && !!internship()"
      [hasFooter]="true"
      size="lg"
      (closed)="closed.emit()">
      <div class="flex flex-col gap-5">
        @if (error()) {
          <rh-notice tone="danger">{{ error() }}</rh-notice>
        }
        <rh-notice icon="schedule">{{ 'INTERNSHIPS.MEETINGS.ZONE_HINT' | translate:{ zone: zone() } }}</rh-notice>
        @if (mode() === 'plan' && upcomingCount()) {
          <rh-notice tone="warning">{{ 'INTERNSHIPS.MEETINGS.REPLACE_WARNING' | translate:{ n: upcomingCount() } }}</rh-notice>
        }

        @if (mode() === 'plan') {
          <!-- Four fixed choices (server enum MeetingFrequency): all visible as chips, one click,
               and a sentence saying what the rhythm actually gives. -->
          <div class="flex flex-col gap-2">
            <daf-chip-group
              [options]="frequencyOptions()"
              [config]="{ label: ('INTERNSHIPS.MEETINGS.FREQUENCY' | translate), required: true, multiple: false }"
              [selected]="[frequency()]"
              (selectedChange)="onFrequency($event)" />
            <p class="flex items-center gap-1.5 text-body-sm text-on-surface-variant">
              <span class="material-symbols-outlined text-[16px] text-primary">event_repeat</span>{{ rhythm() }}
            </p>
          </div>
        }

        <!-- Date(s), then the time slot — start and end, the same for every meeting. -->
        @if (mode() === 'add' || frequency() !== 'CUSTOM') {
          <daf-multi-date-picker
            [value]="firstDay()"
            [config]="{ label: ((mode() === 'add' ? 'INTERNSHIPS.MEETINGS.DATE' : 'INTERNSHIPS.MEETINGS.FIRST_DATE') | translate),
                        placeholder: ('INTERNSHIPS.COMMON.SELECT' | translate), required: true, selectionMode: 'single',
                        minDate: minDay(), maxDate: maxDay() }"
            (valueChange)="firstDay.set(asDay($event))" />
        } @else {
          <div class="flex flex-col gap-3">
            @for (row of customRows(); track row.key; let i = $index) {
              <div class="grid grid-cols-[1fr_auto] items-end gap-3">
                <daf-multi-date-picker
                  [value]="row.day"
                  [config]="{ label: ('INTERNSHIPS.MEETINGS.DATE' | translate) + ' ' + (i + 1), placeholder: ('INTERNSHIPS.COMMON.SELECT' | translate),
                              required: true, selectionMode: 'single', minDate: minDay(), maxDate: maxDay() }"
                  (valueChange)="patchRow(row.key, { day: asDay($event) })" />
                <daf-button [options]="{ variant: 'ghost', size: 'sm', iconStart: 'delete', title: ('INTERNSHIPS.MEETINGS.CUSTOM_REMOVE' | translate),
                                         ariaLabel: ('INTERNSHIPS.MEETINGS.CUSTOM_REMOVE' | translate), disabled: customRows().length === 1 }"
                  class="text-danger" (onClick)="removeRow(row.key)" />
              </div>
            }
            <div>
              <daf-button [options]="{ variant: 'secondary', size: 'sm', iconStart: 'add', label: ('INTERNSHIPS.MEETINGS.CUSTOM_ADD' | translate),
                                       disabled: customRows().length >= maxMeetings }"
                (onClick)="addRow()" />
            </div>
          </div>
        }

        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <daf-time-picker [value]="startTime()" (valueChange)="startTime.set($event)" [config]="startConfig()" />
          <daf-time-picker [value]="endTime()" (valueChange)="endTime.set($event)" [config]="endConfig()" />
        </div>
        @if (duration() > 0) {
          <p class="-mt-3 text-body-sm text-on-surface-variant">
            {{ 'INTERNSHIPS.MEETINGS.DURATION_IS' | translate:{ d: durationLabel() } }}
          </p>
        }

        @if (mode() === 'plan' && dates().length && !errors().length) {
          <rh-notice tone="success" icon="event_available">
            <div class="flex flex-col gap-1">
              <span class="font-semibold">
                {{ 'INTERNSHIPS.MEETINGS.PREVIEW' | translate:{ n: dates().length, from: dateTime(dates()[0]), to: dateTime(dates()[dates().length - 1]) } }}
              </span>
              <div>
                <daf-button [options]="{ variant: 'ghost', size: 'xs', iconStart: showDates() ? 'expand_less' : 'expand_more',
                                         label: ('INTERNSHIPS.MEETINGS.PREVIEW_LIST' | translate) }"
                  (onClick)="showDates.set(!showDates())" />
              </div>
              @if (showDates()) {
                <ol class="ml-6 list-decimal text-body-sm text-on-surface-variant">
                  @for (d of dates(); track $index; let last = $last) {
                    <li>{{ dateTime(d) }} – {{ endOf(d) }}@if (last) { — <strong>{{ 'INTERNSHIPS.MEETINGS.FINAL' | translate }}</strong> }</li>
                  }
                </ol>
              }
            </div>
          </rh-notice>
        }

        @for (k of shownErrors(); track k) {
          <rh-notice tone="danger">{{ k | translate:{ max: maxMeetings, min: minDuration, maxH: maxDurationHours } }}</rh-notice>
        }

        <rh-notice>{{ 'INTERNSHIPS.MEETINGS.ORGANIZER_HINT' | translate }}</rh-notice>
      </div>

      <div slot="footer">
        <daf-button [options]="{ variant: 'secondary', label: ('INTERNSHIPS.COMMON.CANCEL' | translate) }" (onClick)="closed.emit()" />
        <daf-button
          [options]="{ variant: 'teal', iconStart: mode() === 'add' ? 'add' : 'event_repeat',
                       label: submitLabel(),
                       loading: submitting(), disabled: submitting() }"
          (onClick)="submit()" />
      </div>
    </app-daf-modal>
  `,
})
export class MeetingPlanModalComponent {
  private svc = inject(InternshipService);
  private translate = inject(TranslateService);
  private notify = inject(NotificationService);

  /** null = closed. */
  readonly mode = input<MeetingModalMode | null>(null);
  readonly internship = input<Internship | null>(null);
  readonly meetings = input<InternshipMeeting[]>([]);

  readonly saved = output<InternshipMeeting[]>();
  readonly closed = output<void>();

  protected readonly maxMeetings = MAX_MEETINGS;
  protected readonly frequency = signal<MeetingFrequency>('WEEKLY');
  protected readonly firstDay = signal<Date | null>(null);
  protected readonly startTime = signal<TimePickerValue | null>(DEFAULT_START);
  protected readonly endTime = signal<TimePickerValue | null>(DEFAULT_END);
  protected readonly customRows = signal<CustomRow[]>([]);
  protected readonly minDuration = MIN_DURATION;
  protected readonly maxDurationHours = MAX_DURATION / 60;

  /** Minutes between start and end (≤ 0 when the end is not after the start). */
  protected readonly duration = computed(() => {
    const a = this.startTime(), b = this.endTime();
    if (!a || !b) return 0;
    return (b.hours * 60 + b.minutes) - (a.hours * 60 + a.minutes);
  });
  protected readonly showDates = signal(false);
  protected readonly tried = signal(false);
  protected readonly submitting = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    effect(() => {
      const mode = this.mode();
      untracked(() => {
        if (!mode) return;
        this.frequency.set('WEEKLY');
        this.firstDay.set(null);
        this.startTime.set(DEFAULT_START);
        this.endTime.set(DEFAULT_END);
        this.customRows.set([{ key: nextKey++, day: null }]);
        this.showDates.set(false);
        this.tried.set(false);
        this.submitting.set(false);
        this.error.set(null);
      });
    });
  }

  private readonly locale = computed(() => localeOf(this.translate.currentLang()));
  protected dateTime(wall: Date): string { return formatWall(wall, this.locale()); }

  /** The intern's country zone (server), else the meetings' one, else the browser's. */
  protected readonly zone = computed(() =>
    this.internship()?.timeZone || this.meetings()[0]?.timeZone || browserZone());

  private timeConfig(key: string) {
    return { label: this.translate.instant(key), required: true, maxHours: 23, minuteStep: 15,
             display: 'time' as const, locale: this.locale() };
  }
  protected readonly startConfig = computed(() => { this.translate.currentLang(); return this.timeConfig('INTERNSHIPS.MEETINGS.START_TIME'); });
  protected readonly endConfig = computed(() => { this.translate.currentLang(); return this.timeConfig('INTERNSHIPS.MEETINGS.END_TIME'); });

  /** « 1 h 30 », « 45 min ». */
  protected readonly durationLabel = computed(() => {
    const d = this.duration(), h = Math.floor(d / 60), m = d % 60;
    return h ? (m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`) : `${m} min`;
  });

  /** End time of a previewed meeting, « 11:00 ». */
  protected endOf(start: Date): string {
    const e = new Date(start.getTime() + this.duration() * 60_000);
    return e.toLocaleTimeString(this.locale(), { hour: '2-digit', minute: '2-digit' });
  }

  protected readonly frequencyOptions = computed<ChipOption[]>(() => {
    this.translate.currentLang();
    return MEETING_FREQUENCIES.map(f => ({ value: f, label: this.translate.instant(`INTERNSHIPS.MEETINGS.FREQ.${f}`) }));
  });

  /** The chip group lets a chip be clicked off: keep the current frequency then. */
  protected onFrequency(values: string[]): void {
    const v = values[0] as MeetingFrequency | undefined;
    if (v && v !== this.frequency()) this.frequency.set(v);
  }

  private hhmm(t: TimePickerValue | null): string {
    return t ? `${String(t.hours).padStart(2, '0')}:${String(t.minutes).padStart(2, '0')}` : '—';
  }

  /** « Chaque mardi, de 10:00 à 11:00 » — the day comes from the first date (naive wall clock, UTC fields). */
  protected readonly rhythm = computed(() => {
    this.translate.currentLang();
    const t = (k: string, p?: object) => this.translate.instant(`INTERNSHIPS.MEETINGS.RHYTHM.${k}`, p);
    const from = this.hhmm(this.startTime()), to = this.hhmm(this.endTime());
    const freq = this.frequency();
    if (freq === 'CUSTOM') return t('CUSTOM', { from, to });
    const day = this.firstDay();
    if (!day) return t('PICK_DATE');
    if (freq === 'MONTHLY') {
      const n = day.getUTCDate();
      return t(n > 28 ? 'MONTHLY_CLAMP' : 'MONTHLY', { n, from, to });
    }
    const weekday = new Intl.DateTimeFormat(this.locale(), { weekday: 'long', timeZone: 'UTC' }).format(day);
    return t(freq, { day: weekday, from, to });
  });

  /** « Planifier 13 réunions » once the preview is valid, else the plain verb. */
  protected readonly submitLabel = computed(() => {
    this.translate.currentLang();
    if (this.mode() === 'add') return this.translate.instant('INTERNSHIPS.MEETINGS.ADD');
    const n = this.errors().length ? 0 : this.dates().length;
    if (!n) return this.translate.instant('INTERNSHIPS.MEETINGS.PLAN_SUBMIT');
    return this.translate.instant(n === 1 ? 'INTERNSHIPS.MEETINGS.PLAN_SUBMIT_ONE' : 'INTERNSHIPS.MEETINGS.PLAN_SUBMIT_N', { n });
  });

  private readonly startDay = computed(() => parseIsoDate(this.internship()?.startDate ?? null) ?? null);
  private readonly endDay = computed(() => parseIsoDate(this.internship()?.effectiveEndDate ?? null) ?? null);
  /** Picker bounds: from max(today in the country, start of the internship) to its effective end. */
  protected readonly minDay = computed(() => {
    const t = todayIn(this.zone());
    const s = this.startDay();
    return s && s > t ? s : t;
  });
  protected readonly maxDay = computed(() => this.endDay() ?? undefined);

  protected readonly upcomingCount = computed(() => this.meetings().filter(m => m.upcoming).length);

  private readonly incompleteRows = computed(() =>
    this.mode() === 'plan' && this.frequency() === 'CUSTOM' && this.customRows().some(r => !r.day));

  /** The meetings that would be created (country wall clock). */
  protected readonly dates = computed<Date[]>(() => {
    const end = this.internship()?.effectiveEndDate;
    if (!end) return [];
    const day = this.firstDay(), time = this.startTime();
    const first = day && time ? atTime(day, time.hours, time.minutes) : null;
    if (this.mode() === 'add') return first ? [first] : [];
    const custom = time ? this.customRows().filter(r => r.day).map(r => atTime(r.day!, time.hours, time.minutes)) : [];
    return previewSchedule(this.frequency(), first, end, custom);
  });

  protected readonly errors = computed<string[]>(() => {
    const s = this.internship();
    if (!s?.startDate || !s.effectiveEndDate) return [];
    const out = scheduleErrors(this.dates(), s.startDate, s.effectiveEndDate, this.zone());
    if (this.incompleteRows()) out.push('INTERNSHIPS.MEETINGS.INCOMPLETE');
    const d = this.duration();
    if (this.startTime() && this.endTime()) {
      if (d <= 0) out.push('INTERNSHIPS.MEETINGS.END_BEFORE_START');
      else if (d < MIN_DURATION || d > MAX_DURATION) out.push('INTERNSHIPS.MEETINGS.DURATION_RANGE');
    }
    return out;
  });

  /** « Aucune date » waits for a first attempt; the other errors follow the typing. */
  protected readonly shownErrors = computed(() =>
    this.errors().filter(k => this.tried() || (k !== 'INTERNSHIPS.MEETINGS.NO_DATE' && k !== 'INTERNSHIPS.MEETINGS.INCOMPLETE')));

  protected asDay(value: Date | Date[] | null): Date | null {
    return value instanceof Date ? value : null;
  }

  protected patchRow(key: number, change: Partial<CustomRow>): void {
    this.customRows.update(rows => rows.map(r => r.key === key ? { ...r, ...change } : r));
  }

  protected addRow(): void {
    this.customRows.update(rows => [...rows, { key: nextKey++, day: null }]);
  }

  protected removeRow(key: number): void {
    this.customRows.update(rows => rows.length > 1 ? rows.filter(r => r.key !== key) : rows);
  }

  protected submit(): void {
    const s = this.internship();
    const mode = this.mode();
    this.tried.set(true);
    if (!s || !mode || this.submitting() || this.errors().length) return;
    const zone = this.zone();
    const dates = this.dates().map(w => zonedInstant(w, zone));
    const call = mode === 'add'
      ? this.svc.addMeeting(s.id, { startAt: dates[0].toISOString(), durationMinutes: this.duration() })
      : this.svc.planMeetings(s.id, this.frequency() === 'CUSTOM'
          ? { frequency: 'CUSTOM', firstStartAt: null, durationMinutes: this.duration(), customStarts: dates.map(d => d.toISOString()) }
          : { frequency: this.frequency(), firstStartAt: dates[0].toISOString(), durationMinutes: this.duration(), customStarts: null });
    this.submitting.set(true);
    this.error.set(null);
    call.subscribe({
      next: list => {
        this.submitting.set(false);
        this.notify.success(this.translate.instant(mode === 'add' ? 'INTERNSHIPS.MEETINGS.ADDED' : 'INTERNSHIPS.MEETINGS.PLANNED'));
        this.saved.emit(list);
      },
      error: err => { this.submitting.set(false); this.error.set(errorMessage(err, this.translate)); },
    });
  }
}
