import { ExcelExportButtonComponent } from '../../../shared/excel-export-button.component';
import { saveBlob } from '../../../shared/utils/file-download.utils';
import { missionExportRequest } from '../mission-export';
import { Component, computed, effect, inject, OnInit, signal, untracked, viewChild } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  BadgeCell,
  DafCellDirective,
  DataTableComponent,
  FilterField,
  FilterResult,
  MetricCardComponent,
  PageComponent,
  PageHeaderComponent,
  PaginationComponent,
  SearchToolbarComponent,
  SearchToolbarFilterConfig,
  TableAction,
  TableColumn,
  TableConfig,
  TableRow,
  ToolbarToggleOption,
} from '@khalilrebhiitec/daf360';

import { rememberPageState } from '../../../core/page-state';
import { injectHeaderPays } from '../../../core/header-pays';
import { NotificationService } from '../../../core/notification.service';
import { PageGuideComponent } from '../../../shared/guide/page-guide.component';
import { GuideStep } from '../../../shared/guide/page-guide.types';
import { MissionService } from '../mission.service';
import { Mission, MISSION_EXPENSE_STATUSES, MISSION_SCOPES } from '../mission.model';
import {
  destination, employeeOptions, errorMessage, expenseStatusKey, expenseStatusVariant, formatAmount,
  initialsOf, missionPhoto, localeDate, localeOf, scopeKey,
} from '../mission-display';
import { MissionExpenseEditorComponent } from './mission-expense-editor.component';
import { MissionExpensesCardsSectionComponent } from './mission-expenses-cards-section.component';
import { NoticeComponent } from '../../../shared/notice.component';
import { RowActionsMenuComponent, rowMenuColumn } from '../../../shared/row-actions-menu.component';

const PAGE_SIZE = 10;
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];
/** Filter value of « Non saisis » (expenseStatus null). */
const NONE = 'NONE';
type ViewMode = 'grid' | 'list';

const GUIDE_STEPS: GuideStep[] = [
  { icon: 'waving_hand', titleKey: 'MISSIONS_GUIDE.EXPENSES.WELCOME.TITLE', textKey: 'MISSIONS_GUIDE.EXPENSES.WELCOME.TEXT' },
  { icon: 'monitoring', titleKey: 'MISSIONS_GUIDE.EXPENSES.KPIS.TITLE', textKey: 'MISSIONS_GUIDE.EXPENSES.KPIS.TEXT', target: 'kpis' },
  { icon: 'search', titleKey: 'MISSIONS_GUIDE.EXPENSES.TOOLBAR.TITLE', textKey: 'MISSIONS_GUIDE.EXPENSES.TOOLBAR.TEXT', target: 'toolbar' },
  { icon: 'receipt_long', titleKey: 'MISSIONS_GUIDE.EXPENSES.ITEMS.TITLE', textKey: 'MISSIONS_GUIDE.EXPENSES.ITEMS.TEXT', target: 'items' },
  { icon: 'send', titleKey: 'MISSIONS_GUIDE.EXPENSES.SUBMIT.TITLE', textKey: 'MISSIONS_GUIDE.EXPENSES.SUBMIT.TEXT' },
  { icon: 'help', titleKey: 'MISSIONS_GUIDE.EXPENSES.END.TITLE', textKey: 'MISSIONS_GUIDE.EXPENSES.END.TEXT' },
];

/**
 * `/rh/missions/frais` — « Frais des missions » (§5): the VALIDATED / COMPLETED missions of
 * the scope, with their expense status (« Non saisis » when none). « Saisir les frais » /
 * « Modifier les frais » / « Consulter » (while finance decides) open the editor.
 */
@Component({
  selector: 'rh-mission-expenses-page',
  standalone: true,
  imports: [
    ExcelExportButtonComponent,
    NoticeComponent, MetricCardComponent, PageComponent, PageHeaderComponent, PaginationComponent, SearchToolbarComponent,
    DataTableComponent, DafCellDirective, RowActionsMenuComponent, MissionExpenseEditorComponent, MissionExpensesCardsSectionComponent, TranslatePipe, PageGuideComponent,
  ],
  templateUrl: './mission-expenses-page.component.html',
})
export class MissionExpensesPageComponent implements OnInit {
  readonly guideSteps = GUIDE_STEPS;
  readonly table = viewChild(DataTableComponent);

