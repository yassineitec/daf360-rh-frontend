import { BodyPortalDirective } from '../../../shared/body-portal.directive';
import { NgTemplateOutlet } from '@angular/common';
import { Component, TemplateRef, computed, effect, inject, input, OnInit, signal, untracked, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { forkJoin, of, catchError, map } from 'rxjs';
import { CountryPickerService } from '../../../core/country-picker.service';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { FormsModule } from '@angular/forms';
import { injectHeaderPays } from '../../../core/header-pays';
import {
  ButtonComponent, CheckboxComponent, DafCellDirective, DataTableComponent,
  FormFieldComponent, SortDirection, TableAction, TableColumn, TableConfig, TableRow, StatusBadgeComponent,
  PaginationComponent, PaginationConfig, ModalService, ModalRef,
  SearchToolbarComponent, SelectComponent, type SelectOption, TabsComponent, type TabItem,
  type FilterField, type FilterResult, type SearchToolbarFilterConfig,
  DrawerComponent, type DrawerConfig,
} from '@khalilrebhiitec/daf360';
import { ActivityFeedComponent } from '../../../shared/history/activity-feed.component';
import { ConfigurableListService } from '../../../core/lists/configurable-list.service';
import {
  ContractTypeDecisionRules, CreateListValueRequest, ListType, ListValue, UpdateListValueRequest,
} from '../../../core/lists/configurable-list.model';
import { ContractAlertsService, ContractRules, ContractTypeConfig } from '../contract-alerts/contract-alerts.service';
import {
  ContractTypeConfigFormComponent, configRulesOf, configRulesSummary, configRulesValid,
} from '../contract-alerts/contract-type-config-form.component';
import { UserStore } from '../../../core/user.store';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { TableSort, searchRows, sortByColumn, toTableSort } from '../../../shared/table-sort.utils';
import { RowActionsMenuComponent, rowMenuColumn } from '../../../shared/row-actions-menu.component';
import { adminLabel } from '../../../shared/utils/admin-label.utils';
import { rememberAdminState } from '../admin-section-state';
import { activeOptions, adminFilterConfig, filterValue, matchesBool, seedSelect, yesNoOptions } from '../admin-filters';
import { PageGuideComponent } from '../../../shared/guide/page-guide.component';
import { SoldeCongeAdminComponent } from './solde-conge-admin.component';
import { GuideStep } from '../../../shared/guide/page-guide.types';

const PAGE_SIZE = 10;
/** Id de l'onglet « Solde congé » dans la barre daf-tabs (aucun id de liste n'est non numérique). */
const SOLDE_TAB_ID = 'solde-conge';

/** Guide of the « Listes configurables » card, started from « Aide & guides ». */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'list_alt', titleKey: 'ADMIN_LISTS_GUIDE.WELCOME.TITLE', textKey: 'ADMIN_LISTS_GUIDE.WELCOME.TEXT' },
  { icon: 'tab', titleKey: 'ADMIN_LISTS_GUIDE.TABS.TITLE', textKey: 'ADMIN_LISTS_GUIDE.TABS.TEXT', target: 'lists-tabs' },
  { icon: 'search', titleKey: 'ADMIN_LISTS_GUIDE.TOOLBAR.TITLE', textKey: 'ADMIN_LISTS_GUIDE.TOOLBAR.TEXT', target: 'lists-toolbar' },
  { icon: 'add', titleKey: 'ADMIN_LISTS_GUIDE.ADD.TITLE', textKey: 'ADMIN_LISTS_GUIDE.ADD.TEXT', target: 'lists-toolbar' },
  { icon: 'table_rows', titleKey: 'ADMIN_LISTS_GUIDE.TABLE.TITLE', textKey: 'ADMIN_LISTS_GUIDE.TABLE.TEXT', target: 'lists-table' },
  { icon: 'lock', titleKey: 'ADMIN_LISTS_GUIDE.SYSTEM.TITLE', textKey: 'ADMIN_LISTS_GUIDE.SYSTEM.TEXT', target: 'lists-table' },
  { icon: 'help', titleKey: 'ADMIN_LISTS_GUIDE.END.TITLE', textKey: 'ADMIN_LISTS_GUIDE.END.TEXT' },
];

/**
 * Lists kept in the DB but no longer administered here. EMPLOYMENT_TYPE was replaced by
 * CONTRACT_TYPE (same « Type de contrat » label) — sql/2026-10-15_suppr_liste_employment_type.sql drops it.
 */
const HIDDEN_LIST_CODES = new Set(['EMPLOYMENT_TYPE']);

/**
 * « Décision de contrat » (CONTRACT_DECISION): each value is a choice offered by « Décider »
 * on a contract, and carries the action the engine performs. The label is free; the action
 * is one of these (backend ContractDecisionAction).
 */
const DECISION_LIST_CODE = 'CONTRACT_DECISION';
const DECISION_ACTIONS = ['CONFIRM_TRIAL', 'RENEW_TRIAL', 'BREAK_TRIAL', 'RENEW_CDD', 'EXTEND', 'END_CONTRACT'];
const TRIAL_ACTIONS = ['CONFIRM_TRIAL', 'RENEW_TRIAL', 'BREAK_TRIAL'];
const END_ACTIONS   = ['RENEW_CDD', 'EXTEND', 'END_CONTRACT'];

/**
 * « Type de contrat » (CONTRACT_TYPE): each type follows the lifecycle rules of a nature, and
 * may define its own « Décider » rules — otherwise it inherits its nature's (Échéances de
 * contrat). Backend: ContractRules.
 */
const CONTRACT_TYPE_LIST_CODE = 'CONTRACT_TYPE';
const NATURES = ['CDI', 'CDD', 'CIVP', 'STAGE', 'FREELANCE', 'DETACHEMENT'];

/** A nature with no contract_type_config row offers the backend's defaults (ContractDecisionAction.defaults). */
function defaultDecisions(nature: string): { trial: string[]; end: string[] } {
  return {
    trial: nature === 'CDI' ? [...TRIAL_ACTIONS] : ['CONFIRM_TRIAL', 'BREAK_TRIAL'],
    end:   nature === 'CDI' ? [] : nature === 'CDD' ? ['RENEW_CDD', 'END_CONTRACT'] : ['EXTEND', 'END_CONTRACT'],
  };
}

/**
 * What the « Décisions » section edits for one contract type. `trial` / `end` hold codes of
 * « Décision de contrat » values (the choices), not actions.
 */
interface RulesForm {
  nature: string;
  custom: boolean;
  renewable: boolean;
  max: number;
  trial: string[];
  end: string[];
}

