import {
  ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input, output, signal, untracked,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  ActionMenuComponent, ButtonComponent, ChipGroupComponent, FormFieldComponent, MultiDatePickerComponent, SkeletonComponent,
  StatusBadgeComponent, TimePickerComponent,
} from '@khalilrebhiitec/daf360';
import type { ActionMenuItem, BadgeVariant, ChipOption, TimePickerValue } from '@khalilrebhiitec/daf360';

import { UserStore } from '../../../core/user.store';
import { NotificationService } from '../../../core/notification.service';
import { DafModalComponent } from '../../../shared/daf-modal.component';
import { NoticeComponent } from '../../../shared/notice.component';
import { EmptyStateComponent } from '../../../shared/empty-state.component';
import { SectionCardComponent } from '../../../shared/detail/section-card.component';
import { InternshipService } from '../internship.service';
import { Internship, InternshipMeeting, MeetingSyncStatus } from '../internship.model';
import { canManageMeetings } from '../internship-access';
import { errorMessage, localeOf, STAGES_BASE } from '../internship-display';
import {
  atTime, browserZone, CANCEL_REASON_MAX, formatInZone, todayIn, wallClockAt, zonedInstant, MEETING_STATUS_VARIANTS, meetingLabelKey, SYNC_VARIANTS,
} from './meeting-schedule';
import { MeetingModalMode, MeetingPlanModalComponent } from './meeting-plan-modal.component';
import { MeetingPvCardComponent } from './meeting-pv-card.component';

/** Meetings shown before « Voir les N autres ». */
const UPCOMING_SHOWN = 3;

/** The list shown: one state at a time, picked with the segmented control. */
type ListTab = 'UPCOMING' | 'DONE' | 'CANCELLED';

/** Date tile + time slot of a meeting, in the intern's country zone. */
interface MeetingWhen { day: string; month: string; weekday: string; slot: string; monthIso: string; }

/**
 * « Réunions de suivi » of an internship (design V1.1 §3), in its own tab of the dossier:
 * - a segmented control À venir · Réalisées · Annulées (with their counts) picks the list shown —
 *   three meetings, then « Voir les N autres »;
 * - each meeting: a date tile, its title, weekday + time slot (intern's country zone), the relative
 *   day (upcoming) or the supervisor feedback state (done), and a lib ⋮ menu; the next meeting is
 *   highlighted with « Rejoindre »; the status badge only when it says something (postponed, sync);
 * - a Teams state shared by every meeting (« Teams non configuré ») is a small mention with a tooltip;
 * - « Voir dans le calendrier » opens the planning calendar on the next meeting's month.
 * Cancelling is confirmed in a dialog with the optional reason. Every write answers with the whole
 * list, which replaces it. While a meeting's Teams sync is PENDING the list is re-read a few times.
 */
