import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { CardComponent } from '@khalilrebhiitec/daf360';
import { getAvatarUrl } from '../../../../shared/utils/avatar.utils';
import { ContractEndAlertDto } from '../../services/home.service';
import { missingDocLabels } from '../../missing-doc-labels';

export interface ProbationAlert {
  profileId:       number;
  fullName:        string;
  photoUrl:        string | null;
  finPeriodeEssai: string;
  joursRestants:   number;
  department:      string | null;
  roleName:        string | null;
  gender:          string | null;
}

export interface MissingDocAlert {
  profileId:   number;
  fullName:    string;
  missingDocs: string[];
  /** The country's labels, same order as `missingDocs` — absent from an older backend. */
  missingDocLabels?: string[];
  urgency:     'HIGH' | 'MEDIUM' | 'LOW';
}

/** One line of the deadlines card, whichever half it is in. */
interface DeadlineRow {
  key:          string;
  profileId:    number;
  fullName:     string;
  photoUrl:     string | null;
  gender:       string | null;
  contractType: string | null;
  roleName:     string | null;
  department:   string | null;
  days:         number;
  date:         string;
}

/** 2026-12-31 → 31/12/2026 */
function frDate(iso: string | null): string {
  return iso ? iso.slice(0, 10).split('-').reverse().join('/') : '';
}

/**
 * Rows shown per card. Each matches its backend preview size (DashboardService:
 * probation and contract ends TOP 3 each, missing documents limit(5)).
 */
const PROBATION_LIMIT    = 3;
const MISSING_DOCS_LIMIT = 5;

/**
 * The watchlist used to be ONE card holding both lists, spanning two grid rows at xl —
 * two rows of content in a two-row-tall box left most of it blank. Each list is now its
 * own one-row card, so its height follows its neighbours instead of being stretched.
 */
@Component({
  selector: 'rh-probation-card',
  standalone: true,
  host: { class: 'block h-full' },
  imports: [NgTemplateOutlet, TranslatePipe, CardComponent],
  template: `
    <daf-card [options]="{ variant: 'glass', padding: 'md', radius: 'xl', fullHeight: true, hoverable: true }">
      <!-- One card, two halves split by a horizontal line: trials ending, then fixed-term
           contracts ending. A row opens the employee's Contrats tab. -->
      <div class="flex h-full flex-col">
        <section class="flex flex-1 flex-col pb-3">
          <ng-container [ngTemplateOutlet]="half"
            [ngTemplateOutletContext]="{ title: 'HOME.ALERT_CARD.PROBATION_TITLE', empty: 'HOME.ALERT_CARD.PROBATION_EMPTY',
                                         rows: probationRows(), extra: extra() }" />
        </section>
        <section class="flex flex-1 flex-col border-t border-outline-variant pt-3">
          <ng-container [ngTemplateOutlet]="half"
            [ngTemplateOutletContext]="{ title: 'HOME.ALERT_CARD.CONTRACT_END_TITLE', empty: 'HOME.ALERT_CARD.CONTRACT_END_EMPTY',
                                         rows: contractRows(), extra: contractExtra() }" />
        </section>
      </div>
    </daf-card>

    <ng-template #half let-title="title" let-empty="empty" let-rows="rows" let-extra="extra">
      <div class="flex items-center justify-between mb-2">
        <h3 class="text-[11px] font-bold text-red-700 uppercase tracking-wider">{{ title | translate }}</h3>
        @if (extra > 0) {
          <span class="text-[11px] font-bold bg-red-600 text-white px-2 py-0.5 rounded-full leading-none">+{{ extra }}</span>
        }
      </div>

      @for (row of $any(rows); track row.key) {
        <div class="flex items-center gap-3 py-2 -mx-2 px-2 rounded-lg cursor-pointer
                    border-b border-outline-variant/60 last:border-0
                    hover:bg-surface-container-low transition-colors"
             role="button" tabindex="0"
             [attr.aria-label]="row.fullName"
             (click)="viewProfile.emit(row.profileId)"
             (keydown.enter)="viewProfile.emit(row.profileId)">
          <div class="w-8 h-8 rounded-full bg-red-100 overflow-hidden shrink-0
                      flex items-center justify-center text-[10px] font-bold text-red-600">
            @if (!failed().has(row.profileId)) {
              <img [src]="getAvatarUrl(row.profileId, row.photoUrl, row.gender)"
                   [alt]="row.fullName"
                   class="w-full h-full object-cover"
                   (error)="onError(row.profileId)" />
            } @else {
              {{ initials(row.fullName) }}
            }
          </div>

          <div class="flex-1 min-w-0">
            <p class="text-[13px] font-semibold text-on-surface truncate">{{ row.fullName }}</p>
            <p class="text-[11px] text-outline truncate">
              @if (row.contractType) {
                <span class="font-semibold text-on-surface-variant">{{ row.contractType }}</span> •
              }
              {{ row.roleName ?? row.department ?? '—' }}
              @if (row.department && row.roleName) { • {{ row.department }} }
            </p>
          </div>

          <div class="flex shrink-0 flex-col items-end gap-0.5">
            <span [class]="daysChipClass(row.days)"
                  class="text-[10px] font-bold px-2 py-0.5 rounded-full">
              {{ 'HOME.ALERT_CARD.PROBATION_DAYS' | translate:{ days: row.days } }}
            </span>
            <span class="text-[10px] text-outline">{{ row.date }}</span>
          </div>
        </div>
      } @empty {
        <div class="flex-1 flex flex-col items-center justify-center py-3 text-center">
          <p class="text-[13px] text-outline">{{ empty | translate }}</p>
        </div>
      }
    </ng-template>
  `,
})
export class ProbationCardComponent {
  readonly alerts = input.required<ProbationAlert[]>();
  readonly total  = input.required<number>();
  /** Fixed-term contracts ending soon — the lower half. */
  readonly contractEnds      = input<ContractEndAlertDto[]>([]);
  readonly contractEndsTotal = input<number>(0);
  readonly getAvatarUrl = getAvatarUrl;

