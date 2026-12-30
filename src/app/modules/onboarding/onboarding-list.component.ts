import { Component, OnInit, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { injectHeaderPays } from '../../core/header-pays';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';
import { catchError, of } from 'rxjs';
import {
  FilterField,
  FilterResult,
  MetricCardComponent,
  MetricDelta,
  PageComponent,
  PageHeaderComponent,
  PaginationComponent,
  SearchToolbarComponent,
  SearchToolbarFilterConfig,
  TabItem,
  BreadcrumbItem,
  TabsComponent,
  ToolbarToggleOption,
  tabParam,
} from '@khalilrebhiitec/daf360';
import { LifecycleHistoryTableComponent } from '../../shared/history/lifecycle-history-table.component';
import { HistoryEntry, HistoryLabels } from '../../shared/history/history.model';
import { candidateAvatar } from '../candidates/candidate-display';

import { OnboardingService } from './onboarding.service';
import { CandidateOnboardingStatus, OnboardingKpiStats, OnboardingListItem } from './onboarding.model';
import { OnboardingCardsSectionComponent } from './sections/onboarding-cards-section.component';
import { OnboardingSort, OnboardingTableSectionComponent } from './sections/onboarding-table-section.component';
import { OnboardingListStateService } from './onboarding-list-state.service';

const PAGE_SIZE = 10;
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

/** The two statuses a file can carry while it waits for onboarding. */
const STATUS_CODES: CandidateOnboardingStatus[] = ['IT_IN_PROGRESS', 'EMAIL_RECEIVED', 'HR_IN_PROGRESS'];

type ViewMode = 'grid' | 'list';

/** Draft filter: the wizard already started (a draft is saved) or not yet opened. */
type DraftFilter = '' | 'WITH_DRAFT' | 'NO_DRAFT';
const DRAFT_CODES: Exclude<DraftFilter, ''>[] = ['WITH_DRAFT', 'NO_DRAFT'];

/** Workflow order of the IT provisioning status, for the "Statut IT" sort. */
const IT_STATUS_ORDER = ['PENDING', 'IN_PROGRESS', 'EMAIL_CREATED', 'COMPLETED'];

/** What each table column sorts on — keyed by the table's column keys. */
const SORT_VALUE: Record<string, (r: OnboardingListItem) => string | number | null> = {
  employe:           r => r.candidateFullName,
  ms365Email:        r => r.ms365Email || null,
  itStatus:          r => { const i = IT_STATUS_ORDER.indexOf(r.itProvisioningStatus); return i < 0 ? null : i; },
  expectedStartDate: r => r.expectedStartDate?.slice(0, 10) || null, // ISO: string order = date order
  status:            r => STATUS_CODES.indexOf(r.candidateStatus),   // workflow order, not the label
  maj:               r => r.draftSavedAt ?? r.ms365EmailCreatedAt ?? null, // same rule as lastUpdated()
};

/**
 * Sorts the whole filtered list (the table is `manualSort`, see its section).
 * Missing values sort last in both directions, like the library's own comparator.
 */
function sortOnboarding(items: OnboardingListItem[], sort: OnboardingSort | null): OnboardingListItem[] {
  const value = sort && SORT_VALUE[sort.key];
  if (!sort || !value) return items;
  const sign = sort.dir === 'asc' ? 1 : -1;
  return [...items].sort((a, b) => {
    const va = value(a), vb = value(b);
    if (va === null || vb === null) return va === vb ? 0 : va === null ? 1 : -1;
    const cmp = typeof va === 'number' && typeof vb === 'number'
      ? va - vb
      : String(va).localeCompare(String(vb), undefined, { sensitivity: 'base', numeric: true });
    return cmp * sign;
  });
}

/** Valeurs d'un multiselect de `daf-filter` : un tableau, parfois une chaîne seule. */
function many(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string' && x !== '');
  return typeof v === 'string' && v !== '' ? [v] : [];
}

/** Local calendar day as `yyyy-MM-dd` — `toISOString()` would shift it to UTC. */
function toIsoDay(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Steps of the page guide, started from « Aide & guides »; `target` = a `data-guide` anchor. */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'waving_hand', titleKey: 'ONBOARDING_GUIDE.LIST.WELCOME.TITLE', textKey: 'ONBOARDING_GUIDE.LIST.WELCOME.TEXT' },
  { icon: 'monitoring', titleKey: 'ONBOARDING_GUIDE.LIST.KPIS.TITLE', textKey: 'ONBOARDING_GUIDE.LIST.KPIS.TEXT', target: 'kpis' },
  { icon: 'search', titleKey: 'ONBOARDING_GUIDE.LIST.TOOLBAR.TITLE', textKey: 'ONBOARDING_GUIDE.LIST.TOOLBAR.TEXT', target: 'toolbar' },
  { icon: 'person_add', titleKey: 'ONBOARDING_GUIDE.LIST.ITEMS.TITLE', textKey: 'ONBOARDING_GUIDE.LIST.ITEMS.TEXT', target: 'items' },
  { icon: 'help', titleKey: 'ONBOARDING_GUIDE.LIST.END.TITLE', textKey: 'ONBOARDING_GUIDE.LIST.END.TEXT' },
];

