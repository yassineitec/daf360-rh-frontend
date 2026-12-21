import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ActionMenuComponent, ButtonComponent, ProgressBarComponent, StatusBadgeComponent } from '@khalilrebhiitec/daf360';
import type { ActionMenuItem, ButtonVariant, ProgressVariant } from '@khalilrebhiitec/daf360';

import { ProfileFieldComponent } from '../../../shared/detail/profile-field.component';
import { SectionCardComponent } from '../../../shared/detail/section-card.component';
import { NoticeComponent } from '../../../shared/notice.component';
import { InternshipMeetingsComponent } from '../meetings/internship-meetings.component';
import { QuestionnaireAnswersComponent } from '../questionnaires/questionnaire-answers.component';
import { Internship } from '../internship.model';
import { InternshipActions, NO_INTERNSHIP_ACTIONS } from '../internship-access';
import {
  formatAmount, localeDate, localeDateTime, localeOf, statusKey, statusVariant,
} from '../internship-display';

/** What the card asks the dossier to do (Reprendre / Rouvrir are confirmed by the dossier, in the lib modal). */
export type InternshipCardAction =
  | 'edit' | 'suspend' | 'cancel' | 'resume' | 'close' | 'reopen' | 'endDate' | 'hrAppraisal';

/** The one action shown as a button, by priority; every other allowed action goes to the ⋮ menu. */
const PRIMARY_ORDER: { id: InternshipCardAction; icon: string; variant: ButtonVariant }[] = [
  { id: 'close', icon: 'task_alt', variant: 'teal' },
  { id: 'resume', icon: 'play_arrow', variant: 'teal' },
  { id: 'reopen', icon: 'lock_open', variant: 'secondary' },
];
const MENU_ORDER: { id: InternshipCardAction; icon: string; danger?: boolean }[] = [
  { id: 'edit', icon: 'edit' },
  { id: 'endDate', icon: 'event_available' },
  { id: 'reopen', icon: 'lock_open' },
  { id: 'suspend', icon: 'pause' },
  { id: 'cancel', icon: 'cancel', danger: true },
];
const ACTION_KEYS: Record<InternshipCardAction, string> = {
  edit: 'INTERNSHIPS.ACTIONS.EDIT', endDate: 'INTERNSHIPS.ACTIONS.END_DATE', hrAppraisal: 'INTERNSHIPS.ACTIONS.HR_APPRAISAL',
  close: 'INTERNSHIPS.ACTIONS.CLOSE', reopen: 'INTERNSHIPS.ACTIONS.REOPEN', resume: 'INTERNSHIPS.ACTIONS.RESUME',
  suspend: 'INTERNSHIPS.ACTIONS.SUSPEND', cancel: 'INTERNSHIPS.ACTIONS.CANCEL',
};
const DAY_MS = 86_400_000;
/** Days between two ISO dates (YYYY-MM-DD…), calendar days, no time-zone drift. */
function dayDiff(from: string, to: string): number {
  const utc = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((utc(to) - utc(from)) / DAY_MS);
}
function todayIso(): string {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
}

/**
 * One internship of the dossier, in sections (lib daf-card through rh-section-card): Résumé
 * (reference, status, progress, block C, actions), Appréciations (RH « Saisir / Modifier » right
 * there, supervisor read-only), Réunions de suivi, Questionnaires (collapsed). Details: reference, status, block C, actual end date (it replaces
 * the planned one for the status and the indicators, the planned one stays shown), manual
 * status (reason, by, on), closing, and the two distinct appraisals — RH (editable here)
 * and supervisor (read-only: entered in the supervisor's Self-Service).
 *
 * A progress bar over the period (day X of Y, days left — warning in the last 15 days).
 * Actions follow `actions` (rights × status): ONE button by priority (Clôturer, Reprendre,
 * Rouvrir), the others in the lib ⋮ menu (Annuler in red). Reprendre / Rouvrir are confirmed
 * by the dossier (lib modal); Clôturer opens the closing dialog (HR questionnaire, V1.1). Below the appraisals (V1.1): the follow-up
 * meetings and the questionnaires' answers.
 */
