import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ButtonComponent, DrawerComponent, StatusBadgeComponent } from '@khalilrebhiitec/daf360';

import { SectionCardComponent } from '../../shared/detail/section-card.component';
import { ProfileFieldComponent } from '../../shared/detail/profile-field.component';
import { EMPTY, Observable } from 'rxjs';
import type { BadgeVariant } from '@khalilrebhiitec/daf360';
import { HistoryEntry, HistoryTableComponent } from '../../shared/history/history-table.component';

/** Étape → domaine du fil. */
const STEP_AREA: Record<string, string> = {
  SUBMIT: 'DEMANDE', CANCEL: 'DEMANDE', ESCALATE: 'DECISION', APPROVE: 'DECISION', REJECT: 'DECISION', CONVERT: 'CONTRAT',
};
const STEP_BADGE: Record<string, BadgeVariant> = { DEMANDE: 'primary', DECISION: 'warning', CONTRAT: 'success' };
import { errorMessage, formatAmount, localeDate, localeDateTime, localeOf } from '../missions/mission-display';
import { CdiConversion, CdiDecisionAction } from './cdi-conversion.model';
import { CdiConversionService } from './cdi-conversion.service';
import { cdiStatusKey, cdiStatusVariant } from './cdi-conversion-display';

export type CdiDrawerAction = CdiDecisionAction | 'CANCEL';

/**
 * One CIVP → CDI request: what was asked, what was retained, who did what (timeline), and
 * the buttons the caller may use — straight from the backend's can* flags, so a button
 * shown is a button the server accepts.
 *
 * NB: never a backtick inside this template literal — it ends the string.
 */
