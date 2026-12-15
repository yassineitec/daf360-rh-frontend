import { Component, computed, effect, inject, OnInit, signal, untracked, viewChild } from '@angular/core';
import { rememberPageState } from '../../core/page-state';
import { inHeaderPays, injectHeaderPays } from '../../core/header-pays';
import { catchError, of } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { UserStore } from '../../core/user.store';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';
import {
  ButtonComponent,
  FilterField,
  FilterResult,
  MetricCardComponent,
  MetricDelta,
  PageComponent,
  PageHeaderComponent,
  PageHeaderBadge,
  PaginationComponent,
  SearchToolbarComponent,
  SearchToolbarFilterConfig,
  ToolbarToggleOption,
} from '@khalilrebhiitec/daf360';

import { MissionService } from './mission.service';
import {
  Mission, MissionEligibleEmployee, MissionPayload, MissionScope, MissionStatus,
} from './mission.model';
import { MissionFormModalComponent } from './mission-form-modal.component';
import { MissionDetailDrawerComponent } from './mission-detail-drawer.component';
import { isOpenMission,
  employeeOptions, errorMessage, isActive, isLate, isUpcoming, matchesPeriod,
} from './mission-display';
import {
  MissionCardAction, MissionsCardsSectionComponent,
} from './sections/missions-cards-section.component';
import {
  MissionSort, MissionsTableSectionComponent, sortMissions,
} from './sections/missions-table-section.component';
import { ConfirmService } from '../../core/confirm.service';

const PAGE_SIZE = 10;
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

/**
 * Still awaiting a decision — what "en cours" means on this page. The complement of
 * missions-history's `CLOSED_STATUS_CODES`: once HR or Finance answers, the mission
 * belongs to the history screen instead.
 */
const OPEN_STATUS_CODES: MissionStatus[] = ['PENDING_VALIDATION', 'PENDING_HR', 'PENDING_FINANCE', 'APPROVED'];

type ViewMode = 'grid' | 'list';

const SCOPES: MissionScope[] = ['NATIONAL', 'INTERNATIONAL'];

/** Steps of the page guide, started from « Aide & guides »; `target` = a `data-guide` anchor. */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'waving_hand', titleKey: 'MISSIONS_GUIDE.LIST.WELCOME.TITLE', textKey: 'MISSIONS_GUIDE.LIST.WELCOME.TEXT' },
  { icon: 'add', titleKey: 'MISSIONS_GUIDE.LIST.NEW.TITLE', textKey: 'MISSIONS_GUIDE.LIST.NEW.TEXT', target: 'header' },
  { icon: 'monitoring', titleKey: 'MISSIONS_GUIDE.LIST.KPIS.TITLE', textKey: 'MISSIONS_GUIDE.LIST.KPIS.TEXT', target: 'kpis' },
  { icon: 'search', titleKey: 'MISSIONS_GUIDE.LIST.TOOLBAR.TITLE', textKey: 'MISSIONS_GUIDE.LIST.TOOLBAR.TEXT', target: 'toolbar' },
  { icon: 'flight_takeoff', titleKey: 'MISSIONS_GUIDE.LIST.ITEMS.TITLE', textKey: 'MISSIONS_GUIDE.LIST.ITEMS.TEXT', target: 'items' },
  { icon: 'help', titleKey: 'MISSIONS_GUIDE.LIST.END.TITLE', textKey: 'MISSIONS_GUIDE.LIST.END.TEXT' },
];

/**
 * `/rh/missions` — the manager's own missions, in the canonical list shape (§1):
 * `daf-page` + `daf-page-header` + the KPI row + `daf-search-toolbar` + one section per
 * view + `daf-pagination`. Same parts and same order as `/rh/it-provisioning` and
 * `/rh/onboarding`.
 *
 * The endpoint returns the whole list in one call, so the search, the status filter and
 * the paging are all client-side projections of `missions`. The list itself always drops
 * to `OPEN_STATUS_CODES` first — this page is "en cours", the mirror of missions-history's
 * closed set — and the status filter in the toolbar panel only narrows within that.
 *
 * All view state lives here and both sections are stateless input/output shells, which is
 * what makes flipping between cards and list lossless.
 *
 * Read-and-plan only: once submitted a mission belongs to RH's billeterie queue. The one
 * action left here is cancelling it while RH has not answered, which is exactly what
 * `MissionService#cancelByManager` allows.
 */
