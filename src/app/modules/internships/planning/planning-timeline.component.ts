import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ButtonComponent, SkeletonComponent } from '@khalilrebhiitec/daf360';

import { PlanningItem } from '../internship.model';
import {
  INTERNSHIP_STATUSES,
} from '../internship.model';
import { localeDate, localeOf, STATUS_COLORS, statusKey } from '../internship-display';
import { monthTimeline, TimelineBar } from './planning-timeline';

const NEWLINE = String.fromCharCode(10);

/**
 * « Frise mensuelle » view of the planning: one row per internship overlapping the month,
 * a left column (intern + reference) then one grid column per day; the bar spans
 * `startCol → endCol` (effective end), coloured by status, rounded only at its real ends;
 * a vertical line marks today. Month navigation, legend; a click opens the dossier.
 * Stateless: the page owns the month and the data.
 */
@Component({
  selector: 'rh-planning-timeline',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonComponent, SkeletonComponent, TranslatePipe],
  styles: [`
    .tl-row { display: grid; align-items: center; min-height: 34px; position: relative; }
    .tl-bar { height: 22px; border: 0; cursor: pointer; color: #fff; font-size: 11px; font-weight: 600; padding: 0 6px;
              white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-align: left; position: relative; z-index: 1; }
    .tl-bar:focus-visible { outline: 2px solid var(--color-secondary, #4648d4); outline-offset: 1px; }
    .tl-bar.start { border-top-left-radius: 8px; border-bottom-left-radius: 8px; }
    .tl-bar.end { border-top-right-radius: 8px; border-bottom-right-radius: 8px; }
    .tl-today { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--color-danger, #dc2626); opacity: .6; pointer-events: none; }
  `],
  template: `
    <div class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-title-md font-bold capitalize text-on-surface">{{ monthLabel() }}</h2>
        <div class="flex items-center gap-2">
          <daf-button [options]="{ variant: 'secondary', size: 'sm', iconStart: 'chevron_left', label: ('INTERNSHIPS.PLANNING.PREV' | translate) }"
            (onClick)="shift(-1)" />
          <daf-button [options]="{ variant: 'ghost', size: 'sm', label: ('INTERNSHIPS.PLANNING.TODAY' | translate) }" (onClick)="goToday()" />
          <daf-button [options]="{ variant: 'secondary', size: 'sm', iconEnd: 'chevron_right', label: ('INTERNSHIPS.PLANNING.NEXT' | translate) }"
            (onClick)="shift(1)" />
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-4 text-body-sm text-on-surface-variant">
        @for (s of statuses; track s) {
          <span class="flex items-center gap-1.5"><span class="inline-block h-2.5 w-2.5 rounded" [class]="colors[s]"></span>{{ statusKey(s) | translate }}</span>
        }
      </div>

      <div class="overflow-x-auto rounded-xl border border-outline-variant/40 bg-surface">
        <div class="min-w-[900px]">
          <div class="tl-row border-b border-outline-variant/40 bg-surface-container-low" [style.grid-template-columns]="gridCols()">
            <div class="px-3 py-2 text-label-caps text-outline">{{ 'INTERNSHIPS.PLANNING.INTERN' | translate }}</div>
            @for (d of dayList(); track d) {
              <div class="py-2 text-center text-[11px]" [class.font-bold]="d === todayCol()" [class.text-danger]="d === todayCol()"
                   [class.text-outline]="d !== todayCol()">{{ d }}</div>
            }
          </div>

          @if (loading()) {
            <div class="p-4"><daf-skeleton variant="block" radius="xl" width="100%" height="240px" /></div>
          } @else {
            @for (bar of timeline().bars; track bar.item.internshipId) {
              <div class="tl-row border-b border-outline-variant/20 last:border-b-0" [style.grid-template-columns]="gridCols()">
                <button type="button" class="min-w-0 truncate px-3 py-1 text-left text-body-sm hover:underline"
                        (click)="openIntern.emit(bar.item.internId)">
                  <span class="font-semibold text-on-surface">{{ bar.item.internName }}</span>
                  <span class="block text-[11px] text-outline">{{ bar.item.reference }}</span>
                </button>
                <button type="button" class="tl-bar" [class]="colors[bar.item.status]"
                        [class.start]="!bar.startsBefore" [class.end]="!bar.endsAfter"
                        [style.grid-column]="(bar.startCol + 1) + ' / ' + (bar.endCol + 2)"
                        [style.grid-row]="1"
                        [attr.title]="tooltip(bar)" [attr.aria-label]="tooltip(bar)"
                        (click)="openIntern.emit(bar.item.internId)">{{ bar.item.internName }}</button>
                @if (todayCol()) {
                  <span class="tl-today" [style.left]="todayLeft()"></span>
                }
              </div>
            } @empty {
              <p class="px-4 py-10 text-center text-body-md text-on-surface-variant">{{ 'INTERNSHIPS.PLANNING.EMPTY' | translate }}</p>
            }
          }
        </div>
      </div>
    </div>
  `,
})
export class PlanningTimelineComponent {
  private translate = inject(TranslateService);

  /** First day of the month shown. */
  readonly month = input.required<Date>();
  readonly items = input<PlanningItem[]>([]);
  readonly loading = input(false);

  readonly monthChange = output<Date>();
  readonly openIntern = output<number>();

  protected readonly colors = STATUS_COLORS;
  protected readonly statuses = INTERNSHIP_STATUSES;
  protected readonly statusKey = statusKey;
  private readonly locale = computed(() => localeOf(this.translate.currentLang()));

  protected readonly timeline = computed(() => monthTimeline(this.items(), this.month()));
  protected readonly dayList = computed(() => Array.from({ length: this.timeline().days }, (_, i) => i + 1));
  /** 200px name column then one column per day. */
  protected readonly gridCols = computed(() => `200px repeat(${this.timeline().days}, minmax(0, 1fr))`);

  protected readonly monthLabel = computed(() =>
    this.month().toLocaleDateString(this.locale(), { month: 'long', year: 'numeric' }));

  /** Day of the month of today when it is in the month shown, else 0. */
  protected readonly todayCol = computed(() => {
    const t = new Date();
    const m = this.month();
    return t.getFullYear() === m.getFullYear() && t.getMonth() === m.getMonth() ? t.getDate() : 0;
  });

  /** Middle of today's column: 200px + (day - 0.5) / days of the remaining width. */
  protected readonly todayLeft = computed(() => {
    const days = this.timeline().days;
    return `calc(200px + (100% - 200px) * ${(this.todayCol() - 0.5) / days})`;
  });

  protected tooltip(bar: TimelineBar): string {
    const it = bar.item;
    const loc = this.locale();
    return [
      `${it.internName} — ${it.reference}`,
      `${localeDate(it.startDate, loc)} → ${localeDate(it.effectiveEndDate, loc)}`,
      this.translate.instant(statusKey(it.status)),
    ].join(NEWLINE);
  }

  protected shift(n: number): void {
    const m = this.month();
    this.monthChange.emit(new Date(m.getFullYear(), m.getMonth() + n, 1));
  }

  protected goToday(): void {
    const t = new Date();
    this.monthChange.emit(new Date(t.getFullYear(), t.getMonth(), 1));
  }
}