@Component({
  selector: 'rh-cdi-conversion-detail-drawer',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DrawerComponent, StatusBadgeComponent, ButtonComponent, SectionCardComponent,
    ProfileFieldComponent, HistoryTableComponent, RouterLink, TranslatePipe,
  ],
  template: `
    <daf-drawer
      [open]="open()"
      (openChange)="onOpenChange($event)"
      [config]="{
        title: request()?.employeeName ?? ('CDI_CONVERSION.DETAIL.TITLE' | translate),
        icon: 'workspace_premium',
        width: '520px',
        showToggle: false,
        closeLabel: ('CDI_CONVERSION.ACTIONS.CLOSE' | translate)
      }">

      @if (request(); as r) {
        <div class="flex flex-wrap items-center justify-between gap-2">
          <daf-badge [label]="statusKey(r) | translate" [options]="{ variant: statusVariant(r) }" />
          <a [routerLink]="['/rh/profiles', r.employeeProfileId]" [queryParams]="{ tab: 'historique' }"
             class="text-body-sm font-semibold text-teal hover:underline">
            {{ 'CDI_CONVERSION.DETAIL.OPEN_PROFILE' | translate }}
          </a>
        </div>

        @if (r.canDecide || r.canCancel) {
          <div class="flex flex-wrap gap-2">
            @if (r.canDecide) {
              <daf-button [options]="{ variant: 'teal', size: 'sm', iconStart: 'check_circle', label: ('CDI_CONVERSION.ACTIONS.APPROVE' | translate) }"
                (onClick)="act.emit('APPROVE')" />
              <daf-button [options]="{ variant: 'danger', size: 'sm', iconStart: 'cancel', label: ('CDI_CONVERSION.ACTIONS.REJECT' | translate) }"
                (onClick)="act.emit('REJECT')" />
            }
            @if (r.canEscalate) {
              <daf-button [options]="{ variant: 'secondary', size: 'sm', iconStart: 'trending_up', label: ('CDI_CONVERSION.ACTIONS.ESCALATE' | translate) }"
                (onClick)="act.emit('ESCALATE')" />
            }
            @if (r.canCancel) {
              <daf-button [options]="{ variant: 'ghost', size: 'sm', iconStart: 'block', label: ('CDI_CONVERSION.ACTIONS.CANCEL_REQUEST' | translate) }"
                (onClick)="act.emit('CANCEL')" />
            }
          </div>
        }

        @if (r.canConvert) {
          <div class="flex items-center gap-2 rounded-xl bg-info/10 px-4 py-3 text-body-sm text-on-surface">
            <span class="material-symbols-outlined text-[18px] text-info">info</span>
            {{ 'CDI_CONVERSION.DETAIL.TO_CONVERT' | translate }}
          </div>
        }

        <rh-section-card [title]="'CDI_CONVERSION.DETAIL.REQUEST' | translate" icon="assignment">
          <div class="grid grid-cols-1 gap-x-8 gap-y-5 min-[420px]:grid-cols-2">
            @for (row of requestRows(); track row.label) {
              <rh-profile-field [label]="row.label" [value]="row.value" variant="stacked" />
            }
          </div>
          <div class="mt-6">
            <rh-profile-field [label]="'CDI_CONVERSION.FIELDS.JUSTIFICATION' | translate"
                              [value]="r.justification" variant="stacked" />
          </div>
          <!-- The evidence the validator decides on (V120). Null on requests filed before the
               file was required, or when the document was since deleted from the dossier. -->
          <div class="mt-6 flex flex-col gap-1">
            <span class="text-body-sm text-on-surface-variant">{{ 'CDI_CONVERSION.FIELDS.EVALUATION' | translate }}</span>
            @if (r.evaluationDocumentId != null) {
              <button type="button" (click)="openEvaluation(r.id)" [disabled]="opening()"
                      class="inline-flex w-fit items-center gap-1 text-body-md font-semibold text-teal hover:underline disabled:opacity-50">
                <span class="material-symbols-outlined text-[18px]">description</span>
                {{ r.evaluationFileName ?? ('CDI_CONVERSION.DETAIL.OPEN_EVALUATION' | translate) }}
              </button>
            } @else {
              <span class="text-body-md text-on-surface-variant">{{ 'CDI_CONVERSION.DETAIL.NO_EVALUATION' | translate }}</span>
            }
            @if (fileError()) {
              <span class="text-body-sm text-danger">{{ fileError() }}</span>
            }
          </div>
        </rh-section-card>

        @if (decisionRows().length) {
          <rh-section-card [title]="'CDI_CONVERSION.DETAIL.DECISION' | translate" icon="gavel">
            <div class="grid grid-cols-1 gap-x-8 gap-y-5 min-[420px]:grid-cols-2">
              @for (row of decisionRows(); track row.label) {
                <rh-profile-field [label]="row.label" [value]="row.value" variant="stacked" />
              }
            </div>
          </rh-section-card>
        }

        <rh-section-card [title]="'CDI_CONVERSION.ACTIVITY.TITLE' | translate" icon="history">
          @if (nextKey(); as next) {
            <div class="mb-3 flex items-center gap-2 rounded-xl bg-surface-container px-3 py-2 text-body-sm text-on-surface-variant">
              <span class="material-symbols-outlined text-[18px]">hourglass_top</span>{{ next | translate }}
            </div>
          }
          <rh-history-table mode="feed" [showExport]="false"
            [i18n]="'CDI_CONVERSION.ACTIVITY'"
            [entries]="feed()"
            [categoryBadges]="stepBadges" [categoryOrder]="stepOrder"
            [exporter]="noExport" exportFileName="" />
        </rh-section-card>
      }
    </daf-drawer>
  `,
})
export class CdiConversionDetailDrawerComponent {
  private translate = inject(TranslateService);
  private svc = inject(CdiConversionService);

  readonly request = input<CdiConversion | null>(null);
  readonly open    = input(false);

  readonly closed = output<void>();
  readonly act    = output<CdiDrawerAction>();

  protected readonly opening   = signal(false);
  protected readonly fileError = signal<string | null>(null);

  constructor() {
    // An error about one request's file must not follow the drawer to the next request.
    effect(() => {
      this.request();
      this.fileError.set(null);
    });
  }

  /**
   * Blob in a new tab, like the profile's documents: the endpoint needs the Authorization
   * header a plain link would not send, and the permission check stays the server's.
   */
  protected openEvaluation(id: number): void {
    this.opening.set(true);
    this.fileError.set(null);
    this.svc.evaluation(id).subscribe({
      next: blob => {
        this.opening.set(false);
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank');
        // Revoked late: revoking immediately can race the new tab's own load.
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      },
      error: err => {
        this.opening.set(false);
        this.fileError.set(err?.status === 404
          ? this.translate.instant('CDI_CONVERSION.DETAIL.NO_EVALUATION')
          : errorMessage(err, this.translate));
      },
    });
  }