@Component({
  selector: 'rh-missions-list',
  standalone: true,
  imports: [
    ButtonComponent, MetricCardComponent, PageComponent, PageHeaderComponent,
    PaginationComponent, SearchToolbarComponent, MissionsCardsSectionComponent,
    MissionsTableSectionComponent, MissionFormModalComponent, MissionDetailDrawerComponent,
    TranslatePipe, PageGuideComponent,
  ],
  templateUrl: './missions-list.component.html',
})
export class MissionsListComponent implements OnInit {
  readonly guideSteps = GUIDE_STEPS;

  /** Table view only (undefined in cards view) — its `daf-data-table` goes to the toolbar's `[table]`. */
  readonly tableSection = viewChild(MissionsTableSectionComponent);

  private svc = inject(MissionService);
  private userStore = inject(UserStore);

  /** V154: the page opens with RH_VIEW_MISSIONS / RH_VIEW_ALL_MISSIONS too — planning stays RH_CREATE_MISSION. */
  readonly canCreate = computed(() => this.userStore.hasPermission('RH_CREATE_MISSION'));
  private confirm = inject(ConfirmService);
  private translate = inject(TranslateService);

  // ── Data ─────────────────────────────────────────────────────────────────
  /** Tout ce que renvoie le serveur : les missions créées par ce manager, tous pays. */
  private readonly allMissions = signal<Mission[]>([]);
  private readonly allEmployees = signal<MissionEligibleEmployee[]>([]);

  // ── Pays : les drapeaux cochés dans la navbar du shell ─────────────────────
  /**
   * `179,64` ; undefined = « Tous les pays ». Les missions, leurs indicateurs et les collaborateurs proposés dans « Nouvelle mission » ne gardent que les pays cochés. Filtrage dans le navigateur : la
   * liste arrive entière, et chaque mission porte le pays de son collaborateur.
   */
  readonly pays = injectHeaderPays();

  /** Les missions des pays cochés — tout le reste de la page en dérive. */
  readonly missions = computed(() => {
    const pays = this.pays();
    return this.allMissions().filter(m => inHeaderPays(pays, m.paysId));
  });
  /** Les collaborateurs du périmètre pays du rôle, réduits aux pays cochés. */
  readonly employees = computed(() => {
    const pays = this.pays();
    return this.allEmployees().filter(e => inHeaderPays(pays, e.paysId));
  });

  /**
   * Changement de drapeaux = retour à la page 1 (les projections suivent d'elles-mêmes).
   * Seulement sur un VRAI changement : le premier passage ne doit pas écraser la page
   * restaurée par `rememberPageState`.
   */
  private shownPays = this.pays();
  private readonly followHeaderPays = effect(() => {
    const pays = this.pays();
    untracked(() => {
      if (pays === this.shownPays) return;
      this.shownPays = pays;
      this.currentPage.set(0);
    });
  });
  /** Whole-page skeleton — first load only (§5). */
  readonly firstLoad = signal(true);
  /** Every refresh after that — skeletons inside the affected section only. */
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  // ── View state ───────────────────────────────────────────────────────────
  readonly viewMode = signal<ViewMode>('grid');
  readonly search = signal('');
  readonly statusFilter = signal('');
  /** Employee user id as a string ('' = everyone) — the panel's select value. */
  readonly employeeFilter = signal('');
  /** `NATIONAL` / `INTERNATIONAL`, or '' = both. */
  readonly scopeFilter = signal('');
  /** Picked period (one day or [from, to]) — keeps missions overlapping it. */
  readonly periodFilter = signal<Date[] | null>(null);
  readonly currentPage = signal(0);
  readonly pageSize = signal(PAGE_SIZE);
  readonly pageSizeOptions = PAGE_SIZE_OPTIONS;

  // ── Dialogs ──────────────────────────────────────────────────────────────
  readonly showForm = signal(false);
  readonly submitting = signal(false);
  readonly formError = signal<string | null>(null);
  readonly selected = signal<Mission | null>(null);

  ngOnInit(): void {
    this.load();
    // The eligible employees, fetched once: everyone in the role's country scope (not the
    // org chart below the caller); it does not change while they are on the page.
    // Only a planner may call it (RH_CREATE_MISSION) — a viewer has no form to fill.
    if (!this.canCreate()) return;
    this.svc.eligibleEmployees()
      .pipe(catchError(() => of([] as MissionEligibleEmployee[])))
      .subscribe(list => this.allEmployees.set(list));
  }

