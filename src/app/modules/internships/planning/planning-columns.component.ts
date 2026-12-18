import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { SkeletonComponent, StatusBadgeComponent } from '@khalilrebhiitec/daf360';

import { InternshipStatus, PlanningItem } from '../internship.model';
import {
  localeDate, localeOf, PLANNING_COLUMN_ORDER, STATUS_COLORS, statusKey, statusVariant,
} from '../internship-display';

/**
 * « Par statut » view of the planning (§4.4): five columns — En préparation, En cours,
 * Suspendu, Terminé, Annulé — each with its count and one card per internship (name,
 * reference, type, department, period, supervisor). A click opens the dossier.
 */
@Component({
  selector: 'rh-planning-columns',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SkeletonComponent, StatusBadgeComponent, TranslatePipe],
  template: `
    <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-5">
      @for (col of columns(); track col.status) {
        <section class="flex min-w-0 flex-col gap-3 rounded-xl bg-surface-container-low p-3">
          <header class="flex items-center justify-between gap-2">
            <span class="flex items-center gap-2 text-label-md font-semibold text-on-surface">
              <span class="inline-block h-2.5 w-2.5 rounded-full" [class]="colors[col.status]"></span>
              {{ statusKey(col.status) | translate }}
            </span>
            <daf-badge [label]="'' + col.items.length" [options]="{ variant: statusVariant(col.status), size: 'sm', pill: true }" />
          </header>
          @if (loading()) {
            <daf-skeleton variant="block" radius="xl" width="100%" height="96px" />
          } @else {
            @for (it of col.items; track it.internshipId) {
              <button type="button"
                class="flex flex-col gap-1 rounded-xl border border-outline-variant/40 bg-surface p-3 text-left transition hover:border-tertiary hover:shadow-sm"
                (click)="openIntern.emit(it.internId)">
                <span class="text-body-md font-semibold text-on-surface">{{ it.internName }}</span>
                <span class="text-body-sm text-outline">{{ it.reference }}@if (it.archived) { · {{ 'INTERNSHIPS.COMMON.ARCHIVED_BADGE' | translate }} }</span>
                <span class="text-body-sm text-on-surface-variant">{{ it.typeLabel ?? '—' }} · {{ it.departmentLabel ?? '—' }}</span>
                <span class="text-body-sm text-on-surface-variant">{{ date(it.startDate) }} → {{ date(it.effectiveEndDate) }}</span>
                <span class="text-body-sm text-on-surface-variant">
                  <span class="material-symbols-outlined mr-1 align-middle text-[14px]">supervisor_account</span>{{ it.supervisorName ?? '—' }}
                </span>
              </button>
            } @empty {
              <p class="px-1 py-4 text-center text-body-sm text-on-surface-variant">{{ 'INTERNSHIPS.PLANNING.COLUMN_EMPTY' | translate }}</p>
            }
          }
        </section>
      }
    </div>
  `,
})
export class PlanningColumnsComponent {
  private translate = inject(TranslateService);

  readonly items = input<PlanningItem[]>([]);
  readonly loading = input(false);
  readonly openIntern = output<number>();

  protected readonly colors = STATUS_COLORS;
  protected readonly statusKey = statusKey;
  protected readonly statusVariant = statusVariant;
  private readonly locale = computed(() => localeOf(this.translate.currentLang()));
  protected date(iso: string | null): string { return localeDate(iso, this.locale()); }

  protected readonly columns = computed<{ status: InternshipStatus; items: PlanningItem[] }[]>(() =>
    PLANNING_COLUMN_ORDER.map(status => ({
      status,
      items: this.items().filter(i => i.status === status)
        .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.internName.localeCompare(b.internName)),
    })));
}
