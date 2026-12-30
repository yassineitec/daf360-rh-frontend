import {
  Component, TemplateRef, effect, inject, input, signal, computed, untracked, viewChild,
} from '@angular/core';
import { map, tap } from 'rxjs';
import { injectAdminViewPays, loadPerPays } from './admin-view-pays';
import {
  ButtonComponent, FormFieldComponent, SelectComponent,
  DataTableComponent, DafCellDirective, SortDirection, TableAction, TableColumn, TableConfig, TableRow,
  PaginationComponent, PaginationConfig, ModalService, ModalRef,
  SearchToolbarComponent, FilterField, FilterResult, SearchToolbarFilterConfig,
} from '@khalilrebhiitec/daf360';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { TableSort, searchRows, sortByColumn, toTableSort } from '../../shared/table-sort.utils';
import { RowActionsMenuComponent, rowMenuColumn } from '../../shared/row-actions-menu.component';
import { adminLabel } from '../../shared/utils/admin-label.utils';
import { rememberAdminState } from './admin-section-state';
import { activeOptions, adminFilterConfig, filterValue, matchesBool, seedSelect } from './admin-filters';

const PAGE_SIZE = 10;

import { RefDataService }      from '../../core/ref/ref-data.service';
import { RefDataItem, CreateRefDataRequest, MissionExpenseType } from '../../core/ref/ref-data.model';
import { MissionExpenseTypeFormComponent } from './mission-expense-type-form.component';
import { ContractHistoryService } from '../profiles/contract-history/contract-history.service';
import { TypeContratDto } from '../profiles/contract-history/contract-history.model';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';

/**
 * Guide of the « Données de référence » card, started from « Aide & guides ». The préavis
 * step asks for the « Grades » tab (`tab` = a RefTab key, see `onGuideTab`).
 */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'storage', titleKey: 'ADMIN_REF_DATA_GUIDE.WELCOME.TITLE', textKey: 'ADMIN_REF_DATA_GUIDE.WELCOME.TEXT' },
  { icon: 'tab', titleKey: 'ADMIN_REF_DATA_GUIDE.TABS.TITLE', textKey: 'ADMIN_REF_DATA_GUIDE.TABS.TEXT', target: 'ref-data-tabs' },
  { icon: 'add', titleKey: 'ADMIN_REF_DATA_GUIDE.TOOLBAR.TITLE', textKey: 'ADMIN_REF_DATA_GUIDE.TOOLBAR.TEXT', target: 'ref-data-toolbar' },
  { icon: 'table_rows', titleKey: 'ADMIN_REF_DATA_GUIDE.TABLE.TITLE', textKey: 'ADMIN_REF_DATA_GUIDE.TABLE.TEXT', target: 'ref-data-table' },
  { icon: 'timelapse', titleKey: 'ADMIN_REF_DATA_GUIDE.NOTICE.TITLE', textKey: 'ADMIN_REF_DATA_GUIDE.NOTICE.TEXT', target: 'ref-data-table', tab: 'grades' },
  { icon: 'help', titleKey: 'ADMIN_REF_DATA_GUIDE.END.TITLE', textKey: 'ADMIN_REF_DATA_GUIDE.END.TEXT' },
];

/** What each reference-data column sorts on (grades, departments, banks… tabs). */
const REF_ITEM_SORT: Record<string, (i: RefDataItem) => string | number | null> = {
  labelFr:      i => i.labelFr || null,
  labelEn:      i => i.labelEn || null,
  code:         i => i.code || null,
  sortOrder:    i => i.sortOrder ?? null,
  noticePeriod: i => i.noticePeriodDays ?? null,   // unset préavis → last
  isActive:     i => (i.isActive ? 1 : 0),          // inactive first on an ascending sort
};

/** Same, for the "Types de contrat" tab. */
const TYPE_CONTRAT_SORT: Record<string, (tc: TypeContratDto) => string | number | null> = {
  code:     tc => tc.code || null,
  labelFr:  tc => tc.labelFr || null,
  labelEn:  tc => tc.labelEn || null,
  isActive: tc => (tc.isActive ? 1 : 0),
};

type RefTab = 'grades' | 'disciplines' | 'nog-levels' | 'departments' | 'banks' | 'nationalities' | 'type-contrat' | 'it-asset-types' | 'mission-expense-categories';

interface TabConfig {
  key:      RefTab;
  label:    string;
  hasPays:  boolean;
  endpoint: string;
}

const TABS: TabConfig[] = [
  { key: 'grades',        label: 'ADMIN.data.refData.TAB_GRADES',        hasPays: true,  endpoint: 'grades'        },
  { key: 'disciplines',   label: 'ADMIN.data.refData.TAB_DISCIPLINES',   hasPays: true,  endpoint: 'disciplines'   },
  { key: 'nog-levels',    label: 'ADMIN.data.refData.TAB_NOG_LEVELS',    hasPays: true,  endpoint: 'nog-levels'    },
  { key: 'departments',   label: 'ADMIN.data.refData.TAB_DEPARTMENTS',   hasPays: true,  endpoint: 'departments'   },
  { key: 'banks',         label: 'ADMIN.data.refData.TAB_BANKS',         hasPays: true,  endpoint: 'banks'         },
  { key: 'nationalities', label: 'ADMIN.data.refData.TAB_NATIONALITIES', hasPays: false, endpoint: 'nationalities' },
  // « Types de contrat » hidden (review RH-050): it duplicated Listes configurables › Type de
  // contrat, the only source since V141. The tab code stays (TABS no longer lists it).
  { key: 'it-asset-types',  label: 'ADMIN.data.refData.TAB_IT_ASSETS',    hasPays: false, endpoint: 'it-asset-types' },
  // V156: the « Type de dépense » choice of the mission expense editor (global, like IT assets).
  { key: 'mission-expense-categories', label: 'ADMIN.data.refData.TAB_MISSION_EXPENSES', hasPays: false, endpoint: 'mission-expense-categories' },
];

