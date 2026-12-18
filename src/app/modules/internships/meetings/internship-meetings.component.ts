import {
  ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input, output, signal, untracked,
} from '@angular/core';
import { Subscription } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ButtonComponent, FormFieldComponent, SkeletonComponent, StatusBadgeComponent } from '@khalilrebhiitec/daf360';

import { UserStore } from '../../../core/user.store';
import { NotificationService } from '../../../core/notification.service';
import { InternshipService } from '../internship.service';
import { Internship, InternshipMeeting } from '../internship.model';
import { canManageMeetings } from '../internship-access';
import { errorMessage, localeOf } from '../internship-display';
import {
  browserZone, CANCEL_REASON_MAX, formatInZone, MEETING_STATUS_VARIANTS, meetingLabelKey, SYNC_VARIANTS,
} from './meeting-schedule';
import { MeetingModalMode, MeetingPlanModalComponent } from './meeting-plan-modal.component';

/**
 * « Réunions de suivi » of an internship (design V1.1 §3), on its dossier card: chronological
 * list (cancelled ones greyed) with status, Teams link, synchronisation state, postponement
 * and feedback given by the supervisor (read-only here), reminders. With
 * RH_MANAGE_INTERN_MEETINGS (dossier not archived, internship neither cancelled nor closed):
 * plan / plan again, add, cancel an upcoming one (inline confirmation, optional reason), retry
 * the Teams synchronisation of a meeting not yet ended (a FAILED one). Every write answers with the
 * whole list, which replaces it. The Teams synchronisation runs asynchronously server-side: while a
 * meeting is PENDING the list is re-read a few seconds later (a few times), or on demand.
 */
