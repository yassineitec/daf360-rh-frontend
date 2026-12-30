import {
  Component, effect, inject, input, signal, computed, untracked, viewChild,
} from '@angular/core';
import { forkJoin } from 'rxjs';
import { injectAdminViewPays, loadPerPays } from './admin-view-pays';
import {
  ButtonComponent, FormFieldComponent, SelectComponent, SelectOption, CardComponent,
  StatusBadgeComponent, BadgeOptions, DataTableComponent, DafCellDirective,
  TableAction, TableColumn, TableConfig, TableRow, ModalService,
  FilterField, FilterResult, PermissionService,
  SearchToolbarComponent, SearchToolbarFilterConfig,
} from '@khalilrebhiitec/daf360';
import { BreakService } from './breaks/break.service';
import { PointageStatusService, PointageStatusOption } from './breaks/pointage-status.service';
import { RegimeService } from './regimes/regime.service';
import { LegalRulesAdminComponent } from './breaks/legal-rules-admin.component';
import {
  BreakTemplateDto, CreateBreakTemplateRequest,
} from './breaks/break.model';
import { WorkingTimeRegime } from './regimes/regime.model';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { rankIn, searchRows } from '../../shared/table-sort.utils';
import { RowActionsMenuComponent, rowMenuColumn } from '../../shared/row-actions-menu.component';
import { adminLabel } from '../../shared/utils/admin-label.utils';
import { rememberAdminState } from './admin-section-state';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';

type BreakTab = 'templates' | 'legal-rules';

/**
 * Guide of the « Gestion des pauses » card, started from « Aide & guides ». Each step names
 * the sub-tab it needs (`tab` = a BreakTab): the templates first, then the legal rules.
 */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'free_breakfast', titleKey: 'ADMIN_BREAKS_GUIDE.WELCOME.TITLE',     textKey: 'ADMIN_BREAKS_GUIDE.WELCOME.TEXT' },
  { icon: 'filter_list',    titleKey: 'ADMIN_BREAKS_GUIDE.TOOLBAR.TITLE',     textKey: 'ADMIN_BREAKS_GUIDE.TOOLBAR.TEXT',     target: 'breaks-toolbar',       tab: 'templates' },
  { icon: 'add',            titleKey: 'ADMIN_BREAKS_GUIDE.NEW.TITLE',         textKey: 'ADMIN_BREAKS_GUIDE.NEW.TEXT',         target: 'breaks-toolbar',       tab: 'templates' },
  { icon: 'table_rows',     titleKey: 'ADMIN_BREAKS_GUIDE.TABLE.TITLE',       textKey: 'ADMIN_BREAKS_GUIDE.TABLE.TEXT',       target: 'breaks-table',         tab: 'templates' },
  { icon: 'gavel',          titleKey: 'ADMIN_BREAKS_GUIDE.LEGAL.TITLE',       textKey: 'ADMIN_BREAKS_GUIDE.LEGAL.TEXT',       target: 'breaks-legal-toolbar', tab: 'legal-rules' },
  { icon: 'rule',           titleKey: 'ADMIN_BREAKS_GUIDE.LEGAL_TABLE.TITLE', textKey: 'ADMIN_BREAKS_GUIDE.LEGAL_TABLE.TEXT', target: 'breaks-legal-table',   tab: 'legal-rules' },
  { icon: 'help',           titleKey: 'ADMIN_BREAKS_GUIDE.END.TITLE',         textKey: 'ADMIN_BREAKS_GUIDE.END.TEXT' },
];