@Component({
  selector: 'app-ref-data-admin',
  standalone: true,
  imports: [ButtonComponent, FormFieldComponent, SelectComponent, DataTableComponent, DafCellDirective, PaginationComponent, SearchToolbarComponent, TranslatePipe, PageGuideComponent, MissionExpenseTypeFormComponent, RowActionsMenuComponent],
  template: `
<rh-page-guide storageKey="admin-ref-data" [steps]="guideSteps" (tabChange)="onGuideTab($event)" />

<div>
  <!-- Sub-tab bar -->
  <nav class="rda-tab-bar" role="tablist" data-guide="ref-data-tabs">
    @for (tab of tabs; track tab.key) {
      <button
        class="rda-tab-btn"
        [class.active]="activeTab().key === tab.key"
        (click)="selectTab(tab)"
        role="tab"
        type="button"
      >{{ tab.label | translate }}</button>
    }
  </nav>

  <!-- Flash messages -->
  @if (successMsg()) {
    <div style="background:var(--color-success,#dcfce7);color:#fff;border-radius:8px;padding:10px 14px;font-size:var(--text-body-sm,13px);margin-bottom:16px;">
      {{ successMsg() }}
    </div>
  }
  @if (error()) {
    <div style="background:var(--color-error-container,#fee2e2);color:var(--color-on-error-container,#991b1b);border-radius:8px;padding:10px 14px;font-size:var(--text-body-sm,13px);margin-bottom:16px;">
      {{ error() }}
    </div>
  }

  <!-- Header -->
  <div class="rda-header">
    <div>
      <h3 class="rda-header-title">{{ activeTab().label | translate }}</h3>
      @if (multiPays() && activeTab().hasPays) {
        <p class="rda-header-sub">{{ 'ADMIN.multiPays.subtitle' | translate:{ pays: paysNames() } }}</p>
      }
    </div>
  </div>

  <!-- Same toolbar as the other list pages: search over the active tab's rows, « Ajouter »,
       and [table] puts the table's reset + column picker on the right. One bar for both
       tables — only one is rendered at a time (and none while loading). -->
  <daf-search-toolbar class="mb-4 block" data-guide="ref-data-toolbar"
    [placeholder]="'REQUESTS.TABLE.SEARCH' | translate"
    [value]="searchQuery()"
    [debounce]="200"
    (valueChange)="onSearch($event)"
    [filterFields]="filterFields()"
    [filterConfig]="filterConfig()"
    (filterApply)="applyFilters($event)"
    [table]="table() ?? null">
    <daf-button
      [label]="'ADMIN.data.refData.ADD' | translate"
      variant="teal"
      [options]="{ iconStart: 'add' }"
      (onClick)="openAddModal()" />
  </daf-search-toolbar>

  <!-- Table — generic ref data -->
  @if (!isTypeContratTab()) {
    @if (loading()) {
      <p style="font-size:var(--text-body-sm,13px);color:var(--color-on-surface-variant,#6B7280);">{{ 'ADMIN.data.refData.LOADING' | translate }}</p>
    } @else {
      <div class="table-scroll" data-guide="ref-data-table">
      <daf-data-table [columns]="itemColumns()" [rows]="itemRows()" [config]="itemTableConfig()"
                      (sortChange)="onSortChange($event.key, $event.dir)"
                      (resetClick)="onSortChange('', null)">
        <ng-template dafCell="paysId" let-row>
          <span class="rda-pays">
            @if (paysFlag(row['paysId']); as flag) { <span [class]="flag"></span> }
            {{ paysLabel(row['paysId']) }}
          </span>
        </ng-template>
        <ng-template dafCell="isActive" let-row>
          @if (row['_source'].isActive) {
            <span class="rda-badge rda-badge-yes">{{ 'ADMIN.data.refData.YES' | translate }}</span>
          } @else {
            <span class="rda-badge rda-badge-no">{{ 'ADMIN.data.refData.NO' | translate }}</span>
          }
        </ng-template>
        <ng-template dafCell="noticePeriod" let-row>
          @if (row['_source'].noticePeriodDays === null || row['_source'].noticePeriodDays === undefined) {
            <!-- Red, not a dash: a grade with no default leaves every negotiation from it
                 starting at nothing, which is a configuration gap and not a valid state. -->
            <span class="rda-notice-unset">{{ 'ADMIN.data.refData.NOTICE_UNSET' | translate }}</span>
          } @else {
            <span class="rda-notice-set">
              {{ 'ADMIN.data.refData.NOTICE_DAYS' | translate: { days: row['_source'].noticePeriodDays } }}
            </span>
          }
        </ng-template>
        <ng-template dafCell="_actions" let-row>
          <rh-row-actions [actions]="itemRowActions()" [row]="row" />
        </ng-template>
      </daf-data-table>
      </div>

      @if (totalPages() > 1) {
        <div class="rda-pagination">
          <daf-pagination
            [currentPage]="currentPage()"
            [totalPages]="totalPages()"
            [totalElements]="filteredItems().length"
            [config]="paginationConfig"
            (pageChange)="onPageChange($event)" />
        </div>
      }
    }
  }

  <!-- Table — Types de contrat -->
  @if (isTypeContratTab()) {
    @if (loading()) {
      <p style="font-size:var(--text-body-sm,13px);color:var(--color-on-surface-variant,#6B7280);">{{ 'ADMIN.data.refData.LOADING' | translate }}</p>
    } @else {
      <div class="table-scroll" data-guide="ref-data-table">
      <daf-data-table [columns]="tcColumns()" [rows]="tcRows()" [config]="itemTableConfig()"
                      (sortChange)="onSortChange($event.key, $event.dir)"
                      (resetClick)="onSortChange('', null)">
        <ng-template dafCell="isActive" let-row>
          @if (row['_source'].isActive) {
            <span class="rda-badge rda-badge-yes">{{ 'ADMIN.data.refData.YES' | translate }}</span>
          } @else {
            <span class="rda-badge rda-badge-no">{{ 'ADMIN.data.refData.NO' | translate }}</span>
          }
        </ng-template>
        <ng-template dafCell="_actions" let-row>
          <rh-row-actions [actions]="tcRowActions()" [row]="row" />
        </ng-template>
      </daf-data-table>
      </div>

      @if (totalPages() > 1) {
        <div class="rda-pagination">
          <daf-pagination
            [currentPage]="currentPage()"
            [totalPages]="totalPages()"
            [totalElements]="filteredTypeContrats().length"
            [config]="paginationConfig"
            (pageChange)="onPageChange($event)" />
        </div>
      }
    }
  }
</div>

<!-- Add modal body — generic ref data. Projected into the real daf-modal-host via ModalService. -->
<ng-template #bodyTplGeneric>
    <div class="rda-form-grid">
      <!-- Plusieurs pays affichés : on choisit celui de la nouvelle entrée (onglets par pays). -->
      @if (multiPays() && activeTab().hasPays) {
        <div style="grid-column:1/-1">
          <daf-select
            [options]="paysOptions()"
            [selected]="formPaysId() ? [formPaysId()] : []"
            [config]="{ label: ('ADMIN.multiPays.paysLabel' | translate), hint: ('ADMIN.multiPays.paysHint' | translate), searchable: true, fullWidth: true }"
            (selectedChange)="formPaysId.set($event.at(0) ?? '')" />
        </div>
      }
      <daf-form-field
        [options]="{ label: ('ADMIN.data.refData.FIELD_LABEL_FR' | translate), placeholder: ('ADMIN.data.refData.PH_LABEL_FR' | translate), required: true, fullWidth: true }"
        [value]="createForm.labelFr"
        (valueChange)="createForm.labelFr = $any($event) ?? ''" />
      <daf-form-field
        [options]="{ label: ('ADMIN.data.refData.FIELD_LABEL_EN' | translate), placeholder: ('ADMIN.data.refData.PH_LABEL_EN' | translate), fullWidth: true }"
        [value]="createForm.labelEn"
        (valueChange)="createForm.labelEn = $any($event) ?? ''" />
      <daf-form-field
        [options]="{ label: ('ADMIN.data.refData.FIELD_CODE' | translate), placeholder: ('ADMIN.data.refData.PH_CODE' | translate), fullWidth: true }"
        [value]="createForm.code"
        (valueChange)="createForm.code = $any($event) ?? ''" />
      <daf-form-field
        [options]="{ label: ('ADMIN.data.refData.FIELD_ORDER' | translate), type: 'number', placeholder: ('ADMIN.data.refData.PH_ORDER' | translate), fullWidth: true }"
        [value]="createForm.sortOrder"
        (valueChange)="createForm.sortOrder = $event === null || $event === '' ? null : +$event" />
      @if (isGradesTab()) {
        <daf-form-field
          [options]="{ label: ('ADMIN.data.refData.FIELD_NOTICE_PERIOD' | translate), type: 'number', placeholder: ('ADMIN.data.refData.PH_NOTICE_PERIOD' | translate), hint: ('ADMIN.data.refData.HINT_NOTICE_PERIOD' | translate), fullWidth: true }"
          [value]="createForm.noticePeriodDays"
          (valueChange)="createForm.noticePeriodDays = $event === null || $event === '' ? null : +$event" />
      }
    </div>
    <div class="rda-modal-footer">
      <daf-button [label]="'ADMIN.data.refData.CANCEL' | translate" variant="secondary" [options]="{ disabled: saving() }" (onClick)="cancel()" />
      <daf-button
        [label]="saving() ? ('ADMIN.data.refData.SAVING' | translate) : ('ADMIN.data.refData.ADD_SHORT' | translate)"
        variant="teal"
        [options]="{ disabled: saving() || !createForm.labelFr.trim(), loading: saving() }"
        (onClick)="onCreate()" />
    </div>
</ng-template>

<!-- Add modal body — type contrat. Projected into the real daf-modal-host via ModalService. -->
<ng-template #bodyTplTypeContrat>
    <div class="rda-form-grid">
      <daf-form-field
        [options]="{ label: ('ADMIN.data.refData.TC_FIELD_CODE' | translate), placeholder: ('ADMIN.data.refData.TC_PH_CODE' | translate), required: true, fullWidth: true }"
        [value]="tcCreateCode"
        (valueChange)="tcCreateCode = $any($event) ?? ''" />
      <daf-form-field
        [options]="{ label: ('ADMIN.data.refData.TC_FIELD_LABEL_FR' | translate), placeholder: ('ADMIN.data.refData.TC_PH_LABEL_FR' | translate), required: true, fullWidth: true }"
        [value]="tcCreateLabelFr"
        (valueChange)="tcCreateLabelFr = $any($event) ?? ''" />
      <daf-form-field
        [options]="{ label: ('ADMIN.data.refData.TC_FIELD_LABEL_EN' | translate), placeholder: ('ADMIN.data.refData.TC_PH_LABEL_EN' | translate), fullWidth: true }"
        [value]="tcCreateLabelEn"
        (valueChange)="tcCreateLabelEn = $any($event) ?? ''" />
    </div>
    <div class="rda-modal-footer">
      <daf-button [label]="'ADMIN.data.refData.CANCEL' | translate" variant="secondary" [options]="{ disabled: saving() }" (onClick)="cancel()" />
      <daf-button
        [label]="saving() ? ('ADMIN.data.refData.SAVING' | translate) : ('ADMIN.data.refData.ADD_SHORT' | translate)"
        variant="teal"
        [options]="{ disabled: saving() || !tcCreateLabelFr.trim() || !tcCreateCode.trim(), loading: saving() }"
        (onClick)="onCreateTypeContrat()" />
    </div>
</ng-template>

<!-- Types de dépense mission (V157): add / edit with the sub-expenses. -->
<app-mission-expense-type-form
  [type]="missionTypeEditing()"
  (closed)="missionTypeEditing.set(undefined)"
  (saved)="onMissionTypeSaved()" />

<!-- Préavis par défaut — grades only (V64). Projected into the real daf-modal-host. -->
<ng-template #bodyTplNotice>
  @if (noticeTarget(); as g) {
    <p class="rda-notice-hint">
      {{ 'ADMIN.data.refData.MODAL_NOTICE_HELP' | translate: { grade: label(g) } }}
    </p>
    <daf-form-field
      [options]="{ label: ('ADMIN.data.refData.FIELD_NOTICE_PERIOD' | translate), type: 'number', placeholder: ('ADMIN.data.refData.PH_NOTICE_PERIOD' | translate), hint: ('ADMIN.data.refData.HINT_NOTICE_PERIOD' | translate), fullWidth: true }"
      [value]="noticeDays"
      (valueChange)="noticeDays = $event === null || $event === '' ? null : +$event" />
  }
  <div class="rda-modal-footer">
    <daf-button [label]="'ADMIN.data.refData.CANCEL' | translate" variant="secondary" [options]="{ disabled: saving() }" (onClick)="closeNoticePeriodModal()" />
    <daf-button
      [label]="saving() ? ('ADMIN.data.refData.SAVING' | translate) : ('ADMIN.data.refData.SAVE' | translate)"
      variant="teal"
      [options]="{ disabled: saving(), loading: saving() }"
      (onClick)="saveNoticePeriod()" />
  </div>
</ng-template>
  `,
  styles: [`
    .rda-tab-bar { display:flex;gap:4px;flex-wrap:wrap;margin-bottom:24px;border-bottom:1px solid var(--color-outline-variant);overflow-x:auto }
    .rda-tab-btn { padding:10px 16px;border:none;border-bottom:2px solid transparent;background:none;font-family:var(--font-sans);font-size:var(--text-label-sm);font-weight:500;color:var(--color-on-surface-variant);cursor:pointer;white-space:nowrap;margin-bottom:-1px;transition:color var(--duration-normal) var(--ease-smooth),border-color var(--duration-normal) var(--ease-smooth) }
    .rda-tab-btn:hover { color:var(--color-on-surface) }
    .rda-tab-btn.active { color:var(--color-tertiary);border-bottom-color:var(--color-tertiary);font-weight:600 }
    .rda-header { display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px }
    .rda-header-title { font-size:var(--text-body-lg);font-weight:700;color:var(--color-on-surface);margin:0 }
    .rda-header-sub { font-size:var(--text-body-sm);color:var(--color-on-surface-variant);margin:2px 0 0 }
    .rda-pays { display:inline-flex;align-items:center;gap:6px;font-size:var(--text-body-sm);white-space:nowrap }
    .rda-badge { font-size:11px;padding:2px 8px;border-radius:999px;font-weight:700 }
    .rda-badge-yes { background:var(--color-tertiary-container);color:var(--color-on-tertiary-container) }
    .rda-badge-no  { background:var(--color-surface-container);color:var(--color-on-surface-variant) }
    .rda-pagination { display:flex;justify-content:flex-end;padding:10px 0 }
    .rda-form-grid { display:grid;grid-template-columns:1fr 1fr;gap:12px }
    .rda-notice-unset { font-size:12px;font-weight:700;color:var(--color-error) }
    .rda-notice-set   { font-size:13px;color:var(--color-on-surface) }
    .rda-notice-hint  { font-size:12px;color:var(--color-on-surface-variant);margin:0 0 12px }
    .rda-modal-footer { display:flex;justify-content:flex-end;gap:12px;margin-top:16px;padding-top:16px;border-top:1px solid var(--color-outline-variant) }
    .table-scroll  { overflow-x:auto }

    @media (max-width: 480px) {
      .rda-form-grid { grid-template-columns:1fr }
    }

  `],
})
export class RefDataAdminComponent {
  private refSvc      = inject(RefDataService);
  private contractSvc = inject(ContractHistoryService);
  private modal       = inject(ModalService);
  private translate   = inject(TranslateService);
  private modalRef?: ModalRef;