/**
 * /rh/onboarding — canonical page shape (UI-PLAYBOOK §1): `daf-page` +
 * `daf-page-header` + the KPI row + `daf-search-toolbar` + one section per view +
 * `daf-pagination`.
 *
 * The endpoint returns the whole pending list in one call, so search, the status
 * filter, the table sort and paging are all client-side projections of `items`.
 *
 * All view state lives here and both sections are stateless input/output shells,
 * which is what makes flipping between cards and list lossless.
 */
@Component({
  selector: 'app-onboarding-list',
  standalone: true,
  imports: [
    MetricCardComponent,
    PageComponent,
    PageHeaderComponent,
    PaginationComponent,
    SearchToolbarComponent,
    TabsComponent,
    LifecycleHistoryTableComponent,
    OnboardingCardsSectionComponent,
    OnboardingTableSectionComponent,
    PageGuideComponent,
    TranslatePipe,
  ],
  templateUrl: './onboarding-list.component.html',
})
export class OnboardingListComponent implements OnInit {
  readonly guideSteps = GUIDE_STEPS;

  /** Table view only (undefined in cards view) — its `daf-data-table` goes to the toolbar's `[table]`. */
  readonly tableSection = viewChild(OnboardingTableSectionComponent);

  private service   = inject(OnboardingService);
  private router    = inject(Router);
  private route     = inject(ActivatedRoute);
  private translate = inject(TranslateService);

  // ── Data ───────────────────────────────────────────────────────────────────
  readonly items    = signal<OnboardingListItem[]>([]);
  readonly kpiStats = signal<OnboardingKpiStats | null>(null);
  /** Whole-page skeleton — first load only (UI-PLAYBOOK §5). */
  readonly firstLoad = signal(true);
  /** Every refresh after that — skeletons inside the affected section only. */
  readonly loading = signal(false);
  readonly error   = signal<string | null>(null);

  // ── Tabs ───────────────────────────────────────────────────────────────────
  /** « Dossiers » (the files in progress) | « Historique » — in the URL (?tab=history). */
  readonly activeTab = tabParam<'files' | 'history'>(['files', 'history'], 'files');

  readonly tabs = computed<TabItem[]>(() => {
    this.translate.currentLang();
    return [
      { id: 'files',   label: this.translate.instant('ONBOARDING.LIST.TAB_FILES'), icon: 'person_add' },
      { id: 'history', label: this.translate.instant('HISTORY.TAB'),              icon: 'history' },
    ];
  });

  /** Onboarding › onglet actif. The title crumb carries no link: the lib renders it as a
   *  button and onCrumb() goes back to the first tab. */
  readonly breadcrumbs = computed<BreadcrumbItem[]>(() => {
    const tab = this.tabs().find(t => t.id === this.activeTab());
    return [
      { label: this.translate.instant('ONBOARDING.LIST.TITLE') },
      ...(tab ? [{ label: tab.label }] : []),
    ];
  });

  onCrumb(crumb: BreadcrumbItem): void {
    if (!crumb.link) this.activeTab.set('files');
  }

  /** The onboarding lines for the shared history table. */
  /** Rebuilt when the navbar flags change: the history table then reloads those countries. */
  readonly historySource = computed(() => {
    const pays = this.pays();
    return (from: string | null, to: string | null) => this.service.getHistory(from, to, pays);
  });

  readonly historyAvatar = (e: HistoryEntry) => candidateAvatar(e.subjectGender);

  /** The labels of the onboarding lines — the candidate history's own (same log codes). */
  readonly historyLabels: HistoryLabels = {
    subject:  () => this.translate.instant('HISTORY.COL_PERSON'),
    subtitle: () => this.translate.instant('CANDIDATES.HISTORY.COL_POSITION'),
    action:   e => this.tr('CANDIDATES.HISTORY.ACTION.' + e.action, e.action),
    category: c => this.tr('CANDIDATES.HISTORY.CATEGORY.' + c, c),
    status:   c => this.tr('CANDIDATES.HISTORY.STATUS.' + c, this.tr('CANDIDATES.STATUS.' + c, c)),
    detailPrefix: 'CANDIDATES.HISTORY.DETAIL.',
  };

