import { Component, OnInit, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { injectHeaderPays } from '../../core/header-pays';
import { Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { ItProvisioningTabsComponent, itProvisioningBreadcrumbs } from './it-provisioning-tabs.component';
import { ItProvisioningKpisComponent } from './it-provisioning-kpis.component';
import { GuideStep } from '../../shared/guide/page-guide.types';
import {
  FilterField,
  FilterOption,
  FilterResult,
  PageComponent,
  PageHeaderComponent,
  PaginationComponent,
  SearchToolbarComponent,
  SearchToolbarFilterConfig,
  ToolbarToggleOption,
} from '@khalilrebhiitec/daf360';

import { ItProvisioningService } from './it-provisioning.service';
import { ProvisioningListItem } from './it-provisioning.model';
import {
  licCount, matchesPosition, matchesProfile, positionOptions, profileOptions,
} from './it-provisioning-display';
import { ItProvisioningHistoryStateService } from './it-provisioning-history-state.service';
import { ConfigurableListService } from '../../core/lists/configurable-list.service';
import { ListValue } from '../../core/lists/configurable-list.model';
import { ItProvisioningCardsSectionComponent } from './sections/it-provisioning-cards-section.component';
import {
  ItProvisioningTableSectionComponent, ProvisioningSort,
} from './sections/it-provisioning-table-section.component';

const PAGE_SIZE = 10;
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

type ViewMode = 'grid' | 'list';

/** What each table column sorts on — keyed by the table's column keys. */
const SORT_VALUE: Record<string, (r: ProvisioningListItem) => string | number | null> = {
  candidat:          r => r.candidateFullName,
  ms365Email:        r => r.ms365Email || null,
  // Ordre du workflow, comme la liste (it-provisioning-list) — sans cette entrée, cliquer
  // sur l'en-tête Statut ne triait rien.
  status:            r => ['PENDING', 'IN_PROGRESS', 'EMAIL_CREATED', 'COMPLETED'].indexOf(r.status),
  expectedStartDate: r => r.expectedStartDate?.slice(0, 10) || null, // ISO: string order = date order
  hwLabel:           r => r.assetsProvided ?? 0,
  licLabel:          r => licCount(r),
};

/** Whole filtered set, missing values last in both directions — same rule as the list page. */
function sortHistory(items: ProvisioningListItem[], sort: ProvisioningSort | null): ProvisioningListItem[] {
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

/** Valeurs cochées d'un multiselect (`daf-filter` renvoie parfois une chaîne seule). */
function many(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string' && x !== '');
  return typeof v === 'string' && v !== '' ? [v] : [];
}

/** Local calendar day as `yyyy-MM-dd` — `toISOString()` would shift it to UTC. */
function toIsoDay(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Predicate for a panel date range on an ISO date/timestamp — null range = always true. */
function inRange(range: Date[] | null): (iso: string | null) => boolean {
  if (!range?.[0]) return () => true;
  const from = toIsoDay(range[0]);
  const to   = toIsoDay(range[1] ?? range[0]); // one day = one-day range
  return iso => {
    const day = iso?.slice(0, 10);
    return !!day && day >= from && day <= to; // ISO: string order = date order
  };
}

/** "Clôturé par" options: whoever completed the loaded files, alphabetical. */
function completedByOptions(items: ProvisioningListItem[]): FilterOption[] {
  const byId = new Map<number, string>();
  for (const r of items) {
    if (r.completedBy != null) byId.set(r.completedBy, r.completedByName || `#${r.completedBy}`);
  }
  return [...byId.entries()]
    .map(([id, name]) => ({ value: String(id), label: name }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
}

/** Steps of the page guide, started from « Aide & guides »; `target` = a `data-guide` anchor. */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'waving_hand', titleKey: 'IT_GUIDE.HISTORY.WELCOME.TITLE', textKey: 'IT_GUIDE.HISTORY.WELCOME.TEXT' },
  { icon: 'monitoring', titleKey: 'IT_GUIDE.HISTORY.KPIS.TITLE', textKey: 'IT_GUIDE.HISTORY.KPIS.TEXT', target: 'kpis' },
  { icon: 'search', titleKey: 'IT_GUIDE.HISTORY.TOOLBAR.TITLE', textKey: 'IT_GUIDE.HISTORY.TOOLBAR.TEXT', target: 'toolbar' },
  { icon: 'devices', titleKey: 'IT_GUIDE.HISTORY.ITEMS.TITLE', textKey: 'IT_GUIDE.HISTORY.ITEMS.TEXT', target: 'items' },
  { icon: 'help', titleKey: 'IT_GUIDE.HISTORY.END.TITLE', textKey: 'IT_GUIDE.HISTORY.END.TEXT' },
];

/**
 * `/rh/it-provisioning/historique` — read-only record of the completed provisioning files.
 * Same shape as `/rh/missions/historique`: KPI row, toolbar, cards/table, pagination — and
 * the same cards and table as `/rh/it-provisioning`.
 *
 * Pulls from the same `getAllList()` call as `/rh/it-provisioning` and keeps only the
 * `COMPLETED` files client-side — the endpoint has never told open from closed.
 */
@Component({
  selector: 'rh-it-provisioning-history',
  standalone: true,
  imports: [
    ItProvisioningKpisComponent, PageComponent, PageHeaderComponent, PaginationComponent,
    SearchToolbarComponent, ItProvisioningCardsSectionComponent, ItProvisioningTableSectionComponent,
    PageGuideComponent, ItProvisioningTabsComponent,
    TranslatePipe,
  ],
  templateUrl: './it-provisioning-history.component.html',
})
export class ItProvisioningHistoryComponent implements OnInit {
  readonly guideSteps = GUIDE_STEPS;

  /** Table view only (undefined in cards view) — its `daf-data-table` goes to the toolbar's `[table]`. */
  readonly tableSection = viewChild(ItProvisioningTableSectionComponent);

  private service   = inject(ItProvisioningService);
  private router    = inject(Router);
  private translate = inject(TranslateService);

  /** Provisioning IT › Historique (le titre ramène à « Dossiers en cours »). */
  readonly breadcrumbs = computed(() => {
    this.translate.currentLang();
    return itProvisioningBreadcrumbs(this.translate, 'history');
  });

  // ── Data ───────────────────────────────────────────────────────────────────
  readonly items     = signal<ProvisioningListItem[]>([]);
  /** Every file (open + completed) — for the page-level KPI row shared with the other tab. */
  readonly allItems  = signal<ProvisioningListItem[]>([]);
  readonly firstLoad = signal(true);
  readonly loading   = signal(false);
  readonly error     = signal<string | null>(null);

  // ── View state ─────────────────────────────────────────────────────────────
  readonly viewMode       = signal<ViewMode>('grid');
  readonly search         = signal('');
  /** Completion-date range from the panel: one day or [from, to]; null = no bound. */
  readonly completedRange = signal<Date[] | null>(null);
  /** Expected-start-date range: one day or [from, to]; null = no bound. */
  readonly startRange     = signal<Date[] | null>(null);
  /** AD profile codes (`NO_PROFILE` = none picked); empty = no constraint. */
  readonly profileFilter  = signal<string[]>([]);
  /** Applied positions (`NO_POSITION` = none); empty = no constraint. */
  readonly positionFilter = signal<string[]>([]);
  /** `Users.id` de qui a clôturé le dossier, en chaînes ; vide = n'importe qui. */
  readonly completedByFilter = signal<string[]>([]);
  readonly currentPage    = signal(0);
  readonly pageSize       = signal(PAGE_SIZE);
  readonly pageSizeOptions = PAGE_SIZE_OPTIONS;

  /** The configured `AD_PROFILE_TYPE` list — labels for the "Profil AD" filter. */
  private listService = inject(ConfigurableListService);
  readonly adProfiles = signal<ListValue[]>([]);

  // ── Mémoire de l'historique ────────────────────────────────────────────────
  private historyState = inject(ItProvisioningHistoryStateService);

  /**
   * Chaque changement de vue, de recherche, de filtre, de tri ou de page est mémorisé,
   * pour que le retour depuis un dossier retrouve l'historique tel qu'on l'a quitté. Le
   * premier passage a lieu après `ngOnInit`, donc après la restauration.
   */
  private readonly persistState = effect(() => {
    this.historyState.save({
      viewMode:          this.viewMode(),
      search:            this.search(),
      completedRange:    this.completedRange(),
      startRange:        this.startRange(),
      profileFilter:     this.profileFilter(),
      positionFilter:    this.positionFilter(),
      completedByFilter: this.completedByFilter(),
      sort:              this.sort(),
      page:              this.currentPage(),
      pageSize:          this.pageSize(),
    });
  });

  /** Avant le premier rendu : `daf-filter` ne lit `initialValues` qu'une fois. */
  private restoreState(): void {
    const s = this.historyState.restore();
    if (!s) return;
    this.viewMode.set(s.viewMode);
    this.search.set(s.search);
    this.completedRange.set(s.completedRange);
    this.startRange.set(s.startRange);
    this.profileFilter.set(s.profileFilter);
    this.positionFilter.set(s.positionFilter);
    this.completedByFilter.set(many(s.completedByFilter)); // ancien état : une seule chaîne
    this.sort.set(s.sort);
    this.currentPage.set(s.page);
    this.pageSize.set(s.pageSize);
  }

  // ── Pays : les drapeaux cochés dans la navbar du shell ─────────────────────
  /** `179,64` ; undefined = « Tous les pays » (tout le périmètre du rôle). */
  readonly pays = injectHeaderPays();
  /** Pays des données affichées — ne recharger que sur un VRAI changement de drapeaux. */
  private loadedPays: string | undefined;
  /** Incrémenté à chaque chargement : une réponse lente d'une sélection précédente est ignorée. */
  private loadSeq = 0;

  /** Changement de drapeaux = page 1 et liste rechargée (filtrée côté serveur). */
  private readonly followHeaderPays = effect(() => {
    const pays = this.pays();
    untracked(() => {
      if (pays === this.loadedPays) return;
      this.loadedPays = pays;
      this.currentPage.set(0);
      this.load();
    });
  });

  ngOnInit(): void {
    this.restoreState();
    this.loadedPays = this.pays();
    this.load();
    this.listService.getListValues('AD_PROFILE_TYPE').subscribe(v => this.adProfiles.set(v));
  }

  load(): void {
    if (!this.firstLoad()) this.loading.set(true);
    this.error.set(null);
    const seq = ++this.loadSeq;
    this.service.getAllList(this.pays()).subscribe({
      next: data => {
        if (seq !== this.loadSeq) return;
        // Every file, open ones included — the page's KPI row above the tabs counts both.
        this.allItems.set(data);
        // Most recently closed first — the natural order of a history.
        this.items.set(data
          .filter(r => r.status === 'COMPLETED')
          .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? '')));
        // Page restaurée devenue hors limites : on retombe sur la dernière page qui existe.
        if (this.currentPage() > 0 && this.currentPage() >= this.totalPages()) {
          this.currentPage.set(Math.max(0, this.totalPages() - 1));
        }
        this.loading.set(false);
        this.firstLoad.set(false);
      },
      error: () => {
        if (seq !== this.loadSeq) return;
        this.error.set(this.translate.instant('IT_PROVISIONING.LIST.LOAD_ERROR'));
        this.loading.set(false);
        this.firstLoad.set(false);
      },
    });
  }

  // ── Projections ────────────────────────────────────────────────────────────
  readonly filteredItems = computed(() => {
    const term        = this.search().trim().toLowerCase();
    const closedIn    = inRange(this.completedRange());
    const startIn     = inRange(this.startRange());
    const profiles    = this.profileFilter();
    const positions   = this.positionFilter();
    const completedBy = this.completedByFilter();
    return this.items().filter(r => {
      const matchesTerm = !term
        || r.candidateFullName.toLowerCase().includes(term)
        || (r.ms365Email ?? '').toLowerCase().includes(term)
        || (r.appliedPosition ?? '').toLowerCase().includes(term);
      return matchesTerm
        && closedIn(r.completedAt)
        && startIn(r.expectedStartDate)
        && matchesProfile(r, profiles)
        && matchesPosition(r, positions)
        && (!completedBy.length || completedBy.includes(String(r.completedBy)));
    });
  });

  /** Table header sort — applied to the whole filtered set, before paging. Kept across views. */
  readonly sort = signal<ProvisioningSort | null>(null);
  readonly sortedItems = computed(() => sortHistory(this.filteredItems(), this.sort()));

  readonly totalElements = computed(() => this.filteredItems().length);
  readonly totalPages    = computed(() => Math.ceil(this.totalElements() / this.pageSize()));

  readonly pagedItems = computed(() => {
    const start = this.currentPage() * this.pageSize();
    return this.sortedItems().slice(start, start + this.pageSize());
  });

  readonly emptyMessage = computed(() => {
    this.translate.currentLang();
    const filtered = !!this.search().trim() || !!this.completedRange() || !!this.startRange()
      || !!this.profileFilter().length || !!this.positionFilter().length || !!this.completedByFilter().length;
    return this.translate.instant(filtered
      ? 'IT_PROVISIONING.HISTORY.EMPTY_FILTERED'
      : 'IT_PROVISIONING.HISTORY.EMPTY');
  });

  // KPI tiles: `rh-it-provisioning-kpis` above the tab strip, fed `allItems` — shared with
  // the « Dossiers en cours » tab.

  // ── Toolbar ────────────────────────────────────────────────────────────────
  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return [
      {
        name: 'profile',
        label: t('IT_PROVISIONING.LIST.FILTERS.PROFILE'),
        type: 'multiselect',
        searchable: true,
        placeholder: t('IT_PROVISIONING.LIST.FILTERS.PROFILE_ANY'),
        options: profileOptions(this.adProfiles(), this.items(), this.translate),
      },
      {
        name: 'position',
        label: t('IT_PROVISIONING.LIST.FILTERS.POSITION'),
        type: 'multiselect',
        searchable: true,
        placeholder: t('IT_PROVISIONING.LIST.FILTERS.POSITION_ANY'),
        options: positionOptions(this.items(), this.translate),
      },
      {
        name: 'completedBy',
        label: t('IT_PROVISIONING.HISTORY.FILTER_COMPLETED_BY'),
        type: 'multiselect',
        searchable: true,
        placeholder: t('IT_PROVISIONING.HISTORY.FILTER_COMPLETED_BY_ANY'),
        options: completedByOptions(this.items()),
      },
      {
        name: 'completed',
        label: t('IT_PROVISIONING.HISTORY.FILTER_COMPLETED'),
        type: 'daterange',
      },
      {
        name: 'startDate',
        label: t('IT_PROVISIONING.LIST.FILTERS.START_DATE'),
        type: 'daterange',
      },
    ];
  });

  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return {
      title:        t('IT_PROVISIONING.LIST.FILTERS.TITLE'),
      applyLabel:   t('IT_PROVISIONING.LIST.FILTERS.APPLY'),
      cancelLabel:  t('IT_PROVISIONING.LIST.FILTERS.CANCEL'),
      resetLabel:   t('IT_PROVISIONING.LIST.FILTERS.RESET'),
      triggerLabel: t('IT_PROVISIONING.LIST.FILTERS.TRIGGER'),
      align:        'right',
      initialValues: {
        profile:     this.profileFilter(),
        position:    this.positionFilter(),
        completedBy: this.completedByFilter(),
        completed:   this.completedRange(),
        startDate:   this.startRange(),
      },
    };
  });

  readonly viewOptions = computed<ToolbarToggleOption[]>(() => {
    this.translate.currentLang();
    return [
      { id: 'grid', icon: 'grid_view', tooltip: this.translate.instant('IT_PROVISIONING.LIST.VIEW_GRID') },
      { id: 'list', icon: 'view_list', tooltip: this.translate.instant('IT_PROVISIONING.LIST.VIEW_LIST') },
    ];
  });

  // ── Handlers ───────────────────────────────────────────────────────────────
  onSearch(value: string): void {
    if (value === this.search()) return; // daf-search-toolbar re-emits on blur
    this.search.set(value ?? '');
    this.currentPage.set(0);
  }

  applyFilters(result: FilterResult): void {
    const dates = (key: string) => {
      const v = result[key];
      return Array.isArray(v) && v.length ? v as Date[] : null;
    };
    const list = (key: string) => Array.isArray(result[key]) ? result[key] as string[] : [];
    this.profileFilter.set(list('profile'));
    this.positionFilter.set(list('position'));
    this.completedByFilter.set(many(result['completedBy']));
    this.completedRange.set(dates('completed'));
    this.startRange.set(dates('startDate'));
    this.currentPage.set(0);
  }

  /** A new order makes the current page meaningless — back to the first one. */
  onSortChange(sort: ProvisioningSort | null): void {
    this.sort.set(sort);
    this.currentPage.set(0);
  }

  setView(mode: string): void {
    this.viewMode.set(mode as ViewMode);
  }

  onPageChange(page: number): void {
    this.currentPage.set(page);
  }

  onPageSizeChange(size: number): void {
    this.pageSize.set(size);
    this.currentPage.set(0);
  }

  /** `from=historique` sends the file's back button and breadcrumb here, not to the open list. */
  open(id: number): void {
    this.router.navigate(['/rh/it-provisioning', id], { queryParams: { from: 'historique' } });
  }
}