  /** An entry's name in the UI language, for the messages that quote it. */
  label(item: { labelFr?: string | null; labelEn?: string | null }): string {
    return adminLabel(item, this.translate);
  }
  bodyTplGeneric     = viewChild.required<TemplateRef<unknown>>('bodyTplGeneric');
  bodyTplTypeContrat = viewChild.required<TemplateRef<unknown>>('bodyTplTypeContrat');
  bodyTplNotice      = viewChild.required<TemplateRef<unknown>>('bodyTplNotice');

  /** L'entité que passe /rh/admin (repli quand aucun pays n'est connu). */
  readonly paysId = input<number | null>(null);

  /** Pays affichés : drapeaux cochés, sinon tous ceux du sélecteur (voir `injectAdminViewPays`). */
  private readonly view = injectAdminViewPays(() => this.paysId());
  /** Plusieurs pays affichés → colonne Pays + choix du pays à la création (onglets `hasPays`). */
  readonly multiPays   = this.view.multi;
  readonly paysLabel   = this.view.label;
  readonly paysFlag    = this.view.flag;
  readonly paysOptions = this.view.options;
  readonly paysNames   = computed(() => this.view.ids().map(id => this.view.label(id)).join(', '));

  /** Pays choisi dans la fenêtre d'ajout (id en chaîne, pour `daf-select`). */
  readonly formPaysId = signal<string>('');

