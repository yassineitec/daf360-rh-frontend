import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ButtonComponent, StatusBadgeComponent } from '@khalilrebhiitec/daf360';

import { ProfileFieldComponent } from '../../../shared/detail/profile-field.component';
import { InternshipMeetingsComponent } from '../meetings/internship-meetings.component';
import { QuestionnaireAnswersComponent } from '../questionnaires/questionnaire-answers.component';
import { Internship } from '../internship.model';
import { InternshipActions, NO_INTERNSHIP_ACTIONS } from '../internship-access';
import {
  formatAmount, localeDate, localeDateTime, localeOf, statusKey, statusVariant,
} from '../internship-display';

/** What the card asks the dossier to do. `confirm-*` answer the inline confirmation. */
export type InternshipCardAction =
  | 'edit' | 'suspend' | 'cancel' | 'resume' | 'close' | 'reopen' | 'endDate' | 'hrAppraisal'
  | 'confirm' | 'cancel-confirm';

/**
 * One internship of the dossier: reference, status, block C, actual end date (it replaces
 * the planned one for the status and the indicators, the planned one stays shown), manual
 * status (reason, by, on), closing, and the two distinct appraisals — RH (editable here)
 * and supervisor (read-only: entered in the supervisor's Self-Service).
 *
 * Buttons follow `actions` (rights × status). Reprendre / Rouvrir ask an inline
 * « Confirmer ? Oui / Non » (`confirming`), never a browser `confirm()`; Clôturer opens the
 * closing dialog (HR questionnaire, V1.1). Below the appraisals (V1.1): the follow-up
 * meetings and the questionnaires' answers.
 */
