import { Component, computed, effect, inject, OnInit, signal, untracked, viewChild } from '@angular/core';
import { rememberPageState } from '../../core/page-state';
import { injectHeaderPays } from '../../core/header-pays';
import { catchError, of } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';
import {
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
  TabItem,
  TabsComponent,
  ToolbarToggleOption,
  tabParam,
} from '@khalilrebhiitec/daf360';

import { MissionService } from '../missions/mission.service';
import {
  Mission, MissionChangeRequest, MissionExpensePayload,
} from '../missions/mission.model';
import { MissionDetailDrawerComponent } from '../missions/mission-detail-drawer.component';
import { UserStore } from '../../core/user.store';
import {
  countryOptions, employeeOptions, errorMessage, isLate, matchesPeriod,
} from '../missions/mission-display';
import { MissionExpenseModalComponent } from './mission-expense-modal.component';
import { MissionDecision, MissionDecisionModalComponent } from './mission-decision-modal.component';
import {
  BilleterieAction, BilleterieCardsSectionComponent,
} from './sections/billeterie-cards-section.component';
import {
  BilleterieSort, BilleterieTableSectionComponent, sortBilleterie,
} from './sections/billeterie-table-section.component';
import {
  ChangeRequestAction, ChangeRequestsTableSectionComponent,
} from './sections/change-requests-table-section.component';

const PAGE_SIZE = 10;
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

type TabKey = 'queue' | 'requests';
type ViewMode = 'grid' | 'list';
/** The pricing filter — replaces a status filter, meaningless on a single-status queue. */
type PricedFilter = '' | 'priced' | 'unpriced';

/** Steps of the page guide; `tab` opens « À traiter » ('queue') or « Demandes » ('requests'). */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'waving_hand', titleKey: 'BILLETERIE_GUIDE.WELCOME.TITLE', textKey: 'BILLETERIE_GUIDE.WELCOME.TEXT', tab: 'queue' },
  { icon: 'monitoring', titleKey: 'BILLETERIE_GUIDE.KPIS.TITLE', textKey: 'BILLETERIE_GUIDE.KPIS.TEXT', target: 'kpis', tab: 'queue' },
  { icon: 'tab', titleKey: 'BILLETERIE_GUIDE.TABS.TITLE', textKey: 'BILLETERIE_GUIDE.TABS.TEXT', target: 'tabs', tab: 'queue' },
  { icon: 'search', titleKey: 'BILLETERIE_GUIDE.TOOLBAR.TITLE', textKey: 'BILLETERIE_GUIDE.TOOLBAR.TEXT', target: 'toolbar', tab: 'queue' },
  { icon: 'flight_takeoff', titleKey: 'BILLETERIE_GUIDE.ITEMS.TITLE', textKey: 'BILLETERIE_GUIDE.ITEMS.TEXT', target: 'items', tab: 'queue' },
  { icon: 'payments', titleKey: 'BILLETERIE_GUIDE.PRICE.TITLE', textKey: 'BILLETERIE_GUIDE.PRICE.TEXT', tab: 'queue' },
  { icon: 'gavel', titleKey: 'BILLETERIE_GUIDE.DECIDE.TITLE', textKey: 'BILLETERIE_GUIDE.DECIDE.TEXT', tab: 'queue' },
  { icon: 'edit_calendar', titleKey: 'BILLETERIE_GUIDE.REQUESTS.TITLE', textKey: 'BILLETERIE_GUIDE.REQUESTS.TEXT', target: 'requests', tab: 'requests' },
  { icon: 'help', titleKey: 'BILLETERIE_GUIDE.END.TITLE', textKey: 'BILLETERIE_GUIDE.END.TEXT', tab: 'queue' },
];

/**
 * `/rh/billeterie` — RH's desk, in the canonical list shape (§1) so it reads like
 * `/rh/it-provisioning`: KPI row, `daf-search-toolbar` with a filter panel and a
 * cards/list toggle, one stateless section per view, `daf-pagination`.
 *
 * Two queues share the page as two `daf-tabs` panels, because they are one job: the
 * missions managers submitted, and the employees' asks on missions already validated.
 * The strip is lib-owned; the panel is ours, which is what lets the queue tab keep its own
 * view mode and paging.
 *
 * Validating is deliberately a separate act from saving the sheet: RH fills the sheet over
 * several sittings, and validating hands the file to finance for good.
 */