  /** Recharge à chaque VRAI changement de pays affichés (drapeaux ou entité). */
  private loadedKey: string | null = null;
  private readonly followPays = effect(() => {
    const key = this.view.key();
    untracked(() => {
      if (key === this.loadedKey) return;
      // Premier passage : la page restaurée (`memory`) doit survivre.
      const first = this.loadedKey === null;
      this.loadedKey = key;
      if (!first) this.currentPage.set(0);
      this.loadItems();
    });
  });

  // TypeContrat-specific state (loaded when tab = 'type-contrat')
  typeContrats     = signal<TypeContratDto[]>([]);
  tcCreateCode     = '';
  tcCreateLabelFr  = '';
  tcCreateLabelEn  = '';
  isTypeContratTab = computed(() => this.activeTab().key === 'type-contrat');
  /** « Types de dépense mission »: its own form (sub-expenses), an edit action and a sub-expense column. */
  isMissionTypesTab = computed(() => this.activeTab().key === 'mission-expense-categories');
  /** undefined = form closed, null = new type, a type = edit it. */
  readonly missionTypeEditing = signal<MissionExpenseType | null | undefined>(undefined);
  isGradesTab      = computed(() => this.activeTab().key === 'grades');

  readonly tabs = TABS;

  /** Steps of the card's page guide. */
  readonly guideSteps = GUIDE_STEPS;

