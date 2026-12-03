import {
  ChangeDetectionStrategy, Component, OnInit, inject, input, signal,
} from '@angular/core';
import { EMPTY, Observable } from 'rxjs';
import { TranslateService } from '@ngx-translate/core';
import type { BadgeVariant } from '@khalilrebhiitec/daf360';

import { RequestsService } from './requests.service';
import { HistoryEntry, HistoryTableComponent } from '../../shared/history/history-table.component';

const CATEGORY_BADGE: Record<string, BadgeVariant> = {
  DEMANDE: 'primary', TRAITEMENT: 'success', VALIDATION: 'info', DOCUMENT: 'teal',
};

/**
 * Fil « Activité » d'une demande (panneau latéral de /rh/requests/:id) : dépôt, traitement,
 * validations par niveau, documents générés — qui, quand, avant → après.
 * Lu sur `GET /api/hr/requests/{id}/historique`. Pas d'export.
 */
@Component({
  selector: 'rh-request-activity',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HistoryTableComponent],
  host: { class: 'block' },
  template: `
    <rh-history-table mode="feed" [showExport]="false"
      [i18n]="'REQUESTS.ACTIVITY'"
      [entries]="entries()" [loading]="loading()" [error]="error()"
      [categoryBadges]="categoryBadges" [categoryOrder]="categoryOrder"
      [valueText]="valueText"
      [exporter]="noExport" exportFileName="" />
  `,
})
export class RequestActivityComponent implements OnInit {
  readonly requestId = input.required<number>();

  private readonly svc       = inject(RequestsService);
  private readonly translate = inject(TranslateService);

  readonly entries = signal<HistoryEntry[]>([]);
  readonly loading = signal(true);
  readonly error   = signal(false);

  readonly categoryBadges = CATEGORY_BADGE;
  readonly categoryOrder  = ['DEMANDE', 'VALIDATION', 'TRAITEMENT', 'DOCUMENT'];
  readonly noExport = (): Observable<Blob> => EMPTY;

  readonly valueText = (field: string, value: string): string | null => {
    const key = field === 'status' ? `REQUESTS.STATUS.${value}`
      : field === 'channel' || field === 'level' ? `REQUESTS.ACTIVITY.VALUES.${value}` : null;
    if (!key) return null;
    const label = this.translate.instant(key);
    return label === key ? null : label;
  };

  ngOnInit(): void {
    this.svc.getActivity(this.requestId()).subscribe({
      next:  list => { this.entries.set(list); this.loading.set(false); },
      error: () => { this.loading.set(false); this.error.set(true); },
    });
  }
}