  load(): void {
    if (!this.firstLoad()) this.loading.set(true);
    this.error.set(null);
    this.svc.listMine().subscribe({
      next: list => {
        this.allMissions.set(list);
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

  // ── Projections ──────────────────────────────────────────────────────────
  readonly filteredItems = computed(() => {
    const term = this.search().trim().toLowerCase();
    const status = this.statusFilter();
    const employee = this.employeeFilter();
    const scope = this.scopeFilter();
    const period = this.periodFilter();
    return this.openMissions().filter(m => {
      const matchesTerm = !term
        || (m.employeeName ?? '').toLowerCase().includes(term)
        || m.title.toLowerCase().includes(term)
        || m.city.toLowerCase().includes(term)
        || (m.countryLabel ?? '').toLowerCase().includes(term);
      return matchesTerm
        && (!status || m.status === status)
        && (!employee || String(m.employeeUserId) === employee)
        && (!scope || m.scope === scope)
        && matchesPeriod(m, period);
    });
  });

  /** What this page lists before any filter — also the source of the panel's options. */
  private readonly openMissions = computed(() =>
    this.missions().filter(m => isOpenMission(m)));

  /** Table header sort — applied to the whole filtered set, before paging. Kept across views. */
  readonly sort = signal<MissionSort | null>(null);

  /** Recherche, filtres, tri, page et vue gardés en changeant de page RH. */
  private readonly memory = rememberPageState('missions.list', {
    viewMode: this.viewMode, search: this.search, statusFilter: this.statusFilter,
    employeeFilter: this.employeeFilter, scopeFilter: this.scopeFilter,
    periodFilter: this.periodFilter, currentPage: this.currentPage, pageSize: this.pageSize,
    sort: this.sort,
  });
  readonly sortedItems = computed(() => sortMissions(this.filteredItems(), this.sort()));

  readonly totalElements = computed(() => this.filteredItems().length);
  readonly totalPages = computed(() => Math.ceil(this.totalElements() / this.pageSize()));

  readonly pagedItems = computed(() => {
    const start = this.currentPage() * this.pageSize();
    return this.sortedItems().slice(start, start + this.pageSize());
  });

  /**
   * The empty state is one message, but it must not claim the list is empty when it is a
   * filter that emptied it — the two are different statements.
   */
  readonly emptyMessage = computed(() => {
    this.translate.currentLang();
    const filtered = !!this.search().trim() || !!this.statusFilter() || !!this.employeeFilter()
      || !!this.scopeFilter() || !!this.periodFilter();
    return this.translate.instant(filtered
      ? 'MISSIONS.LIST.EMPTY_FILTERED'
      : 'MISSIONS.LIST.EMPTY');
  });

  // ── KPIs ─────────────────────────────────────────────────────────────────
  readonly stats = computed(() => {
    const all = this.missions();
    return {
      pendingHr:      all.filter(m => m.status === 'PENDING_HR').length,
      pendingFinance: all.filter(m => m.status === 'PENDING_FINANCE').length,
      upcoming:       all.filter(m => isUpcoming(m)).length,
      late:           all.filter(m => isLate(m)).length,
    };
  });

  readonly headerBadges = computed<PageHeaderBadge[]>(() => {
    const active = this.missions().filter(m => isActive(m.status)).length;
    return active > 0 ? [{ label: String(active), variant: 'teal', pill: true }] : [];
  });

  /** Deltas are translated — a hardcoded English string on a French page is the drift. */
  readonly pendingDelta = computed<MetricDelta | null>(() => {
    this.translate.currentLang();
    const asks = this.missions().filter(m => m.pendingChangeRequest).length;
    if (asks === 0) return null;
    return {
      value: this.translate.instant('MISSIONS.KPI.DELTA_ASKS', { count: asks }),
      direction: 'neutral',
    };
  });

  readonly upcomingDelta = computed<MetricDelta | null>(() => {
    this.translate.currentLang();
    const total = this.missions().length;
    if (total === 0) return null;
    const rate = Math.round((this.missions().filter(m => m.status === 'APPROVED').length / total) * 100);
    return {
      value: this.translate.instant('MISSIONS.KPI.DELTA_APPROVED', { pct: rate }),
      direction: rate >= 70 ? 'up' : rate >= 40 ? 'neutral' : 'down',
    };
  });

  readonly lateDelta = computed<MetricDelta | null>(() => {
    this.translate.currentLang();
    const late = this.stats().late;
    if (late === 0) return null;
    return {
      value: this.translate.instant('MISSIONS.KPI.DELTA_LATE', { count: late }),
      direction: 'down',
    };
  });

  // ── Toolbar ──────────────────────────────────────────────────────────────
  /** The status dropdown belongs INSIDE the filter panel, not loose beside the search. */
  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return [
      {
        name: 'status',
        label: t('MISSIONS.LIST.COL_STATUS'),
        type: 'select',
        placeholder: t('MISSIONS.LIST.FILTER_ALL'),
        options: OPEN_STATUS_CODES.map(code => ({
          value: code,
          label: t('MISSIONS.STATUS.' + code),
        })),
      },
      {
        name: 'employee',
        label: t('MISSIONS.LIST.COL_EMPLOYEE'),
        type: 'select',
        searchable: true,
        placeholder: t('MISSIONS.LIST.FILTERS.ALL_EMPLOYEES'),
        options: employeeOptions(this.openMissions()),
      },
      {
        name: 'scope',
        label: t('MISSIONS.LIST.FILTERS.SCOPE'),
        type: 'select',
        placeholder: t('MISSIONS.LIST.FILTERS.ALL_SCOPES'),
        options: SCOPES.map(s => ({ value: s, label: t('MISSIONS.SCOPE.' + s) })),
      },
      {
        name: 'period',
        label: t('MISSIONS.LIST.COL_PERIOD'),
        type: 'daterange',
      },
    ];
  });

  /**
   * `initialValues` is a seed read once on first open, and a `select` needs the panel's
   * internal shape — a `string[]`, not a bare string (§10b).
   */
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
        status:   this.statusFilter()   ? [this.statusFilter()]   : [],
        employee: this.employeeFilter() ? [this.employeeFilter()] : [],
        scope:    this.scopeFilter()    ? [this.scopeFilter()]    : [],
        period:   this.periodFilter(),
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

  // ── Handlers ─────────────────────────────────────────────────────────────
  onSearch(value: string): void {
    if (value === this.search()) return;   // daf-search-toolbar re-emits on blur
    this.search.set(value ?? '');
    this.currentPage.set(0);
  }

  applyFilters(result: FilterResult): void {
    const str = (key: string) => typeof result[key] === 'string' ? result[key] as string : '';
    const period = result['period'];
    this.statusFilter.set(str('status'));
    this.employeeFilter.set(str('employee'));
    this.scopeFilter.set(str('scope'));
    this.periodFilter.set(Array.isArray(period) && period.length ? period as Date[] : null);
    this.currentPage.set(0);
  }

  setView(mode: string): void {
    this.viewMode.set(mode as ViewMode);
  }

  /** A new order makes the current page meaningless — back to the first one. */
  onSortChange(sort: MissionSort | null): void {
    this.sort.set(sort);
    this.currentPage.set(0);
  }

  onPageChange(page: number): void {
    this.currentPage.set(page);
  }

  /** `pageSizeChange` fires alone — the page decides to go back to page 0 (§7). */
  onPageSizeChange(size: number): void {
    this.pageSize.set(size);
    this.currentPage.set(0);
  }

  openForm(): void {
    this.formError.set(null);
    this.showForm.set(true);
  }

  closeForm(): void {
    this.showForm.set(false);
    this.formError.set(null);
  }

  openDetail(id: number): void {
    const row = this.missions().find(m => m.id === id) ?? null;
    // Refetched rather than shown from the list row: the detail needs the history, which
    // the list endpoint deliberately does not carry.
    this.svc.get(id)
      .pipe(catchError(() => of(row)))
      .subscribe(full => this.selected.set(full));
  }

  onCardAction(event: { mission: Mission; action: MissionCardAction }): void {
    if (event.action === 'cancel') void this.cancel(event.mission);
    else this.openDetail(event.mission.id);
  }

  create(payload: MissionPayload): void {
    this.submitting.set(true);
    this.formError.set(null);
    this.svc.create(payload).subscribe({
      next: () => {
        this.submitting.set(false);
        this.showForm.set(false);
        this.load();
      },
      // The modal keeps what was typed — the overlap and missing-country cases are both
      // 4xx the user can fix in place.
      error: err => {
        this.submitting.set(false);
        this.formError.set(errorMessage(err, this.translate));
      },
    });
  }

  private async cancel(mission: Mission): Promise<void> {
    const ok = await this.confirm.ask({
      title: this.translate.instant('MISSIONS.LIST.CANCEL_CONFIRM_TITLE'),
      message: this.translate.instant('MISSIONS.LIST.CANCEL_CONFIRM', { title: mission.title }),
      confirmLabel: this.translate.instant('MISSIONS.LIST.CANCEL'),
      cancelLabel: this.translate.instant('MISSIONS.COMMON.BACK'),
      icon: 'cancel',
    });
    if (!ok) return;
    this.svc.cancel(mission.id, this.translate.instant('MISSIONS.LIST.CANCELLED_BY_MANAGER'))
      .subscribe({
        next: () => this.load(),
        error: err => this.error.set(errorMessage(err, this.translate)),
      });
  }
}