@Component({
  selector: 'app-breaks-admin',
  standalone: true,
  imports: [
    ButtonComponent, FormFieldComponent, SelectComponent, SearchToolbarComponent,
    LegalRulesAdminComponent, StatusBadgeComponent,
    DataTableComponent, DafCellDirective, TranslatePipe, PageGuideComponent,
    RowActionsMenuComponent,
  ],
  template: `
<rh-page-guide storageKey="admin-breaks" [steps]="guideSteps" (tabChange)="onGuideTab($event)" />

<div>
  <!-- Sub-tab bar -->
  <nav class="ba-tab-bar" role="tablist">
    <button class="ba-tab-btn" [class.active]="activeTab()==='templates'" (click)="activeTab.set('templates')" type="button">
      <span class="material-symbols-outlined ba-tab-icon">list_alt</span> {{ 'ADMIN.regimes.tabs.breakTemplates' | translate }}
    </button>
    <button class="ba-tab-btn" [class.active]="activeTab()==='legal-rules'" (click)="activeTab.set('legal-rules')" type="button">
      <span class="material-symbols-outlined ba-tab-icon">gavel</span> {{ 'ADMIN.regimes.tabs.legalRules' | translate }}
    </button>
  </nav>

  <!-- Templates tab -->
  @if (activeTab() === 'templates') {
    <div>
      <!-- Header -->
      <div class="ba-header">
        <h2 style="font-size:var(--text-headline-md);font-weight:700;color:var(--color-primary);margin:0;">{{ 'ADMIN.regimes.breaks.title' | translate }}</h2>
        <p style="font-size:var(--text-body-sm);color:var(--color-on-surface-variant);margin:3px 0 0;">{{ 'ADMIN.regimes.breaks.subtitle' | translate }}</p>
      </div>

      <!-- Same bar as the other lists: search, the Régime (and, en multi-pays, Pays) filter
           panel — one régime's table shown at a time instead of every régime stacked —
           "Nouveau modèle" (ADMIN_BREAKS only), and [table] puts the table's reset +
           column picker right of Filtres. -->
      <daf-search-toolbar class="mb-4 block" data-guide="breaks-toolbar"
        [placeholder]="'REQUESTS.TABLE.SEARCH' | translate"
        [value]="searchQuery()"
        [debounce]="200"
        (valueChange)="onSearch($event)"
        [filterFields]="filterFields()"
        [filterConfig]="filterConfig()"
        (filterApply)="onFilterApply($event)"
        [table]="breaksTable() ?? null">
        @if (perms.has('ADMIN_BREAKS')) {
          <daf-button
            [label]="(showCreateForm() ? 'ADMIN.regimes.common.cancel' : 'ADMIN.regimes.breaks.newTemplate') | translate"
            [variant]="showCreateForm() ? 'secondary' : 'teal'"
            [options]="{ iconStart: showCreateForm() ? 'close' : 'add' }"
            (onClick)="toggleCreateForm()" />
        }
      </daf-search-toolbar>

      <!-- Create form -->
      @if (showCreateForm()) {
        <div style="background:var(--color-surface-container-low);border:1px solid var(--color-outline-variant);border-radius:14px;padding:20px;margin-bottom:20px;">
          <p style="font-size:var(--text-body-sm);font-weight:700;text-transform:uppercase;letter-spacing:.4px;color:var(--color-on-surface-variant);margin:0 0 14px;">{{ 'ADMIN.regimes.breaks.formTitle' | translate }}</p>
          @if (formError()) { <div style="background:var(--color-error-container);border-radius:8px;padding:10px;font-size:var(--text-body-sm);color:var(--color-on-error-container);margin-bottom:12px;">{{ formError() }}</div> }
          <div class="ba-form-grid">
            <!-- Plusieurs pays affichés : on choisit d'abord le pays, puis un régime DE ce pays. -->
            @if (multiPays()) {
              <div class="ba-form-span2">
                <daf-select
                  [options]="paysOptions()"
                  [selected]="formPaysId() ? [formPaysId()] : []"
                  [config]="{ label: ('ADMIN.multiPays.paysLabel' | translate), hint: ('ADMIN.multiPays.paysHint' | translate), searchable: true, fullWidth: true }"
                  (selectedChange)="onFormPaysChange($event[0])" />
              </div>
            }
            <div class="ba-form-span2">
              <daf-select
                [selected]="formRegimeId ? [String(formRegimeId)] : []"
                [options]="formRegimeOptions()"
                [config]="{ label: ('ADMIN.regimes.breaks.regime' | translate), placeholder: ('ADMIN.regimes.breaks.regimePlaceholder' | translate), fullWidth: true }"
                (selectedChange)="formRegimeId = $event[0] ? Number($event[0]) : 0" />
            </div>
            <daf-form-field
              [options]="{ label: ('ADMIN.regimes.breaks.labelFr' | translate), type: 'text', fullWidth: true }"
              [value]="formLabelFr"
              (valueChange)="formLabelFr = $any($event) ?? ''" />
            <daf-form-field
              [options]="{ label: ('ADMIN.regimes.breaks.labelEn' | translate), type: 'text', fullWidth: true }"
              [value]="formLabelEn"
              (valueChange)="formLabelEn = $any($event) ?? ''" />
            <daf-select
              [selected]="[formType]"
              [options]="typeOptions()"
              [config]="{ label: ('ADMIN.regimes.breaks.type' | translate), fullWidth: true }"
              (selectedChange)="formType = $event[0]" />
            <daf-form-field
              [options]="{ label: ('ADMIN.regimes.breaks.duration' | translate), type: 'number', fullWidth: true }"
              [value]="formDurationMin"
              (valueChange)="formDurationMin = Number($event) || 0" />
            <daf-select
              [selected]="[formDays]"
              [options]="daysOptions()"
              [config]="{ label: ('ADMIN.regimes.breaks.applicableDays' | translate), fullWidth: true }"
              (selectedChange)="formDays = $event[0]" />
            <daf-form-field
              [options]="{ label: ('ADMIN.regimes.breaks.minHoursTrigger' | translate), type: 'number', placeholder: ('ADMIN.regimes.breaks.minHoursPlaceholder' | translate), fullWidth: true }"
              [value]="formMinHours"
              (valueChange)="formMinHours = $event === '' || $event === null ? null : Number($event)" />
            <div>
              <daf-form-field
                [options]="{ label: ('ADMIN.regimes.breaks.timeStart' | translate), type: 'time', hint: ('ADMIN.regimes.breaks.timeStartHint' | translate), fullWidth: true }"
                [value]="formTimeStart"
                (valueChange)="formTimeStart = $any($event) ?? ''" />
            </div>
            <daf-form-field
              [options]="{ label: ('ADMIN.regimes.breaks.timeEnd' | translate), type: 'time', fullWidth: true }"
              [value]="formTimeEnd"
              (valueChange)="formTimeEnd = $any($event) ?? ''" />
            <!-- Presence status this window switches into. Without it the break window
                 is scheduling/payroll-only and changes nobody's pointage status. -->
            <div class="ba-form-span2">
              <daf-select
                [selected]="formStatusCode ? [formStatusCode] : []"
                [options]="statusOptions()"
                [config]="{
                  label: ('ADMIN.regimes.breaks.statusCode' | translate),
                  placeholder: ('ADMIN.regimes.breaks.statusCodePlaceholder' | translate),
                  hint: ('ADMIN.regimes.breaks.statusCodeHint' | translate),
                  searchable: true,
                  fullWidth: true
                }"
                (selectedChange)="formStatusCode = $event[0]" />
            </div>
          </div>
          <div style="display:flex;justify-content:flex-end;margin-top:14px;">
            <daf-button
              [label]="(isSaving() ? 'ADMIN.regimes.common.saving' : 'ADMIN.regimes.common.save') | translate" variant="teal"
              [options]="{ disabled: isSaving(), loading: isSaving() }"
              (onClick)="saveTemplate()" />
          </div>
        </div>
      }

      <!-- Templates by regime -->
      @if (isLoading()) {
        <div style="display:flex;flex-direction:column;gap:8px;">
          @for (i of [1,2,3]; track i) {
            <div style="height:60px;border-radius:10px;background:linear-gradient(90deg,var(--color-outline-variant) 25%,var(--color-surface-container-low) 50%,var(--color-outline-variant) 75%);background-size:200% 100%;animation:shimmer 1.5s infinite;"></div>
          }
        </div>
      }

      @if (!isLoading()) {
        @if (regimes().length === 0) {
          <div style="text-align:center;padding:56px;color:var(--color-outline);">
            <span class="material-symbols-outlined" style="font-size:40px;display:block;margin-bottom:12px;opacity:.4;">list_alt</span>
            <p style="font-size:var(--text-body-sm);margin:0;">{{ 'ADMIN.regimes.breaks.emptyTitle' | translate }}</p>
            <p style="font-size:var(--text-body-sm);margin:6px 0 0;color:var(--color-outline);">{{ 'ADMIN.regimes.breaks.emptyHint' | translate }}</p>
          </div>
        } @else {
          <div class="table-scroll" data-guide="breaks-table">
          <daf-data-table #breaksTable [columns]="columns()" [rows]="filteredRows()" [config]="tableConfig()">
            <ng-template dafCell="pays" let-row>
              <span class="ba-pays">
                @if (paysFlag(row['_source'].paysId); as flag) { <span [class]="flag"></span> }
                {{ row['pays'] }}
              </span>
            </ng-template>
            <ng-template dafCell="deductionType" let-row>
              <daf-badge [label]="row['deductionType']" [options]="deductionBadgeOptions(row['deductionType'])" />
            </ng-template>
            <ng-template dafCell="durationMin" let-row>
              <daf-badge [label]="row['durationMin'] + ' ' + ('ADMIN.regimes.common.minUnit' | translate)" [options]="{ variant: 'teal' }" />
            </ng-template>
            <ng-template dafCell="_actions" let-row>
              <rh-row-actions [actions]="rowActions()" [row]="row" />
            </ng-template>
          </daf-data-table>
          </div>
        }
      }
    </div>
  }

  <!-- Legal rules tab -->
  @if (activeTab() === 'legal-rules') {
    <app-legal-rules-admin [paysId]="paysId()" />
  }
</div>
  `,
  styles: [`
    @keyframes shimmer { 0%{background-position:-200% 0} 100%{background-position:200% 0} }
    .ba-tab-bar { display:flex;gap:4px;margin-bottom:24px;border-bottom:1px solid var(--color-outline-variant);overflow-x:auto;flex-wrap:wrap }
    .ba-tab-btn { display:flex;align-items:center;gap:6px;padding:10px 16px;border:none;border-bottom:2px solid transparent;background:none;font-family:var(--font-sans);font-size:var(--text-label-sm);font-weight:500;color:var(--color-on-surface-variant);cursor:pointer;white-space:nowrap;margin-bottom:-1px;transition:color var(--duration-normal) var(--ease-smooth),border-color var(--duration-normal) var(--ease-smooth) }
    .ba-tab-btn:hover { color:var(--color-on-surface) }
    .ba-tab-btn.active { color:var(--color-tertiary);border-bottom-color:var(--color-tertiary);font-weight:600 }
    .ba-tab-icon { font-size:18px }
    .ba-header { margin-bottom:20px }
    .ba-form-grid { display:grid;grid-template-columns:1fr 1fr;gap:12px }
    .ba-form-span2 { grid-column:span 2 }
    .table-scroll { overflow-x:auto }
    .ba-pays { display:inline-flex;align-items:center;gap:6px;white-space:nowrap }

    @media (max-width: 560px) {
      .ba-form-grid { grid-template-columns:1fr }
      .ba-form-span2 { grid-column:span 1 }
    }
  `],
})
export class BreaksAdminComponent {
  private breakSvc  = inject(BreakService);
  private statusSvc = inject(PointageStatusService);
  private regimeSvc = inject(RegimeService);
  private modal     = inject(ModalService);
  private translate = inject(TranslateService);
  protected perms   = inject(PermissionService);

