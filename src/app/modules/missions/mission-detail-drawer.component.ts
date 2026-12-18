import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ButtonComponent, CardComponent, DrawerComponent, StatusBadgeComponent } from '@khalilrebhiitec/daf360';
import type { BadgeVariant } from '@khalilrebhiitec/daf360';
import { EMPTY, Observable } from 'rxjs';

import { SectionCardComponent } from '../../shared/detail/section-card.component';
import { ProfileFieldComponent } from '../../shared/detail/profile-field.component';
import { HistoryEntry, HistoryTableComponent } from '../../shared/history/history-table.component';
import { Mission, MissionEligibleEmployee, MissionPaysOption } from './mission.model';
import {
  categoryLabel, destination, expenseStatusKey, expenseStatusVariant, formatAmount, historyEventType,
  localeDate, localeDateTime, localeOf, scopeKey, statusKey, statusVariant,
} from './mission-display';
import { NoticeComponent } from '../../shared/notice.component';
import { MissionActions, NO_MISSION_ACTIONS } from './mission-access';
import { actionButtons, MissionCardAction } from './sections/missions-cards-section.component';

/** Domains of the timeline: the mission's own decisions, its expenses, its field changes. */
const AREA_BADGE: Record<string, BadgeVariant> = { MISSION: 'primary', EXPENSES: 'warning', CHANGES: 'info' };

interface DetailRow {
  label: string;
  value: string;
}

/**
 * Read-only detail of one mission (§3.1, §4): header with the mission status and the
 * expense status, the mission, the RH decision, the expenses summary, and the full
 * timeline (RG10) — status changes (mission and expenses) merged with the field-level
 * changes (« Ville de destination : Sfax → Sousse »), each with its actor and date-time.
 *
 * Decision buttons (Valider / Refuser / Reporter / Modifier) only when the caller passes
 * `actions` — « Gestion des missions », so the calendar can decide too; the history page
 * and the expense page reuse this drawer without them.
 */