  private svc = inject(MissionService);
  private translate = inject(TranslateService);
  private notify = inject(NotificationService);

  /** Excel export in progress: the button's spinner, and a guard against a double click. */
  readonly exporting = signal(false);

  /** Every mission the screen lists (filters, search, sort; all pages) as an Excel file. */
  exportExcel(): void {
    const items = this.filteredItems();
    if (!items.length || this.exporting()) return;
    const request = missionExportRequest('expenses', items, k => this.translate.instant(k));
    this.exporting.set(true);
    this.svc.exportXlsx(request).subscribe({
      next: blob => { saveBlob(blob, request.fileName); this.exporting.set(false); },
      error: () => {
        this.exporting.set(false);
        this.notify.error(this.translate.instant('COMMON.exportError'));
      },
    });
  }
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  readonly missions = signal<Mission[]>([]);
  readonly headerPays = injectHeaderPays();

  private shownPays = this.headerPays();
  private readonly followHeaderPays = effect(() => {
    const pays = this.headerPays();
    untracked(() => {
      if (pays === this.shownPays) return;
      this.shownPays = pays;
      this.currentPage.set(0);
      this.load();
    });
  });

  readonly firstLoad = signal(true);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  /** Cards first; the table stays one click away. */
  readonly viewMode = signal<ViewMode>('grid');
  readonly search = signal('');
  readonly expenseFilter = signal<string[]>([]);
  readonly employeeFilter = signal<string[]>([]);
  readonly scopeFilter = signal<string[]>([]);
  readonly currentPage = signal(0);
  readonly pageSize = signal(PAGE_SIZE);
  readonly pageSizeOptions = PAGE_SIZE_OPTIONS;

  private readonly memory = rememberPageState('missions.expenses', {
    viewMode: this.viewMode, search: this.search, expenseFilter: this.expenseFilter, employeeFilter: this.employeeFilter,
    scopeFilter: this.scopeFilter, currentPage: this.currentPage, pageSize: this.pageSize,
  });

  /** The mission open in the editor, WITH its lines. */
  readonly editing = signal<Mission | null>(null);

  ngOnInit(): void {
    // Un état mémorisé avant la multi-sélection peut contenir une chaîne.
    this.expenseFilter.set(many(this.expenseFilter()));
    this.employeeFilter.set(many(this.employeeFilter()));
    this.scopeFilter.set(many(this.scopeFilter()));
    this.load();
    // « Ouvrir dans Frais des missions » (mission detail): open that mission's editor once,
    // then drop the parameter so a reload does not reopen it.
    const id = Number(this.route.snapshot.queryParamMap.get('mission'));
    if (Number.isInteger(id) && id > 0) {
      this.openEditor({ id } as Mission);
      void this.router.navigate([], {
        relativeTo: this.route, queryParams: { mission: null }, queryParamsHandling: 'merge', replaceUrl: true,
      });
    }
  }

  private listSub?: Subscription;

  load(): void {
    if (!this.firstLoad()) this.loading.set(true);
    this.error.set(null);
    this.listSub?.unsubscribe();
    this.listSub = this.svc.expenses(this.headerPays()).subscribe({
      next: list => {
        this.missions.set(list);
        this.loading.set(false);
        this.firstLoad.set(false);
      },
      error: err => {
        this.error.set(errorMessage(err, this.translate));
        this.loading.set(false);
        this.firstLoad.set(false);
      },
    });
  }

  readonly filteredItems = computed(() => {
    const term = this.search().trim().toLowerCase();
    const status = this.expenseFilter();
    const employee = this.employeeFilter();
    const scope = this.scopeFilter();
    return this.missions().filter(m =>
      (!term || (m.employeeName ?? '').toLowerCase().includes(term)
        || m.title.toLowerCase().includes(term)
        || destination(m).toLowerCase().includes(term))
      && (!status.length || status.includes(m.expenseStatus ?? NONE))
      && (!employee.length || employee.includes(String(m.employeeUserId)))
      && (!scope.length || scope.includes(m.scope)));
  });

