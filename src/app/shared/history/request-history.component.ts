import {
  ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked,
} from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { SkeletonComponent } from '@khalilrebhiitec/daf360';
import type { BadgeVariant } from '@khalilrebhiitec/daf360';
import { EMPTY, Observable } from 'rxjs';

import { environment } from '../../../environments/environment';
import { HistoryEntry, HistoryTableComponent } from './history-table.component';

/** Étape → domaine du fil. */
function areaOf(event: string): string {
  if (event === 'APPROVE' || event === 'REJECT') return 'DECISION';
  if (event === 'WITHDRAW' || event === 'ARCHIVE') return 'ANNULATION';
  if (event.startsWith('CHANGE_') || event.startsWith('CANCEL_') || event === 'RESCHEDULE') return 'MODIFICATION';
  return 'DEPOT';
}
const AREA_BADGE: Record<string, BadgeVariant> = {
  DEPOT: 'primary', DECISION: 'success', MODIFICATION: 'info', ANNULATION: 'danger',
};

/** The three absence circuits — the URL segment of `/api/hr/<kind>/{id}/historique`. */
export type RequestKind = 'leave' | 'autorisations' | 'teletravail';

/**
 * Chronology of ONE request — congé, autorisation or télétravail — in its detail modal:
 * filed (or recorded by HR), edited (before → after), approved / refused with the motive,
 * withdrawn, archived, and for a congé its change and cancellation proposals.
 *
 * Self-loading from the request id; reloads when the id or the state changes (a decision taken
 * from the same modal). The server decides who may read it (the employee, the approvers, HR):
 * a refusal hides the block rather than showing an error inside someone else's modal.
 */
@Component({
  selector: 'rh-request-history',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HistoryTableComponent, SkeletonComponent, TranslatePipe],
  host: { class: 'block' },
  template: `
    @if (!hidden()) {
      <div class="flex flex-col gap-2">
        <p class="m-0 flex items-center gap-1.5 text-body-sm font-semibold text-on-surface-variant">
          <span class="material-symbols-outlined text-[16px]">history</span>
          {{ 'REQUEST_HISTORY.TITLE' | translate }}
        </p>
        @if (loading() && !entries().length) {
          <daf-skeleton variant="block" radius="lg" width="100%" height="64px" />
        } @else {
          @if (entries().length && etat() === 'EN_ATTENTE') {
            <div class="flex items-center gap-2 rounded-xl bg-surface-container px-3 py-2 text-body-sm text-on-surface-variant">
              <span class="material-symbols-outlined text-[18px]">hourglass_top</span>{{ 'REQUEST_HISTORY.AWAITING' | translate }}
            </div>
          }
          <!-- Fil « Activité » : un groupe par jour, qui / quand, avant → après, motif. -->
          <rh-history-table mode="feed" [showExport]="false"
            [i18n]="'REQUEST_HISTORY'"
            [entries]="feed()"
            [categoryBadges]="areaBadges" [categoryOrder]="areaOrder"
            [valueText]="valueText"
            [exporter]="noExport" exportFileName="" />
        }
      </div>
    }
  `,
})
export class RequestHistoryComponent {
  readonly kind      = input.required<RequestKind>();
  readonly requestId = input.required<number | null | undefined>();
  /** The request's current state: reloads after a decision, and shows « awaiting » while pending. */
  readonly etat      = input<string | null | undefined>(null);

  private readonly http      = inject(HttpClient);
  private readonly translate = inject(TranslateService);

  readonly entries = signal<HistoryEntry[]>([]);
  readonly loading = signal(false);
  /** Not readable by this caller (403) or not found: no block at all. */
  readonly hidden  = signal(false);

  constructor() {
    effect(() => {
      const id = this.requestId();
      const kind = this.kind();
      this.etat();
      untracked(() => this.load(kind, id));
    });
  }

  private load(kind: RequestKind, id: number | null | undefined): void {
    if (!id) { this.entries.set([]); return; }
    this.loading.set(true);
    this.hidden.set(false);
    this.http.get<HistoryEntry[]>(`${environment.hrApiUrl}/api/hr/${kind}/${id}/historique`).subscribe({
      next:  list => { this.entries.set(list); this.loading.set(false); },
      error: () => { this.entries.set([]); this.loading.set(false); this.hidden.set(true); },
    });
  }

  readonly areaBadges = AREA_BADGE;
  readonly areaOrder  = ['DEPOT', 'DECISION', 'MODIFICATION', 'ANNULATION'];
  readonly noExport = (): Observable<Blob> => EMPTY;

  /** Les étapes, chacune rangée dans son domaine ; l'état initial (« → En attente ») n'apprend rien. */
  readonly feed = computed<HistoryEntry[]>(() => this.entries().map(e => ({
    ...e,
    category: areaOf(e.eventType),
    changes: e.changes.filter(c => c.field !== 'etat' || c.before !== null),
  })));

  /** Codes et formats propres aux demandes ; le reste (dates, oui/non) est rendu par le fil. */
  readonly valueText = (field: string, v: string): string | null => {
    switch (field) {
      case 'etat':      return this.tr(`CONGES.ETAT.${v}`);
      case 'category':  return this.tr(`REQUEST_HISTORY.CATEGORY.${v}`);
      case 'justificatif': return this.translate.instant(v === 'true' ? 'REQUEST_HISTORY.YES' : 'REQUEST_HISTORY.NO');
      case 'dureeMinutes': {
        const m = Number(v);
        if (!Number.isFinite(m)) return v;
        const h = Math.floor(m / 60), r = m % 60;
        return h ? (r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`) : `${r} min`;
      }
      case 'startTime':
      case 'endTime':   return v.slice(0, 5);
    }
    return null;
  };

  private tr(key: string): string | null {
    const label = this.translate.instant(key);
    return label === key ? null : label;
  }
}