@Component({
  selector: 'rh-mission-detail-drawer',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NoticeComponent, DrawerComponent, StatusBadgeComponent, ButtonComponent, CardComponent, SectionCardComponent, ProfileFieldComponent,
    HistoryTableComponent, TranslatePipe,
  ],
  template: `
    <daf-drawer
      [open]="open()"
      (openChange)="onOpenChange($event)"
      [config]="{
        title: mission()?.title ?? ('MISSIONS.DETAIL.TITLE' | translate),
        icon: 'flight_takeoff',
        width: '560px',
        showToggle: false,
        closeLabel: ('MISSIONS.COMMON.CLOSE' | translate)
      }">

      @if (mission(); as m) {
        <div class="flex flex-wrap items-center gap-2">
          <daf-badge [label]="statusKey(m.status) | translate" [options]="{ variant: statusVariant(m.status) }" />
          @if (m.status === 'VALIDATED' || m.status === 'COMPLETED' || m.expenseStatus) {
            <daf-badge
              [label]="('MISSIONS.DETAIL.EXPENSES_PREFIX' | translate) + ' ' + (expenseStatusKey(m.expenseStatus) | translate)"
              [options]="{ variant: expenseStatusVariant(m.expenseStatus), size: 'sm', dot: true }" />
          }
        </div>

        @if (buttons().length) {
          <div class="mt-4 flex flex-wrap gap-2">
            @for (b of buttons(); track b.id) {
              <daf-button
                [options]="{ variant: b.id === 'validate' ? 'teal' : (b.danger ? 'danger' : 'secondary'), size: 'sm', iconStart: b.icon, label: (b.key | translate) }"
                (onClick)="act.emit({ mission: m, action: b.id })" />
            }
          </div>
        }

        <rh-section-card [title]="'MISSIONS.DETAIL.PLAN' | translate" icon="event_note">
          <div class="grid grid-cols-1 gap-x-8 gap-y-5 min-[420px]:grid-cols-2">
            @for (row of planRows(); track row.label) {
              <rh-profile-field [label]="row.label" [value]="row.value" variant="stacked" />
            }
          </div>
          @if (m.details) {
            <div class="mt-6">
              <rh-profile-field [label]="'MISSIONS.DETAIL.DETAILS' | translate" [value]="m.details" variant="stacked" />
            </div>
          }
        </rh-section-card>

        @if (decisionRows().length) {
          <rh-section-card [title]="'MISSIONS.DETAIL.DECISION' | translate" icon="gavel"
                           [accent]="m.status === 'REFUSED' ? 'danger' : 'none'">
            <div class="grid grid-cols-1 gap-x-8 gap-y-5 min-[420px]:grid-cols-2">
              @for (row of decisionRows(); track row.label) {
                <rh-profile-field [label]="row.label" [value]="row.value" variant="stacked" />
              }
            </div>
            @if (m.decisionReason) {
              <div class="mt-6">
                <rh-profile-field [label]="'MISSIONS.DETAIL.DECISION_REASON' | translate" [value]="m.decisionReason" variant="stacked" />
              </div>
            }
          </rh-section-card>
        }

        @if (m.status === 'VALIDATED' || m.status === 'COMPLETED' || m.expenseStatus) {
          <rh-section-card [title]="'MISSIONS.DETAIL.EXPENSES' | translate" icon="receipt_long">
            @if (m.expenseTotal !== null && m.expenseTotal !== undefined) {
              <daf-card [options]="{ variant: 'flat', padding: 'sm', radius: 'xl', accent: 'teal' }">
                <div class="flex items-center justify-between gap-4">
                  <span class="text-label-caps text-outline">{{ 'MISSIONS.EXPENSES.TOTAL' | translate }}</span>
                  <span class="text-title-md font-semibold text-teal">{{ formatAmount(m.expenseTotal, m.expenseCurrency) }}</span>
                </div>
              </daf-card>
              @if (m.expenseLines?.length) {
                <ul class="mt-4 flex flex-col divide-y divide-outline-variant/30">
                  @for (line of m.expenseLines; track line.id) {
                    <li class="flex items-start justify-between gap-4 py-2">
                      <div class="flex min-w-0 flex-col">
                        <span class="text-body-md text-on-surface">{{ categoryLabel(line.category, { labelFr: line.categoryLabelFr, labelEn: line.categoryLabelEn }, translate.currentLang()) }}@if (line.subcategoryId) { · {{ categoryLabel(String(line.subcategoryId), { labelFr: line.subcategoryLabelFr, labelEn: line.subcategoryLabelEn }, translate.currentLang()) }} }
                          @if (line.description) { <span class="text-on-surface-variant">· {{ line.description }}</span> }
                        </span>
                        <span class="text-body-sm text-outline">{{ localeDate(line.expenseDate) }}
                          @if (line.hasAttachment) { · <span class="material-symbols-outlined align-middle text-[14px]">attach_file</span> {{ line.attachmentName }} }
                        </span>
                      </div>
                      <span class="shrink-0 text-body-md font-semibold text-on-surface">{{ formatAmount(line.amount, m.expenseCurrency) }}</span>
                    </li>
                  }
                </ul>
              }
            } @else {
              <p class="text-body-md text-on-surface-variant">{{ 'MISSIONS.DETAIL.NO_EXPENSES' | translate }}</p>
            }
            @if (expenseRows().length) {
              <div class="mt-4 grid grid-cols-1 gap-x-8 gap-y-5 min-[420px]:grid-cols-2">
                @for (row of expenseRows(); track row.label) {
                  <rh-profile-field [label]="row.label" [value]="row.value" variant="stacked" />
                }
              </div>
            }
            @if (m.lastFinanceRefusal && m.expenseStatus === 'DRAFT') {
              <rh-notice class="mt-4" tone="danger" icon="report">{{ 'MISSIONS.EXPENSES.LAST_REFUSAL' | translate:{ reason: m.lastFinanceRefusal } }}</rh-notice>
            }
            @if (showExpensesLink()) {
              <daf-button class="mt-4"
                [options]="{ variant: 'ghost', size: 'sm', iconEnd: 'arrow_forward', label: ('MISSIONS.DETAIL.OPEN_EXPENSES' | translate) }"
                (onClick)="openExpenses.emit(m)" />
            }
          </rh-section-card>
        }

        @if (feed().length) {
          <rh-section-card [title]="'MISSIONS.ACTIVITY.TITLE' | translate" icon="history">
            <rh-history-table mode="feed" [showExport]="false"
              [i18n]="'MISSIONS.ACTIVITY'"
              [entries]="feed()"
              [categoryBadges]="areaBadges" [categoryOrder]="areaOrder"
              [valueText]="valueText"
              [exporter]="noExport" exportFileName="" />
          </rh-section-card>
        }
      }
    </daf-drawer>
  `,
})
export class MissionDetailDrawerComponent {
  protected readonly translate = inject(TranslateService);

