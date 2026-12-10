import { Component, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { CardComponent } from '@khalilrebhiitec/daf360';

export interface AnniversaireItem {
  profileId:   number | null;
  fullName:    string;
  /** This year's birthday — day and month only, the server never sends the year (review RH-030). */
  birthday:    Date | null;
}

@Component({
  selector: 'rh-anniversary-widget',
  standalone: true,
  imports: [DatePipe, TranslatePipe, CardComponent],
  template: `
    <daf-card [options]="{ variant: 'glass', padding: 'md', radius: 'xl' }">
      <h3 class="flex items-center gap-2 text-[14px] font-bold text-on-surface mb-4">
        <span class="material-symbols-outlined text-[20px]" style="color: #79D7BE;">cake</span>
        {{ 'HOME.ANNIVERSARY.TITLE' | translate }}
      </h3>
      <ul class="space-y-3">
        @for (item of items(); track item.fullName) {
          <li class="flex items-center justify-between">
            <span class="text-[14px] text-on-surface">{{ item.fullName }}</span>
            <span class="text-[12px] font-medium text-outline">
              {{ item.birthday | date:'d MMM' }}
            </span>
          </li>
        } @empty {
          <li class="text-[13px] text-outline text-center py-2">
            {{ 'HOME.ANNIVERSARY.EMPTY' | translate }}
          </li>
        }
      </ul>
    </daf-card>
  `,
})
export class AnniversaryWidgetComponent {
  readonly items = input.required<AnniversaireItem[]>();
}