  readonly totalElements = computed(() => this.filteredItems().length);
  readonly totalPages = computed(() => Math.ceil(this.totalElements() / this.pageSize()));
  readonly pagedItems = computed(() => {
    const start = this.currentPage() * this.pageSize();
    return this.filteredItems().slice(start, start + this.pageSize());
  });

  readonly stats = computed(() => {
    const all = this.missions();
    return {
      none:      all.filter(m => !m.expenseStatus).length,
      draft:     all.filter(m => m.expenseStatus === 'DRAFT').length,
      pending:   all.filter(m => m.expenseStatus === 'PENDING_FINANCE').length,
      validated: all.filter(m => m.expenseStatus === 'FINANCE_VALIDATED').length,
    };
  });

  private readonly locale = computed(() => localeOf(this.translate.currentLang()));

  readonly columns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return [
      { key: 'employee', label: t('MISSIONS.LIST.COL_EMPLOYEE'), type: 'avatar' },
      { key: 'destination', label: t('MISSIONS.LIST.COL_DESTINATION') },
      { key: 'scope', label: t('MISSIONS.LIST.COL_SCOPE') },
      { key: 'start', label: t('MISSIONS.LIST.COL_START') },
      { key: 'end', label: t('MISSIONS.LIST.COL_END') },
      { key: 'duration', label: t('MISSIONS.EXPENSES.COL_DURATION'), align: 'right' },
      { key: 'status', label: t('MISSIONS.EXPENSES.COL_STATUS'), type: 'badge' },
      { key: 'total', label: t('MISSIONS.EXPENSES.TOTAL'), align: 'right' },
      { key: 'currency', label: t('MISSIONS.EXPENSES.CURRENCY') },
      rowMenuColumn(),
    ];
  });

  readonly rows = computed<TableRow[]>(() => {
    this.translate.currentLang();
    const loc = this.locale();
    return this.pagedItems().map(m => ({
      employee: { name: m.employeeName ?? '—', initials: initialsOf(m.employeeName), avatar: missionPhoto(m), subtitle: m.title },
      destination: destination(m),
      scope: this.translate.instant(scopeKey(m.scope)),
      start: localeDate(m.startDate, loc),
      end: localeDate(m.endDate, loc),
      duration: String(m.durationDays),
      status: {
        label: this.translate.instant(expenseStatusKey(m.expenseStatus)),
        options: { variant: expenseStatusVariant(m.expenseStatus), size: 'sm', dot: true },
      } satisfies BadgeCell,
      total: m.expenseTotal === null || m.expenseTotal === undefined ? '—' : formatAmount(m.expenseTotal, null, loc),
      currency: m.expenseCurrency ?? '—',
      _source: m,
    }));
  });

  readonly config = computed<TableConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const mission = (row: TableRow) => row['_source'] as Mission;
    return {
      showHeader: false,
      hoverable: true,
      loading: this.loading(),
      skeletonRows: Math.min(this.pageSize(), 20),
      emptyMessage: t(this.filteredItems().length === 0 && this.missions().length > 0
        ? 'MISSIONS.LIST.EMPTY_FILTERED' : 'MISSIONS.EXPENSES.EMPTY'),
      rowId: (row) => mission(row).id,
      resizableColumns: true,
      showReset: false,
    };
  });

  /** Actions de ligne, regroupées dans le menu ⋮ de la colonne `_actions`. */
  readonly rowActions = computed<TableAction[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const mission = (row: TableRow) => row['_source'] as Mission;
    return [
      { id: 'enter', icon: 'add_card', tooltip: t('MISSIONS.EXPENSES.ENTER'),
        hidden: (row) => !!mission(row).expenseStatus,
        onClick: (row) => this.openEditor(mission(row)) },
      { id: 'modify', icon: 'edit_note', tooltip: t('MISSIONS.EXPENSES.MODIFY'),
        hidden: (row) => !mission(row).expenseStatus || mission(row).expenseStatus === 'PENDING_FINANCE',
        onClick: (row) => this.openEditor(mission(row)) },
      { id: 'consult', icon: 'visibility', tooltip: t('MISSIONS.EXPENSES.CONSULT'),
        hidden: (row) => mission(row).expenseStatus !== 'PENDING_FINANCE',
        onClick: (row) => this.openEditor(mission(row)) },
    ];
  });

  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return [
      {
        name: 'expense', label: t('MISSIONS.EXPENSES.COL_STATUS'), type: 'multiselect',
        placeholder: t('MISSIONS.LIST.FILTER_ALL'),
        options: [NONE, ...MISSION_EXPENSE_STATUSES].map(s => ({ value: s, label: t(expenseStatusKey(s === NONE ? null : s)) })),
      },
      {
        name: 'employee', label: t('MISSIONS.LIST.COL_EMPLOYEE'), type: 'multiselect', searchable: true,
        placeholder: t('MISSIONS.LIST.FILTERS.ALL_EMPLOYEES'),
        options: employeeOptions(this.missions()),
      },
      {
        name: 'scope', label: t('MISSIONS.LIST.COL_SCOPE'), type: 'multiselect',
        placeholder: t('MISSIONS.LIST.FILTERS.ALL_SCOPES'),
        options: MISSION_SCOPES.map(s => ({ value: s, label: t('MISSIONS.SCOPE.' + s) })),
      },
    ];
  });

  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return {
      title: t('MISSIONS.LIST.FILTERS.TITLE'),
      applyLabel: t('MISSIONS.LIST.FILTERS.APPLY'),
      cancelLabel: t('MISSIONS.LIST.FILTERS.CANCEL'),
      resetLabel: t('MISSIONS.LIST.FILTERS.RESET'),
      triggerLabel: t('MISSIONS.LIST.FILTERS.TRIGGER'),
      align: 'right',
      initialValues: {
        expense:  [...this.expenseFilter()],
        employee: [...this.employeeFilter()],
        scope:    [...this.scopeFilter()],
      },
    };
  });

  readonly viewOptions = computed<ToolbarToggleOption[]>(() => {
    this.translate.currentLang();
    return [
      { id: 'grid', icon: 'grid_view', tooltip: this.translate.instant('MISSIONS.LIST.VIEW_GRID') },
      { id: 'list', icon: 'view_list', tooltip: this.translate.instant('MISSIONS.LIST.VIEW_LIST') },
    ];
  });

  setView(mode: string): void {
    this.viewMode.set(mode as ViewMode);
  }

  onSearch(value: string): void {
    if (value === this.search()) return;
    this.search.set(value ?? '');
    this.currentPage.set(0);
  }

  applyFilters(result: FilterResult): void {
    this.expenseFilter.set(many(result['expense']));
    this.employeeFilter.set(many(result['employee']));
    this.scopeFilter.set(many(result['scope']));
    this.currentPage.set(0);
  }

  onPageChange(page: number): void {
    this.currentPage.set(page);
  }

  onPageSizeChange(size: number): void {
    this.pageSize.set(size);
    this.currentPage.set(0);
  }

  onRowClick(row: TableRow): void {
    this.openEditor(row['_source'] as Mission);
  }

  /** The list carries no lines: the editor gets the detail. */
  openEditor(m: Mission): void {
    this.svc.get(m.id).subscribe({
      next: full => this.editing.set(full),
      error: err => this.notify.error(errorMessage(err, this.translate)),
    });
  }

  /** The server's version replaces the row (the list keeps no detail-only fields). */
  onChanged(saved: Mission): void {
    this.missions.update(list => list.map(m => (m.id === saved.id
      ? { ...saved, expenseLines: null, changes: null, history: null }
      : m)));
  }

  onSubmitted(): void {
    this.editing.set(null);
  }
}

/** Valeurs d'un filtre multi-sélection (`daf-filter` peut aussi renvoyer une chaîne). */
function many(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string' && x !== '');
  return typeof v === 'string' && v !== '' ? [v] : [];
}