  readonly mission = input<Mission | null>(null);
  readonly open    = input(false);
  /** Offer the « Frais des missions » shortcut (RH_MANAGE_MISSION_BILLETERIE). */
  readonly showExpensesLink = input(false);
  /** Used to print employee names / pays labels in the field-change trail. */
  readonly employees = input<MissionEligibleEmployee[]>([]);
  readonly pays      = input<MissionPaysOption[]>([]);

  readonly closed = output<void>();
  readonly openExpenses = output<Mission>();
  /** Decision buttons (« Gestion des missions » only): what the caller may do on this mission. */
  readonly actions = input<MissionActions>(NO_MISSION_ACTIONS);
  readonly act = output<{ mission: Mission; action: MissionCardAction }>();

  protected readonly buttons = computed(() => actionButtons(this.actions()));

  private readonly locale = computed(() => localeOf(this.translate.currentLang()));

  protected readonly statusKey = statusKey;
  protected readonly statusVariant = statusVariant;
  protected readonly expenseStatusKey = expenseStatusKey;
  protected readonly expenseStatusVariant = expenseStatusVariant;
  protected readonly categoryLabel = categoryLabel;
  protected readonly String = String;
  protected readonly localeDate = (iso: string | null) => localeDate(iso, this.locale());
  protected readonly formatAmount = (v: number | null | undefined, c: string | null) => formatAmount(v, c, this.locale());

  protected onOpenChange(open: boolean): void {
    if (!open) this.closed.emit();
  }

  private t(key: string, params?: object): string {
    this.translate.currentLang();
    return this.translate.instant(key, params);
  }

  protected readonly planRows = computed<DetailRow[]>(() => {
    const m = this.mission();
    if (!m) return [];
    return dropEmpty([
      { label: this.t('MISSIONS.DETAIL.EMPLOYEE'), value: m.employeeName },
      { label: this.t('MISSIONS.DETAIL.ROLE'), value: m.employeeRoleName },
      { label: this.t('MISSIONS.DETAIL.HOME_PAYS'), value: m.employeePaysName },
      { label: this.t('MISSIONS.DETAIL.SCOPE'), value: this.t(scopeKey(m.scope)) },
      { label: this.t('MISSIONS.DETAIL.DESTINATION'), value: destination(m) },
      { label: this.t('MISSIONS.DETAIL.START'), value: this.localeDate(m.startDate) },
      { label: this.t('MISSIONS.DETAIL.END'), value: this.localeDate(m.endDate) },
      { label: this.t('MISSIONS.DETAIL.DURATION'), value: this.t('MISSIONS.FORM.DURATION', { days: m.durationDays }) },
      { label: this.t('MISSIONS.DETAIL.CREATED_BY'), value: m.createdByName },
      { label: this.t('MISSIONS.DETAIL.CREATED_AT'), value: m.createdAt ? localeDateTime(m.createdAt, this.locale()) : null },
    ]);
  });

  protected readonly decisionRows = computed<DetailRow[]>(() => {
    const m = this.mission();
    if (!m || !m.decidedAt) return [];
    return dropEmpty([
      { label: this.t('MISSIONS.DETAIL.DECIDED_BY'), value: m.decidedByName },
      { label: this.t('MISSIONS.DETAIL.DECIDED_AT'), value: localeDateTime(m.decidedAt, this.locale()) },
    ]);
  });

