import {
  ChangeDetectionStrategy, Component, OnInit, inject, input, signal,
} from '@angular/core';
import { EMPTY, Observable } from 'rxjs';
import { TranslateService } from '@ngx-translate/core';
import type { BadgeVariant } from '@khalilrebhiitec/daf360';

import { OnboardingService } from './onboarding.service';
import { CandidateService } from '../candidates/candidate.service';
import { genderLabel } from '../../shared/utils/gender.utils';
import {
  HistoryEntry, HistoryTableComponent,
} from '../../shared/history/history-table.component';

const CATEGORY_BADGE: Record<string, BadgeVariant> = {
  CANDIDATE:  'primary',
  INTERVIEW:  'info',
  FINANCE:    'warning',
  OFFER:      'secondary',
  IT:         'teal',
  ONBOARDING: 'success',
};

const CATEGORY_ORDER = ['CANDIDATE', 'INTERVIEW', 'FINANCE', 'OFFER', 'IT', 'ONBOARDING'];

/** Faits dont la valeur est un code (statut, avis, mode) : libellé sous ONBOARDING.ACTIVITY.VALUES. */
const CODE_FIELDS = new Set(['status', 'opinion', 'result', 'proposedBy']);

/**
 * Fil « Activité » d'un dossier d'intégration (panneau latéral de /rh/onboarding/:candidateId) :
 * tout le parcours du nouvel arrivant — candidature, entretiens, décisions financières, offre,
 * dotation IT, dossier RH — qui, quand, avec l'avant → après du statut.
 * Lu sur `GET /api/hr/onboarding/{candidateId}/historique`. Pas d'export.
 */
@Component({
  selector: 'rh-onboarding-activity',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HistoryTableComponent],
  host: { class: 'block' },
  template: `
    <rh-history-table mode="feed" [showExport]="false"
      [i18n]="'ONBOARDING.ACTIVITY'"
      [entries]="entries()" [loading]="loading()" [error]="error()"
      [categoryBadges]="categoryBadges" [categoryOrder]="categoryOrder"
      [valueText]="valueText"
      [exporter]="noExport" exportFileName="" />
  `,
})
export class OnboardingActivityComponent implements OnInit {
  readonly candidateId = input.required<number>();
  /** Écran appelant : la fiche d'intégration ou la fiche candidat (même parcours, autre droit). */
  readonly source = input<'onboarding' | 'candidate'>('onboarding');

  private readonly svc       = inject(OnboardingService);
  private readonly candidates = inject(CandidateService);
  private readonly translate = inject(TranslateService);

  readonly entries = signal<HistoryEntry[]>([]);
  readonly loading = signal(true);
  readonly error   = signal(false);

  readonly categoryBadges = CATEGORY_BADGE;
  readonly categoryOrder  = CATEGORY_ORDER;
  readonly noExport = (): Observable<Blob> => EMPTY;

  /** Codes (statuts, avis) → leur libellé ; les montants restent tels quels. */
  readonly valueText = (field: string, value: string): string | null => {
    if (field === 'gender') return genderLabel(value, this.translate);
    if (field === 'maritalStatus') {
      const k = `PROFILES.MARITAL.${value.toUpperCase()}`;
      const l = this.translate.instant(k);
      return l === k ? null : l;
    }
    if (!CODE_FIELDS.has(field)) return null;
    const key = `ONBOARDING.ACTIVITY.VALUES.${value}`;
    const label = this.translate.instant(key);
    return label === key ? null : label;
  };

  ngOnInit(): void {
    const req = this.source() === 'candidate'
      ? this.candidates.getActivity(this.candidateId())
      : this.svc.getActivity(this.candidateId());
    req.subscribe({
      next:  list => { this.entries.set(list); this.loading.set(false); },
      error: () => { this.loading.set(false); this.error.set(true); },
    });
  }
}