  /** L'entité que passe /rh/admin (repli quand aucun pays n'est connu). */
  readonly paysId = input<number | null>(179);

  /**
   * Pays affichés : drapeaux cochés, sinon tous ceux du sélecteur (voir `injectAdminViewPays`).
   * Remplace l'ancien champ « Pays » réservé au super admin : on choisit les pays par les drapeaux.
   */
  private readonly view = injectAdminViewPays(() => this.paysId());
  readonly multiPays   = this.view.multi;
  readonly paysOptions = this.view.options;
  readonly paysFlag    = this.view.flag;
  readonly paysLabel   = this.view.label;

  /** Filtre « Pays » du panneau (multi-pays) : null = tous les pays affichés. */
  filterPaysId = signal<number | null>(null);

  /** Pays d'un régime (le DTO le porte ; sinon celui de l'appel qui l'a renvoyé). */
  private regimePays = new Map<number, number>();
  regimePaysId(r: WorkingTimeRegime): number | null {
    return this.regimePays.get(r.id) ?? r.paysId ?? null;
  }

  /** Régimes du filtre Pays (tous en vue mono-pays). */
  readonly visibleRegimes = computed(() => {
    const pays = this.multiPays() ? this.filterPaysId() : null;
    return pays == null ? this.regimes() : this.regimes().filter(r => this.regimePaysId(r) === pays);
  });