@Component({
  selector: 'rh-internship-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ActionMenuComponent, ButtonComponent, ProgressBarComponent, StatusBadgeComponent, ProfileFieldComponent, SectionCardComponent, NoticeComponent, InternshipMeetingsComponent, QuestionnaireAnswersComponent,
    TranslatePipe,
  ],
  template: `
    @let s = internship();
    <div class="flex flex-col gap-6">

      <!-- ── Résumé du stage ── -->
      <rh-section-card [title]="s.reference" icon="work">
        @if (primary() || menu().length) {
          <div sectionAction class="flex items-center gap-2">
            @if (primary(); as p) {
              <daf-button [options]="{ variant: p.variant, size: 'sm', iconStart: p.icon, label: (p.labelKey | translate) }"
                (onClick)="act.emit(p.id)" />
            }
            @if (menu().length) {
              <daf-action-menu [items]="menu()" [config]="{ label: ('INTERNSHIPS.CARD.MORE_ACTIONS' | translate) }"
                (itemClick)="act.emit($any($event.id))" />
            }
          </div>
        }

        <div class="flex flex-col gap-5">
          <div class="flex flex-col gap-1.5">
            <div class="flex flex-wrap items-center gap-2">
              <daf-badge [label]="statusKey(s.status) | translate" [options]="{ variant: statusVariant(s.status), dot: true }" />
              @if (s.closed) {
                <daf-badge [label]="'INTERNSHIPS.CARD.CLOSED' | translate" [options]="{ variant: 'neutral', size: 'sm', icon: 'lock' }" />
              }
            </div>
            <span class="text-title-sm font-semibold text-on-surface">{{ s.subject }}</span>
            <span class="text-body-md text-on-surface-variant">{{ s.typeLabel ?? '—' }}</span>
          </div>

          @if (progress(); as p) {
            <div class="flex flex-col gap-1.5">
              <daf-progress-bar [value]="p.pct" [options]="{ variant: p.variant, size: 'sm', rounded: true }" />
              <div class="flex flex-wrap items-center justify-between gap-2 text-body-sm">
                <span class="font-semibold text-on-surface">{{ p.main }}</span>
                @if (p.side) {
                  <span [class]="p.urgent ? 'font-semibold text-warning' : 'text-on-surface-variant'">{{ p.side }}</span>
                }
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
            <rh-notice [tone]="s.manualStatus === 'SUSPENDED' ? 'warning' : 'danger'"
                       [icon]="s.manualStatus === 'SUSPENDED' ? 'pause_circle' : 'cancel'">
              <span class="flex flex-col gap-0.5">
                <span class="font-semibold">{{ statusKey(s.manualStatus) | translate }} — {{ byOn(s.manualStatusByName, s.manualStatusAt) }}</span>
                @if (s.manualStatusReason) { <span>{{ 'INTERNSHIPS.CARD.MANUAL_REASON' | translate }} : {{ s.manualStatusReason }}</span> }
                <span class="opacity-80">{{ 'INTERNSHIPS.CARD.MANUAL_HINT' | translate }}</span>
              </span>
            </rh-notice>
          }
          @if (s.closed) {
            <rh-notice icon="lock">{{ 'INTERNSHIPS.CARD.CLOSED_BY' | translate:{ value: byOn(s.closedByName, s.closedAt) } }}</rh-notice>
          }
        </div>
      </rh-section-card>

      <!-- ── Appréciations ── -->
      <rh-section-card [title]="'INTERNSHIPS.CARD.APPRAISALS' | translate" icon="rate_review">
        <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section class="flex flex-col gap-2 rounded-xl bg-surface-container-low px-4 py-3">
            <div class="flex items-center justify-between gap-2">
              <h4 class="text-label-caps text-outline">{{ 'INTERNSHIPS.CARD.HR_APPRAISAL' | translate }}</h4>
              @if (actions().hrAppraisal) {
                <daf-button [options]="{ variant: s.hrAppraisal ? 'ghost' : 'secondary', size: 'xs', iconStart: s.hrAppraisal ? 'edit' : 'rate_review',
                                         label: ((s.hrAppraisal ? 'INTERNSHIPS.CARD.APPRAISAL_EDIT' : 'INTERNSHIPS.CARD.APPRAISAL_ENTER') | translate) }"
                  (onClick)="act.emit('hrAppraisal')" />
              }
            </div>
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
      </rh-section-card>

      <!-- ── Réunions de suivi, puis questionnaires (repliés) ── -->
      @if (showMeetings()) {
        <rh-internship-meetings [internship]="s" [archived]="archived()" (changed)="answers.reload()" />
      }
      <rh-questionnaire-answers #answers [internshipId]="s.id" [refreshKey]="s.closedAt" />
    </div>
  `,
})
export class InternshipCardComponent {
  private translate = inject(TranslateService);