@Component({
  selector: 'rh-internship-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonComponent, StatusBadgeComponent, ProfileFieldComponent, InternshipMeetingsComponent, QuestionnaireAnswersComponent,
    TranslatePipe,
  ],
  template: `
    @let s = internship();
    <article class="flex flex-col gap-5 rounded-xl border border-outline-variant/40 bg-surface p-5">
      <header class="flex flex-wrap items-start justify-between gap-3">
        <div class="flex flex-col gap-1">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-title-sm font-bold text-on-surface">{{ s.reference }}</span>
            <daf-badge [label]="statusKey(s.status) | translate" [options]="{ variant: statusVariant(s.status), dot: true }" />
            @if (s.closed) {
              <daf-badge [label]="'INTERNSHIPS.CARD.CLOSED' | translate" [options]="{ variant: 'neutral', size: 'sm', icon: 'lock' }" />
            }
          </div>
          <span class="text-body-md text-on-surface-variant">{{ s.typeLabel ?? '—' }} · {{ s.subject }}</span>
        </div>
        @if (anyAction()) {
          <div class="flex flex-wrap items-center gap-2">
            @if (actions().edit) {
              <daf-button [options]="{ variant: 'secondary', size: 'sm', iconStart: 'edit', label: ('INTERNSHIPS.ACTIONS.EDIT' | translate) }" (onClick)="act.emit('edit')" />
            }
            @if (actions().endDate) {
              <daf-button [options]="{ variant: 'secondary', size: 'sm', iconStart: 'event_available', label: ('INTERNSHIPS.ACTIONS.END_DATE' | translate) }" (onClick)="act.emit('endDate')" />
            }
            @if (actions().hrAppraisal) {
              <daf-button [options]="{ variant: 'secondary', size: 'sm', iconStart: 'rate_review', label: ('INTERNSHIPS.ACTIONS.HR_APPRAISAL' | translate) }" (onClick)="act.emit('hrAppraisal')" />
            }
            @if (actions().close) {
              <daf-button [options]="{ variant: 'teal', size: 'sm', iconStart: 'task_alt', label: ('INTERNSHIPS.ACTIONS.CLOSE' | translate) }" (onClick)="act.emit('close')" />
            }
            @if (actions().reopen) {
              <daf-button [options]="{ variant: 'secondary', size: 'sm', iconStart: 'lock_open', label: ('INTERNSHIPS.ACTIONS.REOPEN' | translate) }" (onClick)="act.emit('reopen')" />
            }
            @if (actions().resume) {
              <daf-button [options]="{ variant: 'teal', size: 'sm', iconStart: 'play_arrow', label: ('INTERNSHIPS.ACTIONS.RESUME' | translate) }" (onClick)="act.emit('resume')" />
            }
            @if (actions().suspend) {
              <daf-button [options]="{ variant: 'secondary', size: 'sm', iconStart: 'pause', label: ('INTERNSHIPS.ACTIONS.SUSPEND' | translate) }" (onClick)="act.emit('suspend')" />
            }
            @if (actions().cancel) {
              <daf-button [options]="{ variant: 'danger', size: 'sm', iconStart: 'cancel', label: ('INTERNSHIPS.ACTIONS.CANCEL' | translate) }" (onClick)="act.emit('cancel')" />
            }
          </div>
        }
      </header>

      @if (confirming()) {
        <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-outline-variant/40 bg-surface-container-low px-4 py-3">
          <span class="text-body-md font-semibold text-on-surface">{{ confirmKey() | translate }}</span>
          <div class="flex items-center gap-2">
            <daf-button [options]="{ variant: 'secondary', size: 'sm', label: ('INTERNSHIPS.COMMON.NO' | translate), disabled: busy() }" (onClick)="act.emit('cancel-confirm')" />
            <daf-button [options]="{ variant: 'teal', size: 'sm', iconStart: 'check', label: ('INTERNSHIPS.COMMON.YES' | translate), loading: busy() }" (onClick)="act.emit('confirm')" />
          </div>
        </div>
      }

      <div class="grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
        <rh-profile-field [label]="'INTERNSHIPS.CARD.DEPARTMENT' | translate" [value]="s.departmentLabel ?? '—'" />
        <rh-profile-field [label]="'INTERNSHIPS.CARD.SUPERVISOR' | translate" [value]="s.supervisorName ?? '—'" />
        <rh-profile-field [label]="'INTERNSHIPS.CARD.PLANNED_PERIOD' | translate" [value]="date(s.startDate) + ' → ' + date(s.endDate)" />
        <rh-profile-field [label]="'INTERNSHIPS.CARD.STIPEND' | translate" [value]="amount()" />
        <rh-profile-field [label]="'INTERNSHIPS.CARD.CREATED' | translate" [value]="byOn(s.createdByName, s.createdAt)" />
        @if (s.actualEndDate) {
          <rh-profile-field [label]="'INTERNSHIPS.CARD.ACTUAL_END' | translate" [value]="date(s.actualEndDate)" valueClass="text-warning font-semibold" />
        }
      </div>
      @if (s.actualEndDate) {
        <p class="-mt-2 text-body-sm text-on-surface-variant">{{ 'INTERNSHIPS.CARD.ACTUAL_END_HINT' | translate }}</p>
      }
      @if (s.comment) {
        <rh-profile-field [label]="'INTERNSHIPS.CARD.COMMENT' | translate" [value]="s.comment" />
      }

      @if (s.manualStatus) {
        <div class="flex items-start gap-2 rounded-xl px-4 py-3 text-sm"
             [class.bg-warning/10]="s.manualStatus === 'SUSPENDED'" [class.bg-danger/10]="s.manualStatus === 'CANCELLED'">
          <span class="material-symbols-outlined text-[18px]" [class.text-warning]="s.manualStatus === 'SUSPENDED'"
                [class.text-danger]="s.manualStatus === 'CANCELLED'">{{ s.manualStatus === 'SUSPENDED' ? 'pause_circle' : 'cancel' }}</span>
          <div class="flex flex-col gap-0.5 text-on-surface">
            <span class="font-semibold">{{ statusKey(s.manualStatus) | translate }} — {{ byOn(s.manualStatusByName, s.manualStatusAt) }}</span>
            @if (s.manualStatusReason) { <span>{{ 'INTERNSHIPS.CARD.MANUAL_REASON' | translate }} : {{ s.manualStatusReason }}</span> }
            <span class="text-on-surface-variant">{{ 'INTERNSHIPS.CARD.MANUAL_HINT' | translate }}</span>
          </div>
        </div>
      }
      @if (s.closed) {
        <p class="text-body-sm text-on-surface-variant">
          <span class="material-symbols-outlined mr-1 align-middle text-[16px]">lock</span>
          {{ 'INTERNSHIPS.CARD.CLOSED_BY' | translate:{ value: byOn(s.closedByName, s.closedAt) } }}
        </p>
      }

      <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section class="flex flex-col gap-2 rounded-xl bg-surface-container-low px-4 py-3">
          <h4 class="text-label-caps text-outline">{{ 'INTERNSHIPS.CARD.HR_APPRAISAL' | translate }}</h4>
          @if (s.hrAppraisal) {
            <p class="whitespace-pre-line text-body-md text-on-surface">{{ s.hrAppraisal }}</p>
            <span class="text-body-sm text-outline">{{ byOn(s.hrAppraisalByName, s.hrAppraisalAt) }}</span>
          } @else {
            <p class="text-body-md italic text-on-surface-variant">{{ 'INTERNSHIPS.CARD.NONE' | translate }}</p>
          }
        </section>
        <section class="flex flex-col gap-2 rounded-xl bg-surface-container-low px-4 py-3">
          <h4 class="text-label-caps text-outline">{{ 'INTERNSHIPS.CARD.SUPERVISOR_APPRAISAL' | translate }}</h4>
          @if (s.supervisorAppraisal) {
            <p class="whitespace-pre-line text-body-md text-on-surface">{{ s.supervisorAppraisal }}</p>
            <span class="text-body-sm text-outline">{{ byOn(s.supervisorAppraisalByName, s.supervisorAppraisalAt) }}</span>
          } @else {
            <p class="text-body-md italic text-on-surface-variant">{{ 'INTERNSHIPS.CARD.NONE' | translate }}</p>
          }
          <span class="text-body-sm text-on-surface-variant">{{ 'INTERNSHIPS.CARD.SUPERVISOR_APPRAISAL_HINT' | translate }}</span>
        </section>
      </div>

      <rh-internship-meetings [internship]="s" [archived]="archived()" (changed)="answers.reload()" />
      <rh-questionnaire-answers #answers [internshipId]="s.id" [refreshKey]="s.closedAt" />
    </article>
  `,
})
export class InternshipCardComponent {
  private translate = inject(TranslateService);