  activeTab     = signal<BreakTab>('templates');

  /** Steps of this card's guide (see `GUIDE_STEPS`). */
  readonly guideSteps = GUIDE_STEPS;

  /** A guide step asks for its sub-tab: show it. */
  onGuideTab(id: string): void {
    if (id === 'templates' || id === 'legal-rules') this.activeTab.set(id);
  }

  templates     = signal<BreakTemplateDto[]>([]);
  regimes       = signal<WorkingTimeRegime[]>([]);
  isLoading     = signal(true);
  showCreateForm = signal(false);
  isSaving      = signal(false);
  formError     = signal<string | null>(null);

  /** Which régime's templates are shown — one table at a time, not every régime stacked. */
  filterRegimeId = signal<number | null>(null);

  readonly filterFields = computed<FilterField[]>(() => {
    const fields: FilterField[] = [
      {
        name: 'regimeId',
        label: this.translate.instant('ADMIN.regimes.breaks.regime'),
        type: 'select',
        options: this.regimeOptions(),
        searchable: true,
        placeholder: this.translate.instant('ADMIN.regimes.breaks.regimePlaceholder'),
      },
    ];
    // Plusieurs pays affichés : resserrer les régimes proposés sur un pays.
    if (this.multiPays()) {
      fields.push({
        name: 'paysId',
        label: this.translate.instant('ADMIN.multiPays.colPays'),
        type: 'select',
        options: this.paysOptions(),
        searchable: true,
        placeholder: this.translate.instant('ADMIN.filters.all'),
      });
    }
    return fields;
  });

