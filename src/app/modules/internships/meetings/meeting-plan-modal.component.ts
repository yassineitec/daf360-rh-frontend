import {
  ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  ButtonComponent, MultiDatePickerComponent, SelectComponent, TimePickerComponent,
} from '@khalilrebhiitec/daf360';
import type { SelectOption, TimePickerValue } from '@khalilrebhiitec/daf360';

import { DafModalComponent } from '../../../shared/daf-modal.component';
import { NotificationService } from '../../../core/notification.service';
import { InternshipService } from '../internship.service';
import { Internship, InternshipMeeting, MEETING_FREQUENCIES, MeetingFrequency } from '../internship.model';
import { errorMessage, localeOf, parseIsoDate } from '../internship-display';
import {
  atTime, browserZone, DURATION_OPTIONS, formatWall, MAX_MEETINGS, previewSchedule, scheduleErrors, todayIn, zonedInstant,
} from './meeting-schedule';

export type MeetingModalMode = 'plan' | 'add';

interface CustomRow { key: number; day: Date | null; time: TimePickerValue | null; }

const DEFAULT_TIME: TimePickerValue = { hours: 10, minutes: 0, seconds: 0 };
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
  imports: [DafModalComponent, ButtonComponent, MultiDatePickerComponent, SelectComponent, TimePickerComponent, TranslatePipe],
  template: `
    <app-daf-modal
      [title]="(mode() === 'add' ? 'INTERNSHIPS.MEETINGS.ADD_TITLE' : 'INTERNSHIPS.MEETINGS.PLAN_TITLE') | translate"
      [visible]="!!mode() && !!internship()"
      [hasFooter]="true"
      size="lg"
      (closed)="closed.emit()">
      <div class="flex flex-col gap-5">
        @if (error()) {
          <div class="flex items-center gap-2 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
            <span class="material-symbols-outlined text-[18px]">error</span>{{ error() }}
          </div>
        }
        <div class="flex items-center gap-2 text-body-sm text-on-surface-variant">
          <span class="material-symbols-outlined text-[16px] text-outline">schedule</span>{{ 'INTERNSHIPS.MEETINGS.ZONE_HINT' | translate:{ zone: zone() } }}
        </div>
        @if (mode() === 'plan' && upcomingCount()) {
          <div class="flex items-start gap-2 rounded-xl bg-warning/10 px-4 py-3 text-sm text-on-surface">
            <span class="material-symbols-outlined text-[18px] text-warning">warning</span>
            {{ 'INTERNSHIPS.MEETINGS.REPLACE_WARNING' | translate:{ n: upcomingCount() } }}
          </div>
        }

        @if (mode() === 'plan') {
          <daf-select
            [options]="frequencyOptions()"
            [config]="{ label: ('INTERNSHIPS.MEETINGS.FREQUENCY' | translate), required: true }"
            [selected]="[frequency()]"
            (selectedChange)="frequency.set($any($event[0] || 'WEEKLY'))" />
        }

        @if (mode() === 'add' || frequency() !== 'CUSTOM') {
          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <daf-multi-date-picker
              [value]="firstDay()"
              [config]="{ label: ((mode() === 'add' ? 'INTERNSHIPS.MEETINGS.DATE' : 'INTERNSHIPS.MEETINGS.FIRST_DATE') | translate),
                          placeholder: ('INTERNSHIPS.COMMON.SELECT' | translate), required: true, selectionMode: 'single',
                          minDate: minDay(), maxDate: maxDay() }"
              (valueChange)="firstDay.set(asDay($event))" />
            <daf-time-picker
              [value]="firstTime()"
              (valueChange)="firstTime.set($event)"
              [config]="timeConfig()" />
          </div>
        } @else {
          <div class="flex flex-col gap-3">
            @for (row of customRows(); track row.key; let i = $index) {
              <div class="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
                <daf-multi-date-picker
                  [value]="row.day"
                  [config]="{ label: ('INTERNSHIPS.MEETINGS.DATE' | translate) + ' ' + (i + 1), placeholder: ('INTERNSHIPS.COMMON.SELECT' | translate),
                              required: true, selectionMode: 'single', minDate: minDay(), maxDate: maxDay() }"
                  (valueChange)="patchRow(row.key, { day: asDay($event) })" />
                <daf-time-picker
                  [value]="row.time"
                  (valueChange)="patchRow(row.key, { time: $event })"
                  [config]="timeConfig()" />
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

        <daf-select
          [options]="durationOptions()"
          [config]="{ label: ('INTERNSHIPS.MEETINGS.DURATION' | translate), required: true }"
          [selected]="['' + duration()]"
          (selectedChange)="duration.set(+($event[0] || 60))" />

        @if (mode() === 'plan' && dates().length && !errors().length) {
          <div class="flex flex-col gap-2 rounded-xl bg-surface-container-low px-4 py-3">
            <span class="text-body-md font-semibold text-on-surface">
              {{ 'INTERNSHIPS.MEETINGS.PREVIEW' | translate:{ n: dates().length, from: dateTime(dates()[0]), to: dateTime(dates()[dates().length - 1]) } }}
            </span>
            <daf-button [options]="{ variant: 'ghost', size: 'xs', iconStart: showDates() ? 'expand_less' : 'expand_more',
                                     label: ('INTERNSHIPS.MEETINGS.PREVIEW_LIST' | translate) }"
              (onClick)="showDates.set(!showDates())" />
            @if (showDates()) {
              <ol class="ml-6 list-decimal text-body-sm text-on-surface-variant">
                @for (d of dates(); track $index; let last = $last) {
                  <li>{{ dateTime(d) }}@if (last) { — <strong>{{ 'INTERNSHIPS.MEETINGS.FINAL' | translate }}</strong> }</li>
                }
              </ol>
            }
          </div>
        }

        @if (shownErrors().length) {
          <ul class="flex flex-col gap-1 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
            @for (k of shownErrors(); track k) {
              <li class="flex items-center gap-2"><span class="material-symbols-outlined text-[16px]">error</span>{{ k | translate:{ max: maxMeetings } }}</li>
            }
          </ul>
        }

        <div class="flex items-start gap-2 rounded-xl bg-primary/5 px-4 py-3 text-sm text-on-surface-variant">
          <span class="material-symbols-outlined text-[18px] text-primary">info</span>{{ 'INTERNSHIPS.MEETINGS.ORGANIZER_HINT' | translate }}
        </div>
      </div>

      <div slot="footer">
        <daf-button [options]="{ variant: 'secondary', label: ('INTERNSHIPS.COMMON.CANCEL' | translate) }" (onClick)="closed.emit()" />
        <daf-button
          [options]="{ variant: 'teal', iconStart: mode() === 'add' ? 'add' : 'event_repeat',
                       label: ((mode() === 'add' ? 'INTERNSHIPS.MEETINGS.ADD' : 'INTERNSHIPS.MEETINGS.PLAN_SUBMIT') | translate),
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
  protected readonly firstTime = signal<TimePickerValue | null>(DEFAULT_TIME);
  protected readonly customRows = signal<CustomRow[]>([]);
  protected readonly duration = signal(60);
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
        this.firstTime.set(DEFAULT_TIME);
        this.customRows.set([{ key: nextKey++, day: null, time: DEFAULT_TIME }]);
        this.duration.set(60);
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

  protected readonly timeConfig = computed(() => ({
    label: this.translate.instant('INTERNSHIPS.MEETINGS.TIME'), required: true, maxHours: 23, minuteStep: 15,
    display: 'time' as const, locale: this.locale(),
  }));

  protected readonly frequencyOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    return MEETING_FREQUENCIES.map(f => ({ value: f, label: this.translate.instant(`INTERNSHIPS.MEETINGS.FREQ.${f}`) }));
  });

  protected readonly durationOptions = computed<SelectOption[]>(() => {
    const min = this.translate.instant('INTERNSHIPS.MEETINGS.MINUTES');
    return DURATION_OPTIONS.map(n => ({ value: String(n), label: `${n} ${min}` }));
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
    this.mode() === 'plan' && this.frequency() === 'CUSTOM' && this.customRows().some(r => !r.day || !r.time));

  /** The meetings that would be created (country wall clock). */
  protected readonly dates = computed<Date[]>(() => {
    const end = this.internship()?.effectiveEndDate;
    if (!end) return [];
    const day = this.firstDay(), time = this.firstTime();
    const first = day && time ? atTime(day, time.hours, time.minutes) : null;
    if (this.mode() === 'add') return first ? [first] : [];
    const custom = this.customRows().filter(r => r.day && r.time).map(r => atTime(r.day!, r.time!.hours, r.time!.minutes));
    return previewSchedule(this.frequency(), first, end, custom);
  });

  protected readonly errors = computed<string[]>(() => {
    const s = this.internship();
    if (!s?.startDate || !s.effectiveEndDate) return [];
    const out = scheduleErrors(this.dates(), s.startDate, s.effectiveEndDate, this.zone());
    if (this.incompleteRows()) out.push('INTERNSHIPS.MEETINGS.INCOMPLETE');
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
    this.customRows.update(rows => [...rows, { key: nextKey++, day: null, time: DEFAULT_TIME }]);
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