@Component({
  selector: 'rh-internship-meetings',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgTemplateOutlet, RouterLink, ActionMenuComponent, ButtonComponent, ChipGroupComponent, FormFieldComponent, SkeletonComponent, StatusBadgeComponent,
    MultiDatePickerComponent, TimePickerComponent,
    DafModalComponent, NoticeComponent, EmptyStateComponent, SectionCardComponent, MeetingPlanModalComponent, MeetingPvCardComponent, TranslatePipe,
  ],
  styles: [`
    /* Segmented control, same restyle of daf-chip-group as the planning / missions calendars. */
    .seg-chips ::ng-deep .flex-wrap { gap: 2px !important; padding: 3px; border-radius: 10px;
      background: var(--color-surface-container-low, #f1f3f5); }
    .seg-chips ::ng-deep button {
      border: 1.5px solid transparent !important; border-radius: 8px !important; padding: 5px 12px !important;
      background: transparent !important; box-shadow: none !important; font-size: 13px !important; font-weight: 500 !important;
      color: var(--color-on-surface-variant, #44474e) !important;
    }
    .seg-chips ::ng-deep button:hover { color: var(--color-on-surface, #1d2b3e) !important; }
    .seg-chips ::ng-deep button .material-symbols-outlined { display: none; }
    .seg-chips ::ng-deep button.bg-tertiary-container {
      background: #fff !important; font-weight: 600 !important; color: var(--color-on-surface, #1d2b3e) !important;
      border-color: var(--color-on-surface, #1d2b3e) !important;
    }
  `],
  template: `
    <rh-section-card [title]="'INTERNSHIPS.MEETINGS.TITLE' | translate" icon="event_repeat">
      @if (canManage()) {
        <div sectionAction class="flex flex-wrap justify-end gap-2">
          <daf-button [options]="{ variant: active().length ? 'secondary' : 'teal', size: 'sm', iconStart: 'event_repeat',
                                   label: ((active().length ? 'INTERNSHIPS.MEETINGS.REPLAN' : 'INTERNSHIPS.MEETINGS.PLAN') | translate) }"
            (onClick)="modal.set('plan')" />
          @if (active().length) {
            <daf-button [options]="{ variant: 'teal', size: 'sm', iconStart: 'add', label: ('INTERNSHIPS.MEETINGS.ADD' | translate) }"
              (onClick)="modal.set('add')" />
          }
        </div>
      }

      <div class="flex flex-col gap-4">
        @if (error()) {
          <rh-notice tone="danger">{{ error() }}</rh-notice>
        }

        @if (loading()) {
          <daf-skeleton variant="block" radius="xl" width="100%" height="120px" />
        } @else if (!meetings().length) {
          <rh-empty-state compact icon="event_repeat" [message]="'INTERNSHIPS.MEETINGS.EMPTY' | translate" />
        } @else {
          <!-- State switch (with counts) · Teams state · link to the planning calendar -->
          <div class="flex flex-wrap items-center justify-between gap-3">
            <daf-chip-group class="seg-chips" [options]="tabChips()" [config]="{ multiple: false }"
              [selected]="[tab()]" (selectedChange)="onTab($event)" />
            <div class="flex flex-wrap items-center gap-4">
              @if (sharedSync() === 'DISABLED') {
                <span class="flex cursor-help items-center gap-1 text-body-sm text-outline"
                      [attr.title]="'INTERNSHIPS.MEETINGS.SYNC_DISABLED_NOTICE' | translate">
                  <span class="material-symbols-outlined text-[16px]">videocam_off</span>{{ 'INTERNSHIPS.MEETINGS.TEAMS_OFF' | translate }}
                </span>
              }
              <a class="flex items-center gap-1 text-body-sm font-semibold text-primary hover:underline"
                 [routerLink]="planningLink" [queryParams]="{ month: calendarMonth() }">
                {{ 'INTERNSHIPS.MEETINGS.SEE_CALENDAR' | translate }}
                <span class="material-symbols-outlined text-[16px]">arrow_forward</span>
              </a>
            </div>
          </div>

          @if (list().length) {
            <ul class="flex flex-col gap-1">
              @for (m of shownList(); track m.id; let first = $first) {
                <ng-container [ngTemplateOutlet]="row" [ngTemplateOutletContext]="{ $implicit: m, highlight: first && tab() === 'UPCOMING' }" />
              }
            </ul>
            @if (list().length > upcomingShown) {
              <div>
                <daf-button
                  [options]="{ variant: 'secondary', size: 'sm', iconStart: showAll() ? 'expand_less' : 'expand_more',
                               label: showAll() ? ('INTERNSHIPS.MEETINGS.SHOW_LESS' | translate)
                                                : ('INTERNSHIPS.MEETINGS.SHOW_MORE' | translate:{ n: list().length - upcomingShown }) }"
                  (onClick)="showAll.set(!showAll())" />
              </div>
            }
          } @else {
            <rh-empty-state compact [icon]="tab() === 'CANCELLED' ? 'event_busy' : 'event_available'"
              [message]="('INTERNSHIPS.MEETINGS.NONE_' + tab()) | translate" />
          }
        }
      </div>
    </rh-section-card>

    <!-- One meeting: date tile, title, weekday + slot, relative day / feedback state, ⋮ -->
    <ng-template #row let-m let-highlight="highlight">
      <li class="flex flex-col gap-2 rounded-xl px-3 py-3"
          [class]="highlight ? 'border-l-4 border-primary bg-primary/5' : 'hover:bg-surface-container-low'"
          [class.opacity-60]="m.status === 'CANCELLED'">
        <div class="flex items-center gap-4">
          @if (when(m); as w) {
            <div class="flex w-12 shrink-0 flex-col items-center rounded-lg border border-outline-variant/50 bg-surface py-1 leading-none"
                 [class.border-primary]="highlight">
              <span class="text-[18px] font-bold" [class]="highlight ? 'text-primary' : 'text-on-surface'">{{ w.day }}</span>
              <span class="mt-0.5 text-[10px] font-semibold uppercase text-outline">{{ w.month }}</span>
            </div>
            <div class="flex min-w-0 flex-1 flex-col gap-0.5">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-body-md font-semibold text-on-surface" [class.line-through]="m.status === 'CANCELLED'">
                  {{ meetingLabelKey(m) | translate:{ n: m.seq } }}</span>
                @if (m.isFinal) {
                  <daf-badge [label]="'INTERNSHIPS.MEETINGS.FINAL_BADGE' | translate" [options]="{ variant: 'primary', size: 'sm', icon: 'flag' }" />
                }
                @if (m.status === 'POSTPONED') {
                  <daf-badge [label]="('INTERNSHIPS.MEETINGS.STATUS.' + m.status) | translate" [options]="{ variant: statusVariant(m), dot: true, size: 'sm' }" />
                }
                @if (m.status !== 'CANCELLED' && m.syncStatus !== sharedSync()) {
                  <span [attr.title]="m.syncError">
                    <daf-badge [label]="('INTERNSHIPS.MEETINGS.SYNC.' + m.syncStatus) | translate" [options]="{ variant: syncVariant(m), size: 'sm', outline: true }" />
                  </span>
                }
              </div>
              <span class="text-body-sm capitalize text-on-surface-variant">{{ w.weekday }} · {{ w.slot }}</span>
            </div>
          }
          <div class="flex shrink-0 flex-wrap items-center justify-end gap-2">
            @if (tab() === 'UPCOMING') {
              <span class="text-body-sm font-semibold first-letter:uppercase" [class]="highlight ? 'text-primary' : 'text-on-surface-variant'">
                {{ relativeDay(m) }}</span>
              @if (highlight && m.joinUrl) {
                <daf-button [options]="{ variant: 'teal', size: 'sm', iconStart: 'videocam', label: ('INTERNSHIPS.MEETINGS.JOIN' | translate) }"
                  (onClick)="join(m.joinUrl)" />
              } @else if (m.joinUrl) {
                <a class="inline-flex items-center gap-1 text-body-sm font-semibold text-primary hover:underline"
                   [href]="m.joinUrl" target="_blank" rel="noopener">
                  <span class="material-symbols-outlined text-[16px]">videocam</span>{{ 'INTERNSHIPS.MEETINGS.JOIN' | translate }}
                </a>
              }
            } @else if (tab() === 'DONE') {
              @if (m.feedbackText) {
                <daf-badge [label]="'INTERNSHIPS.MEETINGS.FEEDBACK_RECEIVED' | translate" [options]="{ variant: 'success', size: 'sm', icon: 'check' }" />
              } @else if (m.feedbackDue) {
                <daf-badge [label]="'INTERNSHIPS.MEETINGS.FEEDBACK_DUE' | translate" [options]="{ variant: 'warning', size: 'sm', icon: 'rate_review' }" />
              }
            }
            @if (menuOf(m); as items) {
              @if (items.length) {
                <daf-action-menu [items]="items" [config]="{ label: ('INTERNSHIPS.MEETINGS.MENU' | translate) }"
                  (itemClick)="onMenu(m, $event.id)" />
              }
            }
          </div>
        </div>

        <div class="flex flex-col gap-2 pl-16 empty:hidden">
          @if (m.status !== 'CANCELLED' && m.syncStatus === 'FAILED' && m.syncError) {
            <p class="flex items-start gap-1 text-body-sm text-danger">
              <span class="material-symbols-outlined text-[16px]">sync_problem</span>{{ m.syncError }}
            </p>
          }
          @if (m.postponedFrom) {
            <p class="text-body-sm text-warning">
              <span class="material-symbols-outlined mr-1 align-middle text-[16px]">update</span>
              {{ 'INTERNSHIPS.MEETINGS.POSTPONED_FROM' | translate:{ from: dateTime(m.postponedFrom, m.timeZone), reason: m.postponeReason ?? '—', by: m.postponedByName ?? '—' } }}
            </p>
          }
          @if (m.feedbackText) {
            <rh-meeting-pv-card [meeting]="m" [filedAt]="dateTime(m.feedbackAt, m.timeZone)"
              [open]="m.id === done()[0]?.id" [pdfLoading]="pdfLoadingId() === m.id" [pdfError]="pdfErrorId() === m.id"
              (download)="downloadPv(m)" />
          }
          @if (m.questionnaireDue) {
            <div><daf-badge [label]="'INTERNSHIPS.MEETINGS.QUESTIONNAIRE_DUE' | translate" [options]="{ variant: 'warning', size: 'sm', icon: 'quiz' }" /></div>
          }
          @if (!m.feedbackText && m.feedbackDue && m.reminderCount) {
            <span class="text-body-sm text-on-surface-variant">{{ 'INTERNSHIPS.MEETINGS.REMINDERS' | translate:{ n: m.reminderCount } }}</span>
          }
          @if (m.status === 'CANCELLED') {
            <p class="text-body-sm text-on-surface-variant">
              {{ 'INTERNSHIPS.MEETINGS.CANCELLED_BY' | translate:{ date: dateTime(m.cancelledAt, m.timeZone), by: m.cancelledByName ?? '—' } }}@if (m.cancelReason) { — {{ m.cancelReason }} }
            </p>
          }
        </div>
      </li>
    </ng-template>

    <!-- Cancelling: confirmation with the optional reason -->
    <app-daf-modal
      [title]="'INTERNSHIPS.MEETINGS.CANCEL_TITLE' | translate"
      [visible]="!!cancelling()"
      [hasFooter]="true"
      size="sm"
      (closed)="closeCancel()">
      @if (cancelling(); as m) {
        <div class="flex flex-col gap-4">
          <p class="text-body-md text-on-surface">
            <span class="font-semibold">{{ meetingLabelKey(m) | translate:{ n: m.seq } }}</span> · {{ dateTime(m.startAt, m.timeZone) }}
          </p>
          <p class="text-body-md text-on-surface-variant">{{ 'INTERNSHIPS.MEETINGS.CANCEL_CONFIRM' | translate }}</p>
          <daf-form-field
            [value]="cancelReason()"
            [options]="{ type: 'textarea', rows: 3, fullWidth: true, maxLength: reasonMax,
                         label: ('INTERNSHIPS.MEETINGS.CANCEL_REASON' | translate) }"
            (valueChange)="cancelReason.set(asText($event))" />
        </div>
      }
      <div slot="footer">
        <daf-button [options]="{ variant: 'secondary', label: ('INTERNSHIPS.COMMON.NO' | translate), disabled: !!busyId() }"
          (onClick)="closeCancel()" />
        <daf-button [options]="{ variant: 'danger', iconStart: 'event_busy', label: ('INTERNSHIPS.MEETINGS.CANCEL' | translate), loading: !!busyId() }"
          (onClick)="cancel()" />
      </div>
    </app-daf-modal>

    <!-- Postponing ONE meeting (RH): same rules as the supervisor's, who is notified. -->
    <app-daf-modal
      [title]="'INTERNSHIPS.MEETINGS.POSTPONE_TITLE' | translate"
      [visible]="!!postponing()"
      [hasFooter]="true"
      size="md"
      (closed)="closePostpone()">
      @if (postponing(); as m) {
        <div class="flex flex-col gap-4">
          <p class="text-body-md text-on-surface">
            <span class="font-semibold">{{ meetingLabelKey(m) | translate:{ n: m.seq } }}</span> · {{ dateTime(m.startAt, m.timeZone) }}
          </p>
          <rh-notice icon="event_repeat">
            {{ boundsText(m) }}
            <span class="mt-1 block">{{ 'INTERNSHIPS.MEETINGS.POSTPONE_KEPT' | translate:{ d: m.durationMinutes } }}</span>
          </rh-notice>
          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <daf-multi-date-picker
              [value]="ppDay()"
              [config]="{ label: ('INTERNSHIPS.MEETINGS.NEW_DATE' | translate), placeholder: ('INTERNSHIPS.COMMON.SELECT' | translate),
                          required: true, selectionMode: 'single', fullWidth: true, minDate: ppMinDay(), maxDate: ppMaxDay() }"
              (valueChange)="onPpDay($event)" />
            <daf-time-picker
              [value]="ppTime()"
              [config]="{ label: ('INTERNSHIPS.MEETINGS.NEW_TIME' | translate), required: true, maxHours: 23, minuteStep: 15,
                          display: 'time', locale: locale(), fullWidth: true }"
              (valueChange)="ppTime.set($event)" />
          </div>
          <daf-form-field
            [value]="ppReason()"
            [options]="{ type: 'textarea', rows: 3, fullWidth: true, maxLength: postponeReasonMax, required: true,
                         label: ('INTERNSHIPS.MEETINGS.POSTPONE_REASON' | translate) }"
            (valueChange)="ppReason.set(asText($event)); ppServer.set(null)" />
          @if (ppError() || ppServer(); as e) {
            <rh-notice tone="danger">{{ e }}</rh-notice>
          }
          <p class="text-body-sm text-on-surface-variant">{{ 'INTERNSHIPS.MEETINGS.POSTPONE_NOTIFY' | translate }}</p>
        </div>
      }
      <div slot="footer">
        <daf-button [options]="{ variant: 'secondary', label: ('INTERNSHIPS.COMMON.CANCEL' | translate), disabled: !!busyId() }"
          (onClick)="closePostpone()" />
        <daf-button [options]="{ variant: 'primary', iconStart: 'event_repeat', label: ('INTERNSHIPS.MEETINGS.POSTPONE' | translate),
                                 loading: !!busyId(), disabled: !!busyId() || !ppChosen() || !!ppError() || !ppReason().trim() }"
          (onClick)="postpone()" />
      </div>
    </app-daf-modal>

    <rh-meeting-plan-modal
      [mode]="modal()" [internship]="internship()" [meetings]="meetings()"
      (closed)="modal.set(null)" (saved)="onSaved($event)" />
  `,
})
export class InternshipMeetingsComponent {
  private svc = inject(InternshipService);
  private userStore = inject(UserStore);
  private translate = inject(TranslateService);
  private notify = inject(NotificationService);