  readonly internship = input.required<Internship>();
  readonly actions = input<InternshipActions>(NO_INTERNSHIP_ACTIONS);
  /** The dossier is archived (read-only meetings). */
  readonly archived = input(false);
  /** False on the « Stage en cours » tab: the meetings have their own dossier tab there. */
  readonly showMeetings = input(true);

  readonly act = output<InternshipCardAction>();

  protected readonly statusKey = statusKey;
  protected readonly statusVariant = statusVariant;
  private readonly locale = computed(() => localeOf(this.translate.currentLang()));

  protected readonly primary = computed(() => {
    const a = this.actions();
    const p = PRIMARY_ORDER.find(x => a[x.id]);
    return p ? { ...p, labelKey: ACTION_KEYS[p.id] } : null;
  });

  protected readonly menu = computed<ActionMenuItem[]>(() => {
    this.translate.currentLang();
    const a = this.actions();
    const main = this.primary()?.id;
    return MENU_ORDER.filter(x => a[x.id] && x.id !== main).map(x => ({
      id: x.id, icon: x.icon, label: this.translate.instant(ACTION_KEYS[x.id]),
      ...(x.danger ? { variant: 'danger' as const } : {}),
    }));
  });

  /** Where today falls in the period (planned start → effective end). */
  protected readonly progress = computed(() => {
    this.translate.currentLang();
    const s = this.internship();
    const end = s.effectiveEndDate || s.actualEndDate || s.endDate;
    if (!s.startDate || !end) return null;
    const t = (k: string, p?: object) => this.translate.instant(k, p);
    const total = Math.max(1, dayDiff(s.startDate, end) + 1);
    const today = todayIso();
    const stopped = s.status === 'CANCELLED' || s.status === 'SUSPENDED';
    if (dayDiff(today, s.startDate) > 0) {
      return { pct: 0, variant: 'tertiary' as ProgressVariant, urgent: false,
        main: t('INTERNSHIPS.CARD.PROGRESS_STARTS', { days: dayDiff(today, s.startDate) }),
        side: t('INTERNSHIPS.CARD.PROGRESS_TOTAL', { total }) };
    }
    if (dayDiff(end, today) > 0 || s.status === 'COMPLETED') {
      return { pct: 100, variant: (stopped ? 'secondary' : 'teal') as ProgressVariant, urgent: false,
        main: t('INTERNSHIPS.CARD.PROGRESS_DONE', { total }), side: '' };
    }
    const day = dayDiff(s.startDate, today) + 1;
    const left = dayDiff(today, end);
    const pct = Math.round((day / total) * 100);
    const urgent = !stopped && left <= 15;
    return {
      pct,
      variant: (stopped ? 'warning' : urgent ? 'warning' : 'teal') as ProgressVariant,
      urgent,
      main: t('INTERNSHIPS.CARD.PROGRESS_DAY', { day, total, pct }),
      side: left === 0 ? t('INTERNSHIPS.CARD.PROGRESS_LAST_DAY') : t('INTERNSHIPS.CARD.PROGRESS_LEFT', { days: left }),
    };
  });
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
