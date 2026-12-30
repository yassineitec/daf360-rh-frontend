import { ExcelExportButtonComponent } from '../../shared/excel-export-button.component';
import { saveBlob } from '../../shared/utils/file-download.utils';
import { missionExportRequest } from './mission-export';
import { Component, computed, effect, inject, OnInit, signal, untracked, viewChild } from '@angular/core';
import { catchError, of, Subscription } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  FilterField,
  FilterResult,
  MetricCardComponent,
  PageComponent,
  PageHeaderComponent,
  PaginationComponent,
  SearchToolbarComponent,
  SearchToolbarFilterConfig,
  ToolbarToggleOption,
} from '@khalilrebhiitec/daf360';

import { rememberPageState } from '../../core/page-state';
import { injectHeaderPays } from '../../core/header-pays';
import { NotificationService } from '../../core/notification.service';
import { UserStore } from '../../core/user.store';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';
import { MissionService } from './mission.service';
import {
  Mission, MissionEligibleEmployee, MissionPaysOption, MissionStatus, MISSION_SCOPES, MISSION_STATUSES,
} from './mission.model';
import { MISSION_PERMS } from './mission-access';
import { MissionDetailDrawerComponent } from './mission-detail-drawer.component';
import { employeeOptions, errorMessage, matchesPeriod } from './mission-display';
import { MissionsCardsSectionComponent } from './sections/missions-cards-section.component';
import { MissionSort, MissionsTableSectionComponent, sortMissions } from './sections/missions-table-section.component';
import { NoticeComponent } from '../../shared/notice.component';

const PAGE_SIZE = 10;
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

type ViewMode = 'grid' | 'list';

const GUIDE_STEPS: GuideStep[] = [
  { icon: 'waving_hand', titleKey: 'MISSIONS_GUIDE.HISTORY.WELCOME.TITLE', textKey: 'MISSIONS_GUIDE.HISTORY.WELCOME.TEXT' },
  { icon: 'monitoring', titleKey: 'MISSIONS_GUIDE.HISTORY.KPIS.TITLE', textKey: 'MISSIONS_GUIDE.HISTORY.KPIS.TEXT', target: 'kpis' },
  { icon: 'search', titleKey: 'MISSIONS_GUIDE.HISTORY.TOOLBAR.TITLE', textKey: 'MISSIONS_GUIDE.HISTORY.TOOLBAR.TEXT', target: 'toolbar' },
  { icon: 'history', titleKey: 'MISSIONS_GUIDE.HISTORY.ITEMS.TITLE', textKey: 'MISSIONS_GUIDE.HISTORY.ITEMS.TEXT', target: 'items' },
  { icon: 'help', titleKey: 'MISSIONS_GUIDE.HISTORY.END.TITLE', textKey: 'MISSIONS_GUIDE.HISTORY.END.TEXT' },
];

/**
 * `/rh/missions/historique` — « Historique des missions » (§4): every mission of the
 * caller's perimeter, all statuses, with who created and who decided. Read-only: no
 * action on the cards / rows, and the drawer shows the full timeline (statuses + field
 * changes, old → new value).
 */
@Component({
  selector: 'rh-missions-history',
  standalone: true,
  imports: [
    ExcelExportButtonComponent,
    NoticeComponent, MetricCardComponent, PageComponent, PageHeaderComponent, PaginationComponent,
    SearchToolbarComponent, MissionsCardsSectionComponent, MissionsTableSectionComponent,
    MissionDetailDrawerComponent, TranslatePipe, PageGuideComponent,
  ],
  templateUrl: './missions-history.component.html',
})
export class MissionsHistoryComponent implements OnInit {
  readonly guideSteps = GUIDE_STEPS;
  readonly tableSection = viewChild(MissionsTableSectionComponent);

  private svc = inject(MissionService);
  private translate = inject(TranslateService);
  private notify = inject(NotificationService);

  /** Excel export in progress: the button's spinner, and a guard against a double click. */
  readonly exporting = signal(false);

  /** Every mission the screen lists (filters, search, sort; all pages) as an Excel file. */
  exportExcel(): void {
    const items = this.sortedItems();
    if (!items.length || this.exporting()) return;
    const request = missionExportRequest('history', items, k => this.translate.instant(k));
    this.exporting.set(true);
    this.svc.exportXlsx(request).subscribe({
      next: blob => { saveBlob(blob, request.fileName); this.exporting.set(false); },
      error: () => {
        this.exporting.set(false);
        this.notify.error(this.translate.instant('COMMON.exportError'));
      },
    });
  }
  private userStore = inject(UserStore);

  readonly missions = signal<Mission[]>([]);
  readonly pays = signal<MissionPaysOption[]>([]);
  /** Names for the « Collaborateur » changes of the timeline (when the caller may read the list). */
  readonly employees = signal<MissionEligibleEmployee[]>([]);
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

  readonly viewMode = signal<ViewMode>('grid');
  readonly search = signal('');
  readonly statusFilter = signal<string[]>([]);
  readonly periodFilter = signal<Date[] | null>(null);
  readonly employeeFilter = signal<string[]>([]);
  readonly scopeFilter = signal<string[]>([]);
  readonly currentPage = signal(0);
  readonly pageSize = signal(PAGE_SIZE);
  readonly pageSizeOptions = PAGE_SIZE_OPTIONS;
  readonly sort = signal<MissionSort | null>(null);