  private readonly translate = inject(TranslateService);

  /** A row was clicked — the page opens that employee's Contrats tab. */
  readonly viewProfile = output<number>();

  readonly failed = signal(new Set<number>());
  readonly extra         = computed(() => Math.max(0, this.total() - PROBATION_LIMIT));
  readonly contractExtra = computed(() => Math.max(0, this.contractEndsTotal() - PROBATION_LIMIT));

  readonly probationRows = computed<DeadlineRow[]>(() =>
    this.alerts().slice(0, PROBATION_LIMIT).map(a => ({
      key: String(a.profileId), profileId: a.profileId, fullName: a.fullName, photoUrl: a.photoUrl, gender: a.gender,
      contractType: null, roleName: a.roleName, department: a.department,
      days: a.joursRestants, date: frDate(a.finPeriodeEssai),
    })));

  readonly contractRows = computed<DeadlineRow[]>(() => {
    const en = (this.translate.currentLang() ?? '').toString().startsWith('en');
    return this.contractEnds().slice(0, PROBATION_LIMIT).map((c, i) => ({
      // An employee can have two running contracts (a détachement next to the original one).
      key: c.profileId + '-' + i, profileId: c.profileId, fullName: c.fullName, photoUrl: c.photoUrl, gender: c.gender,
      contractType: (en ? c.contractTypeLabelEn || c.contractTypeLabelFr : c.contractTypeLabelFr || c.contractTypeLabelEn) || c.contractType,
      roleName: c.roleName, department: c.department,
      days: c.joursRestants, date: frDate(c.finContrat),
    }));
  });

  onError(id: number): void {
    this.failed.update(s => new Set(s).add(id));
  }

  initials(name: string): string {
    return name.split(' ').slice(0, 2).map(p => p[0] ?? '').join('').toUpperCase();
  }