  readonly internship = input.required<Internship>();
  readonly actions = input<InternshipActions>(NO_INTERNSHIP_ACTIONS);
  /** Action waiting for the inline confirmation (resume / reopen), if any. */
  readonly confirming = input<'resume' | 'reopen' | null>(null);
  /** The dossier is archived (read-only meetings). */
  readonly archived = input(false);
  readonly busy = input(false);

  readonly act = output<InternshipCardAction>();

  protected readonly statusKey = statusKey;
  protected readonly statusVariant = statusVariant;
  private readonly locale = computed(() => localeOf(this.translate.currentLang()));

  protected readonly anyAction = computed(() => Object.values(this.actions()).some(Boolean));
  protected readonly confirmKey = computed(() => `INTERNSHIPS.ACTIONS.CONFIRM_${(this.confirming() ?? 'resume').toUpperCase()}`);
  protected readonly amount = computed(() => {
    const s = this.internship();
    return s.stipendAmount === null ? '—' : formatAmount(s.stipendAmount, s.stipendCurrency, this.locale());
  });

  protected date(iso: string | null): string { return localeDate(iso, this.locale()); }

  protected byOn(by: string | null, at: string | null): string {
    this.translate.currentLang();
    if (!by && !at) return '—';
    return this.translate.instant('INTERNSHIPS.CARD.BY_ON', { by: by ?? '—', date: localeDateTime(at, this.locale()) });
  }
}