  protected readonly expenseRows = computed<DetailRow[]>(() => {
    const m = this.mission();
    if (!m) return [];
    const loc = this.locale();
    return dropEmpty([
      { label: this.t('MISSIONS.DETAIL.SUBMITTED_BY'), value: m.expenseSubmittedByName },
      { label: this.t('MISSIONS.DETAIL.SUBMITTED_AT'), value: m.expenseSubmittedAt ? localeDateTime(m.expenseSubmittedAt, loc) : null },
      { label: this.t('MISSIONS.DETAIL.FINANCE_BY'), value: m.financeDecidedByName },
      { label: this.t('MISSIONS.DETAIL.FINANCE_AT'), value: m.financeDecidedAt ? localeDateTime(m.financeDecidedAt, loc) : null },
      { label: this.t('MISSIONS.DETAIL.FINANCE_NOTES'), value: m.financeNotes },
    ]);
  });

  protected readonly areaBadges = AREA_BADGE;
  protected readonly areaOrder  = ['MISSION', 'EXPENSES', 'CHANGES'];
  protected readonly noExport = (): Observable<Blob> => EMPTY;

  /**
   * The merged timeline (RG10): every status change (mission and expenses, legacy v1/v2
   * codes included) and the field changes, grouped per actor and instant — a postponement
   * shows its two dates in one entry. Sorted newest first by the feed itself.
   */
  protected readonly feed = computed<HistoryEntry[]>(() => {
    const m = this.mission();
    if (!m) return [];
    const statuses: HistoryEntry[] = (m.history ?? []).map(e => ({
      id: `H-${e.id}`,
      category: e.kind === 'EXPENSES' ? 'EXPENSES' : 'MISSION',
      eventType: historyEventType(e),
      performedAt: e.createdAt,
      userId: e.actorUserId,
      userName: e.actorName,
      reference: null,
      comment: e.notes,
      changes: [{ field: e.kind === 'EXPENSES' ? 'expenseStatus' : 'status', before: e.fromStatus, after: e.toStatus }],
    }));

    const groups = new Map<string, HistoryEntry>();
    for (const c of m.changes ?? []) {
      const key = `${c.actorUserId ?? ''}|${(c.createdAt ?? '').slice(0, 19)}`;
      let entry = groups.get(key);
      if (!entry) {
        entry = {
          id: `C-${c.id}`, category: 'CHANGES', eventType: 'UPDATED', performedAt: c.createdAt,
          userId: c.actorUserId, userName: c.actorName, reference: null, comment: null, changes: [],
        };
        groups.set(key, entry);
      }
      entry.changes.push({ field: c.field, before: c.oldValue, after: c.newValue });
    }
    return [...statuses, ...groups.values()]
      .sort((a, b) => b.performedAt.localeCompare(a.performedAt));
  });

  /** Status codes (legacy included), scopes, employee ids and pays ids → readable labels. */
  protected readonly valueText = (field: string, value: string): string | null => {
    const tr = (key: string) => {
      const label = this.translate.instant(key);
      return label === key ? null : label;
    };
    switch (field) {
      case 'status':        return tr(statusKey(value));
      case 'expenseStatus': return tr(expenseStatusKey(value));
      case 'scope':         return tr(scopeKey(value));
      case 'employeeUserId': {
        const id = Number(value);
        const m = this.mission();
        return this.employees().find(e => e.id === id)?.fullName
          ?? (m && m.employeeUserId === id ? m.employeeName : null)
          ?? `#${value}`;
      }
      case 'startDate':
      case 'endDate':
        return localeDate(value, this.locale());
      case 'destinationPaysId':
        return this.pays().find(p => p.id === Number(value))?.frenchLabel ?? `#${value}`;
      default:
        return null;
    }
  };
}

function dropEmpty(rows: { label: string; value: string | null | undefined }[]): DetailRow[] {
  return rows
    .filter(r => r.value !== null && r.value !== undefined && r.value !== '')
    .map(r => ({ label: r.label, value: r.value as string }));
}
