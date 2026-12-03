import {
  ChangeDetectionStrategy, Component, effect, inject, input, signal, untracked,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import type { BadgeVariant } from '@khalilrebhiitec/daf360';

import { SectionCardComponent } from '../../../shared/detail/section-card.component';
import { ProfileService } from '../profile.service';
import { genderLabel } from '../../../shared/utils/gender.utils';
import {
  HistoryEntry, HistoryExportRow, HistoryTableComponent,
} from '../../../shared/history/history-table.component';

const CATEGORY_BADGE: Record<string, BadgeVariant> = {
  EMPLOI:   'primary',
  IDENTITE: 'info',
  CONTACT:  'teal',
  BANCAIRE: 'warning',
  PROFIL:   'secondary',
  CYCLE:    'success',
};

const CATEGORY_ORDER = ['EMPLOI', 'IDENTITE', 'CONTACT', 'BANCAIRE', 'PROFIL', 'CYCLE'];

/**
 * « Activité » side panel of the profile (feed mode) — every change to the profile itself: creation, field
 * edits (before / after, with the reason the editor typed), name, photo, onboarding, lifecycle.
 *
 * Self-loading like rh-document-history-section: the page hands the id, plus `version`
 * (the profile's updatedAt) so a save made on another tab shows up here without a reload.
 */
@Component({
  selector: 'rh-profile-history-section',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SectionCardComponent, HistoryTableComponent, TranslatePipe],
  host: { class: 'block' },
  template: `
    @if (mode() === 'feed') {
      <rh-history-table mode="feed" [showExport]="false"
        [i18n]="'PROFILES.CHANGES'"
        [entries]="entries()" [loading]="loading()" [error]="error()"
        [categoryBadges]="categoryBadges" [categoryOrder]="categoryOrder"
        [valueText]="valueText"
        [exporter]="exporter" [exportFileName]="'Activite_profil_' + profileId() + '.xlsx'" />
    } @else {
      <rh-section-card [title]="'PROFILES.CHANGES.TITLE' | translate" icon="history">
        <rh-history-table
          [i18n]="'PROFILES.CHANGES'"
          [entries]="entries()" [loading]="loading()" [error]="error()"
          [categoryBadges]="categoryBadges" [categoryOrder]="categoryOrder"
          [valueText]="valueText"
          [exporter]="exporter" [exportFileName]="'Historique_profil_' + profileId() + '.xlsx'" />
      </rh-section-card>
    }
  `,
})
export class ProfileHistorySectionComponent {
  readonly profileId = input.required<number>();
  /** Changes when the profile is saved — triggers a reload. */
  readonly version   = input<string | null>(null);
  /** `feed` : fil d'activité du panneau latéral « Activité » de la fiche. */
  readonly mode      = input<'table' | 'feed'>('table');

  private readonly svc       = inject(ProfileService);
  private readonly translate = inject(TranslateService);

  readonly entries = signal<HistoryEntry[]>([]);
  readonly loading = signal(false);
  readonly error   = signal(false);

  readonly categoryBadges = CATEGORY_BADGE;
  readonly categoryOrder  = CATEGORY_ORDER;

  readonly exporter = (rows: HistoryExportRow[]) =>
    this.svc.exportProfileHistory(this.profileId(), rows, this.translate.currentLang() ?? 'fr');

  /** Codes stored as such (gender, family situation, lifecycle) → their label. */
  readonly valueText = (field: string, value: string): string | null => {
    switch (field) {
      case 'gender':
        return genderLabel(value, this.translate);
      case 'maritalStatus':
        return this.tr(`PROFILES.MARITAL.${value.toUpperCase()}`);
      case 'lifecycleStatus':
        return this.tr(`PROFILES.LIFECYCLE.${value}`);
      default:
        return null;
    }
  };

  constructor() {
    effect(() => {
      const id = this.profileId();
      this.version();
      if (id) untracked(() => this.load(id));
    });
  }

  private load(id: number): void {
    this.loading.set(true);
    this.error.set(false);
    this.svc.getProfileHistory(id).subscribe({
      next:  list => { this.entries.set(list); this.loading.set(false); },
      error: () => { this.loading.set(false); this.error.set(true); },
    });
  }

  private tr(key: string): string | null {
    const label = this.translate.instant(key);
    return label === key ? null : label;
  }
}
