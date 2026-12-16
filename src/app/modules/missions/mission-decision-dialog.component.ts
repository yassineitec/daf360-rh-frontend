import {
  ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ButtonComponent, FormFieldComponent, MultiDatePickerComponent } from '@khalilrebhiitec/daf360';

import { DafModalComponent } from '../../shared/daf-modal.component';
import { dateToIso } from '../../shared/date-picker.utils';
import { Mission } from './mission.model';
import { MissionService } from './mission.service';
import { destination, durationDays, errorMessage, localeDate, localeOf, parseIsoDate } from './mission-display';

/** rh-service's limit on a refusal / postponement reason. */
const REASON_MAX = 900;

export type MissionDecisionMode = 'refuse' | 'postpone';

/**
 * « Refuser » / « Reporter » a mission (§3.3, §4). One modal for both, since both need a
 * reason; the postponement also takes the new dates.
 *
 * Owns its request: it calls the service and emits `done` with the server's mission, so
 * the page only has to swap the row. Errors (422 invalid transition, 409 overlap…) stay
 * in the modal with what was typed.
 */
@Component({
  selector: 'rh-mission-decision-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DafModalComponent, ButtonComponent, FormFieldComponent, MultiDatePickerComponent, TranslatePipe],
  template: `
    <app-daf-modal
      [title]="(mode() === 'refuse' ? 'MISSIONS.DECISION.REFUSE_TITLE' : 'MISSIONS.DECISION.POSTPONE_TITLE') | translate"
      [visible]="!!mission()"
      [hasFooter]="true"
      (closed)="closed.emit()">

      <div class="flex flex-col gap-5">
        @if (mission(); as m) {
          <div class="flex flex-col gap-1 rounded-xl bg-surface-container-low px-4 py-3">
            <span class="text-label-caps text-outline">{{ m.employeeName }} · {{ destination(m) }}</span>
            <span class="text-body-md font-semibold text-on-surface">{{ m.title }}</span>
            <span class="text-body-sm text-on-surface-variant">
              {{ localeDate(m.startDate) }} → {{ localeDate(m.endDate) }}
            </span>
          </div>

          @if (mode() === 'postpone' && m.status === 'VALIDATED') {
            <div class="flex items-start gap-2 rounded-xl bg-warning/10 px-4 py-3 text-sm text-on-surface">
              <span class="material-symbols-outlined text-[18px] text-warning">info</span>
              {{ 'MISSIONS.DECISION.POSTPONE_REVALIDATE' | translate }}
            </div>
          }
          @if (mode() === 'postpone' && m.expenseStatus === 'PENDING_FINANCE') {
            <div class="flex items-start gap-2 rounded-xl bg-warning/10 px-4 py-3 text-sm text-on-surface">
              <span class="material-symbols-outlined text-[18px] text-warning">info</span>
              {{ 'MISSIONS.DECISION.POSTPONE_EXPENSES_BACK' | translate }}
            </div>
          }
        }

        @if (error()) {
          <div class="flex items-center gap-2 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
            <span class="material-symbols-outlined text-[18px]">error</span>
            {{ error() }}
          </div>
        }

        @if (mode() === 'postpone') {
          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <daf-multi-date-picker
              [value]="startDate()"
              [config]="{
                label: ('MISSIONS.FORM.START_DATE' | translate),
                placeholder: ('MISSIONS.COMMON.SELECT' | translate),
                required: true, selectionMode: 'single'
              }"
              (valueChange)="start.set(dateToIso($event))" />
            <daf-multi-date-picker
              [value]="endDate()"
              [config]="{
                label: ('MISSIONS.FORM.END_DATE' | translate),
                placeholder: ('MISSIONS.COMMON.SELECT' | translate),
                required: true, selectionMode: 'single'
              }"
              (valueChange)="end.set(dateToIso($event))" />
          </div>
          @if (datesInvalid()) {
            <p class="-mt-3 text-body-sm text-danger">{{ 'MISSIONS.FORM.END_BEFORE_START' | translate }}</p>
          } @else if (duration() > 0) {
            <p class="-mt-3 text-body-sm text-on-surface-variant">
              {{ 'MISSIONS.FORM.DURATION' | translate:{ days: duration() } }}
            </p>
          }
        }

        <daf-form-field
          [value]="reason()"
          [options]="{
            type: 'textarea', rows: 3, fullWidth: true, maxLength: reasonMax, required: true,
            label: ((mode() === 'refuse' ? 'MISSIONS.DECISION.REFUSE_REASON' : 'MISSIONS.DECISION.POSTPONE_REASON') | translate),
            placeholder: ('MISSIONS.DECISION.REASON_PLACEHOLDER' | translate)
          }"
          (valueChange)="onReason($event)" />
      </div>

      <div slot="footer">
        <daf-button
          [options]="{ variant: 'secondary', label: ('MISSIONS.COMMON.CANCEL' | translate) }"
          (onClick)="closed.emit()" />
        <daf-button
          [options]="{
            variant: mode() === 'refuse' ? 'danger' : 'teal',
            iconStart: mode() === 'refuse' ? 'cancel' : 'event_repeat',
            label: ((mode() === 'refuse' ? 'MISSIONS.ACTIONS.REFUSE' : 'MISSIONS.ACTIONS.POSTPONE') | translate),
            loading: submitting(), disabled: submitting() || !canSubmit()
          }"
          (onClick)="submit()" />
      </div>
    </app-daf-modal>
  `,
})
export class MissionDecisionDialogComponent {
  private svc = inject(MissionService);
  private translate = inject(TranslateService);