@Component({
  selector: 'rh-billeterie',
  standalone: true,
  imports: [
    MetricCardComponent, PageComponent, PageHeaderComponent, PaginationComponent,
    SearchToolbarComponent, TabsComponent, BilleterieCardsSectionComponent,
    BilleterieTableSectionComponent, ChangeRequestsTableSectionComponent,
    MissionExpenseModalComponent, MissionDecisionModalComponent,
    MissionDetailDrawerComponent, TranslatePipe, PageGuideComponent,
  ],
  templateUrl: './billeterie.component.html',
})
export class BilleterieComponent implements OnInit {
  readonly guideSteps = GUIDE_STEPS;

  /** The guide opens a step's tab (its `tab`). */
  onGuideTab(id: string): void {
    if (id === 'queue' || id === 'requests') this.activeTab.set(id);
  }

  /** Table view only (undefined in cards view and on the change-requests tab) — its `daf-data-table` goes to the toolbar's `[table]`. */
  readonly tableSection = viewChild(BilleterieTableSectionComponent);

  private svc = inject(MissionService);
  private translate = inject(TranslateService);
  private userStore = inject(UserStore);

  /** The signed-in user — four eyes on Renseigner / Valider (review RH-029, see billeterie-access). */
  readonly selfId = computed(() => this.userStore.currentUser()?.userId ?? null);

  // ── Data ─────────────────────────────────────────────────────────────────
  readonly missions = signal<Mission[]>([]);
  readonly requests = signal<MissionChangeRequest[]>([]);
  /** V154: new missions waiting to be accepted (onglet Demandes). */
  readonly newRequests = signal<Mission[]>([]);
  readonly firstLoad = signal(true);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  // ── View state ───────────────────────────────────────────────────────────
  /**
   * Adossé au paramètre d'URL — voir tabParam : survit au rechargement, au signet et au
   * bouton précédent.
   *
   * La validation contre la liste d'ids remplace le filtre qui vivait dans onTabChange
   * (`if (id === 'queue' || id === 'requests')`) : elle couvre en plus les valeurs venues
   * de l'URL, que ce filtre ne voyait pas.
   */
  readonly activeTab = tabParam<TabKey>(['queue', 'requests'], 'queue');
  readonly viewMode = signal<ViewMode>('grid');
  readonly search = signal('');
  readonly pricedFilter = signal<PricedFilter>('');
  /** Employee user id as a string ('' = everyone) — the panel's select value. */
  readonly employeeFilter = signal('');
  /** Destination country label ('' = all) — only international missions carry one. */
  readonly countryFilter = signal('');
  /** Picked period (one day or [from, to]) — keeps missions overlapping it. */
  readonly periodFilter = signal<Date[] | null>(null);
  readonly currentPage = signal(0);
  readonly pageSize = signal(PAGE_SIZE);
  readonly pageSizeOptions = PAGE_SIZE_OPTIONS;

  // ── Dialogs ──────────────────────────────────────────────────────────────
  readonly selected = signal<Mission | null>(null);
  readonly pricing = signal<Mission | null>(null);
  readonly submitting = signal(false);
  readonly modalError = signal<string | null>(null);

  /**
   * What the decision modal is deciding. `target` is what lets one modal serve two
   * refusals — the mission itself, or an employee's ask on it. Both need a reason and both
   * show the same mission for context.
   */
  readonly deciding = signal<{
    target: 'mission' | 'request' | 'newRequest';
    mission: Mission;
    approve: boolean;
    request?: MissionChangeRequest;
  } | null>(null);

  // ── Pays : les drapeaux cochés dans la navbar du shell ─────────────────────
  /** `179,64` ; undefined = « Tous les pays » (tout le périmètre du rôle). */
  readonly pays = injectHeaderPays();
  /** Pays des données affichées — ne recharger que sur un VRAI changement de drapeaux. */
  private loadedPays: string | undefined;
  /** Incrémenté à chaque chargement : une réponse lente d'une sélection précédente est ignorée. */
  private loadSeq = 0;