  /** The panel opens on the current régime (and pays); no Reset — a régime is always picked. */
  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => ({
    triggerVariant: 'ghost',
    showReset: false,
    initialValues: {
      regimeId: this.filterRegimeId() ? String(this.filterRegimeId()) : null,
      paysId: this.filterPaysId() ? String(this.filterPaysId()) : null,
    },
  }));

  /** The templates table (absent while loading / with no régime) — handed to the toolbar. */
  readonly breaksTable = viewChild<DataTableComponent>('breaksTable');

  /** Toolbar search text — filters the selected régime's rows on what each one shows. */
  readonly searchQuery = signal('');

  // ── Mémoire de la section ──────────────────────────────────────────────────
  /** Onglet, régime, filtre pays et recherche gardés tant qu'on reste dans /rh/admin
   *  (voir `rememberAdminState`). */
  private readonly memory = rememberAdminState('breaks', {
    activeTab: this.activeTab, filterRegimeId: this.filterRegimeId,
    filterPaysId: this.filterPaysId, searchQuery: this.searchQuery,
  });

  onSearch(value: string): void {
    if (value !== this.searchQuery()) this.searchQuery.set(value);
  }

  onFilterApply(result: FilterResult): void {
    const regime = result['regimeId'];
    this.filterRegimeId.set(typeof regime === 'string' && regime ? Number(regime) : null);

    if (this.multiPays()) {
      const pays = result['paysId'];
      this.filterPaysId.set(typeof pays === 'string' && pays ? Number(pays) : null);
      // Régime d'un autre pays que celui filtré → premier régime du pays filtré.
      this.ensureRegimeVisible();
    }
  }

  /** Le régime montré doit faire partie des régimes visibles ; sinon le premier d'entre eux. */
  private ensureRegimeVisible(): void {
    const visible = this.visibleRegimes();
    const current = this.filterRegimeId();
    if (current !== null && visible.some(r => r.id === current)) return;
    this.filterRegimeId.set(visible.length ? visible[0].id : null);
  }

  readonly typeOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    return [
      { value: 'AUTO', label: this.translate.instant('ADMIN.regimes.breaks.typeOptions.AUTO') },
      { value: 'MANDATORY', label: this.translate.instant('ADMIN.regimes.breaks.typeOptions.MANDATORY') },
      { value: 'OPTIONAL', label: this.translate.instant('ADMIN.regimes.breaks.typeOptions.OPTIONAL') },
    ];
  });
  readonly daysOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    return [
      { value: 'ALL', label: this.translate.instant('ADMIN.regimes.breaks.daysOptions.ALL') },
      { value: 'WEEKDAYS', label: this.translate.instant('ADMIN.regimes.breaks.daysOptions.WEEKDAYS') },
      { value: 'WEEKEND', label: this.translate.instant('ADMIN.regimes.breaks.daysOptions.WEEKEND') },
    ];
  });

  /** Libellé d'un régime ; en multi-pays, préfixé de son pays (deux pays ont souvent les mêmes noms). */
  private regimeOptionLabel(r: WorkingTimeRegime, withPays: boolean): string {
    const base = `${adminLabel(r, this.translate)} ·${r.hoursPerWeek}${this.translate.instant('ADMIN.regimes.common.hoursPerWeekShort')}`;
    return withPays ? `${this.paysLabel(this.regimePaysId(r))} · ${base}` : base;
  }

  regimeOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    const withPays = this.multiPays() && this.filterPaysId() == null;
    return this.visibleRegimes().map(r => ({ value: String(r.id), label: this.regimeOptionLabel(r, withPays) }));
  });

  /** Pays choisi dans le formulaire de création (id en chaîne, pour `daf-select`). */
  readonly formPaysId = signal<string>('');

  /** Régimes proposés à la création : ceux DU pays choisi (tous en vue mono-pays). */
  readonly formRegimeOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    if (!this.multiPays()) return this.regimes().map(r => ({ value: String(r.id), label: this.regimeOptionLabel(r, false) }));
    const pays = Number(this.formPaysId());
    return this.regimes().filter(r => this.regimePaysId(r) === pays)
      .map(r => ({ value: String(r.id), label: this.regimeOptionLabel(r, false) }));
  });

  onFormPaysChange(value: string | undefined): void {
    if ((value ?? '') === this.formPaysId()) return;
    this.formPaysId.set(value ?? '');
    // Le régime choisi appartenait à l'ancien pays : on le retire.
    this.formRegimeId = 0;
  }

  /**
   * Library table tools are on, same as the other RH tables. **No `manualSort`**: the break
   * list is not paginated — every template of the selected regime is already a row — so the
   * library's own client-side sort orders the whole set, through `sortAccessor`s on the raw
   * values (the cells hold formatted text like "≥ 6h" or "10:00 – 10:15").
   */
  readonly columns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    const b = (row: TableRow) => row['_source'] as BreakTemplateDto;
    return [
      ...(this.multiPays()
        ? [{ key: 'pays', label: this.translate.instant('ADMIN.multiPays.colPays'), sortable: true, width: '150px' } as TableColumn]
        : []),
      { key: 'labelFr', label: this.translate.instant('ADMIN.regimes.breaks.columns.label'), sortable: true },
      // Most binding first: mandatory → automatic → optional.
      { key: 'deductionType', label: this.translate.instant('ADMIN.regimes.breaks.columns.type'), sortable: true,
        sortAccessor: (row) => rankIn(['MANDATORY', 'AUTO', 'OPTIONAL'], b(row).deductionType) },
      { key: 'durationMin', label: this.translate.instant('ADMIN.regimes.breaks.columns.duration'), sortable: true,
        sortAccessor: (row) => b(row).durationMin ?? null },
      { key: 'appliesToDays', label: this.translate.instant('ADMIN.regimes.breaks.columns.days'), sortable: true,
        sortAccessor: (row) => rankIn(['ALL', 'WEEKDAYS', 'WEEKEND'], b(row).appliesToDays) ?? b(row).appliesToDays },
      // The start time ("10:00"): HH:mm sorts correctly as text. No fixed time → last.
      { key: 'schedule', label: this.translate.instant('ADMIN.regimes.breaks.columns.schedule'), sortable: true,
        sortAccessor: (row) => b(row).breakTimeStart || null },
      { key: 'trigger', label: this.translate.instant('ADMIN.regimes.breaks.columns.trigger'), sortable: true,
        sortAccessor: (row) => b(row).minWorkHoursTrigger ?? null },
      { key: 'statusCode', label: this.translate.instant('ADMIN.regimes.breaks.columns.statusCode'), sortable: true,
        sortAccessor: (row) => (b(row).statusCode ? this.statusLabel(b(row).statusCode) : null) },
      rowMenuColumn(),
    ];
  });

  readonly tableConfig = computed<TableConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return {
      showHeader: false,
      hoverable: true,
      // Stable row identity: row heights and sorting are keyed by it, not by render index.
      rowId: (row: TableRow) => (row['_source'] as BreakTemplateDto).id,
      resizableColumns:  true,
      resizableRows:     true,
      columnPicker:      true,
      columnPickerLabel: t('REQUESTS.TABLE.COLUMN_PICKER'),
      showReset:         true,
      resetLabel:        t('REQUESTS.TABLE.RESET'),
      sortLabel:         t('REQUESTS.TABLE.SORT_BY'),
    };
  });

  /** Actions de ligne, regroupées dans le menu ⋮ de la colonne `_actions`. */
  readonly rowActions = computed<TableAction[]>(() => {
    this.translate.currentLang();
    return [{
      id: 'delete', icon: 'delete', variant: 'danger',
      tooltip: this.translate.instant('ADMIN.regimes.common.delete'),
      hidden: () => !this.perms.has('ADMIN_BREAKS'),
      onClick: (row: TableRow) => this.removeTemplate((row['_source'] as BreakTemplateDto).id),
    }];
  });

  rowsFor(templates: BreakTemplateDto[]): TableRow[] {
    return templates.map(t => ({
      pays: this.paysLabel(t.paysId),
      labelFr: adminLabel(t, this.translate),
      deductionType: t.deductionType,
      durationMin: t.durationMin,
      appliesToDays: this.formatDays(t.appliesToDays),
      schedule: t.breakTimeStart ? `${t.breakTimeStart} – ${t.breakTimeEnd}` : '—',
      trigger: t.minWorkHoursTrigger ? `≥ ${t.minWorkHoursTrigger}h` : '—',
      statusCode: this.statusLabel(t.statusCode),
      _source: t,
    }));
  }

  deductionBadgeOptions(type: string): BadgeOptions {
    if (type === 'MANDATORY') return { variant: 'danger' };
    if (type === 'AUTO') return { variant: 'teal' };
    return { variant: 'neutral' };
  }

  // Form fields
  formRegimeId  = 0;
  formLabelFr   = '';
  formLabelEn   = '';
  formType      = 'AUTO';
  formDurationMin = 30;
  formDays      = 'ALL';
  formMinHours: number | null = null;
  formTimeStart = '';
  formTimeEnd   = '';
  formStatusCode = '';

  /** Pointage status catalogue (from the log service) for the status mapping select. */
  pointageStatuses = signal<PointageStatusOption[]>([]);

  readonly statusOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    const none = { value: '', label: this.translate.instant('ADMIN.regimes.breaks.statusCodeNone') };
    return [none, ...this.pointageStatuses().map(s => ({
      value: s.status,
      label: `${adminLabel(s, this.translate) || s.status} (${s.status})`,
    }))];
  });

  /** Human label for a stored code; falls back to the raw code if it is unknown. */
  statusLabel(code?: string | null): string {
    if (!code) return '—';
    const s = this.pointageStatuses().find(s => s.status === code);
    return s ? adminLabel(s, this.translate) || code : code;
  }

  readonly Number = Number;
  readonly String = String;

  readonly filteredTemplates = computed(() => {
    const regimeId = this.filterRegimeId();
    if (regimeId !== null) return this.templates().filter(t => t.regimeId === regimeId);
    const pays = this.multiPays() ? this.filterPaysId() : null;
    return pays == null ? this.templates() : this.templates().filter(t => t.paysId === pays);
  });

  /** Not paginated: the search simply narrows the selected régime's rows. */
  readonly filteredRows = computed<TableRow[]>(() => {
    this.translate.currentLang();
    const min = this.translate.instant('ADMIN.regimes.common.minUnit');
    return searchRows(this.rowsFor(this.filteredTemplates()), this.searchQuery(), r => [
      r['labelFr'], r['deductionType'], `${r['durationMin']} ${min}`,
      r['appliesToDays'], r['schedule'], r['trigger'], r['statusCode'],
      this.multiPays() ? r['pays'] : null,
    ]);
  });

  /**
   * Recharge à chaque VRAI changement de pays affichés (drapeaux ou entité). Premier passage :
   * on garde le régime et le filtre pays restaurés (`rememberAdminState`) s'ils existent encore.
   */
  private loadedKey: string | null = null;
  private readonly followPays = effect(() => {
    const key = this.view.key();
    untracked(() => {
      if (key === this.loadedKey) return;
      const first = this.loadedKey === null;
      this.loadedKey = key;
      this.loadAll(first);
    });
  });

  /** Jeton du dernier chargement : une réponse d'une ancienne sélection de pays est ignorée. */
  private loadSeq = 0;

  /** Un appel par pays affiché (régimes et modèles), fusionnés et rangés par pays. */
  loadAll(keepRegime = false): void {
    const ids = this.view.ids();
    const seq = ++this.loadSeq;
    this.isLoading.set(true);
    const kept = keepRegime ? this.filterRegimeId() : null;
    if (!keepRegime) this.filterRegimeId.set(null);
    // Filtre pays restauré qui n'est plus affiché → tous.
    const fp = this.filterPaysId();
    if (fp != null && !ids.includes(fp)) this.filterPaysId.set(null);
    forkJoin([
      loadPerPays(ids, p => this.regimeSvc.getRegimes(p)),
      loadPerPays(ids, p => this.breakSvc.getTemplatesForPays(p)),
    ]).subscribe(([regimes, templates]) => {
      if (seq !== this.loadSeq) return;
      this.regimePays = new Map();
      regimes.byPays.forEach((list, p) => list.forEach(r => this.regimePays.set(r.id, p)));
      const rank = (r: WorkingTimeRegime) => this.view.rank(this.regimePaysId(r));
      this.regimes.set([...regimes.items].sort((a, b) => rank(a) - rank(b)));
      this.templates.set([...templates.items].sort((a, b) => this.view.rank(a.paysId) - this.view.rank(b.paysId)));
      if (kept !== null) this.filterRegimeId.set(kept);
      this.ensureRegimeVisible();
      this.isLoading.set(false);
    });
  }

  toggleCreateForm(): void {
    const opening = !this.showCreateForm();
    this.showCreateForm.set(opening);
    // Defaults the create form to whichever régime is currently filtered, since that's
    // the table the new row will actually show up in — et donc à son pays.
    if (opening) {
      const regimeId = this.filterRegimeId();
      const regime = this.regimes().find(r => r.id === regimeId);
      const pays = (regime ? this.regimePaysId(regime) : null) ?? this.filterPaysId() ?? this.view.main();
      this.formPaysId.set(pays != null ? String(pays) : '');
      this.formRegimeId = regimeId ?? 0;
    }
  }

  saveTemplate(): void {
    if (!this.formRegimeId || !this.formLabelFr || !this.formDurationMin) {
      this.formError.set(this.translate.instant('ADMIN.regimes.breaks.errorRequired'));
      return;
    }
    // Le pays DU régime choisi (un modèle de pause appartient au pays de son régime).
    const regime = this.regimes().find(r => r.id === this.formRegimeId);
    const paysId = (regime ? this.regimePaysId(regime) : null) ?? (Number(this.formPaysId()) || this.view.main());
    if (paysId == null) {
      this.formError.set(this.translate.instant('ADMIN.regimes.breaks.errorRequired'));
      return;
    }
    this.isSaving.set(true);
    this.formError.set(null);
    const req: CreateBreakTemplateRequest = {
      paysId,
      regimeId: this.formRegimeId,
      labelFr: this.formLabelFr,
      labelEn: this.formLabelEn || undefined,
      deductionType: this.formType,
      durationMin: this.formDurationMin,
      appliesToDays: this.formDays,
      minWorkHoursTrigger: this.formMinHours ?? undefined,
      sortOrder: this.templates().filter(t => t.regimeId === this.formRegimeId).length,
      breakTimeStart: this.formTimeStart || undefined,
      breakTimeEnd:   this.formTimeEnd   || undefined,
    };
    this.breakSvc.createTemplate(req).subscribe({
      next: t => {
        this.templates.update(ts => [...ts, t]);
        this.filterRegimeId.set(t.regimeId);
        this.showCreateForm.set(false);
        this.isSaving.set(false);
        this.resetForm();
      },
      error: err => {
        this.isSaving.set(false);
        this.formError.set(err?.error?.message ?? this.translate.instant('ADMIN.regimes.common.errorCreate'));
      },
    });
  }

  removeTemplate(id: number): void {
    this.modal.open({
      title: this.translate.instant('ADMIN.regimes.breaks.deleteTitle'),
      body:  this.translate.instant('ADMIN.regimes.breaks.deleteBody'),
      buttons: [
        { label: this.translate.instant('ADMIN.regimes.common.cancel'),   variant: 'secondary', action: r => r.close() },
        { label: this.translate.instant('ADMIN.regimes.common.delete'), variant: 'primary',   action: r => { this.doRemoveTemplate(id); r.close(); } },
      ],
    });
  }

  private doRemoveTemplate(id: number): void {
    this.breakSvc.deleteTemplate(id).subscribe({
      next: () => this.templates.update(ts => ts.filter(t => t.id !== id)),
      error: () => {},
    });
  }

  formatDays(d: string): string {
    const m: Record<string, string> = {
      ALL: this.translate.instant('ADMIN.regimes.breaks.daysShort.ALL'),
      WEEKDAYS: this.translate.instant('ADMIN.regimes.breaks.daysShort.WEEKDAYS'),
      WEEKEND: this.translate.instant('ADMIN.regimes.breaks.daysShort.WEEKEND'),
    };
    return m[d] ?? d;
  }

  private resetForm(): void {
    this.formRegimeId = 0; this.formLabelFr = ''; this.formLabelEn = '';
    this.formType = 'AUTO'; this.formDurationMin = 30; this.formDays = 'ALL'; this.formMinHours = null;
    this.formTimeStart = '';
    this.formTimeEnd   = '';
  }
}