  readonly mode    = input<MissionDecisionMode>('refuse');
  /** The mission decided on; null = closed. */
  readonly mission = input<Mission | null>(null);

  readonly closed = output<void>();
  readonly done   = output<Mission>();

  protected readonly reason = signal<string | null>(null);
  protected readonly start = signal('');
  protected readonly end = signal('');
  protected readonly submitting = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    // Reseeded on every open: a reason typed for one mission must never be sent for another.
    effect(() => {
      const m = this.mission();
      this.reason.set(null);
      this.error.set(null);
      this.submitting.set(false);
      this.start.set(m?.startDate ?? '');
      this.end.set(m?.endDate ?? '');
    });
  }

  private readonly locale = computed(() => localeOf(this.translate.currentLang()));
  protected readonly destination = destination;
  protected readonly dateToIso = dateToIso;
  protected readonly localeDate = (iso: string | null) => localeDate(iso, this.locale());

  protected readonly reasonMax = REASON_MAX;
  protected readonly startDate = computed(() => parseIsoDate(this.start()) ?? null);
  protected readonly endDate = computed(() => parseIsoDate(this.end()) ?? null);
  protected readonly datesInvalid = computed(() => !!this.start() && !!this.end() && this.end() < this.start());
  protected readonly duration = computed(() =>
    this.start() && this.end() ? durationDays(this.start(), this.end()) : 0);

  protected readonly canSubmit = computed(() => {
    const reason = this.reason()?.trim();
    if (!reason || reason.length > REASON_MAX) return false;
    if (this.mode() === 'refuse') return true;
    return !!this.start() && !!this.end() && !this.datesInvalid();
  });

  protected onReason(value: unknown): void {
    const text = typeof value === 'string' ? value : '';
    this.reason.set(text.trim().length ? text : null);
  }

  protected submit(): void {
    const m = this.mission();
    const reason = this.reason()?.trim();
    if (!m || !reason || !this.canSubmit()) return;
    this.submitting.set(true);
    this.error.set(null);
    const call = this.mode() === 'refuse'
      ? this.svc.refuse(m.id, reason)
      : this.svc.postpone(m.id, { startDate: this.start(), endDate: this.end(), reason });
    call.subscribe({
      next: saved => {
        this.submitting.set(false);
        this.done.emit(saved);
      },
      error: err => {
        this.submitting.set(false);
        this.error.set(errorMessage(err, this.translate));
      },
    });
  }
}