  /** Changement de drapeaux = file billetterie et demandes de changement rechargées. */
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
    this.loadedPays = this.pays();
    this.load();
  }

  load(): void {
    if (!this.firstLoad()) this.loading.set(true);
    this.error.set(null);
    const pays = this.pays();
    const seq = ++this.loadSeq;
    this.svc.pendingHr(pays).subscribe({
      next: list => {
        if (seq !== this.loadSeq) return;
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
    // Independent and failure-tolerant: the asks tab must not keep the queue from
    // rendering when its endpoint is unhappy.
    this.svc.pendingChangeRequests(pays)
      .pipe(catchError(() => of([] as MissionChangeRequest[])))
      .subscribe(list => { if (seq === this.loadSeq) this.requests.set(list); });
    this.svc.pendingValidation(pays)
      .pipe(catchError(() => of([] as Mission[])))
      .subscribe(list => { if (seq === this.loadSeq) this.newRequests.set(list); });
  }

  // ── Projections ──────────────────────────────────────────────────────────
  readonly filteredItems = computed(() => {
    const term = this.search().trim().toLowerCase();
    const priced = this.pricedFilter();
    const employee = this.employeeFilter();
    const country = this.countryFilter();
    const period = this.periodFilter();
    return this.missions().filter(m => {
      const matchesTerm = !term
        || (m.employeeName ?? '').toLowerCase().includes(term)
        || m.title.toLowerCase().includes(term)
        || m.city.toLowerCase().includes(term)
        || (m.countryLabel ?? '').toLowerCase().includes(term);
      const matchesPriced = !priced
        || (priced === 'priced' ? !!m.expenses : !m.expenses);
      return matchesTerm && matchesPriced
        && (!employee || String(m.employeeUserId) === employee)
        && (!country || m.countryLabel === country)
        && matchesPeriod(m, period);
    });
  });

  /** Queue-table header sort — applied to the whole filtered queue, before paging. Kept across views. */
  readonly sort = signal<BilleterieSort | null>(null);

  /** Recherche, filtres, tri, page et vue gardés en changeant de page RH (l'onglet suit l'URL). */
  private readonly memory = rememberPageState('billeterie', {
    viewMode: this.viewMode, search: this.search, pricedFilter: this.pricedFilter,
    employeeFilter: this.employeeFilter, countryFilter: this.countryFilter,
    periodFilter: this.periodFilter, currentPage: this.currentPage, pageSize: this.pageSize,
    sort: this.sort,
  });
  readonly sortedItems = computed(() => sortBilleterie(this.filteredItems(), this.sort()));

  readonly totalElements = computed(() => this.filteredItems().length);
  readonly totalPages = computed(() => Math.ceil(this.totalElements() / this.pageSize()));

  readonly pagedItems = computed(() => {
    const start = this.currentPage() * this.pageSize();
    return this.sortedItems().slice(start, start + this.pageSize());
  });

  readonly queueEmptyMessage = computed(() => {
    this.translate.currentLang();
    const filtered = !!this.search().trim() || !!this.pricedFilter() || !!this.employeeFilter()
      || !!this.countryFilter() || !!this.periodFilter();
    return this.translate.instant(filtered
      ? 'MISSIONS.LIST.EMPTY_FILTERED'
      : 'BILLETERIE.EMPTY_QUEUE');
  });

  // ── KPIs ─────────────────────────────────────────────────────────────────
  readonly stats = computed(() => {
    const all = this.missions();
    return {
      queue:    all.length,
      unpriced: all.filter(m => m.status === 'PENDING_HR' && !m.expenses).length,
      late:     all.filter(m => isLate(m)).length,
      asks:     this.requests().length + this.newRequests().length,
    };
  });

  readonly headerBadges = computed<PageHeaderBadge[]>(() => {
    const badges: PageHeaderBadge[] = [];
    if (this.missions().length) {
      badges.push({ label: String(this.missions().length), variant: 'warning', pill: true });
    }
    const asks = this.requests().length + this.newRequests().length;
    if (asks) {
      badges.push({ label: String(asks), variant: 'teal', pill: true });
    }
    return badges;
  });

  readonly queueDelta = computed<MetricDelta | null>(() => {
    this.translate.currentLang();
    const total = this.missions().length;
    if (total === 0) return null;
    const toPrice = this.missions().filter(m => m.status === 'PENDING_HR').length;
    if (toPrice === 0) return null;
    const rate = Math.round(((toPrice - this.stats().unpriced) / toPrice) * 100);
    return {
      value: this.translate.instant('BILLETERIE.DELTA_PRICED', { pct: rate }),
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

  // ── Tabs + toolbar ───────────────────────────────────────────────────────
  readonly tabs = computed<TabItem[]>(() => {
    this.translate.currentLang();
    return [
      {
        id: 'queue',
        label: this.translate.instant('BILLETERIE.TAB_QUEUE_SHORT'),
        icon: 'flight_takeoff',
        // `null` while empty rather than omitted: it keeps the badge's space reserved so
        // the label does not jump sideways when the first mission arrives.
        count: this.missions().length || null,
      },
      {
        id: 'requests',
        label: this.translate.instant('BILLETERIE.TAB_REQUESTS_SHORT'),
        icon: 'edit_calendar',
        count: (this.requests().length + this.newRequests().length) || null,
      },
    ];
  });

  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return [
      {
        name: 'priced',
        label: t('BILLETERIE.COL_STATE'),
        type: 'select',
        placeholder: t('MISSIONS.LIST.FILTER_ALL'),
        options: [
          { value: 'unpriced', label: t('BILLETERIE.NOT_PRICED') },
          { value: 'priced', label: t('BILLETERIE.PRICED') },
        ],
      },
      {
        name: 'employee',
        label: t('MISSIONS.LIST.COL_EMPLOYEE'),
        type: 'select',
        searchable: true,
        placeholder: t('MISSIONS.LIST.FILTERS.ALL_EMPLOYEES'),
        options: employeeOptions(this.missions()),
      },
      {
        name: 'country',
        label: t('MISSIONS.LIST.FILTERS.COUNTRY'),
        type: 'select',
        searchable: true,
        placeholder: t('MISSIONS.LIST.FILTERS.ALL_COUNTRIES'),
        options: countryOptions(this.missions()),
      },
      {
        name: 'period',
        label: t('MISSIONS.LIST.COL_PERIOD'),
        type: 'daterange',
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
      // A `select` needs the panel's internal shape — a string[], not a bare string (§10b).
      initialValues: {
        priced:   this.pricedFilter()   ? [this.pricedFilter()]   : [],
        employee: this.employeeFilter() ? [this.employeeFilter()] : [],
        country:  this.countryFilter()  ? [this.countryFilter()]  : [],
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
    const priced = str('priced');
    const period = result['period'];
    this.pricedFilter.set(priced === 'priced' || priced === 'unpriced' ? priced : '');
    this.employeeFilter.set(str('employee'));
    this.countryFilter.set(str('country'));
    this.periodFilter.set(Array.isArray(period) && period.length ? period as Date[] : null);
    this.currentPage.set(0);
  }

  setView(mode: string): void {
    this.viewMode.set(mode as ViewMode);
  }

  /** A new order makes the current page meaningless — back to the first one. */
  onSortChange(sort: BilleterieSort | null): void {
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

  onQueueAction(event: { mission: Mission; action: BilleterieAction }): void {
    switch (event.action) {
      case 'view':     this.openDetail(event.mission); break;
      case 'price':    this.openExpenses(event.mission); break;
      case 'validate': this.askDecision(event.mission, true); break;
      case 'reject':   this.askDecision(event.mission, false); break;
    }
  }

  /** V154 — onglet Demandes : valider ou refuser une nouvelle mission. */
  onNewRequestAction(event: { mission: Mission; action: BilleterieAction }): void {
    if (event.action === 'view') { this.openDetail(event.mission); return; }
    if (event.action !== 'accept-request' && event.action !== 'refuse-request') return;
    this.modalError.set(null);
    this.deciding.set({ target: 'newRequest', mission: event.mission, approve: event.action === 'accept-request' });
  }

  /** Wording of the decision modal for what is being decided. */
  readonly decisionTitleKey = computed(() => {
    const d = this.deciding();
    if (!d) return null;
    if (d.target === 'newRequest') return d.approve ? 'BILLETERIE.REQUEST_VALIDATE_TITLE' : 'BILLETERIE.REQUEST_REJECT_TITLE';
    if (d.target === 'mission' && d.approve) return 'BILLETERIE.SUBMIT_TITLE';
    return null;
  });
  readonly decisionConfirmKey = computed(() => {
    const d = this.deciding();
    if (!d || !d.approve) return null;
    return d.target === 'newRequest' ? 'BILLETERIE.REQUEST_VALIDATE' : d.target === 'mission' ? 'BILLETERIE.SUBMIT' : null;
  });

  onRequestAction(event: { request: MissionChangeRequest; action: ChangeRequestAction }): void {
    if (event.action === 'accept') this.resolveRequest(event.request);
    else this.askRequestRefusal(event.request);
  }

  private openDetail(mission: Mission): void {
    this.svc.get(mission.id)
      .pipe(catchError(() => of(mission)))
      .subscribe(full => this.selected.set(full));
  }

  private openExpenses(mission: Mission): void {
    this.modalError.set(null);
    this.pricing.set(mission);
  }

  saveExpenses(payload: MissionExpensePayload): void {
    const mission = this.pricing();
    if (!mission) return;
    this.submitting.set(true);
    this.modalError.set(null);
    this.svc.saveExpenses(mission.id, payload).subscribe({
      next: saved => {
        this.submitting.set(false);
        this.pricing.set(null);
        // Patched in place rather than refetching: the row keeps its position, which
        // matters when RH is working down a list.
        this.missions.update(list => list.map(m => (m.id === saved.id ? saved : m)));
      },
      error: err => {
        this.submitting.set(false);
        this.modalError.set(errorMessage(err, this.translate));
      },
    });
  }

  private askDecision(mission: Mission, approve: boolean): void {
    this.modalError.set(null);
    this.deciding.set({ target: 'mission', mission, approve });
  }

  applyDecision(decision: MissionDecision): void {
    const pending = this.deciding();
    if (!pending) return;
    this.submitting.set(true);
    this.modalError.set(null);

    if (pending.target === 'request' && pending.request) {
      const request = pending.request;
      this.svc.resolveChangeRequest(request.id, false, decision.notes).subscribe({
        next: () => {
          this.submitting.set(false);
          this.deciding.set(null);
          this.requests.update(list => list.filter(r => r.id !== request.id));
        },
        error: err => {
          this.submitting.set(false);
          this.modalError.set(errorMessage(err, this.translate));
        },
      });
      return;
    }

    if (pending.target === 'newRequest') {
      const id = pending.mission.id;
      const decide = pending.approve
        ? this.svc.requestValidate(id, decision.notes)
        : this.svc.requestReject(id, decision.notes ?? '');
      decide.subscribe({
        next: saved => {
          this.submitting.set(false);
          this.deciding.set(null);
          this.newRequests.update(list => list.filter(m => m.id !== id));
          // Accepted → it now waits to be priced on « À traiter ».
          if (pending.approve) this.missions.update(list => [...list.filter(m => m.id !== id), saved]);
        },
        error: err => {
          this.submitting.set(false);
          this.modalError.set(errorMessage(err, this.translate));
        },
      });
      return;
    }

    const call = pending.approve
      ? this.svc.hrValidate(pending.mission.id, decision.notes)
      : this.svc.hrReject(pending.mission.id, decision.notes ?? '');
    call.subscribe({
      next: saved => {
        this.submitting.set(false);
        this.deciding.set(null);
        // V154: submitted costs stay on « À traiter » (« En attente d'approbation ») until the
        // mission is over; a refusal is terminal and leaves the queue.
        this.missions.update(list => pending.approve
          ? list.map(m => (m.id === saved.id ? saved : m))
          : list.filter(m => m.id !== pending.mission.id));
      },
      error: err => {
        this.submitting.set(false);
        this.modalError.set(errorMessage(err, this.translate));
      },
    });
  }

  /** Accepting needs no words: the employee already said why, and RH is agreeing to it. */
  private resolveRequest(request: MissionChangeRequest): void {
    this.svc.resolveChangeRequest(request.id, true, null).subscribe({
      next: () => this.requests.update(list => list.filter(r => r.id !== request.id)),
      error: err => this.error.set(errorMessage(err, this.translate)),
    });
  }

  /**
   * Refusing does need words — the backend requires them — so it goes through the same
   * decision modal, with the mission the ask belongs to for context. The mission is
   * fetched: the pricing queue only holds PENDING_HR rows, and an ask always concerns a
   * later one.
   */
  private askRequestRefusal(request: MissionChangeRequest): void {
    this.svc.get(request.missionId)
      .pipe(catchError(() => of(null)))
      .subscribe(mission => {
        if (!mission) {
          this.error.set(this.translate.instant('MISSIONS.COMMON.ERROR'));
          return;
        }
        this.modalError.set(null);
        this.deciding.set({ target: 'request', mission, approve: false, request });
      });
  }
}