  private readonly memory = rememberPageState('missions.history', {
    viewMode: this.viewMode, search: this.search, statusFilter: this.statusFilter,
    employeeFilter: this.employeeFilter, scopeFilter: this.scopeFilter,
    periodFilter: this.periodFilter, currentPage: this.currentPage, pageSize: this.pageSize,
    sort: this.sort,
  });

  readonly selected = signal<Mission | null>(null);

  ngOnInit(): void {
    if (!Array.isArray(this.statusFilter())) this.statusFilter.set([]);
    // Un état mémorisé avant la multi-sélection peut contenir une chaîne.
    this.employeeFilter.set(many(this.employeeFilter()));
    this.scopeFilter.set(many(this.scopeFilter()));
    this.load();
    this.svc.paysOptions().pipe(catchError(() => of([] as MissionPaysOption[])))
      .subscribe(list => this.pays.set(list));
    if (this.userStore.hasPermission(MISSION_PERMS.CREATE) || this.userStore.hasPermission(MISSION_PERMS.EDIT)) {
      this.svc.eligibleEmployees().pipe(catchError(() => of([] as MissionEligibleEmployee[])))
        .subscribe(list => this.employees.set(list));
    }
  }

  private listSub?: Subscription;

  /** Every status (§4) — the status filter is a client-side projection. */
  load(): void {
    if (!this.firstLoad()) this.loading.set(true);
    this.error.set(null);
    this.listSub?.unsubscribe();
    this.listSub = this.svc.list({ paysId: this.headerPays() }).subscribe({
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
    const statuses = this.statusFilter();
    const period = this.periodFilter();
    const employee = this.employeeFilter();
    const scope = this.scopeFilter();
    return this.missions().filter(m => {
      const matchesTerm = !term
        || (m.employeeName ?? '').toLowerCase().includes(term)
        || m.title.toLowerCase().includes(term)
        || (m.destinationLabel ?? m.city).toLowerCase().includes(term);
      return matchesTerm
        && (!statuses.length || statuses.includes(m.status))
        && matchesPeriod(m, period)
        && (!employee.length || employee.includes(String(m.employeeUserId)))
        && (!scope.length || scope.includes(m.scope));
    });
  });

  readonly sortedItems = computed(() => sortMissions(this.filteredItems(), this.sort()));
  readonly totalElements = computed(() => this.filteredItems().length);
  readonly totalPages = computed(() => Math.ceil(this.totalElements() / this.pageSize()));
  readonly pagedItems = computed(() => {
    const start = this.currentPage() * this.pageSize();
    return this.sortedItems().slice(start, start + this.pageSize());
  });

  readonly emptyMessage = computed(() => {
    this.translate.currentLang();
    const filtered = !!this.search().trim() || this.statusFilter().length > 0 || !!this.periodFilter()
      || this.employeeFilter().length > 0 || this.scopeFilter().length > 0;
    return this.translate.instant(filtered ? 'MISSIONS.LIST.EMPTY_FILTERED' : 'MISSIONS.HISTORY.EMPTY');
  });

  readonly stats = computed(() => {
    const all = this.missions();
    const count = (s: MissionStatus) => all.filter(m => m.status === s).length;
    return { total: all.length, validated: count('VALIDATED'), completed: count('COMPLETED'), refused: count('REFUSED') };
  });

  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return [
      {
        name: 'status', label: t('MISSIONS.LIST.COL_STATUS'), type: 'multiselect',
        placeholder: t('MISSIONS.LIST.FILTER_ALL'),
        options: MISSION_STATUSES.map(code => ({ value: code, label: t('MISSIONS.STATUS.' + code) })),
      },
      { name: 'period', label: t('MISSIONS.LIST.COL_PERIOD'), type: 'daterange' },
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
        status: [...this.statusFilter()],
        period: this.periodFilter(),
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

  onSearch(value: string): void {
    if (value === this.search()) return;
    this.search.set(value ?? '');
    this.currentPage.set(0);
  }

  applyFilters(result: FilterResult): void {
    const rawStatus = result['status'];
    const period = result['period'];
    this.statusFilter.set((Array.isArray(rawStatus) ? rawStatus : rawStatus ? [rawStatus] : [])
      .filter((s): s is string => typeof s === 'string'));
    this.periodFilter.set(Array.isArray(period) && period.length ? period as Date[] : null);
    this.employeeFilter.set(many(result['employee']));
    this.scopeFilter.set(many(result['scope']));
    this.currentPage.set(0);
  }

  setView(mode: string): void {
    this.viewMode.set(mode as ViewMode);
  }

  onSortChange(sort: MissionSort | null): void {
    this.sort.set(sort);
    this.currentPage.set(0);
  }

  onPageChange(page: number): void {
    this.currentPage.set(page);
  }

  onPageSizeChange(size: number): void {
    this.pageSize.set(size);
    this.currentPage.set(0);
  }

  openDetail(id: number): void {
    const row = this.missions().find(m => m.id === id) ?? null;
    this.svc.get(id).subscribe({
      next: full => this.selected.set(full),
      error: err => {
        if (row) this.selected.set(row);
        else this.notify.error(errorMessage(err, this.translate));
      },
    });
  }
}

/** Valeurs d'un filtre multi-sélection (`daf-filter` peut aussi renvoyer une chaîne). */
function many(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string' && x !== '');
  return typeof v === 'string' && v !== '' ? [v] : [];
}