  /** A guide step asks for a sub-tab (the préavis step → « Grades »): switch to it if needed. */
  onGuideTab(key: string): void {
    const tab = TABS.find(t => t.key === key);
    if (tab && this.activeTab().key !== tab.key) this.selectTab(tab);
  }

  activeTab = signal<TabConfig>(TABS[0]);
  items     = signal<RefDataItem[]>([]);
  loading   = signal(false);
  saving    = signal(false);
  error     = signal<string | null>(null);
  successMsg = signal<string | null>(null);

  createForm: {
    labelFr: string; labelEn: string; code: string;
    sortOrder: number | null; noticePeriodDays: number | null;
  } = { labelFr: '', labelEn: '', code: '', sortOrder: null, noticePeriodDays: null };

  // ── Préavis par défaut (grades, V64) ───────────────────────────────────────
  /** The grade whose default préavis is being edited; null closes the modal. */
  noticeTarget = signal<RefDataItem | null>(null);
  /** Null is a real value here — it clears the default rather than meaning "unchanged". */
  noticeDays: number | null = null;

  openNoticePeriodModal(g: RefDataItem): void {
    this.noticeDays = g.noticePeriodDays ?? null;
    this.noticeTarget.set(g);
    this.modalRef = this.modal.open({
      minWidth:    '360px',
      minHeight:   '260px',
      resizable:   true,
      maximizable: true,
      title: this.translate.instant('ADMIN.data.refData.MODAL_NOTICE_PERIOD'),
      body: this.bodyTplNotice(),
      closeOnBackdrop: false,
    });
  }

  closeNoticePeriodModal(): void {
    this.noticeTarget.set(null);
    this.noticeDays = null;
    this.modalRef?.close();
  }