/** What each list-value column sorts on. No sort = the list's own `sortOrder`. */
const LIST_VALUE_SORT: Record<string, (v: ListValue) => string | number | null> = {
  valueCode: v => v.valueCode || null,
  labelFr:   v => v.labelFr || null,
  labelEn:   v => v.labelEn || null,
  isActive:  v => (v.isActive ? 1 : 0),   // inactive first on an ascending sort
  isSystem:  v => (v.isSystem ? 1 : 0),   // editable values first on an ascending sort
};

@Component({
  selector: 'app-list-manager',
  standalone: true,
  imports: [
    BodyPortalDirective,
    FormsModule, ReactiveFormsModule, DataTableComponent, DafCellDirective,
    ButtonComponent, FormFieldComponent, CheckboxComponent, StatusBadgeComponent,
    PaginationComponent, SearchToolbarComponent, SelectComponent, TabsComponent, TranslatePipe, PageGuideComponent,
    NgTemplateOutlet, DrawerComponent, ActivityFeedComponent, ContractTypeConfigFormComponent,
    RowActionsMenuComponent, SoldeCongeAdminComponent,
  ],
  templateUrl: './list-manager.component.html',
  styleUrl: './list-manager.component.scss',
})
export class ListManagerComponent implements OnInit {
  private listService = inject(ConfigurableListService);
  private fb          = inject(FormBuilder);
  private userStore   = inject(UserStore);
  private translate   = inject(TranslateService);
  private modal       = inject(ModalService);
  private modalRef?: ModalRef;
  bodyTpl = viewChild.required<TemplateRef<unknown>>('bodyTpl');
  rulesTpl = viewChild.required<TemplateRef<unknown>>('rulesTpl');
  private alertsSvc = inject(ContractAlertsService);

  /**
   * The entity administered in /rh/admin (from the navbar flags). A per-pays list
   * (CONTRACT_TYPE…) shows and creates the values of THIS entity; a global list ignores it.
   * The admin shell rebuilds this tab when it changes.
   */
  readonly paysIdInput = input<number | null>(null, { alias: 'paysId' });

  /** Drapeaux de la barre (`179,64`), `undefined` = tous. */
  private readonly headerPays = injectHeaderPays();

  /**
   * L'entité des listes par pays : celle que passe /rh/admin ; sur la route seule
   * /rh/admin/lists (pas d'entrée), le drapeau quand UN seul pays est coché — sinon aucune,
   * et une liste par pays montre alors les valeurs de toutes les entités, comme avant.
   */
  readonly paysId = computed<number | null>(() => {
    const given = this.paysIdInput();
    if (given != null) return given;
    const ids = (this.headerPays() ?? '').split(',').filter(Boolean);
    return ids.length === 1 ? Number(ids[0]) : null;
  });

  /** Pays du sélecteur de la barre (périmètre du rôle) — ce que « Tous les pays » recouvre. */
  private readonly countryPicker = inject(CountryPickerService);

  /**
   * Les pays dont une liste par pays AFFICHE les valeurs :
   * - un ou plusieurs drapeaux cochés → exactement ces pays ;
   * - aucun (« Tous les pays ») → tous les pays du sélecteur ;
   * - en attendant cette liste (ou si elle est vide) → l'entité `paysId`, comme avant.
   * Le back laisse écrire dans tout pays du périmètre du rôle (assertCanWritePays).
   */
  readonly listPaysIds = computed<number[]>(() => {
    const flags = (this.headerPays() ?? '').split(',')
      .map(Number).filter(id => Number.isInteger(id) && id > 0);
    if (flags.length) return flags;
    const all = [...new Set(this.countryPicker.countries().map(c => Number(c.id)))]
      .filter(id => Number.isInteger(id) && id > 0).sort((a, b) => a - b);
    if (all.length) return all;
    const own = this.paysId();
    return own != null ? [own] : [];
  });

  /** Pays de référence (règles « Décider » d'une valeur commune, ajout) : l'entité `paysId` si affichée, sinon le premier. */
  readonly mainPaysId = computed<number | null>(() => {
    const ids = this.listPaysIds();
    const own = this.paysId();
    return own != null && ids.includes(own) ? own : (ids[0] ?? own);
  });

  /** Libellé d'un pays du sélecteur (langue courante), pour la colonne Entité et le choix à l'ajout. */
  paysLabel(id: number | null): string {
    if (id == null) return '';
    return this.countryPicker.countries().find(c => Number(c.id) === id)?.label ?? `#${id}`;
  }

  /** Pays proposés à l'ajout d'une valeur (liste par pays, plusieurs pays affichés). */
  readonly paysOptions = computed<SelectOption[]>(() =>
    this.countryPicker.countries().map(c => ({ value: String(c.id), label: c.label })));

  /** Pays cochés dans la fenêtre d'ajout (ids en chaîne, pour `daf-select`). */
  readonly addPaysIds = signal<string[]>([]);

  private loadedPaysKey: string | null = null;

  /** Changement de drapeaux : la page reste valide, les règles « Décider » des pays sont rechargées. */
  private readonly followPays = effect(() => {
    const key = this.listPaysIds().join(',');
    untracked(() => {
      if (key === this.loadedPaysKey) return;
      const first = this.loadedPaysKey === null;
      this.loadedPaysKey = key;
      if (first) return;
      this.currentPage.update(p => Math.min(p, this.totalPages() - 1));
      if (this.isContractTypeList()) this.loadTypeConfigs();
    });
  });

  adding  = signal(false);

  /** Steps of the card's page guide (one view: the lists and their values). */
  readonly guideSteps = GUIDE_STEPS;

  listTypes       = signal<ListType[]>([]);
  selectedType    = signal<ListType | null>(null);
  /** Onglet « Solde congé » ouvert (acquisition mensuelle par pays) à la place d'une liste. */
  readonly soldeOpen = signal(false);

  /** Panneau « Activité » de la liste ouverte. */
  readonly activityLogOpen = signal(false);
  readonly activityLogConfig = computed<DrawerConfig>(() => {
    this.translate.currentLang();
    const t = this.selectedType();
    return {
      title:      this.translate.instant('ADMIN.data.lists.ACTIVITY.TITLE', { list: t ? this.typeLabel(t) : '' }),
      icon:       'history',
      side:       'right',
      width:      '760px',
      closeLabel: this.translate.instant('ADMIN.data.lists.ACTIVITY.BUTTON'),
      showToggle: false,
    };
  });
  readonly activityBadges = { AJOUT: 'success', MODIFICATION: 'info', SUPPRESSION: 'danger', ORDRE: 'secondary' } as const;
  readonly activityOrder  = ['AJOUT', 'MODIFICATION', 'SUPPRESSION', 'ORDRE'];
  readonly loadActivity = () => this.listService.activity(this.selectedType()!.id);
  values          = signal<ListValue[]>([]);
  loadingTypes    = signal(true);
  loadingValues   = signal(false);
  /** Search over the selected list's values (toolbar above the table). */
  searchQuery     = signal('');
  /** « Filtrer » panel: '' = no filter, 'true' / 'false' for the two booleans, 'all' / 'pays' for the scope. */
  activeFilter    = signal('');
  systemFilter    = signal('');
  scopeFilter     = signal('');
  editingId       = signal<number | null>(null);
  error           = signal<string | null>(null);
  successMsg      = signal<string | null>(null);