  daysChipClass(days: number): string {
    if (days <= 7)  return 'bg-red-600 text-white';
    if (days <= 14) return 'bg-orange-400 text-white';
    return 'bg-yellow-300 text-yellow-900';
  }
}

@Component({
  selector: 'rh-missing-docs-card',
  standalone: true,
  host: { class: 'block h-full' },
  imports: [TranslatePipe, CardComponent],
  template: `
    <daf-card [options]="{ variant: 'glass', padding: 'md', radius: 'xl', fullHeight: true, hoverable: true }">
      <div class="flex flex-col h-full">

        <div class="flex items-center justify-between mb-3">
          <h3 class="text-[11px] font-bold text-on-surface uppercase tracking-wider">
            {{ 'HOME.ALERT_CARD.MISSING_DOCS_TITLE' | translate }}
          </h3>
          <!-- The « +N » count opens the full list in a pop-up. -->
          @if (extra() > 0) {
            <button type="button"
                    class="text-[11px] font-bold bg-on-surface text-surface px-2 py-0.5 rounded-full leading-none
                           cursor-pointer hover:opacity-80"
                    [title]="'HOME.ALERT_CARD.SEE_ALL' | translate"
                    [attr.aria-label]="'HOME.ALERT_CARD.SEE_ALL' | translate"
                    (click)="openAll.emit()">
              +{{ extra() }}
            </button>
          }
        </div>

        @if (alerts().length === 0) {
          <div class="flex-1 flex flex-col items-center justify-center py-4 text-center">
            <p class="text-[13px] text-outline">{{ 'HOME.ALERT_CARD.MISSING_DOCS_EMPTY' | translate }}</p>
          </div>
        }

        @for (doc of visible(); track doc.profileId) {
          <div class="flex items-center justify-between py-2 border-b border-outline-variant/60 last:border-0
                      cursor-pointer hover:bg-surface-container-low rounded -mx-1 px-1"
               role="button" tabindex="0"
               [attr.aria-label]="'HOME.MISSING_DOCS_MODAL.FIX' | translate"
               (click)="openProfile.emit(doc.profileId)" (keydown.enter)="openProfile.emit(doc.profileId)">
            <div class="min-w-0">
              <span class="text-[13px] text-on-surface font-medium truncate block">{{ doc.fullName }}</span>
              <span class="text-[11px] text-outline">{{ docTypesLabel(doc) }}</span>
            </div>
            <span [class]="urgencyClass(doc.urgency)"
                  class="shrink-0 ml-2 text-[10px] font-bold px-2 py-0.5 rounded">
              {{ ('HOME.MISSING_DOCS_MODAL.URGENCY_' + doc.urgency) | translate }}
            </span>
          </div>
        }
      </div>
    </daf-card>
  `,
})
export class MissingDocsCardComponent {
  readonly alerts = input.required<MissingDocAlert[]>();
  readonly total  = input.required<number>();

  /** « Voir tout » — the page opens the full list in a pop-up. */
  readonly openAll     = output<void>();
  /** A row was clicked — the page opens that profile's Documents tab. */
  readonly openProfile = output<number>();

  readonly visible = computed(() => this.alerts().slice(0, MISSING_DOCS_LIMIT));
  readonly extra   = computed(() => Math.max(0, this.total() - MISSING_DOCS_LIMIT));

  private readonly translate = inject(TranslateService);

  /** « Contrat de travail, CIN, RIB bancaire » / « Employment contract, ID card, Bank details ». */
  docTypesLabel(doc: MissingDocAlert): string {
    return missingDocLabels(this.translate, doc).join(', ');
  }

  // `bg-danger` / `bg-warning` are declared in the lib's own @theme, so these can't
  // silently lose their background the way `bg-error` did (see src/styles.css).
  urgencyClass(urgency: string): string {
    const map: Record<string, string> = {
      HIGH:   'bg-danger text-white',
      MEDIUM: 'bg-warning text-white',
      LOW:    'bg-surface-container-high text-outline',
    };
    return map[urgency] ?? 'bg-surface-container-high text-outline';
  }
}
