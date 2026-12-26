import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { EntityCardComponent, EntityCardOptions, SkeletonComponent } from '@khalilrebhiitec/daf360';

import { EmptyStateComponent } from '../../shared/empty-state.component';
import { formatAmount, initialsOf, localeDate, localeOf } from '../missions/mission-display';
import { CdiConversion } from './cdi-conversion.model';
import { cdiStatusKey, cdiStatusVariant } from './cdi-conversion-display';

/**
 * Card view of « À traiter » / « Toutes les demandes », on `daf-entity-card` — the same
 * facts as a table row (status, start date, salary, requester, request date).
 *
 * Stateless: requests in, `(open)` out; the page opens the drawer, where the actions are.
 */
@Component({
  selector: 'rh-cdi-conversion-cards-section',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EntityCardComponent, SkeletonComponent, EmptyStateComponent],
  host: { class: 'block' },
  template: `
    @if (loading()) {
      <div class="grid grid-cols-1 gap-6 min-[420px]:grid-cols-2 xl:grid-cols-3">
        @for (i of skeletonSlots; track i) {
          <daf-skeleton variant="block" radius="xl" width="100%" height="232px" />
        }
      </div>
    } @else {
      <div class="grid grid-cols-1 gap-6 min-[420px]:grid-cols-2 xl:grid-cols-3">
        @for (card of cards(); track card.request.id) {
          <daf-entity-card
            [options]="card.options"
            (cardClick)="open.emit(card.request)"
            (viewClick)="open.emit(card.request)" />
        } @empty {
          <rh-empty-state class="col-span-full" icon="workspace_premium" [message]="emptyMessage()" />
        }
      </div>
    }
  `,
})
export class CdiConversionCardsSectionComponent {
  private translate = inject(TranslateService);

  readonly items        = input.required<CdiConversion[]>();
  readonly loading      = input(false);
  readonly emptyMessage = input('');

  readonly open = output<CdiConversion>();

  protected readonly skeletonSlots = [0, 1, 2, 3, 4, 5];

  protected readonly cards = computed(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const loc = localeOf(this.translate.currentLang());
    return this.items().map(r => {
      const variant = cdiStatusVariant(r);
      return {
        request: r,
        options: {
          variant: 'glass',
          clickable: true,
          image: {
            initials: initialsOf(r.employeeName),
            badgeBg: variant === 'danger' ? 'bg-danger' : undefined,
          },
          metadata: {
            title: r.employeeName ?? '—',
            subtitle: 'CIVP → CDI',
            // The card knows active / pending / inactive: waiting = pending, done well = active.
            status: variant === 'warning' || variant === 'danger' || variant === 'info'
              ? 'pending'
              : variant === 'success' ? 'active' : 'inactive',
            statusLabel: t(cdiStatusKey(r)),
          },
          metricsColumns: 2,
          metrics: [
            { label: t('CDI_CONVERSION.COLS.START'),
              value: localeDate(r.validatedStartDate ?? r.requestedStartDate, loc) },
            { label: t('CDI_CONVERSION.COLS.SALARY'),
              value: formatAmount(r.validatedNetSalary ?? r.proposedNetSalary, null, loc) },
            { label: t('CDI_CONVERSION.COLS.REQUESTER'), value: r.requestedByName ?? '—' },
            { label: t('CDI_CONVERSION.COLS.REQUESTED_AT'), value: localeDate(r.requestedAt, loc) },
          ],
          viewLabel: t('CDI_CONVERSION.ACTIONS.OPEN'),
        } satisfies EntityCardOptions,
      };
    });
  });
}