  /** A list's name (tab + content title) in the UI language. */
  typeLabel(type: ListType): string {
    return adminLabel(type, this.translate);
  }

  /** The list strip (lib daf-tabs: one scrollable line). A system list carries the lock icon. */
  readonly listTypeTabs = computed<TabItem[]>(() => {
    this.translate.currentLang();
    return [
      ...this.listTypes().map(t => ({
        id: String(t.id),
        label: this.typeLabel(t),
        ...(t.isSystem ? { icon: 'lock' } : {}),
      })),
      // « Solde congé » : pas une liste de valeurs, l'acquisition mensuelle par pays (V166).
      { id: SOLDE_TAB_ID, label: this.translate.instant('ADMIN.soldeConge.TAB') },
    ];
  });

  /** Onglet actif de la barre : « Solde congé » prime sur la liste restée sélectionnée. */
  readonly activeListTab = computed(() =>
    this.soldeOpen() ? SOLDE_TAB_ID : (this.selectedType() ? String(this.selectedType()!.id) : ''));

  onListTypeTab(id: string): void {
    if (id === SOLDE_TAB_ID) { this.openSolde(); return; }
    const type = this.listTypes().find(t => String(t.id) === id);
    // Retour depuis « Solde congé » sur la même liste : selectType referme l'onglet solde.
    if (type && (this.soldeOpen() || type.id !== this.selectedType()?.id)) this.selectType(type);
  }

  /**
   * A list's description in the UI language. The DB holds one (French) description, so it is
   * translated here by list code; a list with no TYPE_DESC entry keeps the DB text.
   */
  typeDescription(type: ListType): string | null {
    if (!type.description) return null;
    const key = 'ADMIN.data.lists.TYPE_DESC.' + type.code;
    const label = this.translate.instant(key);
    return label !== key ? label : type.description;
  }

  /** The values table (absent while loading) — fed to the toolbar's `[table]`. */
  readonly table = viewChild(DataTableComponent);

  /** New search → back to the first page (else one can sit on an empty page). */
  onSearch(value: string): void {
    if (value === this.searchQuery()) return;
    this.searchQuery.set(value);
    this.currentPage.set(0);
  }

  /** Per-pays list: whether the selected list is split by entity right now. */
  readonly isPerPaysView = computed(() =>
    !!this.selectedType()?.isPerPays && this.listPaysIds().length > 0);

  /** Liste par pays affichée pour plusieurs pays : la colonne Entité nomme le pays de chaque ligne. */
  readonly multiPaysView = computed(() => this.isPerPaysView() && this.listPaysIds().length > 1);

  /**
   * The admin endpoint returns every entity's values at once. For a per-pays list, keep the
   * shown entities' own values plus the shared ones (pays_id NULL) — exactly what a form of
   * each entity is offered (ConfigurableListValueRepository.findActiveByListTypeAndPays).
   */
  readonly scopedValues = computed(() => {
    if (!this.isPerPaysView()) return this.values();
    const pays = new Set(this.listPaysIds());
    return this.values().filter(v => v.paysId === null || pays.has(v.paysId));
  });