  saveNoticePeriod(): void {
    const g = this.noticeTarget();
    if (!g) return;
    if (this.noticeDays !== null && this.noticeDays < 0) {
      this.error.set(this.translate.instant('ADMIN.data.refData.ERR_NOTICE_NEGATIVE'));
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    this.refSvc.setGradeNoticePeriod(g.id, this.noticeDays).subscribe({
      next: () => {
        this.saving.set(false);
        this.noticeTarget.set(null);
        this.noticeDays = null;
        this.modalRef?.close();
        this.flash(this.translate.instant('ADMIN.data.refData.OK_NOTICE_SAVED'));
        this.loadItems();
      },
      error: () => {
        this.saving.set(false);
        this.error.set(this.translate.instant('ADMIN.data.refData.ERR_NOTICE_SAVE'));
      },
    });
  }

  /** Colonne Pays : plusieurs pays affichés ET onglet par pays (nationalités, matériel IT : communs). */
  readonly showPaysCol = computed(() => this.multiPays() && this.activeTab().hasPays);

  /** Tri : REF_ITEM_SORT + le pays par son libellé. */
  private readonly itemSort: typeof REF_ITEM_SORT = {
    ...REF_ITEM_SORT,
    paysId: i => this.paysLabel(i.paysId) || null,
  };

  readonly itemColumns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    // `manualSort`: no sortAccessor — this component sorts (sortByColumn + REF_ITEM_SORT).
    const cols: TableColumn[] = [
      ...(this.showPaysCol()
        ? [{ key: 'paysId', label: this.translate.instant('ADMIN.multiPays.colPays'), width: '150px', sortable: true } as TableColumn]
        : []),
      { key: 'labelFr',   label: this.translate.instant('ADMIN.data.refData.COL_LABEL_FR'), sortable: true },
      { key: 'labelEn',   label: this.translate.instant('ADMIN.data.refData.COL_LABEL_EN'), sortable: true },
      ...(this.isMissionTypesTab()
        ? [{ key: 'subs', label: this.translate.instant('ADMIN.data.refData.missionTypes.COL_SUBS') } as TableColumn]
        : []),
      { key: 'code',      label: this.translate.instant('ADMIN.data.refData.COL_CODE'), sortable: true },
      { key: 'sortOrder', label: this.translate.instant('ADMIN.data.refData.COL_ORDER'), sortable: true },
    ];
    // Grades carry the default préavis a negotiation starts from (V64) — no other
    // dimension has one, so the column only exists on this tab.
    if (this.isGradesTab()) {
      cols.push({ key: 'noticePeriod', label: this.translate.instant('ADMIN.data.refData.COL_NOTICE_PERIOD'), sortable: true });
    }
    cols.push(
      { key: 'isActive',  label: this.translate.instant('ADMIN.data.refData.COL_ACTIVE'), sortable: true },
      rowMenuColumn(),
    );
    return cols;
  });

  currentPage = signal(0);
  /**
   * Table header sort — applied to the whole list of the active tab, before paging
   * (`manualSort`). Cleared on a tab switch: each tab has its own columns.
   */
  readonly sort = signal<TableSort | null>(null);

  /** The table rendered for the active tab (none while loading) — the toolbar's `[table]`. */
  readonly table = viewChild(DataTableComponent);

  /** Toolbar search — filters the active tab's whole list, before sort and paging. */
  readonly searchQuery = signal('');
  /** « Filtrer » panel — status: '' (all), 'true' (active) or 'false' (inactive). Both tabs have one. */
  readonly activeFilter = signal('');

  // ── Mémoire de la section ──────────────────────────────────────────────────
  /** Onglet, recherche, tri et page gardés tant qu'on reste dans /rh/admin (voir `rememberAdminState`). */
  private readonly memory = rememberAdminState('ref-data', {
    activeTab: this.activeTab, currentPage: this.currentPage, sort: this.sort, searchQuery: this.searchQuery,
    activeFilter: this.activeFilter,
  });

  /** New search → back to the first page (otherwise it can land on an empty one). */
  onSearch(value: string): void {
    if (value === this.searchQuery()) return;   // daf-search-toolbar re-emits on blur
    this.searchQuery.set(value);
    this.currentPage.set(0);
  }

  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    return [{
      name: 'active', label: this.translate.instant('ADMIN.data.refData.COL_ACTIVE'), type: 'select',
      placeholder: this.translate.instant('ADMIN.filters.all'), options: activeOptions(this.translate),
    }];
  });

  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.translate.currentLang();
    return adminFilterConfig(this.translate, { active: seedSelect(this.activeFilter()) });
  });

  applyFilters(r: FilterResult): void {
    this.activeFilter.set(filterValue(r['active']));
    this.currentPage.set(0);
  }

  /** Status filter first, then the search over what the cells show: labels, code, order, préavis (grades) and Oui/Non. */
  readonly filteredItems = computed(() => {
    this.translate.currentLang();
    const t = (k: string, p?: object) => this.translate.instant(k, p);
    const grades = this.isGradesTab();
    const active = this.activeFilter();
    const withPays = this.showPaysCol();
    const list = this.items().filter(i => matchesBool(i.isActive, active));
    return searchRows(list, this.searchQuery(), i => [
      i.labelFr, i.labelEn, i.code, i.sortOrder,
      withPays ? this.paysLabel(i.paysId) : null,
      grades
        ? (i.noticePeriodDays == null
            ? t('ADMIN.data.refData.NOTICE_UNSET')
            : t('ADMIN.data.refData.NOTICE_DAYS', { days: i.noticePeriodDays }))
        : null,
      t(i.isActive ? 'ADMIN.data.refData.YES' : 'ADMIN.data.refData.NO'),
    ]);
  });

  readonly filteredTypeContrats = computed(() => {
    this.translate.currentLang();
    const active = this.activeFilter();
    const list = this.typeContrats().filter(tc => matchesBool(tc.isActive, active));
    return searchRows(list, this.searchQuery(), tc => [
      tc.code, tc.labelFr, tc.labelEn,
      this.translate.instant(tc.isActive ? 'ADMIN.data.refData.YES' : 'ADMIN.data.refData.NO'),
    ]);
  });

  readonly totalPages = computed(() => {
    const len = this.isTypeContratTab() ? this.filteredTypeContrats().length : this.filteredItems().length;
    return Math.max(1, Math.ceil(len / PAGE_SIZE));
  });

  readonly paginationConfig: PaginationConfig = {
    showFirstLast: true,
    showPrevNext:  true,
    maxVisible:    5,
    size:          'sm',
  };

  onPageChange(page: number): void {
    this.currentPage.set(page);
  }

  /** Header click (or the reset icon): a new order makes the current page meaningless. */
  onSortChange(key: string, dir: SortDirection): void {
    this.sort.set(toTableSort(key, dir));
    this.currentPage.set(0);
  }

  readonly pagedItems = computed(() => {
    const start = this.currentPage() * PAGE_SIZE;
    return sortByColumn(this.filteredItems(), this.sort(), this.itemSort).slice(start, start + PAGE_SIZE);
  });

  readonly itemRows = computed<TableRow[]>(() =>
    this.pagedItems().map(i => ({
      paysId:       i.paysId ?? null,
      labelFr:      i.labelFr,
      labelEn:      i.labelEn,
      code:         i.code ?? '—',
      sortOrder:    i.sortOrder ?? '—',
      // Rendered by a cell template, which reads `_source` — the value here is only a
      // fallback for any consumer that reads the row flat.
      noticePeriod: i.noticePeriodDays ?? '—',
      // Mission expense types: their active sub-expenses, in order.
      subs:         ((i as Partial<MissionExpenseType>).subcategories ?? []).filter(x => x.isActive)
                      .map(x => this.translate.currentLang()?.startsWith('en') ? x.labelEn : x.labelFr).join(', ') || '—',
      isActive:     i.isActive,
      _source:      i,
    })),
  );

  readonly tcColumns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    return [
      { key: 'code',     label: this.translate.instant('ADMIN.data.refData.COL_CODE'), sortable: true },
      { key: 'labelFr',  label: this.translate.instant('ADMIN.data.refData.COL_LABEL_FR'), sortable: true },
      { key: 'labelEn',  label: this.translate.instant('ADMIN.data.refData.COL_LABEL_EN'), sortable: true },
      { key: 'isActive', label: this.translate.instant('ADMIN.data.refData.COL_ACTIVE'), sortable: true },
      rowMenuColumn(),
    ];
  });

  readonly pagedTypeContrats = computed(() => {
    const start = this.currentPage() * PAGE_SIZE;
    return sortByColumn(this.filteredTypeContrats(), this.sort(), TYPE_CONTRAT_SORT).slice(start, start + PAGE_SIZE);
  });

  readonly tcRows = computed<TableRow[]>(() =>
    this.pagedTypeContrats().map(tc => ({
      code:      tc.code,
      labelFr:   tc.labelFr,
      labelEn:   tc.labelEn,
      isActive:  tc.isActive,
      _source:   tc,
    })),
  );

  readonly itemTableConfig = computed<TableConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    // A seed read once by the table — tracking it would rebuild the config on every header click.
    const sort = untracked(this.sort);
    // Same tools on both tables; each is re-created when its tab (or its loading @if) re-renders.
    const tools: TableConfig = {
      showHeader:        false,
      rowId: (row: TableRow) => (row['_source'] as { id: number }).id,
      resizableColumns:  true,
      resizableRows:     true,
      columnPicker:      true,
      columnPickerLabel: t('REQUESTS.TABLE.COLUMN_PICKER'),
      showReset:         true,
      resetLabel:        t('REQUESTS.TABLE.RESET'),
      sortLabel:         t('REQUESTS.TABLE.SORT_BY'),
      // Rows are one client-side page; this component sorts the whole list (sortByColumn).
      manualSort:        true,
      ...(sort ? { defaultSort: sort } : {}),
    };
    // Lu pour garder le recalcul au changement d'onglet (la graine `sort` est relue).
    this.isTypeContratTab();
    return {
      ...tools,
      hoverable: true,
    };
  });

  /** Actions de ligne du tableau « Types de contrat », dans le menu ⋮ de la colonne `_actions`. */
  readonly tcRowActions = computed<TableAction[]>(() => {
    this.translate.currentLang();
    return [{
          id: 'delete', icon: 'delete', variant: 'danger',
          tooltip: this.translate.instant('ADMIN.data.refData.DELETE'),
          onClick: (row: TableRow) => this.deleteTypeContrat(row['_source'] as TypeContratDto),
        }];
  });

  /** Actions de ligne des autres onglets, dans le menu ⋮ de la colonne `_actions`. */
  readonly itemRowActions = computed<TableAction[]>(() => {
    this.translate.currentLang();
    return [
        {
          id: 'edit-mission-type', icon: 'edit',
          tooltip: this.translate.instant('ADMIN.data.refData.missionTypes.EDIT'),
          hidden: () => !this.isMissionTypesTab(),
          onClick: (row: TableRow) => this.missionTypeEditing.set(row['_source'] as MissionExpenseType),
        },
        {
          id: 'notice-period', icon: 'timelapse',
          tooltip: this.translate.instant('ADMIN.data.refData.EDIT_NOTICE_PERIOD'),
          hidden: () => !this.isGradesTab(),
          onClick: (row: TableRow) => this.openNoticePeriodModal(row['_source'] as RefDataItem),
        },
        {
          id: 'delete', icon: 'delete', variant: 'danger',
          tooltip: this.translate.instant('ADMIN.data.refData.DELETE'),
          onClick: (row: TableRow) => this.deleteItem(row['_source'] as RefDataItem),
        },
    ];
  });

  selectTab(tab: TabConfig): void {
    this.activeTab.set(tab);
    this.missionTypeEditing.set(undefined);
    this.modalRef?.close();
    this.currentPage.set(0);
    this.sort.set(null);
    this.searchQuery.set('');   // each tab lists other things — a search does not carry over
    this.resetForm();
    this.loadItems();
  }

  openAddModal(): void {
    if (this.isMissionTypesTab()) {
      this.missionTypeEditing.set(null);
      return;
    }
    const main = this.view.main();
    this.formPaysId.set(main != null ? String(main) : '');
    this.modalRef = this.modal.open({
      minWidth:    '360px',
      minHeight:   '260px',
      resizable:   true,
      maximizable: true,
      title: this.translate.instant(this.isTypeContratTab() ? 'ADMIN.data.refData.MODAL_ADD_TC' : 'ADMIN.data.refData.MODAL_ADD_ENTRY'),
      body: this.isTypeContratTab() ? this.bodyTplTypeContrat() : this.bodyTplGeneric(),
      closeOnBackdrop: false,
    });
  }

  cancel(): void {
    this.modalRef?.close();
  }

  loadItems(): void {
    this.loading.set(true);
    this.error.set(null);
    const tab = this.activeTab();
    // Jeton : une réponse d'un autre onglet ou d'une ancienne sélection de pays est ignorée.
    const seq = ++this.loadSeq;
    const fresh = () => seq === this.loadSeq;

    if (tab.key === 'type-contrat') {
      this.contractSvc.getTypeContrats().subscribe({
        next: tc => { if (!fresh()) return; this.typeContrats.set(tc); this.loading.set(false); this.clampPage(); },
        error: () => { if (!fresh()) return; this.error.set(this.translate.instant('ADMIN.data.refData.ERR_LOAD_TC')); this.loading.set(false); },
      });
      return;
    }

    if (tab.key === 'it-asset-types') {
      this.refSvc.getItAssetTypes().subscribe({
        next: r  => { if (!fresh()) return; this.items.set(r); this.loading.set(false); this.clampPage(); },
        error: () => { if (!fresh()) return; this.error.set(this.translate.instant('ADMIN.data.refData.ERR_LOAD_ASSETS')); this.loading.set(false); },
      });
      return;
    }

    if (tab.key === 'mission-expense-categories') {
      this.refSvc.getMissionExpenseCategories().subscribe({
        next: r  => { if (!fresh()) return; this.items.set(r); this.loading.set(false); this.clampPage(); },
        error: () => { if (!fresh()) return; this.error.set(this.translate.instant('ADMIN.data.refData.ERR_LOAD_MISSION_EXPENSES')); this.loading.set(false); },
      });
      return;
    }

    if (!tab.hasPays) {
      this.refSvc.getNationalities().subscribe({
        next: r  => { if (!fresh()) return; this.items.set(r); this.loading.set(false); this.clampPage(); },
        error: () => { if (!fresh()) return; this.error.set(this.translate.instant('ADMIN.data.refData.ERR_LOAD_DATA')); this.loading.set(false); },
      });
      return;
    }

    // Onglet par pays : un appel par pays affiché, fusionnés et rangés par pays (ordre des
    // drapeaux), ordre du back gardé dans chaque pays. Chaque entrée garde son pays, pour la
    // colonne et la suppression.
    const ids = this.view.ids();
    const failed: number[] = [];
    loadPerPays(ids, p => this.getForType(tab.key, p).pipe(
      map(list => (list ?? []).map(i => ({ ...i, paysId: i.paysId ?? p }))),
      tap({ error: () => failed.push(p) }),
    )).subscribe(({ items, allFailed }) => {
      if (!fresh()) return;
      // Tri stable : l'ordre renvoyé par le back est gardé à l'intérieur de chaque pays.
      this.items.set([...items].sort((a, b) => this.view.rank(a.paysId) - this.view.rank(b.paysId)));
      if (allFailed && ids.length) {
        this.error.set(this.translate.instant('ADMIN.data.refData.ERR_LOAD_DATA'));
      } else if (failed.length) {
        this.error.set(this.translate.instant('ADMIN.multiPays.loadErrorPays',
          { pays: failed.map(id => this.paysLabel(id)).join(', ') }));
      }
      this.loading.set(false);
      this.clampPage();
    });
  }

  /** Jeton du dernier chargement : une réponse périmée (onglet ou pays changés) est ignorée. */
  private loadSeq = 0;

  /** Page restaurée (ou après une suppression) au-delà de la liste rechargée → dernière page existante. */
  private clampPage(): void {
    if (this.currentPage() > this.totalPages() - 1) this.currentPage.set(this.totalPages() - 1);
  }

  private getForType(key: RefTab, paysId: number) {
    switch (key) {
      case 'grades':       return this.refSvc.getGrades(paysId);
      case 'disciplines':  return this.refSvc.getDisciplines(paysId);
      case 'nog-levels':   return this.refSvc.getNogLevels(paysId);
      case 'departments':  return this.refSvc.getDepartments(paysId);
      case 'banks':        return this.refSvc.getBanks(paysId);
      default:             return this.refSvc.getNationalities();
    }
  }

  onCreate(): void {
    if (!this.createForm.labelFr.trim()) return;
    const tab = this.activeTab();
    // Onglet par pays : le pays choisi dans la fenêtre (défaut : l'entité, sinon le premier affiché).
    const pays = tab.hasPays ? (Number(this.formPaysId()) || this.view.main()) : null;
    if (tab.hasPays && pays == null) {
      this.error.set(this.translate.instant('ADMIN.data.refData.ERR_CREATE'));
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    const req: CreateRefDataRequest = {
      labelFr:   this.createForm.labelFr.trim(),
      labelEn:   this.createForm.labelEn.trim() || undefined,
      code:      this.createForm.code.trim()    || undefined,
      sortOrder: this.createForm.sortOrder      ?? undefined,
      paysId:    pays ?? undefined,
      // Grades only; left undefined elsewhere so the backend ignores it.
      noticePeriodDays: tab.key === 'grades' ? this.createForm.noticePeriodDays : undefined,
    };
    this.refSvc.invalidateAll();
    this.refSvc.create(tab.endpoint, req).subscribe({
      next: () => {
        this.saving.set(false);
        this.resetForm();
        this.modalRef?.close();
        this.flash(this.translate.instant('ADMIN.data.refData.MSG_CREATED'));
        this.loadItems();
      },
      error: err => {
        this.saving.set(false);
        this.error.set(err?.error?.message ?? this.translate.instant('ADMIN.data.refData.ERR_CREATE'));
      },
    });
  }

  deleteItem(item: RefDataItem): void {
    this.modal.open({
      title: this.translate.instant('ADMIN.data.refData.DELETE_ENTRY_TITLE'),
      body:  this.translate.instant('ADMIN.data.refData.DELETE_CONFIRM', { label: this.label(item) }),
      buttons: [
        { label: this.translate.instant('ADMIN.data.refData.CANCEL'), variant: 'secondary', action: r => r.close() },
        { label: this.translate.instant('ADMIN.data.refData.DELETE'), variant: 'primary',   action: r => { this.doDeleteItem(item); r.close(); } },
      ],
    });
  }

  private doDeleteItem(item: RefDataItem): void {
    const tab = this.activeTab();
    this.refSvc.invalidateAll();
    // Le pays DE LA LIGNE (cache à invalider), pas l'entité de la page.
    this.refSvc.delete(tab.endpoint, item.id, tab.hasPays ? (item.paysId ?? this.view.main() ?? undefined) : undefined).subscribe({
      next: () => { this.flash(this.translate.instant('ADMIN.data.refData.MSG_DELETED')); this.loadItems(); },
      error: err => this.error.set(err?.error?.message ?? this.translate.instant('ADMIN.data.refData.ERR_DELETE')),
    });
  }

  onCreateTypeContrat(): void {
    if (!this.tcCreateLabelFr.trim() || !this.tcCreateCode.trim()) return;
    this.saving.set(true);
    this.error.set(null);
    this.contractSvc.createTypeContrat({
      code:    this.tcCreateCode.trim(),
      labelFr: this.tcCreateLabelFr.trim(),
      labelEn: this.tcCreateLabelEn.trim() || undefined,
    }).subscribe({
      next: () => {
        this.saving.set(false);
        this.tcCreateCode = ''; this.tcCreateLabelFr = ''; this.tcCreateLabelEn = '';
        this.modalRef?.close();
        this.flash(this.translate.instant('ADMIN.data.refData.MSG_TC_CREATED'));
        this.loadItems();
      },
      error: (err: any) => {
        this.saving.set(false);
        this.error.set(err?.error?.message ?? this.translate.instant('ADMIN.data.refData.ERR_CREATE'));
      },
    });
  }

  deleteTypeContrat(tc: TypeContratDto): void {
    this.modal.open({
      title: this.translate.instant('ADMIN.data.refData.DELETE_TC_TITLE'),
      body:  this.translate.instant('ADMIN.data.refData.DELETE_CONFIRM', { label: this.label(tc) }),
      buttons: [
        { label: this.translate.instant('ADMIN.data.refData.CANCEL'), variant: 'secondary', action: r => r.close() },
        { label: this.translate.instant('ADMIN.data.refData.DELETE'), variant: 'primary',   action: r => { this.doDeleteTypeContrat(tc); r.close(); } },
      ],
    });
  }

  private doDeleteTypeContrat(tc: TypeContratDto): void {
    this.contractSvc.deleteTypeContrat(tc.id).subscribe({
      next: () => { this.flash(this.translate.instant('ADMIN.data.refData.MSG_TC_DELETED')); this.loadItems(); },
      error: (err: any) => this.error.set(err?.error?.message ?? this.translate.instant('ADMIN.data.refData.ERR_DELETE')),
    });
  }

  resetForm(): void {
    this.createForm = { labelFr: '', labelEn: '', code: '', sortOrder: null, noticePeriodDays: null };
  }

  onMissionTypeSaved(): void {
    this.missionTypeEditing.set(undefined);
    this.flash(this.translate.instant('ADMIN.data.refData.missionTypes.MSG_SAVED'));
    this.loadItems();
  }

  private flash(msg: string): void {
    this.successMsg.set(msg);
    this.error.set(null);
    setTimeout(() => this.successMsg.set(null), 3500);
  }
}