  readonly internship = input.required<Internship>();
  readonly archived = input(false);
  /** The list changed through a write or a manual refresh (the card reloads the questionnaires' answers). */
  readonly changed = output<void>();

  protected readonly meetings = signal<InternshipMeeting[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly modal = signal<MeetingModalMode | null>(null);
  /** The meeting whose cancellation is being confirmed (dialog). */
  protected readonly cancelling = signal<InternshipMeeting | null>(null);
  protected readonly cancelReason = signal('');
  protected readonly busyId = signal<number | null>(null);
  /** The meeting being postponed (dialog), its new day / time and the reason. */
  protected readonly postponing = signal<InternshipMeeting | null>(null);
  protected readonly ppDay = signal<Date | null>(null);
  protected readonly ppTime = signal<TimePickerValue | null>(null);
  protected readonly ppReason = signal('');
  /** The server's refusal (400/422), shown in the dialog that stays open. */
  protected readonly ppServer = signal<string | null>(null);
  protected readonly postponeReasonMax = 1000;   // MeetingRules.REASON_MAX
  protected readonly showAll = signal(false);
  protected readonly tab = signal<ListTab>('UPCOMING');
  protected readonly planningLink = [STAGES_BASE, 'planning'];

  /** Typed lookups (the row template's `let-m` is untyped). */
  protected statusVariant(m: InternshipMeeting): BadgeVariant { return MEETING_STATUS_VARIANTS[m.status]; }
  protected syncVariant(m: InternshipMeeting): BadgeVariant { return SYNC_VARIANTS[m.syncStatus]; }
  protected readonly meetingLabelKey = meetingLabelKey;
  protected readonly reasonMax = CANCEL_REASON_MAX;
  protected readonly upcomingShown = UPCOMING_SHOWN;

  private sub?: Subscription;
  /** Re-reads while a meeting is PENDING (asynchronous Teams sync): a few tries, a few seconds apart. */
  private pollTimer?: ReturnType<typeof setTimeout>;
  private pollTries = 0;
  /** Polling ended with a meeting still PENDING: « Réessayer la synchronisation » is offered for it. */
  protected readonly pollGaveUp = signal(false);
  private static readonly POLL_DELAY_MS = 4000;
  private static readonly POLL_MAX = 3;
  protected readonly locale = computed(() => localeOf(this.translate.currentLang()));

  constructor() {
    // Reloads on every new internship object: a dossier write (closing, cancelling, changing the
    // supervisor, the dates or the actual end date) may have cancelled or updated meetings server-side.
    effect(() => {
      const s = this.internship();
      untracked(() => this.load(s.id));
    });
    inject(DestroyRef).onDestroy(() => { clearTimeout(this.pollTimer); this.sub?.unsubscribe(); });
  }

  protected readonly canManage = computed(() => {
    this.userStore.permissions();
    return canManageMeetings(this.internship(), this.archived(), c => this.userStore.hasPermission(c));
  });

  private readonly sorted = computed(() =>
    [...this.meetings()].sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt) || a.seq - b.seq));
  protected readonly active = computed(() => this.meetings().filter(m => m.status !== 'CANCELLED'));

  /** Not cancelled and not ended, chronological. */
  protected readonly upcoming = computed(() => this.sorted().filter(m => m.status !== 'CANCELLED' && !this.ended(m)));
  protected readonly next = computed<InternshipMeeting | null>(() => this.upcoming()[0] ?? null);
  protected readonly shownUpcoming = computed(() =>
    this.showAll() ? this.upcoming() : this.upcoming().slice(0, UPCOMING_SHOWN));
  /** Ended, not cancelled — most recent first. */
  protected readonly done = computed(() => this.sorted().filter(m => m.status !== 'CANCELLED' && this.ended(m)).reverse());
  /** Cancelled, most recent first. */
  protected readonly cancelledList = computed(() => this.sorted().filter(m => m.status === 'CANCELLED').reverse());

  /** The list of the chosen state, then its first three unless « Voir les N autres ». */
  protected readonly list = computed(() =>
    this.tab() === 'UPCOMING' ? this.upcoming() : this.tab() === 'DONE' ? this.done() : this.cancelledList());
  protected readonly shownList = computed(() => this.showAll() ? this.list() : this.list().slice(0, UPCOMING_SHOWN));

  protected readonly tabChips = computed<ChipOption[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const c = this.counts();
    return [
      { value: 'UPCOMING', label: `${t('INTERNSHIPS.MEETINGS.COUNT_UPCOMING')} ${c.upcoming}` },
      { value: 'DONE', label: `${t('INTERNSHIPS.MEETINGS.COUNT_DONE')} ${c.done}` },
      { value: 'CANCELLED', label: `${t('INTERNSHIPS.MEETINGS.COUNT_CANCELLED')} ${c.cancelled}` },
    ];
  });

  protected onTab(values: string[]): void {
    const v = values[0] as ListTab | undefined;
    if (v && v !== this.tab()) { this.tab.set(v); this.showAll.set(false); }
  }

  /** « 2026-12 » — the month the planning calendar opens on: the next meeting's, else the current one. */
  protected readonly calendarMonth = computed(() => {
    const n = this.next();
    return n ? this.when(n).monthIso : new Date().toISOString().slice(0, 7);
  });

  /** Date tile and slot, in the meeting's zone (« 21 » « déc. » · « lun. » · « 10:00 – 11:00 »). */
  protected when(m: InternshipMeeting): MeetingWhen {
    const zone = m.timeZone || this.internship().timeZone || browserZone();
    const loc = this.locale();
    const start = new Date(m.startAt), end = new Date(m.endAt);
    const f = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleString(loc, { timeZone: zone, ...o });
    const time = (d: Date) => f(d, { hour: '2-digit', minute: '2-digit' });
    return {
      day: f(start, { day: '2-digit' }),
      month: f(start, { month: 'short' }).replace('.', ''),
      weekday: f(start, { weekday: 'short' }),
      slot: `${time(start)} – ${time(end)}`,
      monthIso: start.toLocaleDateString('en-CA', { timeZone: zone }).slice(0, 7),
    };
  }

  protected readonly counts = computed(() => {
    const all = this.meetings();
    const cancelled = all.filter(m => m.status === 'CANCELLED').length;
    const upcoming = this.upcoming().length;
    return { done: all.length - cancelled - upcoming, upcoming, cancelled };
  });

  /** The Teams state every active meeting shares (said once above the list), or null. */
  protected readonly sharedSync = computed<MeetingSyncStatus | null>(() => {
    const active = this.active();
    if (!active.length) return null;
    const first = active[0].syncStatus;
    return first === 'DISABLED' && active.every(m => m.syncStatus === first) ? first : null;
  });

  /** In the intern's country zone (the meeting's own, else the internship's, else the browser's). */
  protected dateTime(iso: string | null, zone?: string | null): string {
    return formatInZone(iso, zone || this.internship().timeZone || browserZone(), this.locale());
  }

  /** « aujourd'hui » / « demain » / « dans N jours », counted in the meeting's zone. */
  protected relativeDay(m: InternshipMeeting): string {
    this.translate.currentLang();
    const zone = m.timeZone || this.internship().timeZone || browserZone();
    const day = (d: Date) => {
      const [y, mo, da] = d.toLocaleDateString('en-CA', { timeZone: zone }).split('-').map(Number);
      return Date.UTC(y, mo - 1, da);
    };
    const n = Math.round((day(new Date(m.startAt)) - day(new Date())) / 86_400_000);
    if (n <= 0) return this.translate.instant('INTERNSHIPS.MEETINGS.NEXT_TODAY');
    if (n === 1) return this.translate.instant('INTERNSHIPS.MEETINGS.NEXT_TOMORROW');
    return this.translate.instant('INTERNSHIPS.MEETINGS.NEXT_IN', { n });
  }

  protected asText(value: unknown): string { return typeof value === 'string' ? value : ''; }

  // ── PV de réunion (V160) ──
  protected readonly pdfLoadingId = signal<number | null>(null);
  protected readonly pdfErrorId = signal<number | null>(null);

  /** « Compte rendu (PDF) » of the meeting's PV, downloaded as a file. */
  protected downloadPv(m: InternshipMeeting): void {
    this.pdfLoadingId.set(m.id);
    this.pdfErrorId.set(null);
    this.svc.meetingPvPdf(m.id).subscribe({
      next: blob => {
        this.pdfLoadingId.set(null);
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `pv-reunion-suivi-${this.internship().reference || m.internshipId}-${m.seq}.pdf`;
        link.click();
        URL.revokeObjectURL(url);
      },
      error: () => { this.pdfLoadingId.set(null); this.pdfErrorId.set(m.id); },
    });
  }

  /** The server refuses to resync an ended meeting (422). */
  protected ended(m: InternshipMeeting): boolean { return Date.parse(m.endAt) <= Date.now(); }

  /** The ⋮ entries of a meeting (none for a cancelled one). */
  protected menuOf(m: InternshipMeeting): ActionMenuItem[] {
    this.translate.currentLang();
    if (m.status === 'CANCELLED') return [];
    const t = (k: string) => this.translate.instant(k);
    const busy = !!this.busyId();
    const items: ActionMenuItem[] = [];
    if (m.syncStatus === 'PENDING') items.push({ id: 'refresh', icon: 'refresh', label: t('INTERNSHIPS.MEETINGS.REFRESH') });
    if (this.canManage() && !this.ended(m)
        && (m.syncStatus === 'FAILED' || (m.syncStatus === 'PENDING' && this.pollGaveUp()))) {
      items.push({ id: 'resync', icon: 'sync', label: t('INTERNSHIPS.MEETINGS.RESYNC'), disabled: busy });
    }
    if (this.canManage() && m.upcoming && m.postponeLimit) {
      items.push({ id: 'postpone', icon: 'event_repeat', label: t('INTERNSHIPS.MEETINGS.POSTPONE'), disabled: busy });
    }
    if (this.canManage() && m.upcoming) {
      items.push({ id: 'cancel', icon: 'event_busy', label: t('INTERNSHIPS.MEETINGS.CANCEL'), variant: 'danger', disabled: busy });
    }
    return items;
  }

  protected onMenu(m: InternshipMeeting, id: string): void {
    if (id === 'refresh') this.refresh();
    else if (id === 'resync') this.resync(m);
    else if (id === 'cancel') { this.cancelReason.set(''); this.cancelling.set(m); }
    else if (id === 'postpone') this.startPostpone(m);
  }

  // ── Report d'une réunion (RH) ──
  private zoneOf(m: InternshipMeeting): string { return m.timeZone || this.internship().timeZone || browserZone(); }

  private startPostpone(m: InternshipMeeting): void {
    const w = wallClockAt(new Date(m.startAt), this.zoneOf(m));
    this.ppDay.set(new Date(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate()));
    this.ppTime.set({ hours: w.getUTCHours(), minutes: w.getUTCMinutes(), seconds: 0 });
    this.ppReason.set('');
    this.ppServer.set(null);
    this.postponing.set(m);
  }

  protected closePostpone(): void {
    if (this.busyId()) return;
    this.postponing.set(null);
  }

  protected onPpDay(v: unknown): void {
    const d = Array.isArray(v) ? v[0] : v;
    this.ppDay.set(d instanceof Date ? d : d ? new Date(String(d)) : null);
  }

  /** The chosen instant, read in the meeting's zone (not the browser's). */
  protected readonly ppChosen = computed<Date | null>(() => {
    const m = this.postponing(), d = this.ppDay(), t = this.ppTime();
    if (!m || !d || !t) return null;
    return zonedInstant(atTime(d, t.hours, t.minutes), this.zoneOf(m));
  });

  protected readonly ppMinDay = computed(() => { const m = this.postponing(); return m ? todayIn(this.zoneOf(m)) : undefined; });

  /** Last selectable day: the day before the limit's instant (exclusive bound), in the meeting's zone. */
  protected readonly ppMaxDay = computed(() => {
    const m = this.postponing();
    if (!m?.postponeLimit) return undefined;
    const w = wallClockAt(new Date(Date.parse(m.postponeLimit) - 60_000), this.zoneOf(m));
    return new Date(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate());
  });

  /** Same bounds as MeetingRules (the server has the last word). */
  protected readonly ppError = computed<string | null>(() => {
    this.translate.currentLang();
    const m = this.postponing(), c = this.ppChosen();
    if (!m || !c) return null;
    const t = (k: string) => this.translate.instant('INTERNSHIPS.MEETINGS.' + k);
    if (c.getTime() <= Date.now()) return t('POSTPONE_ERR_PAST');
    if (m.postponeAfter && c.getTime() <= Date.parse(m.postponeAfter)) return t('POSTPONE_ERR_EARLY');
    if (c.getTime() === Date.parse(m.startAt)) return t('POSTPONE_ERR_SAME');
    if (m.postponeLimit && c.getTime() >= Date.parse(m.postponeLimit)) return t('POSTPONE_ERR_LATE');
    return null;
  });

  /** « Entre le … et le … » / « au plus tard le … (fin du stage) ». */
  protected boundsText(m: InternshipMeeting): string {
    this.translate.currentLang();
    const zone = this.zoneOf(m);
    const after = m.postponeAfter ? formatInZone(m.postponeAfter, zone, this.locale()) : null;
    let before: string;
    if (m.isFinal && m.postponeLimit) {
      const day = new Date(Date.parse(m.postponeLimit) - 60_000)
        .toLocaleDateString(this.locale(), { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: zone });
      before = this.translate.instant('INTERNSHIPS.MEETINGS.POSTPONE_LAST_DAY', { day });
    } else {
      before = this.translate.instant('INTERNSHIPS.MEETINGS.POSTPONE_BEFORE',
        { limit: m.postponeLimit ? formatInZone(m.postponeLimit, zone, this.locale()) : '—' });
    }
    return after ? this.translate.instant('INTERNSHIPS.MEETINGS.POSTPONE_AFTER', { after }) + ' · ' + before : before;
  }

  protected postpone(): void {
    const m = this.postponing(), c = this.ppChosen(), reason = this.ppReason().trim();
    if (!m || !c || !reason || this.ppError() || this.busyId()) return;
    this.busyId.set(m.id);
    this.stopReads();
    this.svc.postponeMeeting(m.id, c.toISOString(), reason).subscribe({
      next: list => {
        this.busyId.set(null);
        this.postponing.set(null);
        this.written(list);
        this.notify.success(this.translate.instant('INTERNSHIPS.MEETINGS.POSTPONED_TOAST'));
      },
      // 400/422 du serveur (bornes, réunion commencée…) : son libellé, tel quel, dans la fenêtre restée ouverte.
      error: err => { this.busyId.set(null); this.ppServer.set(errorMessage(err, this.translate)); },
    });
  }

  protected join(url: string): void { window.open(url, '_blank', 'noopener'); }

  protected closeCancel(): void {
    if (this.busyId()) return;
    this.cancelling.set(null);
  }

  /** On demand (« Synchronisation en cours »): re-read now, polling restarts. */
  protected refresh(): void {
    this.pollTries = 0;
    this.load(this.internship().id);
    this.changed.emit();
  }

  /** A write answers with the list: the in-flight GET and the poll timer must not overwrite it. */
  private stopReads(): void {
    this.sub?.unsubscribe();
    clearTimeout(this.pollTimer);
  }

  private written(list: InternshipMeeting[]): void {
    this.stopReads();
    this.loading.set(false);
    this.setList(list);
    this.changed.emit();
  }

  /** Every fresh list goes through here: polls again while a meeting is still PENDING. */
  private setList(list: InternshipMeeting[], fromPoll = false): void {
    const first = !this.meetings().length;
    this.meetings.set(list);
    // First list: open on « À venir », or on « Réalisées » when nothing is left to come.
    if (first && !this.upcoming().length && this.done().length) this.tab.set('DONE');
    this.error.set(null);
    clearTimeout(this.pollTimer);
    if (!fromPoll) this.pollTries = 0;
    const pending = list.some(m => m.status !== 'CANCELLED' && m.syncStatus === 'PENDING');
    this.pollGaveUp.set(pending && this.pollTries >= InternshipMeetingsComponent.POLL_MAX);
    if (pending && this.pollTries < InternshipMeetingsComponent.POLL_MAX) {
      this.pollTries++;
      this.pollTimer = setTimeout(() => this.load(this.internship().id, true), InternshipMeetingsComponent.POLL_DELAY_MS);
    }
  }

  private load(id: number, fromPoll = false): void {
    this.sub?.unsubscribe();
    this.loading.set(this.meetings().length === 0);
    this.sub = this.svc.meetings(id).subscribe({
      next: list => { this.loading.set(false); this.setList(list, fromPoll); },
      error: err => { this.loading.set(false); this.error.set(errorMessage(err, this.translate)); },
    });
  }

  protected onSaved(list: InternshipMeeting[]): void {
    this.modal.set(null);
    this.written(list);
  }

  protected cancel(): void {
    const m = this.cancelling();
    if (!m || this.busyId()) return;
    this.busyId.set(m.id);
    const reason = this.cancelReason().trim() || null;
    this.stopReads();
    this.svc.cancelMeeting(m.id, reason).subscribe({
      next: list => {
        this.busyId.set(null);
        this.cancelling.set(null);
        this.written(list);
        this.notify.success(this.translate.instant('INTERNSHIPS.MEETINGS.CANCELLED_TOAST'));
      },
      // e.g. 422 « réunion de clôture non annulable » — the server's wording, as is.
      error: err => { this.busyId.set(null); this.cancelling.set(null); this.error.set(errorMessage(err, this.translate)); },
    });
  }

  protected resync(m: InternshipMeeting): void {
    if (this.busyId()) return;
    this.busyId.set(m.id);
    this.stopReads();
    this.svc.resyncMeeting(m.id).subscribe({
      next: list => {
        this.busyId.set(null);
        this.written(list);
        this.notify.success(this.translate.instant('INTERNSHIPS.MEETINGS.RESYNCED'));
      },
      error: err => { this.busyId.set(null); this.error.set(errorMessage(err, this.translate)); },
    });
  }
}
