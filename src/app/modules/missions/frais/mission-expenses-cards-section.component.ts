import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import {
  EntityCardAction, EntityCardComponent, EntityCardOptions, SkeletonComponent,
} from '@khalilrebhiitec/daf360';

import { EmptyStateComponent } from '../../../shared/empty-state.component';
import { Mission, MissionExpenseStatus } from '../mission.model';
import {
  destination, expenseStatusKey, formatAmount, initialsOf, missionPhoto, localeDate, localeOf, scopeKey, statusKey,
} from '../mission-display';

/** What a card asks the page: open the expense editor (enter, modify or consult). */
export type ExpenseCardAction = 'enter' | 'modify' | 'consult';

/** The one action a mission's expenses offer, by expense status (same rule as the table). */
export function expenseAction(status: MissionExpenseStatus | null | undefined): ExpenseCardAction {
  if (!status) return 'enter';
  return status === 'PENDING_FINANCE' ? 'consult' : 'modify';
}

const ACTION_LOOKS: Record<ExpenseCardAction, { icon: string; key: string }> = {
  enter:   { icon: 'add_card',   key: 'MISSIONS.EXPENSES.ENTER' },
  modify:  { icon: 'edit_note',  key: 'MISSIONS.EXPENSES.MODIFY' },
  consult: { icon: 'visibility', key: 'MISSIONS.EXPENSES.CONSULT' },
};

/** Card colour of an expense status: validated green, at finance orange, others grey. */
function expenseCardStatus(status: MissionExpenseStatus | null | undefined): 'active' | 'inactive' | 'pending' {
  if (status === 'FINANCE_VALIDATED') return 'active';
  if (status === 'PENDING_FINANCE') return 'pending';
  return 'inactive';
}

interface ExpenseCard {
  id: number;
  mission: Mission;
  options: EntityCardOptions;
}

/**
 * Card view of « Frais des missions », on `daf-entity-card` like the missions' card view.
 * Stateless: missions in, `(open)` out — every action opens the expense editor.
 */
@Component({
  selector: 'rh-mission-expenses-cards-section',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EntityCardComponent, SkeletonComponent, EmptyStateComponent],
  host: { class: 'block' },
  template: `
    <div class="grid grid-cols-1 gap-6 min-[420px]:grid-cols-2 xl:grid-cols-3">
      @if (loading()) {
        @for (i of skeletonSlots(); track i) {
          <daf-skeleton variant="block" radius="xl" width="100%" height="232px" />
        }
      } @else {
        @for (card of cards(); track card.id) {
          <daf-entity-card
            [options]="card.options"
            (cardClick)="open.emit(card.mission)"
            (viewClick)="open.emit(card.mission)"
            (actionClick)="open.emit(card.mission)" />
        } @empty {
          <rh-empty-state class="col-span-full" icon="receipt_long" [message]="emptyMessage()" />
        }
      }
    </div>
  `,
})
export class MissionExpensesCardsSectionComponent {
  private translate = inject(TranslateService);

  readonly items         = input.required<Mission[]>();
  readonly loading       = input(false);
  readonly emptyMessage  = input('');
  readonly skeletonCount = input(6);

  readonly open = output<Mission>();

  protected readonly skeletonSlots = computed(() =>
    Array.from({ length: Math.max(1, Math.min(this.skeletonCount(), 12)) }, (_, i) => i));

  private readonly locale = computed(() => localeOf(this.translate.currentLang()));

  protected readonly cards = computed<ExpenseCard[]>(() => {
    this.translate.currentLang();
    const t = (k: string, p?: object) => this.translate.instant(k, p);
    const loc = this.locale();

    return this.items().map(m => {
      const action = ACTION_LOOKS[expenseAction(m.expenseStatus)];
      return {
        id: m.id,
        mission: m,
        options: {
          variant: 'glass',
          clickable: true,
          image: { avatar: missionPhoto(m), initials: initialsOf(m.employeeName) },
          metadata: {
            title: m.employeeName ?? t('MISSIONS.LIST.EMPLOYEE_UNKNOWN'),
            subtitle: m.title,
            status: expenseCardStatus(m.expenseStatus),
            statusLabel: t(expenseStatusKey(m.expenseStatus)),
          },
          metricsColumns: 2,
          metrics: [
            { label: t('MISSIONS.LIST.COL_DESTINATION'), value: destination(m) },
            { label: t('MISSIONS.LIST.COL_SCOPE'), value: t(scopeKey(m.scope)) },
            { label: t('MISSIONS.CARD.PERIOD'),
              value: `${localeDate(m.startDate, loc)} → ${localeDate(m.endDate, loc)}` },
            { label: t('MISSIONS.CARD.DURATION'), value: t('MISSIONS.FORM.DURATION', { days: m.durationDays }) },
            { label: t('MISSIONS.EXPENSES.TOTAL'), value: formatAmount(m.expenseTotal, m.expenseCurrency, loc) },
            { label: t('MISSIONS.LIST.COL_STATUS'), value: t(statusKey(m.status)) },
          ],
          actions: [{ id: expenseAction(m.expenseStatus), icon: action.icon, tooltip: t(action.key) } satisfies EntityCardAction],
          viewLabel: t(action.key),
        } satisfies EntityCardOptions,
      };
    });
  });
}