  /** The « Filtrer » panel's fields — the scope one only where the list is split by entity. */
  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return [
      { name: 'active', label: t('ADMIN.data.lists.COL_ACTIVE'), type: 'select',
        placeholder: t('ADMIN.filters.all'), options: activeOptions(this.translate) },
      { name: 'system', label: t('ADMIN.data.lists.COL_SYSTEM'), type: 'select',
        placeholder: t('ADMIN.filters.all'), options: yesNoOptions(this.translate) },
      ...(this.isPerPaysView() ? [{
        name: 'scope', label: t('ADMIN.data.lists.COL_SCOPE'), type: 'select' as const,
        placeholder: t('ADMIN.filters.allFem'),
        options: [
          { value: 'all',  label: t('ADMIN.data.lists.SCOPE_ALL') },
          { value: 'pays', label: t(this.multiPaysView() ? 'ADMIN.data.lists.SCOPE_OWN_PAYS' : 'ADMIN.data.lists.SCOPE_PAYS') },
        ],
      }] : []),
    ];
  });

  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.translate.currentLang();
    return adminFilterConfig(this.translate, {
      active: seedSelect(this.activeFilter()),
      system: seedSelect(this.systemFilter()),
      scope:  seedSelect(this.scopeFilter()),
    });
  });

  applyFilters(r: FilterResult): void {
    this.activeFilter.set(filterValue(r['active']));
    this.systemFilter.set(filterValue(r['system']));
    this.scopeFilter.set(filterValue(r['scope']));
    this.currentPage.set(0);
  }

  /** Panel filters first, then the search over what the row shows: code, both labels, and the translated status badges. */
  readonly filteredValues = computed(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const active = this.activeFilter(), system = this.systemFilter();
    const scope = this.isPerPaysView() ? this.scopeFilter() : '';
    const list = this.scopedValues().filter(v =>
      matchesBool(v.isActive, active) && matchesBool(v.isSystem, system)
      && (!scope || (scope === 'all') === (v.paysId === null)));
    return searchRows(list, this.searchQuery(), v => [
      v.valueCode, v.labelFr, v.labelEn,
      t(v.isActive ? 'ADMIN.data.lists.ACTIVE' : 'ADMIN.data.lists.INACTIVE'),
      v.isSystem ? t('ADMIN.data.lists.SYSTEM') : null,
      this.multiPaysView() ? (v.paysId === null ? t('ADMIN.data.lists.SCOPE_ALL') : this.paysLabel(v.paysId)) : null,
    ]);
  });

  readonly columns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    return [
      { key: 'valueCode', label: this.translate.instant('ADMIN.data.lists.COL_CODE'), sortable: true },
      { key: 'labelFr', label: this.translate.instant('ADMIN.data.lists.COL_LABEL_FR'), sortable: true },
      { key: 'labelEn', label: this.translate.instant('ADMIN.data.lists.COL_LABEL_EN'), sortable: true },
      { key: 'isActive', label: this.translate.instant('ADMIN.data.lists.COL_ACTIVE'), sortable: true },
      { key: 'isSystem', label: this.translate.instant('ADMIN.data.lists.COL_SYSTEM'), sortable: true },
      // Only where it means something: a global list has no entity to tell apart.
      ...(this.isDecisionList()
        ? [{ key: 'decisionAction', label: this.translate.instant('ADMIN.data.lists.COL_ACTION'), sortable: false }]
        : []),
      ...(this.isContractTypeList()
        ? [{ key: 'decisions', label: this.translate.instant('ADMIN.data.lists.RULES.COL'), sortable: false },
           { key: 'deadlines', label: this.translate.instant('ADMIN.data.lists.TYPE_EDIT.COL_DEADLINES'), sortable: false }]
        : []),
      ...(this.isPerPaysView()
        ? [{ key: 'scope', label: this.translate.instant('ADMIN.data.lists.COL_SCOPE'), sortable: false }]
        : []),
      rowMenuColumn(),
    ];
  });

  currentPage = signal(0);
  /** Table header sort — applied to the whole filtered list, before paging (`manualSort`). */
  readonly sort = signal<TableSort | null>(null);

  // ── Mémoire de la section ──────────────────────────────────────────────────
  /** Liste ouverte, recherche, tri et page gardés tant qu'on reste dans /rh/admin (voir `rememberAdminState`). */
  private readonly memory = rememberAdminState('lists', {
    selectedType: this.selectedType, searchQuery: this.searchQuery, currentPage: this.currentPage, sort: this.sort,
    activeFilter: this.activeFilter, systemFilter: this.systemFilter, scopeFilter: this.scopeFilter,
    soldeOpen: this.soldeOpen,
  });

  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.filteredValues().length / PAGE_SIZE)));

  readonly pagedValues = computed(() => {
    const start = this.currentPage() * PAGE_SIZE;
    return sortByColumn(this.filteredValues(), this.sort(), LIST_VALUE_SORT).slice(start, start + PAGE_SIZE);
  });

  readonly rows = computed<TableRow[]>(() =>
    this.pagedValues().map(v => ({
      valueCode: v.valueCode,
      labelFr:   v.labelFr,
      labelEn:   v.labelEn,
      isActive:  v.isActive,
      isSystem:  v.isSystem,
      decisionAction: v.decisionAction ?? null,
      decisions: null,
      deadlines: null,
      _source:   v,
    })),
  );

  readonly tableConfig = computed<TableConfig>(() => {
    this.translate.currentLang();
    this.editingId();
    const tr = (k: string) => this.translate.instant(k);
    // A seed read once by the table — tracking it would rebuild the config on every header click.
    const sort = untracked(this.sort);
    return {
      hoverable: false,
      showHeader: false,
      emptyMessage: this.translate.instant('ADMIN.data.lists.EMPTY_MESSAGE'),
      // Stable row identity: row heights are keyed by it, not by render index.
      rowId: (row: TableRow) => (row['_source'] as ListValue).id,
      resizableColumns:  true,
      resizableRows:     true,
      columnPicker:      true,
      columnPickerLabel: tr('REQUESTS.TABLE.COLUMN_PICKER'),
      showReset:         true,
      resetLabel:        tr('REQUESTS.TABLE.RESET'),
      sortLabel:         tr('REQUESTS.TABLE.SORT_BY'),
      // Rows are one client-side page; this component sorts the whole list (sortByColumn).
      manualSort:        true,
      ...(sort ? { defaultSort: sort } : {}),
    };
  });

  /**
   * Actions de ligne, regroupées dans le menu ⋮ de la colonne `_actions`. « Enregistrer » se
   * grise d'après `editFormStatus` (signal) : le menu suit la validité du formulaire en ligne.
   */
  readonly rowActions = computed<TableAction[]>(() => {
    this.translate.currentLang();
    return [
      {
        id: 'save', icon: 'check', variant: 'default',
        tooltip: this.translate.instant('ADMIN.data.lists.SAVE'),
        hidden: (row: TableRow) => this.editingId() !== (row['_source'] as ListValue).id,
        disabled: () => this.editFormStatus() === 'INVALID',
        onClick: (row: TableRow) => this.saveEdit(row['_source'] as ListValue),
      },
      {
        id: 'cancel', icon: 'close',
        tooltip: this.translate.instant('ADMIN.data.lists.CANCEL'),
        hidden: (row: TableRow) => this.editingId() !== (row['_source'] as ListValue).id,
        onClick: () => this.cancelEdit(),
      },
      {
        id: 'edit', icon: 'edit',
        tooltip: this.translate.instant('ADMIN.data.lists.EDIT'),
        hidden: (row: TableRow) => this.editingId() === (row['_source'] as ListValue).id,
        // « Type de contrat » : une seule modale (infos + décisions) ; ailleurs, édition en ligne.
        onClick: (row: TableRow) => this.isContractTypeList()
          ? this.openTypeEditModal(row['_source'] as ListValue)
          : this.startEdit(row['_source'] as ListValue),
      },
      {
        id: 'delete', icon: 'delete', variant: 'danger',
        tooltip: this.translate.instant('ADMIN.data.lists.DELETE'),
        hidden: (row: TableRow) => this.editingId() === (row['_source'] as ListValue).id,
        disabled: (row: TableRow) => (row['_source'] as ListValue).isSystem,
        onClick: (row: TableRow) => this.confirmDeleteValue(row['_source'] as ListValue),
      },
    ];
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

  editForm: FormGroup = this.fb.group({
    labelFr:   ['', Validators.required],
    labelEn:   ['', Validators.required],
    sortOrder: [0],
    isActive:  [true],
    decisionAction: [''],
  });

  /** Statut du formulaire d'édition en ligne, en signal : grise « Enregistrer » du menu ⋮. */
  private readonly editFormStatus = toSignal(this.editForm.statusChanges, { initialValue: this.editForm.status });

  /** The selected list is « Décision de contrat » — its values carry an action. */
  readonly isDecisionList = computed(() => this.selectedType()?.code === DECISION_LIST_CODE);

  /** The engine's actions, in the UI language. */
  readonly actionOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    return DECISION_ACTIONS.map(a => ({ value: a, label: this.actionLabel(a) }));
  });

  actionLabel(a: string | null | undefined): string {
    return a ? this.translate.instant('ADMIN.contractAlerts.action.' + a) : '—';
  }

  // ── « Type de contrat » : full management of each contract type ───────────
  //
  // A contract type carries everything in one modal (Listes configurables › Type de contrat):
  // its « catégorie légale » (which lifecycle the engine runs), its « Décider » choices, and —
  // since V170 — its own rules per entity (lead times, trial, CDD / CIVP / stage limits,
  // indemnity). A type without rules of its own follows its CATEGORY's values
  // (contract_type_config rows without a type), which are no longer edited on screen.

  /** The selected list is « Type de contrat ». */
  readonly isContractTypeList = computed(() => this.selectedType()?.code === CONTRACT_TYPE_LIST_CODE);

  /** The six legal categories the lifecycle engine knows, with their full names. */
  readonly natureOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    return NATURES.map(n => ({ value: n, label: this.categoryLabel(n) }));
  });

  categoryLabel(n: string): string {
    const key = 'ADMIN.data.lists.CATEGORY.' + n;
    const label = this.translate.instant(key);
    return label !== key ? label : n;
  }

  /**
   * L'entité dont la fenêtre ouverte (ajout / modification d'un type) montre les choix
   * « Décider » et les règles ; `null` = le pays de référence. Une ligne du tableau utilise
   * son propre pays.
   */
  readonly rulesPaysId = signal<number | null>(null);

  readonly ctxPays = computed<number | null>(() => this.rulesPaysId() ?? this.mainPaysId());

  /** Each shown entity's rules, one per contract type (own row, or what it inherits) — V170. */
  private readonly typeConfigsByPays = signal<Map<number, ContractTypeConfig[]>>(new Map());

  typeConfigOf(typeId: number | null | undefined, pays = this.ctxPays()): ContractTypeConfig | null {
    if (typeId == null || pays == null) return null;
    return this.typeConfigsByPays().get(pays)?.find(c => c.contractTypeValueId === typeId) ?? null;
  }

  /** Every list type, hidden ones included — to find « Décision de contrat » by code. */
  private allListTypes: ListType[] = [];

  /** Every « Décision de contrat » value (all entities) — the choices a type can offer. */
  private readonly decisionValues = signal<ListValue[]>([]);

  /** Active choices of an entity (its own + shared), in list order. */
  private choicesFor(pays: number | null): ListValue[] {
    return this.decisionValues().filter(v => v.isActive && (v.paysId === null || v.paysId === pays));
  }

  /** Active choices of the entity the open modal is about. */
  private readonly decisionChoices = computed(() => this.choicesFor(this.ctxPays()));
  readonly trialChoices = computed(() =>
    this.decisionChoices().filter(c => TRIAL_ACTIONS.includes(c.decisionAction ?? '')));
  readonly endChoices = computed(() =>
    this.decisionChoices().filter(c => END_ACTIONS.includes(c.decisionAction ?? '')));

  private loadDecisionChoices(): void {
    const type = this.allListTypes.find(t => t.code === DECISION_LIST_CODE);
    if (!type) { this.decisionValues.set([]); return; }
    this.listService.getAllValuesForAdmin(type.id).subscribe({
      next: vals => this.decisionValues.set(vals),
      error: () => this.decisionValues.set([]),
    });
  }

  /** A choice's label in the UI language. */
  choiceLabel(c: ListValue): string {
    const en = (this.translate.currentLang() ?? '').toString().startsWith('en');
    return (en ? c.labelEn || c.labelFr : c.labelFr || c.labelEn) || c.valueCode;
  }

  /** Every choice carrying one of these actions — what a nature's rules (actions) offer. */
  private choicesOfActions(actions: string[], pays = this.ctxPays()): string[] {
    return this.choicesFor(pays).filter(c => actions.includes(c.decisionAction ?? '')).map(c => c.valueCode);
  }

  /**
   * A type's stored codes → choice codes. Types saved before choices existed hold action codes
   * (« BREAK_TRIAL »): such a code means every choice of that action, unless a choice is itself
   * coded so (backend ContractRules.offers). Codes of deleted choices are dropped.
   */
  private normalizeChoices(codes: string[], pays = this.ctxPays()): string[] {
    const choices = this.choicesFor(pays);
    const out: string[] = [];
    for (const code of codes) {
      const own = choices.filter(c => c.valueCode === code);
      const picked = own.length ? own : choices.filter(c => c.decisionAction === code);
      for (const c of picked) if (!out.includes(c.valueCode)) out.push(c.valueCode);
    }
    return this.sortChoices(out, pays);
  }

  private sortChoices(codes: string[], pays = this.ctxPays()): string[] {
    const order = this.choicesFor(pays).map(c => c.valueCode);
    return codes.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  }

  /** What the modal edits for the type: its category and its « Décider » choices. */
  rules: RulesForm = this.emptyRules('CDI');
  rulesEditing = signal<ListValue | null>(null);
  rulesSaving  = signal(false);
  rulesError   = signal<string | null>(null);

  private configLoadSeq = 0;

  /** Règles de chaque pays affiché ; un pays en erreur garde les valeurs par défaut. */
  private loadTypeConfigs(then?: () => void): void {
    const paysIds = this.listPaysIds();
    const seq = ++this.configLoadSeq;
    if (!paysIds.length) { this.typeConfigsByPays.set(new Map()); then?.(); return; }
    forkJoin(paysIds.map(p => this.alertsSvc.listTypeConfigs(p).pipe(catchError(() => of([] as ContractTypeConfig[])))))
      .subscribe(lists => {
        if (seq !== this.configLoadSeq) return;
        this.typeConfigsByPays.set(new Map(paysIds.map((p, i) => [p, lists[i]] as const)));
        then?.();
      });
  }

  /** The category a type follows: its lifecycle_nature, else its own code when it is one, else CDI. */
  natureOf(v: ListValue): string {
    const n = (v.lifecycleNature ?? '').trim().toUpperCase();
    if (NATURES.includes(n)) return n;
    const c = (v.valueCode ?? '').trim().toUpperCase();
    return NATURES.includes(c) ? c : 'CDI';
  }

  /**
   * The « Décider » choices a type offered until now when it had none of its own: its rules
   * row (or its category's), else the engine's defaults for the category.
   */
  private inheritedRules(nature: string, typeId?: number | null, pays = this.ctxPays()): Omit<RulesForm, 'nature' | 'custom'> {
    const cfg = this.typeConfigOf(typeId, pays);
    const d = defaultDecisions(nature);
    return {
      renewable: cfg?.trialPeriodRenewable ?? nature === 'CDI',
      max:       cfg?.trialMaxRenewals ?? 1,
      trial:     this.choicesOfActions(cfg?.trialDecisions ?? d.trial, pays),
      end:       this.choicesOfActions(cfg?.endDecisions ?? d.end, pays),
    };
  }

  /** A new type: the category's default choices — always the type's own from now on. */
  private emptyRules(nature: string, pays = this.ctxPays()): RulesForm {
    return { nature, custom: true, ...this.inheritedRules(nature, null, pays) };
  }

  /** The type's own choices; a type that had none starts from what it offered until now. */
  private rulesOfValue(v: ListValue, pays = this.ctxPays()): RulesForm {
    const nature = this.natureOf(v);
    const inherited = this.inheritedRules(nature, v.id, pays);
    if (!v.customDecisions) return { nature, custom: true, ...inherited };
    return {
      nature,
      custom:    true,
      renewable: v.trialRenewable ?? inherited.renewable,
      max:       v.trialMaxRenewals ?? inherited.max,
      trial:     v.trialDecisions ? this.normalizeChoices(v.trialDecisions, pays) : inherited.trial,
      end:       v.endDecisions ? this.normalizeChoices(v.endDecisions, pays) : inherited.end,
    };
  }

  /**
   * New category: the « Échéances & règles » tab shows the sections of that category (CDD
   * renewals, CIVP limits…). On a brand-new type the choices follow the category's defaults.
   */
  onNaturePick(nature: string | undefined): void {
    if (!nature) return;
    const editing = this.rulesEditing();
    this.rules = editing ? { ...this.rules, nature } : this.emptyRules(nature);
    this.loadConfigForm(nature, editing?.id ?? null);
  }

  /** Add form: typing a code that IS a category (« CDD ») pre-selects that category. */
  onCodeTyped(code: string | null): void {
    const c = (code ?? '').trim().toUpperCase();
    if (this.isContractTypeList() && NATURES.includes(c) && c !== this.rules.nature) this.onNaturePick(c);
  }

  // ── « Échéances & règles » : the type's own contract_type_config row in this entity ──

  /** What the « Échéances & règles » tab edits, and its state when opened (to save only a change). */
  configForm: ContractRules = configRulesOf('CDI', null);
  private configSnapshot = '';

  private loadConfigForm(nature: string, typeId: number | null): void {
    this.configForm = configRulesOf(nature, this.typeConfigOf(typeId));
    this.configSnapshot = JSON.stringify(this.configForm);
  }

  private configChanged(): boolean {
    return this.ctxPays() != null && JSON.stringify(this.configForm) !== this.configSnapshot;
  }

  /** Table cell of a contract type: its rules in this entity (lead times, trial, limits, indemnity). */
  deadlinesCell(v: ListValue): string {
    const pays = v.paysId ?? this.mainPaysId();   // the row's own country, as for « Décisions »
    if (pays == null) return '—';
    const nature = this.natureOf(v);
    const cfg = this.typeConfigOf(v.id, pays);
    const text = configRulesSummary(nature, configRulesOf(nature, cfg), this.translate);
    return cfg?.inherited ?? true
      ? text + ' — ' + this.translate.instant('ADMIN.data.lists.TYPE_EDIT.DEFAULTS_SUFFIX')
      : text;
  }

  /**
   * Saves the type's rules (creates its row on the first save) — without the « Décider »
   * fields, which the Décisions tab stores on the type itself.
   */
  private saveConfig(typeId: number) {
    const { trialPeriodRenewable: _r, trialMaxRenewals: _m, trialDecisions: _t, endDecisions: _e, ...rest } = this.configForm;
    return this.alertsSvc.saveTypeConfig(this.ctxPays()!, typeId, rest);
  }

  /** Checkbox → keeps the choices in the list's order. */
  toggleChoice(list: string[], code: string, on: boolean): void {
    const i = list.indexOf(code);
    if (on && i < 0) list.push(code);
    if (!on && i >= 0) list.splice(i, 1);
    this.sortChoices(list);
  }

  setMax(v: unknown): void {
    const n = Number(v);
    this.rules.max = Number.isFinite(n) ? Math.trunc(n) : NaN;
  }

  rulesValid(): boolean {
    return Number.isInteger(this.rules.max) && this.rules.max >= 0 && this.rules.max <= 10;
  }

  /** What is sent to the backend: the category and the type's own choices. */
  private rulesPayload(r: RulesForm = this.rules): ContractTypeDecisionRules & { lifecycleNature: string } {
    return { lifecycleNature: r.nature, customDecisions: true, trialRenewable: r.renewable,
             trialMaxRenewals: r.max, trialDecisions: [...r.trial], endDecisions: [...r.end] };
  }

  /** « Essai : Confirmer la période d'essai, Rompre… · Fin : Prolonger le contrat » */
  summaryOf(r: { trial: string[]; end: string[] }, pays = this.ctxPays()): string {
    const choices = this.choicesFor(pays);
    const t = (code: string) => {
      const c = choices.find(x => x.valueCode === code);
      return c ? this.choiceLabel(c) : code;
    };
    const trial = r.trial.map(t).join(', ');
    const end   = r.end.map(t).join(', ');
    return [trial && `${this.translate.instant('ADMIN.contractAlerts.shortTrial')} : ${trial}`,
            end   && `${this.translate.instant('ADMIN.contractAlerts.shortEnd')} : ${end}`]
      .filter(Boolean).join(' · ') || this.translate.instant('ADMIN.data.lists.RULES.NONE');
  }

  /** Table cell of a contract type: its category and the choices « Décider » offers. */
  decisionsCell(v: ListValue): { own: boolean; badge: string; text: string } {
    // Le pays de la ligne (une valeur commune : le pays de référence), pas celui d'une fenêtre ouverte.
    const pays = v.paysId ?? this.mainPaysId();
    const r = this.rulesOfValue(v, pays);
    return { own: true, badge: this.categoryLabel(r.nature), text: this.summaryOf(r, pays) };
  }

  // ── « Lancer la vérification » (start due contracts, then due alerts) ──
  readonly running = signal(false);
  readonly runMsg  = signal<string | null>(null);
  /** Same permission as the backend endpoint. */
  readonly canRunNow = computed(() => this.userStore.hasPermission('RH_MANAGE_ALERTS'));

  runNow(): void {
    this.running.set(true);
    this.runMsg.set(null);
    this.alertsSvc.runNow().subscribe({
      next: r => {
        this.running.set(false);
        const tr = (k: string, p?: object) => this.translate.instant('ADMIN.contractAlerts.' + k, p);
        this.runMsg.set(!r.ran ? tr('runBusy')
          : tr('runResult', { due: r.due, sent: r.sent, pending: r.pending }) + (r.started ? ' ' + tr('runStarted', { n: r.started }) : ''));
      },
      error: () => { this.running.set(false); this.runMsg.set(this.translate.instant('ADMIN.contractAlerts.runError')); },
    });
  }

  /** Onglet ouvert dans la modale « Modifier le type de contrat ». */
  readonly typeEditTab = signal<'info' | 'rules' | 'deadlines'>('info');
  readonly typeEditTabs = computed<TabItem[]>(() => {
    this.translate.currentLang();
    return [
      { id: 'info',      label: this.translate.instant('ADMIN.data.lists.TYPE_EDIT.TAB_INFO'),      icon: 'edit_note' },
      { id: 'rules',     label: this.translate.instant('ADMIN.data.lists.TYPE_EDIT.TAB_RULES'),     icon: 'rule' },
      { id: 'deadlines', label: this.translate.instant('ADMIN.data.lists.TYPE_EDIT.TAB_DEADLINES'), icon: 'event_upcoming' },
    ];
  });

  /**
   * « Type de contrat » : one modal, three tabs — Informations (labels, order, status, catégorie
   * légale), Décisions « Décider », Échéances & règles (the type's own rules in the entity).
   */
  openTypeEditModal(v: ListValue, tab: 'info' | 'rules' | 'deadlines' = 'info'): void {
    this.rulesEditing.set(v);
    this.rulesPaysId.set(v.paysId ?? this.mainPaysId());
    this.typeEditTab.set(tab);
    this.editForm.reset({
      labelFr: v.labelFr, labelEn: v.labelEn, sortOrder: v.sortOrder, isActive: v.isActive, decisionAction: '',
    });
    this.rules = this.rulesOfValue(v);
    this.loadConfigForm(this.rules.nature, v.id);
    this.rulesError.set(null);
    this.modalRef = this.modal.open({
      minWidth:    '640px',
      minHeight:   '560px',
      resizable:   true,
      maximizable: true,
      title: this.translate.instant('ADMIN.data.lists.TYPE_EDIT.TITLE', { label: v.labelFr }),
      body: this.rulesTpl(),
      closeOnBackdrop: false,
    });
  }

  saveRules(): void {
    const v = this.rulesEditing();
    if (!v) return;
    if (this.editForm.invalid) {
      this.typeEditTab.set('info');
      this.rulesError.set(this.translate.instant('ADMIN.data.lists.TYPE_EDIT.ERR_LABELS'));
      return;
    }
    if (!this.rulesValid()) {
      this.typeEditTab.set('rules');
      this.rulesError.set(this.translate.instant('ADMIN.data.lists.RULES.ERR_MAX'));
      return;
    }
    // A new category on a type that has its own rules row also re-saves the row, so the row
    // follows the category (and shows that category's fields with their values).
    const hasOwnRow = !(this.typeConfigOf(v.id)?.inherited ?? true);
    const saveConfig = this.configChanged() || (hasOwnRow && this.ctxPays() != null && this.natureOf(v) !== this.rules.nature);
    if (saveConfig && !configRulesValid(this.configForm)) {
      this.typeEditTab.set('deadlines');
      this.rulesError.set(this.translate.instant('ADMIN.contractAlerts.invalid', { max: 365 }));
      return;
    }
    this.rulesSaving.set(true);
    this.rulesError.set(null);
    const { decisionAction: _ignored, ...info } = this.editForm.value;
    const fail = (err: { error?: { detail?: string; message?: string } }) => {
      this.rulesSaving.set(false);
      this.rulesError.set(err?.error?.detail ?? err?.error?.message ?? this.translate.instant('ADMIN.data.lists.ERR_GENERIC'));
    };
    const done = () => {
      this.rulesSaving.set(false);
      this.modalRef?.close();
      this.flash(this.translate.instant('ADMIN.data.lists.MSG_UPDATED'));
      this.loadValues(v.listTypeId, false);
      if (saveConfig) this.loadTypeConfigs();
    };
    // The type first (labels, category, « Décider » choices), then — only if edited — its rules
    // for this entity. Two tables, two calls: a failure on the second says so and keeps the
    // modal open on that tab.
    this.listService.updateValue(v.id, { ...info, ...this.rulesPayload() }).subscribe({
      next: () => {
        if (!saveConfig) { done(); return; }
        this.saveConfig(v.id).subscribe({
          next: () => done(),
          error: err => {
            this.loadValues(v.listTypeId, false);
            this.typeEditTab.set('deadlines');
            fail(err);
          },
        });
      },
      error: err => fail(err),
    });
  }

  addForm: FormGroup = this.fb.group({
    valueCode: ['', [Validators.required, Validators.maxLength(100)]],
    labelFr:   ['', Validators.required],
    labelEn:   ['', Validators.required],
    sortOrder: [0],
    decisionAction: [''],
  });

  ngOnInit(): void {
    this.countryPicker.load();   // déjà chargée par la barre latérale en général (appel unique)
    this.listService.getListTypes().subscribe({
      next: all => {
        this.allListTypes = all;
        const types = all.filter(t => !HIDDEN_LIST_CODES.has(t.code));
        this.listTypes.set(types);
        this.loadingTypes.set(false);
        // Liste restaurée (`rememberAdminState`) : on la rouvre telle quelle, sans vider sa
        // recherche ni revenir en page 1 — `selectType` ne sert qu'aux vrais changements.
        const restored = types.find(t => t.id === this.selectedType()?.id);
        if (restored) {
          this.selectedType.set(restored);
          this.loadValues(restored.id, false);
          if (restored.code === CONTRACT_TYPE_LIST_CODE) { this.loadTypeConfigs(); this.loadDecisionChoices(); }
        } else if (types.length && !this.soldeOpen()) this.selectType(types[0]);
      },
      error: () => { this.error.set(this.translate.instant('ADMIN.data.lists.ERR_LOAD_TYPES')); this.loadingTypes.set(false); },
    });
  }

  selectType(type: ListType): void {
    this.soldeOpen.set(false);
    this.selectedType.set(type);
    this.modalRef?.close();
    this.editingId.set(null);
    this.searchQuery.set('');   // a search typed for one list means nothing in the next
    this.loadValues(type.id);
    if (type.code === CONTRACT_TYPE_LIST_CODE) { this.loadTypeConfigs(); this.loadDecisionChoices(); }
  }

  /** Onglet « Solde congé » : ferme l'édition en cours de la liste ouverte. */
  openSolde(): void {
    this.modalRef?.close();
    this.editingId.set(null);
    this.soldeOpen.set(true);
  }

  openAddForm(): void {
    this.addForm.reset({ sortOrder: 0, decisionAction: this.isDecisionList() ? DECISION_ACTIONS[0] : '' });
    // Pré-coche les pays affichés : ce qu'on voit est l'endroit où l'on ajoute (décochable).
    this.addPaysIds.set(this.listPaysIds().map(String));
    this.rulesPaysId.set(this.mainPaysId());
    this.rules = this.emptyRules('CDI');
    this.rulesError.set(null);
    this.modalRef = this.modal.open({
      minWidth:    this.isContractTypeList() ? '560px' : '360px',
      minHeight:   this.isContractTypeList() ? '520px' : '260px',
      resizable:   true,
      maximizable: true,
      title: this.translate.instant('ADMIN.data.lists.MODAL_ADD_TITLE'),
      body: this.bodyTpl(),
      closeOnBackdrop: false,
    });
  }

  cancelAdd(): void {
    this.modalRef?.close();
  }

  /**
   * Pays cochés dans la fenêtre d'ajout. Les choix « Décider » montrés sont ceux du pays de
   * référence s'il reste coché, sinon du premier pays coché.
   */
  onAddPaysChange(ids: string[]): void {
    this.addPaysIds.set(ids);
    const nums = ids.map(Number);
    const main = this.mainPaysId();
    this.rulesPaysId.set(main != null && nums.includes(main) ? main : (nums[0] ?? main));
    // The add form edits no choice: they always follow the reference country.
    this.rules = this.emptyRules(this.rules.nature);
  }

  loadValues(id: number, resetPage = true): void {
    this.loadingValues.set(true);
    if (resetPage) this.currentPage.set(0);
    this.listService.getAllValuesForAdmin(id).subscribe({
      next: vals => {
        this.values.set(vals);
        // Page restaurée (ou liste raccourcie) : on retombe sur la dernière page existante.
        this.currentPage.update(p => Math.min(p, this.totalPages() - 1));
        this.loadingValues.set(false);
      },
      error: () => { this.error.set(this.translate.instant('ADMIN.data.lists.ERR_LOAD_VALUES')); this.loadingValues.set(false); },
    });
  }

  startEdit(value: ListValue): void {
    this.editingId.set(value.id);
    this.editForm.patchValue({
      labelFr: value.labelFr, labelEn: value.labelEn,
      sortOrder: value.sortOrder, isActive: value.isActive,
      decisionAction: value.decisionAction ?? '',
    });
  }

  cancelEdit(): void { this.editingId.set(null); }

  saveEdit(value: ListValue): void {
    if (this.editForm.invalid) return;
    // No nature sent: the backend keeps the value's current one.
    const { decisionAction, ...rest } = this.editForm.value;
    // The action only means something on « Décision de contrat »; other lists never send it.
    const dto: UpdateListValueRequest = this.isDecisionList() && decisionAction
      ? { ...rest, decisionAction } : rest;
    this.listService.updateValue(value.id, dto).subscribe({
      next: () => { this.editingId.set(null); this.flash(this.translate.instant('ADMIN.data.lists.MSG_UPDATED')); this.loadValues(value.listTypeId); },
      error: err => this.error.set(err?.error?.detail ?? err?.error?.message ?? this.translate.instant('ADMIN.data.lists.ERR_GENERIC')),
    });
  }

  /** Same ModalService confirm-dialog convention as the other admin catalog pages. */
  confirmDeleteValue(value: ListValue): void {
    this.modal.open({
      title: this.translate.instant('ADMIN.data.lists.DELETE'),
      body: this.translate.instant('ADMIN.data.lists.CONFIRM_Q'),
      size: 'sm',
      closeOnBackdrop: false,
      buttons: [
        { label: this.translate.instant('ADMIN.data.lists.NO'), variant: 'secondary', action: r => r.close() },
        {
          label: this.translate.instant('ADMIN.data.lists.YES'), variant: 'primary', icon: 'delete',
          action: r => { this.deleteValue(value.id, value.listTypeId); r.close(); },
        },
      ],
    });
  }

  deleteValue(id: number, listTypeId: number): void {
    this.listService.deleteValue(id).subscribe({
      next: () => { this.flash(this.translate.instant('ADMIN.data.lists.MSG_DELETED')); this.loadValues(listTypeId); },
      error: err => {
        this.error.set(err?.error?.detail ?? err?.error?.message ?? this.translate.instant('ADMIN.data.lists.ERR_DELETE'));
      },
    });
  }

  addValue(): void {
    if (this.addForm.invalid || !this.selectedType()) return;
    if (this.isContractTypeList() && !this.rulesValid()) {
      this.rulesError.set(this.translate.instant('ADMIN.data.lists.RULES.ERR_MAX'));
      return;
    }
    const type = this.selectedType()!;
    // A per-pays list gets one value per entity checked in the modal (several shown) or the
    // single shown entity; a global one stays shared (null), as before.
    const paysIds: (number | null)[] = !type.isPerPays
      ? [null]
      : this.multiPaysView()
        ? [...new Set(this.addPaysIds().map(Number).filter(n => Number.isInteger(n) && n > 0))]
        : [this.mainPaysId()];
    if (paysIds.length === 0) {
      this.rulesError.set(this.translate.instant('ADMIN.data.lists.ERR_PAYS_REQUIRED'));
      this.error.set(this.translate.instant('ADMIN.data.lists.ERR_PAYS_REQUIRED'));
      return;
    }
    this.adding.set(true);
    // « Type de contrat »: its nature and, if asked, its own « Décider » rules.
    const { decisionAction, ...rest } = this.addForm.value;
    const create = (paysId: number | null) => {
      const dto: CreateListValueRequest = {
        listTypeId: type.id, paysId, ...rest,
        ...(this.isDecisionList() && decisionAction ? { decisionAction } : {}),
        // Each country gets its own default choices (« Décision de contrat » can be per country).
        ...(this.isContractTypeList() ? this.rulesPayload(this.emptyRules(this.rules.nature, paysId ?? this.ctxPays())) : {}),
      };
      return this.listService.createValue(dto).pipe(
        map((created): ListValue | string => created),
        catchError(err => of(`${paysId != null && paysIds.length > 1 ? this.paysLabel(paysId) + ' : ' : ''}${
          err?.error?.detail ?? err?.error?.message ?? this.translate.instant('ADMIN.data.lists.ERR_CREATE')}`)),
      );
    };
    forkJoin(paysIds.map(create)).subscribe(results => {
      this.adding.set(false);
      const failures = results.filter((r): r is string => typeof r === 'string');
      if (failures.length < results.length) this.loadValues(type.id);
      if (failures.length === 0) {
        this.modalRef?.close();
        this.addForm.reset({ sortOrder: 0 });
        this.flash(this.translate.instant('ADMIN.data.lists.MSG_ADDED'));
        // A new contract type: its rules are completed right away, in its own modal, on the
        // « Échéances & règles » tab. Opened once the rules are loaded, so the form shows what the
        // type follows today (its category's rules). Several countries at once: opened by hand.
        const [created] = results;
        if (type.code === CONTRACT_TYPE_LIST_CODE) {
          this.loadTypeConfigs(results.length === 1 && created && typeof created !== 'string'
            ? () => this.openTypeEditModal(created, 'deadlines') : undefined);
        }
        return;
      }
      // Échec partiel : seuls les pays en erreur restent cochés, à corriger puis renvoyer.
      this.addPaysIds.set(paysIds.filter((_, i) => typeof results[i] === 'string').map(String));
      this.rulesError.set(failures.join(' — '));   // affiché dans la fenêtre
      this.error.set(failures.join(' — '));
    });
  }

  private flash(msg: string): void {
    this.successMsg.set(msg);
    this.error.set(null);
    setTimeout(() => this.successMsg.set(null), 3500);
  }
}
