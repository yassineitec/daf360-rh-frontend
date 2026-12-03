import { ChangeDetectionStrategy, Component, computed, inject, input, model, output } from '@angular/core';
import { EMPTY, Observable } from 'rxjs';
import type { BadgeVariant } from '@khalilrebhiitec/daf360';
import { HistoryEntry, HistoryTableComponent } from '../../shared/history/history-table.component';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ButtonComponent, DrawerComponent } from '@khalilrebhiitec/daf360';

import { OffboardingAuditEntry } from './models/offboarding.model';
/** Entité du journal → domaine du fil. */
const AREA: Record<string, string> = {
  OffboardingWorkflowInstance: 'DOSSIER',
  OffboardingTask:             'TACHES',
  OffboardingAssetReturn:      'MATERIEL',
  OffboardingChecklistItem:    'CHECKLIST',
  OffboardingSettlementLine:   'SOLDE',
  ExitInterview:               'ENTRETIEN',
};
const AREA_BADGE: Record<string, BadgeVariant> = {
  DOSSIER: 'primary', TACHES: 'info', MATERIEL: 'teal', CHECKLIST: 'secondary', SOLDE: 'warning', ENTRETIEN: 'success',
};
/** Faits techniques du journal (ids, chemins de fichiers) : pas affichés. */
const HIDDEN_FACTS = new Set(['profileId', 'workflowId', 'workflowInstanceId', 'managerProfileId', 'file', 'pvFile']);

/** "a=1 b=deux mots" / "a=1; b=2" → { a: '1', b: 'deux mots' } ; texte avant la 1re clé sous "text". */
function facts(raw: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || !raw.trim()) return out;
  const re = /(?:^|[\s,;|])([A-Za-z][A-Za-z0-9_]*)=/g;
  const keys: { name: string; start: number; valueStart: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    const nameStart = m.index + m[0].length - m[1].length - 1;
    keys.push({ name: m[1], start: nameStart, valueStart: m.index + m[0].length });
  }
  if (!keys.length) { out['text'] = raw.trim(); return out; }
  const head = raw.slice(0, keys[0].start).replace(/[\s,;|]+$/, '').trim();
  if (head) out['text'] = head;
  keys.forEach((k, i) => {
    const end = i + 1 < keys.length ? keys[i + 1].start : raw.length;
    const v = raw.slice(k.valueStart, end).replace(/[\s,;|]+$/, '').trim();
    if (v && v !== 'null') out[k.name] = v;
  });
  return out;
}

/**
 * "Historique d'audit" — the design's right-hand panel.
 *
 * Reads the real audit log (`GET /{id}/audit`) since V63's companion endpoint.
 *
 * It used to RECONSTRUCT the trail client-side from whatever timestamps the DTOs happened to
 * carry, because `/api/hr/audit/logs` was unfiltered and paged over the whole table. That
 * could only ever surface events which left a visible field behind — so a skipped task, a
 * deleted checklist line, a corrected settlement amount, a reopened file and every actor's
 * name were all invisible. Now the drawer renders what actually happened, attributed.
 */
@Component({
  selector: 'rh-offboarding-audit-drawer',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DrawerComponent, ButtonComponent, HistoryTableComponent, TranslatePipe],
  template: `
    <daf-drawer
      [(open)]="open"
      [config]="{
        title: ('OFFBOARDING.ACTIVITY.TITLE' | translate),
        icon: 'history',
        side: 'right',
        width: '760px',
        showToggle: false,
        closeLabel: ('OFFBOARDING.ACTIVITY.BUTTON' | translate)
      }">

      @if (open()) {
        <rh-history-table mode="feed" [showExport]="false"
          [i18n]="'OFFBOARDING.ACTIVITY'"
          [entries]="feed()" [loading]="loading()"
          [categoryBadges]="areaBadges" [categoryOrder]="areaOrder"
          [valueText]="valueText"
          [exporter]="noExport" exportFileName="" />
      }

      <div drawerFooter class="flex justify-end">
        <daf-button
          [options]="{ variant: 'secondary', fullWidth: true, iconStart: 'download',
                       label: ('OFFBOARDING.AUDIT.DOWNLOAD' | translate),
                       disabled: !entries().length }"
          (onClick)="download.emit()" />
      </div>
    </daf-drawer>
  `,
})
export class OffboardingAuditDrawerComponent {
  private translate = inject(TranslateService);

  /** Two-way, driven by the header's history button. */
  readonly open = model(false);

  readonly entries = input<OffboardingAuditEntry[]>([]);
  readonly loading = input(false);

  readonly download = output<void>();

  /**
   * Already newest-first from the API. Actions are translated through
   * `OFFBOARDING.AUDIT.ACTION.<CODE>`, falling back to the raw code — a new audit action
   * added server-side then shows as e.g. `OFFBOARDING_REOPENED` rather than disappearing.
   */
  readonly areaBadges = AREA_BADGE;
  readonly areaOrder  = ['DOSSIER', 'TACHES', 'MATERIEL', 'CHECKLIST', 'SOLDE', 'ENTRETIEN'];
  readonly noExport = (): Observable<Blob> => EMPTY;

  /** Le journal du dossier au format du fil : domaine, avant → après des faits notés. */
  protected readonly feed = computed<HistoryEntry[]>(() => this.entries().map((e, i) => {
    const before = facts(e.oldValue);
    const after  = facts(e.newValue);
    const changes: HistoryEntry['changes'] = [];
    let comment: string | null = null;
    for (const [k, v] of Object.entries(after)) {
      if (HIDDEN_FACTS.has(k)) continue;
      if (k === 'text') { comment = v; continue; }
      changes.push({ field: k, before: before[k] ?? null, after: v });
    }
    return {
      id: `A-${i}`,
      category: AREA[e.entityType] ?? 'DOSSIER',
      eventType: e.action,
      performedAt: e.timestamp,
      userId: null,
      userName: e.actorName || null,
      reference: null,
      comment,
      changes,
    };
  }));

  /** Motif de départ et booléens en clair ; le reste tel quel. */
  readonly valueText = (field: string, value: string): string | null => {
    if (field === 'reason') {
      const k = 'OFFBOARDING.REASON.' + value;
      const l = this.translate.instant(k);
      return l === k ? null : l;
    }
    return null;
  };
}