@Component({
  selector: 'rh-internship-meetings',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonComponent, FormFieldComponent, SkeletonComponent, StatusBadgeComponent, MeetingPlanModalComponent, TranslatePipe],
  template: `
    <section class="flex flex-col gap-3 rounded-xl border border-outline-variant/40 px-4 py-4">
      <header class="flex flex-wrap items-center justify-between gap-2">
        <h4 class="flex items-center gap-2 text-title-sm font-semibold text-on-surface">
          <span class="material-symbols-outlined text-[18px] text-primary">event_repeat</span>
          {{ 'INTERNSHIPS.MEETINGS.TITLE' | translate }}
          @if (active().length) { <span class="text-body-sm font-normal text-outline">({{ active().length }})</span> }
        </h4>
        @if (canManage()) {
          <div class="flex flex-wrap gap-2">
            <daf-button [options]="{ variant: active().length ? 'secondary' : 'teal', size: 'sm', iconStart: 'event_repeat',
                                     label: ((active().length ? 'INTERNSHIPS.MEETINGS.REPLAN' : 'INTERNSHIPS.MEETINGS.PLAN') | translate) }"
              (onClick)="modal.set('plan')" />
            @if (active().length) {
              <daf-button [options]="{ variant: 'teal', size: 'sm', iconStart: 'add', label: ('INTERNSHIPS.MEETINGS.ADD' | translate) }"
                (onClick)="modal.set('add')" />
            }
          </div>
        }
      </header>

      @if (error()) {
        <div class="flex items-center gap-2 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
          <span class="material-symbols-outlined text-[18px]">error</span>{{ error() }}
        </div>
      }

      @if (loading()) {
        <daf-skeleton variant="block" radius="xl" width="100%" height="80px" />
      } @else if (!meetings().length) {
        <p class="text-body-md italic text-on-surface-variant">{{ 'INTERNSHIPS.MEETINGS.EMPTY' | translate }}</p>
      } @else {
        <ul class="flex flex-col divide-y divide-outline-variant/30">
          @for (m of sorted(); track m.id) {
            <li class="flex flex-col gap-2 py-3" [class.opacity-60]="m.status === 'CANCELLED'">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-body-md font-semibold text-on-surface">{{ meetingLabelKey(m) | translate:{ n: m.seq } }}</span>
                  @if (m.isFinal) {
                    <daf-badge [label]="'INTERNSHIPS.MEETINGS.FINAL_BADGE' | translate" [options]="{ variant: 'primary', size: 'sm', icon: 'flag' }" />
                  }
                  <daf-badge [label]="('INTERNSHIPS.MEETINGS.STATUS.' + m.status) | translate" [options]="{ variant: statusVariants[m.status], dot: true, size: 'sm' }" />
                  <span class="text-body-sm text-on-surface-variant">{{ dateTime(m.startAt, m.timeZone) }} · {{ m.durationMinutes }} {{ 'INTERNSHIPS.MEETINGS.MINUTES' | translate }}</span>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  @if (m.joinUrl && m.status !== 'CANCELLED') {
                    <a class="inline-flex items-center gap-1 text-body-sm font-semibold text-primary hover:underline"
                       [href]="m.joinUrl" target="_blank" rel="noopener">
                      <span class="material-symbols-outlined text-[16px]">videocam</span>{{ 'INTERNSHIPS.MEETINGS.JOIN' | translate }}
                    </a>
                  }
                  @if (m.status !== 'CANCELLED') {
                    <span [attr.title]="m.syncError">
                      <daf-badge [label]="('INTERNSHIPS.MEETINGS.SYNC.' + m.syncStatus) | translate" [options]="{ variant: syncVariants[m.syncStatus], size: 'sm', outline: true }" />
                    </span>
                  }
                  @if (m.status !== 'CANCELLED' && m.syncStatus === 'PENDING') {
                    <daf-button [options]="{ variant: 'ghost', size: 'xs', iconStart: 'refresh', title: ('INTERNSHIPS.MEETINGS.REFRESH' | translate),
                                             ariaLabel: ('INTERNSHIPS.MEETINGS.REFRESH' | translate) }"
                      (onClick)="refresh()" />
                  }
                  @if (canManage() && m.status !== 'CANCELLED' && !ended(m)
                       && (m.syncStatus === 'FAILED' || (m.syncStatus === 'PENDING' && pollGaveUp()))) {
                    <daf-button [options]="{ variant: 'ghost', size: 'xs', iconStart: 'sync', label: ('INTERNSHIPS.MEETINGS.RESYNC' | translate),
                                             loading: busyId() === m.id, disabled: !!busyId() }"
                      (onClick)="resync(m)" />
                  }
                  @if (canManage() && m.upcoming && confirmingId() !== m.id) {
                    <daf-button [options]="{ variant: 'ghost', size: 'xs', iconStart: 'event_busy', label: ('INTERNSHIPS.MEETINGS.CANCEL' | translate), disabled: !!busyId() }"
                      class="text-danger" (onClick)="askCancel(m)" />
                  }
                </div>
              </div>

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
                <div class="flex flex-col gap-1 rounded-xl bg-surface-container-low px-3 py-2">
                  <span class="text-label-caps text-outline">{{ 'INTERNSHIPS.MEETINGS.FEEDBACK' | translate:{ by: m.feedbackByName ?? '—', date: dateTime(m.feedbackAt, m.timeZone) } }}</span>
                  <p class="whitespace-pre-line text-body-md text-on-surface">{{ m.feedbackText }}</p>
                </div>
              }
              @if (m.questionnaireDue) {
                <div><daf-badge [label]="'INTERNSHIPS.MEETINGS.QUESTIONNAIRE_DUE' | translate" [options]="{ variant: 'warning', size: 'sm', icon: 'quiz' }" /></div>
              }
              @if (!m.feedbackText && m.feedbackDue) {
                <div class="flex flex-wrap items-center gap-2">
                  <daf-badge [label]="'INTERNSHIPS.MEETINGS.FEEDBACK_DUE' | translate" [options]="{ variant: 'warning', size: 'sm', icon: 'rate_review' }" />
                  @if (m.reminderCount) {
                    <span class="text-body-sm text-on-surface-variant">{{ 'INTERNSHIPS.MEETINGS.REMINDERS' | translate:{ n: m.reminderCount } }}</span>
                  }
                </div>
              }
              @if (m.status === 'CANCELLED') {
                <p class="text-body-sm text-on-surface-variant">
                  {{ 'INTERNSHIPS.MEETINGS.CANCELLED_BY' | translate:{ date: dateTime(m.cancelledAt, m.timeZone), by: m.cancelledByName ?? '—' } }}@if (m.cancelReason) { — {{ m.cancelReason }} }
                </p>
              }

              @if (confirmingId() === m.id) {
                <div class="flex flex-col gap-2 rounded-xl border border-danger/30 bg-danger/5 px-4 py-3">
                  <span class="text-body-md font-semibold text-on-surface">{{ 'INTERNSHIPS.MEETINGS.CANCEL_CONFIRM' | translate }}</span>
                  <daf-form-field
                    [value]="cancelReason()"
                    [options]="{ type: 'textarea', rows: 2, fullWidth: true, maxLength: reasonMax,
                                 label: ('INTERNSHIPS.MEETINGS.CANCEL_REASON' | translate) }"
                    (valueChange)="cancelReason.set(asText($event))" />
                  <div class="flex justify-end gap-2">
                    <daf-button [options]="{ variant: 'secondary', size: 'sm', label: ('INTERNSHIPS.COMMON.NO' | translate), disabled: busyId() === m.id }"
                      (onClick)="confirmingId.set(null)" />
                    <daf-button [options]="{ variant: 'danger', size: 'sm', iconStart: 'event_busy', label: ('INTERNSHIPS.COMMON.YES' | translate), loading: busyId() === m.id }"
                      (onClick)="cancel(m)" />
                  </div>
                </div>
              }
            </li>
          }
        </ul>
      }
    </section>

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
  protected readonly confirmingId = signal<number | null>(null);
  protected readonly cancelReason = signal('');
  protected readonly busyId = signal<number | null>(null);

  protected readonly statusVariants = MEETING_STATUS_VARIANTS;
  protected readonly syncVariants = SYNC_VARIANTS;
  protected readonly meetingLabelKey = meetingLabelKey;
  protected readonly reasonMax = CANCEL_REASON_MAX;

  private sub?: Subscription;
  /** Re-reads while a meeting is PENDING (asynchronous Teams sync): a few tries, a few seconds apart. */
  private pollTimer?: ReturnType<typeof setTimeout>;
  private pollTries = 0;
  /** Polling ended with a meeting still PENDING: « Réessayer la synchronisation » is offered for it. */
  protected readonly pollGaveUp = signal(false);
  private static readonly POLL_DELAY_MS = 4000;
  private static readonly POLL_MAX = 3;
  private readonly locale = computed(() => localeOf(this.translate.currentLang()));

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

  protected readonly sorted = computed(() =>
    [...this.meetings()].sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt) || a.seq - b.seq));
  protected readonly active = computed(() => this.meetings().filter(m => m.status !== 'CANCELLED'));

  /** In the intern's country zone (the meeting's own, else the internship's, else the browser's). */
  protected dateTime(iso: string | null, zone?: string | null): string {
    return formatInZone(iso, zone || this.internship().timeZone || browserZone(), this.locale());
  }

  protected asText(value: unknown): string { return typeof value === 'string' ? value : ''; }

  /** The server refuses to resync an ended meeting (422). */
  protected ended(m: InternshipMeeting): boolean { return Date.parse(m.endAt) <= Date.now(); }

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
    this.meetings.set(list);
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

  protected askCancel(m: InternshipMeeting): void {
    this.cancelReason.set('');
    this.confirmingId.set(m.id);
  }

  protected cancel(m: InternshipMeeting): void {
    if (this.busyId()) return;
    this.busyId.set(m.id);
    const reason = this.cancelReason().trim() || null;
    this.stopReads();
    this.svc.cancelMeeting(m.id, reason).subscribe({
      next: list => {
        this.busyId.set(null);
        this.confirmingId.set(null);
        this.written(list);
        this.notify.success(this.translate.instant('INTERNSHIPS.MEETINGS.CANCELLED_TOAST'));
      },
      // e.g. 422 « réunion de clôture non annulable » — the server's wording, as is.
      error: err => { this.busyId.set(null); this.confirmingId.set(null); this.error.set(errorMessage(err, this.translate)); },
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