  protected readonly statusKey = cdiStatusKey;
  protected readonly statusVariant = cdiStatusVariant;

  private readonly locale = computed(() => localeOf(this.translate.currentLang()));
  private date = (iso: string | null) => localeDate(iso, this.locale());
  private amount = (v: number | null) => formatAmount(v, null, this.locale());

  protected readonly requestRows = computed(() => {
    this.translate.currentLang();
    const r = this.request();
    if (!r) return [];
    const t = (k: string) => this.translate.instant(k);
    return [
      { label: t('CDI_CONVERSION.FIELDS.REQUESTED_BY'), value: r.requestedByName ?? '—' },
      { label: t('CDI_CONVERSION.FIELDS.REQUESTED_AT'), value: localeDateTime(r.requestedAt, this.locale()) },
      { label: t('CDI_CONVERSION.FIELDS.START_DATE'), value: this.date(r.requestedStartDate) },
      { label: t('CDI_CONVERSION.FIELDS.PROPOSED_SALARY'), value: this.amount(r.proposedNetSalary) },
      { label: t('CDI_CONVERSION.FIELDS.CIVP_PERIOD'),
        value: this.date(r.contractStartDate) + (r.contractEndDate ? ' → ' + this.date(r.contractEndDate) : '') },
    ];
  });

  protected readonly decisionRows = computed(() => {
    this.translate.currentLang();
    const r = this.request();
    if (!r || !r.decidedAt) return [];
    const t = (k: string) => this.translate.instant(k);
    const rows = [
      { label: t('CDI_CONVERSION.FIELDS.DECIDED_BY'), value: r.decidedByName ?? '—' },
      { label: t('CDI_CONVERSION.FIELDS.DECIDED_AT'), value: localeDateTime(r.decidedAt, this.locale()) },
    ];
    if (r.status === 'APPROVED') {
      rows.push(
        { label: t('CDI_CONVERSION.FIELDS.VALIDATED_START'), value: this.date(r.validatedStartDate) },
        { label: t('CDI_CONVERSION.FIELDS.VALIDATED_SALARY'), value: this.amount(r.validatedNetSalary) },
      );
    }
    if (r.convertedAt) {
      rows.push({ label: t('CDI_CONVERSION.FIELDS.CONVERTED_AT'), value: localeDateTime(r.convertedAt, this.locale()) });
    }
    return rows;
  });

  protected readonly stepBadges = STEP_BADGE;
  protected readonly stepOrder  = ['DEMANDE', 'DECISION', 'CONTRAT'];
  protected readonly noExport = (): Observable<Blob> => EMPTY;

  /** Les étapes de la demande au format du fil : qui, quand, salaire / date retenus, commentaire. */
  protected readonly feed = computed<HistoryEntry[]>(() => {
    this.translate.currentLang();
    const r = this.request();
    if (!r) return [];
    return r.steps.map(s => {
      const changes: HistoryEntry['changes'] = [];
      if (s.netSalary != null) changes.push({ field: 'netSalary', before: null, after: this.amount(s.netSalary) });
      if (s.startDate) changes.push({ field: 'startDate', before: null, after: s.startDate });
      return {
        id: `S-${s.id}`,
        category: STEP_AREA[s.action] ?? 'DEMANDE',
        eventType: s.action,
        performedAt: s.createdAt,
        userId: s.actorUserId,
        userName: s.actorName,
        reference: null,
        comment: s.comment,
        changes,
      };
    });
  });

  /** Ce qui est encore attendu, en bandeau au-dessus du fil. */
  protected readonly nextKey = computed<string | null>(() => {
    const r = this.request();
    if (!r) return null;
    return r.status === 'SUBMITTED' ? 'CDI_CONVERSION.NEXT.VALIDATION'
      : r.status === 'ESCALATED' ? 'CDI_CONVERSION.NEXT.ARBITRATION'
      : r.status === 'APPROVED' && r.convertedContractId == null ? 'CDI_CONVERSION.NEXT.CONVERSION'
      : null;
  });

  protected onOpenChange(open: boolean): void {
    if (!open) this.closed.emit();
  }
}
