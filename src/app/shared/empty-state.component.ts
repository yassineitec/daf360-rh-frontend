import { booleanAttribute, ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * "Nothing to show" block: dashed frame, optional icon, message, optional projected action.
 * The lib has no empty state outside `daf-data-table` (which has its own `emptyMessage`),
 * so lists, card grids and calendars of the RH project share this one.
 *
 *   <rh-empty-state icon="flight_takeoff" [message]="'…' | translate" />
 */
@Component({
  selector: 'rh-empty-state',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div class="flex flex-col items-center gap-2 rounded-xl border border-dashed border-outline-variant/50
                px-6 text-center text-on-surface-variant"
         [class.py-14]="!compact()" [class.py-8]="compact()">
      @if (icon()) {
        <span class="material-symbols-outlined text-[40px] text-outline-variant" aria-hidden="true">{{ icon() }}</span>
      }
      <p class="text-body-md">{{ message() }}</p>
      <ng-content />
    </div>
  `,
})
export class EmptyStateComponent {
  readonly message = input('');
  readonly icon    = input('');
  /** Smaller vertical padding, for a block inside a modal or a section. */
  readonly compact = input(false, { transform: booleanAttribute });
}