  /** A history line opens the candidate's onboarding file. */
  openHistory(e: HistoryEntry): void {
    this.router.navigate(['/rh/onboarding', e.subjectId]);
  }

  private tr(key: string, fallback: string): string {
    const v = this.translate.instant(key);
    return v && v !== key ? v : fallback;
  }

  // ── View state ─────────────────────────────────────────────────────────────
  readonly viewMode     = signal<ViewMode>('grid');
  readonly search       = signal('');
  /** Statuts cochés dans le panneau (multi-sélection) ; vide = tous. */
  readonly statusFilter = signal<string[]>([]);
  readonly draftFilter  = signal<DraftFilter>('');
  /** Expected-start-date range from the panel: one day or [from, to]; null = no bound. */
  readonly startRange   = signal<Date[] | null>(null);
  /** Only files whose expected start date is already past — the employee is waiting. */
  readonly startPassedOnly = signal(false);
  readonly currentPage  = signal(0);
  readonly pageSize     = signal(PAGE_SIZE);
  readonly pageSizeOptions = PAGE_SIZE_OPTIONS;

  readonly filteredItems = computed(() => {
    const term   = this.search().trim().toLowerCase();
    const status = this.statusFilter();
    const draft  = this.draftFilter();
    const range  = this.startRange();
    const from = range?.[0] ? toIsoDay(range[0]) : null;
    const to   = range?.[0] ? toIsoDay(range[1] ?? range[0]) : null; // one day = one-day range
    const today = toIsoDay(new Date());
    const startPassedOnly = this.startPassedOnly();
    return this.items().filter(r => {
      const matchesTerm = !term
        || r.candidateFullName.toLowerCase().includes(term)
        || (r.ms365Email ?? '').toLowerCase().includes(term)
        || (r.appliedPosition ?? '').toLowerCase().includes(term);
      // `expectedStartDate` is an ISO date, so string comparison is date order.
      const start = r.expectedStartDate?.slice(0, 10) ?? null;
      return matchesTerm
        && (!status.length || status.includes(r.candidateStatus))
        && (!draft || (draft === 'WITH_DRAFT') === !!r.hasDraft)
        && (!from || (!!start && start >= from && start <= to!))
        && (!startPassedOnly || (!!start && start < today));
    });
  });

  // ── Pays : les drapeaux cochés dans la navbar du shell ─────────────────────
  // Ils remplacent l'ancien filtre « Entité » du panneau (2026-11-23) : la liste et les
  // indicateurs sont filtrés côté serveur, dans le périmètre du rôle.
  /** `179,64` ; undefined = « Tous les pays » (tout le périmètre du rôle). */
  readonly pays = injectHeaderPays();
  /** Pays des données affichées — ne recharger que sur un VRAI changement de drapeaux. */
  private loadedPays: string | undefined;
  /** Incrémenté à chaque chargement : une réponse lente d'une sélection précédente est ignorée. */
  private loadSeq = 0;

  /** Changement de drapeaux = page 1, liste et indicateurs rechargés. */
  private readonly followHeaderPays = effect(() => {
    const pays = this.pays();
    untracked(() => {
      if (pays === this.loadedPays) return;
      this.loadedPays = pays;
      this.currentPage.set(0);
      this.load();
    });
  });

  /** Table header sort — applied to the whole filtered set, before paging. Kept across views. */
  readonly sort = signal<OnboardingSort | null>(null);
  readonly sortedItems = computed(() => sortOnboarding(this.filteredItems(), this.sort()));

  readonly totalElements = computed(() => this.filteredItems().length);
  readonly totalPages    = computed(() => Math.ceil(this.totalElements() / this.pageSize()));

  readonly pagedItems = computed(() => {
    const start = this.currentPage() * this.pageSize();
    return this.sortedItems().slice(start, start + this.pageSize());
  });

  // ── Mémoire de la liste ────────────────────────────────────────────────────
  private listState = inject(OnboardingListStateService);

