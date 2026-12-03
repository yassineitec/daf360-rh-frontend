import {
  ChangeDetectionStrategy, Component, OnInit, inject, input, signal,
} from '@angular/core';
import { EMPTY, Observable } from 'rxjs';
import { TranslateService } from '@ngx-translate/core';
import type { BadgeVariant } from '@khalilrebhiitec/daf360';

import { HistoryEntry, HistoryTableComponent } from './history-table.component';

/**
 * Fil « Activité » prêt à poser dans un panneau latéral : la page fournit le chargement
 * (`load`), le préfixe de ses libellés et les couleurs de ses domaines. Pas d'export.
 * `codeFields` : champs dont la valeur est un code, traduit sous `<i18n>.VALUES.<code>`.
 */
@Component({
  selector: 'rh-activity-feed',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HistoryTableComponent],
  host: { class: 'block' },
  template: `
    <rh-history-table mode="feed" [showExport]="false"
      [i18n]="i18n()"
      [entries]="entries()" [loading]="loading()" [error]="error()"
      [categoryBadges]="categoryBadges()" [categoryOrder]="categoryOrder()"
      [valueText]="valueText"
      [exporter]="noExport" exportFileName="" />
  `,
})
export class ActivityFeedComponent implements OnInit {
  readonly load           = input.required<() => Observable<HistoryEntry[]>>();
  readonly i18n           = input.required<string>();
  readonly categoryBadges = input<Record<string, BadgeVariant>>({});
  readonly categoryOrder  = input<string[]>([]);
  readonly codeFields     = input<string[]>([]);

  private readonly translate = inject(TranslateService);

  readonly entries = signal<HistoryEntry[]>([]);
  readonly loading = signal(true);
  readonly error   = signal(false);
  readonly noExport = (): Observable<Blob> => EMPTY;

  readonly valueText = (field: string, value: string): string | null => {
    if (!this.codeFields().includes(field)) return null;
    const key = `${this.i18n()}.VALUES.${value}`;
    const label = this.translate.instant(key);
    return label === key ? null : label;
  };

  ngOnInit(): void {
    this.load()().subscribe({
      next:  list => { this.entries.set(list); this.loading.set(false); },
      error: () => { this.loading.set(false); this.error.set(true); },
    });
  }
}