  /**
   * Chaque changement de vue, de recherche, de filtre, de tri ou de page est mémorisé,
   * pour que le retour depuis l'assistant d'un candidat retrouve la liste telle qu'on
   * l'a quittée. Le premier passage a lieu après `ngOnInit`, donc après la restauration :
   * il réécrit l'état restauré, sans l'écraser par des valeurs vides.
   */
  private readonly persistState = effect(() => {
    this.listState.save({
      viewMode:        this.viewMode(),
      search:          this.search(),
      statusFilter:    this.statusFilter(),
      draftFilter:     this.draftFilter(),
      startRange:      this.startRange(),
      startPassedOnly: this.startPassedOnly(),
      sort:            this.sort(),
      page:            this.currentPage(),
      pageSize:        this.pageSize(),
    });
  });

  /** Avant le premier rendu : `daf-filter` ne lit `initialValues` qu'une fois. */
  private restoreState(): void {
    const s = this.listState.restore();
    if (!s) return;
    this.viewMode.set(s.viewMode);
    this.search.set(s.search);
    this.statusFilter.set(many(s.statusFilter)); // un ancien état peut contenir une chaîne seule
    this.draftFilter.set(s.draftFilter);
    this.startRange.set(s.startRange);
    this.startPassedOnly.set(s.startPassedOnly);
    this.sort.set(s.sort);
    this.currentPage.set(s.page);
    this.pageSize.set(s.pageSize);
  }

  // ── KPIs ───────────────────────────────────────────────────────────────────
  /** `pendingCount` comes from the stats endpoint; the list length is the fallback. */
  readonly kpiPending = computed(() => this.kpiStats()?.pendingCount ?? this.items().length);

  readonly kpiAvgTime = computed(() => {
    this.translate.currentLang();
    const minutes = this.kpiStats()?.avgCreationMinutes;
    return minutes == null ? '—' : `${minutes} ${this.translate.instant('ONBOARDING.LIST.MIN_UNIT')}`;
  });

  /** Deltas are translated — they used to be hardcoded English on a French page. */
  readonly pendingDelta = computed<MetricDelta | null>(() => {
    this.translate.currentLang();
    const stats = this.kpiStats();
    if (!stats) return null;
    const incomplete = stats.incompleteProfiles ?? 0;
    return incomplete === 0
      ? { value: this.translate.instant('ONBOARDING.LIST.DELTA_ALL_ON_TRACK'), direction: 'up' }
      : { value: this.translate.instant('ONBOARDING.LIST.DELTA_INCOMPLETE_ATTENTION', { count: incomplete }), direction: 'down' };
  });

  readonly createdTodayDelta = computed<MetricDelta | null>(() => {
    this.translate.currentLang();
    const stats = this.kpiStats();
    if (!stats) return null;
    const created = stats.profilesCreatedToday ?? 0;
    return created > 0
      ? { value: this.translate.instant('ONBOARDING.LIST.DELTA_CREATED_TODAY'), direction: 'up' }
      : { value: this.translate.instant('ONBOARDING.LIST.DELTA_NONE_CREATED'),  direction: 'neutral' };
  });

  readonly incompleteDelta = computed<MetricDelta | null>(() => {
    this.translate.currentLang();
    const incomplete = this.kpiStats()?.incompleteProfiles ?? 0;
    if (incomplete === 0) return null;
    return {
      value: this.translate.instant('ONBOARDING.LIST.DELTA_AWAITING', { count: incomplete }),
      direction: 'down',
    };
  });

  readonly avgTimeDelta = computed<MetricDelta | null>(() => {
    this.translate.currentLang();
    const minutes = this.kpiStats()?.avgCreationMinutes;
    if (minutes == null) return null;
    if (minutes < 30) return { value: this.translate.instant('ONBOARDING.LIST.DELTA_PACE_FAST'),   direction: 'up'      };
    if (minutes < 60) return { value: this.translate.instant('ONBOARDING.LIST.DELTA_PACE_NORMAL'), direction: 'neutral' };
    return { value: this.translate.instant('ONBOARDING.LIST.DELTA_PACE_SLOW'), direction: 'down' };
  });

  // ── Toolbar ────────────────────────────────────────────────────────────────
  /** The status dropdown belongs *inside* the filter panel, not loose beside the search. */
  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const fields: FilterField[] = [
      {
        name: 'status',
        label: t('ONBOARDING.LIST.COL_STATUS'),
        type: 'multiselect',
        placeholder: t('ONBOARDING.LIST.FILTER_ALL'),
        options: STATUS_CODES.map(code => ({
          value: code,
          label: t('CANDIDATES.STATUS.' + code),
        })),
      },
      {
        name: 'draft',
        label: t('ONBOARDING.LIST.FILTERS.DRAFT'),
        type: 'select',
        placeholder: t('ONBOARDING.LIST.FILTERS.DRAFT_ANY'),
        options: DRAFT_CODES.map(code => ({ value: code, label: t('ONBOARDING.LIST.FILTERS.' + code) })),
      },
      {
        name: 'startDate',
        label: t('ONBOARDING.LIST.COL_START'),
        type: 'daterange',
      },
      {
        name: 'startPassed',
        label: t('ONBOARDING.LIST.FILTERS.START_PASSED'),
        type: 'checkbox',
      },
    ];
    // No « Entité » field any more: the country comes from the navbar's flags.
    return fields;
  });

  /**
   * `initialValues` is a seed read once on first open, and a `select` needs the
   * panel's internal shape — a `string[]`, not a bare string (§10b).
   */
  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return {
      title:        t('ONBOARDING.LIST.FILTERS.TITLE'),
      applyLabel:   t('ONBOARDING.LIST.FILTERS.APPLY'),
      cancelLabel:  t('ONBOARDING.LIST.FILTERS.CANCEL'),
      resetLabel:   t('ONBOARDING.LIST.FILTERS.RESET'),
      triggerLabel: t('ONBOARDING.LIST.FILTERS.TRIGGER'),
      align:        'right',
      initialValues: {
        status:    this.statusFilter(),
        draft:     this.draftFilter()  ? [this.draftFilter()]  : [],
        startDate: this.startRange(),
        startPassed: this.startPassedOnly(),
      },
    };
  });

  readonly viewOptions = computed<ToolbarToggleOption[]>(() => {
    this.translate.currentLang();
    return [
      { id: 'grid', icon: 'grid_view', tooltip: this.translate.instant('ONBOARDING.LIST.VIEW_GRID') },
      { id: 'list', icon: 'view_list', tooltip: this.translate.instant('ONBOARDING.LIST.VIEW_LIST') },
    ];
  });

  // ── Load ───────────────────────────────────────────────────────────────────
  ngOnInit(): void {
    this.restoreState();
    this.loadedPays = this.pays();
    this.load();
  }

  load(): void {
    if (!this.firstLoad()) this.loading.set(true);
    this.error.set(null);
    const pays = this.pays();
    const seq = ++this.loadSeq;

    // The KPI feed is independent — it must never hold up the list.
    this.service.getKpiStats(pays).pipe(catchError(() => of(null))).subscribe(stats => {
      if (seq === this.loadSeq) this.kpiStats.set(stats);
    });

    this.service.getPendingList(pays).subscribe({
      next: data => {
        if (seq !== this.loadSeq) return;
        this.items.set(data);
        // Page restaurée devenue hors limites (un onboarding vient d'être terminé et quitte
        // la liste) : on retombe sur la dernière page qui existe plutôt que sur une page vide.
        if (this.currentPage() > 0 && this.currentPage() >= this.totalPages()) {
          this.currentPage.set(Math.max(0, this.totalPages() - 1));
        }
        this.loading.set(false);
        this.firstLoad.set(false);
      },
      error: () => {
        if (seq !== this.loadSeq) return;
        this.error.set(this.translate.instant('ONBOARDING.LIST.ERROR_LOAD'));
        this.loading.set(false);
        this.firstLoad.set(false);
      },
    });
  }

  // ── Handlers ───────────────────────────────────────────────────────────────
  onSearch(value: string): void {
    if (value === this.search()) return; // daf-search-toolbar re-emits on blur
    this.search.set(value ?? '');
    this.currentPage.set(0);
  }

  applyFilters(result: FilterResult): void {
    const str = (key: string) => typeof result[key] === 'string' ? result[key] as string : '';
    const range = result['startDate'];
    this.statusFilter.set(many(result['status']));
    this.draftFilter.set(str('draft') as DraftFilter);
    this.startRange.set(Array.isArray(range) && range.length ? range as Date[] : null);
    this.startPassedOnly.set(result['startPassed'] === true);
    this.currentPage.set(0);
  }

  /** A new order makes the current page meaningless — back to the first one. */
  onSortChange(sort: OnboardingSort | null): void {
    this.sort.set(sort);
    this.currentPage.set(0);
  }

  setView(mode: string): void {
    this.viewMode.set(mode as ViewMode);
  }

  onPageChange(page: number): void {
    this.currentPage.set(page);
  }

  /** `pageSizeChange` fires alone — the page decides to go back to page 0 (§7). */
  onPageSizeChange(size: number): void {
    this.pageSize.set(size);
    this.currentPage.set(0);
  }

  /** The wizard lives at `/rh/onboarding/:candidateId`, keyed by candidate. */
  open(candidateId: number): void {
    this.router.navigate([candidateId], { relativeTo: this.route });
  }
}
