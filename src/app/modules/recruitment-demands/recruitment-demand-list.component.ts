import { Component, computed, effect, inject, OnInit, signal, untracked, viewChild, WritableSignal } from '@angular/core';
import { injectHeaderPays } from '../../core/header-pays';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';
import { catchError, forkJoin, of } from 'rxjs';

import {
  FilterField,
  FilterResult,
  MetricCardComponent,
  PageComponent,
  PageHeaderComponent,
  PaginationComponent,
  SearchToolbarComponent,
  SearchToolbarFilterConfig,
  TabItem,
  BreadcrumbItem,
  TabsComponent,
  ToolbarToggleOption,
} from '@khalilrebhiitec/daf360';

import { UserStore } from '../../core/user.store';
import { RecruitmentDemandListFilter, RecruitmentDemandService } from './recruitment-demand.service';
import { RECRUITMENT_REASONS, RecruitmentDemandSummary, RecruitmentDemandStatus } from './recruitment-demand.model';
import { RequestsService } from '../requests/requests.service';
import { EmployeeRequest, RequestCounts, RequestFilter, RequestStatus, RequestType, requestTypeName } from '../requests/models/request.model';
import { statusBadge } from '../../shared/status-badge.utils';
import { ListViewMode } from '../../shared/view-toggle.component';
import { RequestCardItem, RequestCardsSectionComponent, requestRef } from '../requests/request-cards-section.component';
import { RequestTableSectionComponent } from '../requests/request-table-section.component';
import { RecruitmentDemandCardsSectionComponent } from './sections/recruitment-demand-cards-section.component';
import { RecruitmentDemandTableSectionComponent } from './sections/recruitment-demand-table-section.component';
import { RequestsHistoryStateService } from './requests-history-state.service';
import { REQUESTS_ACCESS } from '../requests/requests-access';

/** "En cours" (no response yet) belongs to /rh/requests — this page's "Demande" tab is
 *  the historique, so every other (decided) status shows here instead. */
const OTHER_ACTIVE_STATUSES: RequestStatus[] = ['SUBMITTED', 'IN_REVIEW', 'PENDING_L2'];

/** Bornes serveur d'une plage de jours : minuit LOCAL du 1er jour (inclus) → du lendemain du dernier (exclu). */
function instantBounds(range: Date[] | null): { from: string | null; before: string | null } {
  if (!range?.[0]) return { from: null, before: null };
  const end = range[1] ?? range[0];
  return {
    from: new Date(range[0].getFullYear(), range[0].getMonth(), range[0].getDate()).toISOString(),
    before: new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1).toISOString(),
  };
}

/**
 * Valeurs d'un filtre à choix multiple : `daf-filter` renvoie un tableau, parfois une chaîne,
 * et un état mémorisé avant le choix multiple tient une seule chaîne ('' = tout).
 */
function many(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string' && x !== '');
  return typeof v === 'string' && v !== '' ? [v] : [];
}

/** Signaux mémorisés devenus des tableaux (choix multiple) : normalisés à la restauration. */
const MULTI_KEYS = new Set(['filterStatut', 'filterDepartment', 'filterReason', 'otherStatusFilter', 'otherTypeFilter']);


/** "En cours" (no decision yet) belongs to the /rh/requests validation queue — this tab is
 *  the historique, so EN_ATTENTE is excluded from every filter/KPI/fetch below. */
type DecidedStatus = Exclude<RecruitmentDemandStatus, 'EN_ATTENTE'>;

/** Choix multiple : rien de coché = tous les statuts décidés (« Tout » sert de placeholder). */
const STATUS_FILTER_OPTS: { value: DecidedStatus; labelKey: string }[] = [
  { value: 'APPROUVEE', labelKey: 'RECRUITMENT_DEMANDS.FILTER.APPROUVEE' },
  { value: 'REJETEE',    labelKey: 'RECRUITMENT_DEMANDS.FILTER.REJETEE' },
  { value: 'ANNULEE',    labelKey: 'RECRUITMENT_DEMANDS.FILTER.ANNULEE' },
  { value: 'CLOTUREE',   labelKey: 'RECRUITMENT_DEMANDS.FILTER.CLOTUREE' },
];

/** Same traffic-light mapping as the old `.badge-*` CSS classes, in `daf-badge` terms. */
const STATUS_VARIANT: Record<RecruitmentDemandStatus, 'success' | 'warning' | 'danger' | 'neutral' | 'info'> = {
  EN_ATTENTE: 'warning',
  APPROUVEE:  'success',
  REJETEE:    'danger',
  ANNULEE:    'neutral',
  CLOTUREE:   'info',
};

/** Steps of the page guide; `tab` opens the « Demande RH » or recruitment tab first. */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'waving_hand', titleKey: 'REQUESTS_GUIDE.HISTORY.WELCOME.TITLE', textKey: 'REQUESTS_GUIDE.HISTORY.WELCOME.TEXT', tab: 'other' },
  { icon: 'tab', titleKey: 'REQUESTS_GUIDE.HISTORY.TABS.TITLE', textKey: 'REQUESTS_GUIDE.HISTORY.TABS.TEXT', target: 'tabs', tab: 'other' },
  { icon: 'search', titleKey: 'REQUESTS_GUIDE.HISTORY.OTHER.TITLE', textKey: 'REQUESTS_GUIDE.HISTORY.OTHER.TEXT', target: 'toolbar', tab: 'other' },
  { icon: 'work', titleKey: 'REQUESTS_GUIDE.HISTORY.RECRUITMENT.TITLE', textKey: 'REQUESTS_GUIDE.HISTORY.RECRUITMENT.TEXT', target: 'toolbar', tab: 'recruitment' },
  { icon: 'help', titleKey: 'REQUESTS_GUIDE.HISTORY.END.TITLE', textKey: 'REQUESTS_GUIDE.HISTORY.END.TEXT', tab: 'other' },
];

/** One KPI tile per decided status, same icon/colour language as the status badge above. */
const STATUS_KPI: Record<DecidedStatus, { labelKey: string; icon: string; iconColor: string; iconBg: string }> = {
  APPROUVEE:  { labelKey: 'RECRUITMENT_DEMANDS.FILTER.APPROUVEE',  icon: 'check_circle',    iconColor: 'text-success', iconBg: 'bg-success/10' },
  REJETEE:    { labelKey: 'RECRUITMENT_DEMANDS.FILTER.REJETEE',    icon: 'cancel',          iconColor: 'text-danger',  iconBg: 'bg-danger/10' },
  ANNULEE:    { labelKey: 'RECRUITMENT_DEMANDS.FILTER.ANNULEE',    icon: 'block',           iconColor: 'text-outline', iconBg: 'bg-surface-container' },
  CLOTUREE:   { labelKey: 'RECRUITMENT_DEMANDS.FILTER.CLOTUREE',   icon: 'task_alt',        iconColor: 'text-teal',    iconBg: 'bg-teal/10' },
};
const STATUS_KPI_ORDER: DecidedStatus[] = ['APPROUVEE', 'REJETEE', 'ANNULEE', 'CLOTUREE'];

@Component({
  selector: 'app-recruitment-demand-list',
  standalone: true,
  imports: [
    MetricCardComponent,
    PageComponent,
    PageHeaderComponent,
    PaginationComponent,
    SearchToolbarComponent,
    TabsComponent,
    TranslatePipe,
    RecruitmentDemandCardsSectionComponent,
    RecruitmentDemandTableSectionComponent,
    RequestCardsSectionComponent,
    RequestTableSectionComponent,
    PageGuideComponent,
  ],
  template: `
    <daf-page [loading]="firstLoad()" [kpis]="0" [breadcrumbs]="breadcrumbs().length > 0">

      <!-- No "Nouvelle demande" button, same as /rh/requests: requests and recruitment
           demands are raised from the shell's self-service page — this is the historique. -->
      <daf-page-header
        [title]="'RECRUITMENT_DEMANDS.LIST.TITLE' | translate"
        [breadcrumbs]="breadcrumbs()"
        (breadcrumbNavigate)="onCrumb($event)" />

      <!-- KPI row above the tabs, same place as on /rh/requests: it swaps with the active
           tab — one tile per decided status (EN_ATTENTE lives on the /rh/requests
           validation queue instead), so the whole historique's shape is visible before
           scrolling to any single card below. Purely informational: filtering still
           happens through the "Filtres" toolbar underneath. -->
      @if (mainTab() === 'recruitment') {
        <section class="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5">
          <daf-metric-card
            [label]="'RECRUITMENT_DEMANDS.LIST.KPI_TOTAL' | translate"
            [value]="kpiGrandTotal().toString()"
            [options]="{ icon: 'work', iconColor: 'text-primary', iconBg: 'bg-primary/10' }" />
          @for (kpi of statusKpis(); track kpi.status) {
            <daf-metric-card
              [label]="kpi.label"
              [value]="kpi.count.toString()"
              [options]="{ icon: kpi.icon, iconColor: kpi.iconColor, iconBg: kpi.iconBg }" />
          }
        </section>
      } @else {
        <section class="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4">
          <daf-metric-card
            [label]="'RECRUITMENT_DEMANDS.LIST.OTHER_KPI_TOTAL' | translate"
            [value]="otherDecidedCount().toString()"
            [options]="{ icon: 'inbox', iconColor: 'text-primary', iconBg: 'bg-primary/10' }" />
          @for (kpi of otherStatusKpis(); track kpi.key) {
            <daf-metric-card
              [label]="kpi.label"
              [value]="kpi.count.toString()"
              [options]="{ icon: kpi.icon, iconColor: kpi.iconColor, iconBg: kpi.iconBg }" />
          }
        </section>
      }

      <!-- Two tabs: this page is "Historique de demande" now, not just recruitment —
           its history must cover both demand types, same daf-tabs pattern as the
           Demandes page's own "Demande" / "Demande de recrutement" split. -->
      @if (mainTabs().length > 1) {
        <daf-tabs data-guide="tabs"
          variant="underline"
          [tabs]="mainTabs()"
          [active]="mainTab()"
          (activeChange)="onMainTabChange($event)"
          [tabsLabel]="'RECRUITMENT_DEMANDS.LIST.MAIN_TABS_ARIA' | translate" />
      }

      @if (mainTab() === 'recruitment') {
        <!-- Same daf-search-toolbar as the "Demande de recrutement" tab on the Demandes
             page — search on the left, the cards/table switch then "Filtres" on the right. -->
        <daf-search-toolbar data-guide="toolbar"
          [placeholder]="'RECRUITMENT_DEMANDS.LIST.SEARCH_PLACEHOLDER' | translate"
          [value]="searchQuery()"
          (valueChange)="onSearch($event)"
          [debounce]="200"
          [filterFields]="filterFields()"
          [filterConfig]="filterConfig()"
          (filterApply)="onFilterApply($event)"
          [views]="viewOptions()"
          [view]="viewMode()"
          (viewChange)="setView($event)"
          [table]="recruitmentTableSection()?.table() ?? null" />

        <!-- daf-entity-card grid or daf-data-table — same two views as /rh/it-provisioning. -->
        @if (viewMode() === 'grid') {
          <app-recruitment-demand-cards-section
            [items]="visibleItems()"
            [loading]="loading()"
            emptyIcon="work_off"
            [emptyMessage]="'RECRUITMENT_DEMANDS.LIST.EMPTY' | translate"
            (action)="viewDetail($event.demand.id)" />
        } @else {
          <app-recruitment-demand-table-section
            [items]="visibleItems()"
            [loading]="loading()"
            [skeletonRows]="pageSize()"
            [tools]="true"
            [serverSort]="true"
            [sort]="sort()"
            (serverSortChange)="onSortChange($event)"
            [emptyMessage]="'RECRUITMENT_DEMANDS.LIST.EMPTY' | translate"
            (action)="viewDetail($event.demand.id)" />
        }

        <!-- Same daf-pagination configuration as /rh/profiles — page-size selector +
             "1–20 sur 137" summary, always shown. -->
        <daf-pagination
          [currentPage]="page()"
          [totalPages]="totalPages()"
          [totalElements]="recruitmentDisplayTotal()"
          [pageSize]="pageSize()"
          [pageSizeOptions]="pageSizeOptions"
          [perPageLabel]="'PROFILES.LIST.PER_PAGE' | translate"
          [summaryLabel]="'PROFILES.LIST.RANGE_SUMMARY' | translate"
          (pageChange)="changePage($event)"
          (pageSizeChange)="onPageSizeChange($event)" />
      } @else {
        <!-- "Demande" — the employee_requests history, same card / table sections as the
             Demandes page's own "Demande" tab. Same permission split too: HR managers/admins
             see everyone's requests here, everyone else sees only their own. -->
        <!-- Same "Filtres" button folded into the toolbar as everywhere else on this page
             (and on the Demandes page's own "Demande" tab), with the same view switch. -->
        <daf-search-toolbar data-guide="toolbar"
          [placeholder]="'RECRUITMENT_DEMANDS.LIST.OTHER_SEARCH_PLACEHOLDER' | translate"
          [value]="otherSearchQuery()"
          (valueChange)="onOtherSearch($event)"
          [debounce]="300"
          [filterFields]="otherFilterFields()"
          [filterConfig]="otherFilterConfig()"
          (filterApply)="onOtherFilterApply($event)"
          [views]="viewOptions()"
          [view]="viewMode()"
          (viewChange)="setView($event)"
          [table]="otherTableSection()?.table() ?? null" />

        <!-- Same card / table sections as /rh/requests, in history mode: no cancel action
             (a decided request has nothing left to cancel), decision date instead of SLA. -->
        @if (viewMode() === 'grid') {
          <app-request-cards-section
            [items]="otherCards()"
            [loading]="otherLoading()"
            [history]="true"
            emptyIcon="inbox"
            [emptyMessage]="'RECRUITMENT_DEMANDS.LIST.OTHER_EMPTY' | translate"
            (action)="viewOtherDemand($event.item.id)" />
        } @else {
          <app-request-table-section
            [items]="otherCards()"
            [loading]="otherLoading()"
            [skeletonRows]="otherPageSize()"
            [history]="true"
            [tools]="true"
            [serverSort]="true"
            [sort]="otherSort()"
            (serverSortChange)="onOtherSortChange($event)"
            [emptyMessage]="'RECRUITMENT_DEMANDS.LIST.OTHER_EMPTY' | translate"
            (action)="viewOtherDemand($event.item.id)" />
        }

        <!-- Same daf-pagination configuration as /rh/profiles — page-size selector +
             "1–20 sur 137" summary, always shown. -->
        <daf-pagination
          [currentPage]="otherPage()"
          [totalPages]="otherTotalPages()"
          [totalElements]="otherTotal()"
          [pageSize]="otherPageSize()"
          [pageSizeOptions]="pageSizeOptions"
          [perPageLabel]="'PROFILES.LIST.PER_PAGE' | translate"
          [summaryLabel]="'PROFILES.LIST.RANGE_SUMMARY' | translate"
          (pageChange)="changeOtherPage($event)"
          (pageSizeChange)="onOtherPageSizeChange($event)" />
      }

    </daf-page>

    <!-- The guide opens the tab each step is about (tabChange carries the tab id). -->
    <rh-page-guide storageKey="requests-history" [steps]="guideSteps()" (tabChange)="onMainTabChange($event)" />
  `,
})
export class RecruitmentDemandListComponent implements OnInit {
  /**
   * Review RH-020: with a single tab, the « Onglets » step and the other tab's steps are dropped;
   * the general steps (welcome, end) open the tab the caller has.
   */
  readonly guideSteps = computed(() => {
    const ids = this.mainTabs().map(t => t.id);
    if (ids.length > 1) return GUIDE_STEPS;
    const only = ids[0] ?? 'other';
    return GUIDE_STEPS
      .filter(st => st.target !== 'tabs' && (st.target !== 'toolbar' || st.tab === only))
      .map(st => ({ ...st, tab: only }));
  });

  /** "Demande de recrutement" tab, table view only — its `daf-data-table` goes to the toolbar's `[table]`. */
  readonly recruitmentTableSection = viewChild(RecruitmentDemandTableSectionComponent);
  /** "Demande" tab, table view only — its `daf-data-table` goes to the toolbar's `[table]`. */
  readonly otherTableSection = viewChild(RequestTableSectionComponent);

  private svc          = inject(RecruitmentDemandService);
  private requestsSvc  = inject(RequestsService);
  private userStore    = inject(UserStore);
  private router       = inject(Router);
  private route        = inject(ActivatedRoute);
  private translate    = inject(TranslateService);

  /**
   * Every recruitment demand of the caller's entities — review RH-020: VIEW or APPROVE (the server
   * list accepts both); RH_CREATE_RECRUITMENT_DEMAND alone gets its own demands (GET /mine).
   */
  readonly canViewAll = () => REQUESTS_ACCESS.RECRUITMENT_ALL.some(p => this.userStore.hasPermission(p));
  /** « Demande RH » tab — review RH-020: HR_UPDATE_PROFILE (was isHrManager | isAdmin + a « mine » branch). */
  readonly canViewAllRequests = () => REQUESTS_ACCESS.HR_REQUESTS.some(p => this.userStore.hasPermission(p));
  /** « Demande de recrutement » tab (RH-020). */
  readonly canViewRecruitment = () => REQUESTS_ACCESS.RECRUITMENT_READ.some(p => this.userStore.hasPermission(p));

  readonly currentPaysId = computed(() => this.userStore.currentUser()?.paysId ?? 1);

  /** Which of the two tabs is showing — "Demande" first and by default, same order and
   *  default as the Demandes page itself; "Recrutement" is one tab away. */
  mainTab = signal<'recruitment' | 'other'>('other');

  /** Cards or table — one choice for both tabs; always opens on cards, like the other lists. */
  readonly viewMode = signal<ListViewMode>('grid');
  readonly viewOptions = computed<ToolbarToggleOption[]>(() => {
    this.translate.currentLang();
    return [
      { id: 'grid',  icon: 'grid_view', tooltip: this.translate.instant('REQUESTS.LIST.VIEW_GRID') },
      { id: 'table', icon: 'view_list', tooltip: this.translate.instant('REQUESTS.LIST.VIEW_TABLE') },
    ];
  });

  setView(id: string): void {
    if (id !== 'grid' && id !== 'table') return;
    this.viewMode.set(id);
  }
  private recruitmentLoaded = false;

  readonly mainTabs = computed<TabItem[]>(() => {
    this.translate.currentLang();
    // Review RH-020: only the tabs the caller may open; the strip is hidden when one is left.
    const tabs: TabItem[] = [];
    if (this.canViewAllRequests()) {
      tabs.push({ id: 'other', label: this.translate.instant('RECRUITMENT_DEMANDS.LIST.MAIN_TAB_OTHER') });
    }
    if (this.canViewRecruitment()) {
      tabs.push({ id: 'recruitment', label: this.translate.instant('RECRUITMENT_DEMANDS.LIST.MAIN_TAB_RECRUITMENT') });
    }
    return tabs;
  });

  /** Titre › onglet actif — only while the strip is shown (2 tabs). The title crumb
   *  carries no link: the lib renders it as a button and onCrumb() goes to the first tab. */
  readonly breadcrumbs = computed<BreadcrumbItem[]>(() => {
    const tabs = this.mainTabs();
    if (tabs.length < 2) return [];
    const tab = tabs.find(t => t.id === this.mainTab());
    return [
      { label: this.translate.instant('RECRUITMENT_DEMANDS.LIST.TITLE') },
      ...(tab ? [{ label: tab.label }] : []),
    ];
  });

  onCrumb(crumb: BreadcrumbItem): void {
    const first = this.mainTabs()[0]?.id;
    if (!crumb.link && first) this.onMainTabChange(first);
  }

  onMainTabChange(id: string): void {
    if (id !== 'recruitment' && id !== 'other') return;
    if (!this.mainTabs().some(t => t.id === id)) return;
    this.mainTab.set(id);
    // Lazy: no point fetching the recruitment history until someone actually looks.
    if (id === 'recruitment' && !this.recruitmentLoaded) {
      this.recruitmentLoaded = true;
      this.reload();
      this.loadCounts();
    }
  }

  items       = signal<RecruitmentDemandSummary[]>([]);
  total       = signal(0);
  totalPages  = signal(0);
  page        = signal(0);
  pageSize    = signal(20);
  /** Spring `sort` from the "Recrutement" table header (e.g. `submittedAt,asc`); null = server default. */
  sort        = signal<string | null>(null);
  readonly pageSizeOptions = [10, 20, 50, 100];
  firstLoad   = signal(true);
  loading     = signal(false);
  /** Statuts cochés ([] = tous les statuts décidés) — côté serveur (`statuts` répété). */
  filterStatut = signal<string[]>([]);
  searchQuery  = signal('');
  /** Libellés de département cochés ([] = tous) — côté serveur, sur toutes les demandes décidées. */
  filterDepartment = signal<string[]>([]);
  /** Codes de motif cochés ([] = tous) — côté serveur. */
  filterReason = signal<string[]>([]);
  /** Submission date range: one day or [from, to]; null = no bound — server-side. */
  filterSubmitted = signal<Date[] | null>(null);

  /** One count per decided status, independent of the current filter — feeds the KPI row. */
  private readonly statusCounts = signal<Record<DecidedStatus, number>>({
    APPROUVEE: 0, REJETEE: 0, ANNULEE: 0, CLOTUREE: 0,
  });

  readonly kpiGrandTotal = computed(() =>
    Object.values(this.statusCounts()).reduce((sum, n) => sum + n, 0));

  /** The server already excludes EN_ATTENTE (`decided`) and applies every filter: exact. */
  readonly recruitmentDisplayTotal = computed(() => this.total());

  /** Départements de tout l'historique (pas de la page chargée), pour le filtre. */
  private readonly recruitmentDepartments = signal<{ labelFr: string; labelEn: string | null }[]>([]);

  readonly statusKpis = computed(() => {
    this.translate.currentLang();
    const counts = this.statusCounts();
    return STATUS_KPI_ORDER.map((status) => ({
      status,
      count: counts[status],
      label: this.translate.instant(STATUS_KPI[status].labelKey),
      icon: STATUS_KPI[status].icon,
      iconColor: STATUS_KPI[status].iconColor,
      iconBg: STATUS_KPI[status].iconBg,
    }));
  });

  /**
   * Departments of the whole historique (plus the selected one, so it never vanishes).
   * `value` is the stored (French) label — the filter matches on it — while the shown
   * label follows the UI language, using the English name from the admin when there is one.
   */
  private readonly departmentOptions = computed(() => {
    const isEn = (this.translate.currentLang() ?? '').startsWith('en');
    const byValue = new Map<string, string>();
    for (const d of this.recruitmentDepartments()) {
      if (!byValue.has(d.labelFr)) byValue.set(d.labelFr, (isEn && d.labelEn) || d.labelFr);
    }
    for (const current of this.filterDepartment()) {
      if (!byValue.has(current)) byValue.set(current, current);
    }
    return [...byValue]
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  });

  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return [
      {
        name: 'status',
        label: t('RECRUITMENT_DEMANDS.LIST.FILTERS.STATUS_LABEL'),
        type: 'multiselect',
        placeholder: t('RECRUITMENT_DEMANDS.FILTER.ALL'),
        options: STATUS_FILTER_OPTS.map((o) => ({ value: o.value, label: t(o.labelKey) })),
      },
      {
        name: 'department',
        label: t('RECRUITMENT_DEMANDS.FORM.DEPARTMENT'),
        type: 'multiselect',
        searchable: true,
        placeholder: t('RECRUITMENT_DEMANDS.LIST.FILTERS.DEPARTMENT_ALL'),
        options: this.departmentOptions(),
      },
      {
        name: 'reason',
        label: t('RECRUITMENT_DEMANDS.LIST.COL_REASON'),
        type: 'multiselect',
        placeholder: t('RECRUITMENT_DEMANDS.LIST.FILTERS.REASON_ALL'),
        options: RECRUITMENT_REASONS.map((r) => ({
          value: r.value,
          label: t('RECRUITMENT_DEMANDS.FORM.REASON.' + r.value + '_LABEL'),
        })),
      },
      {
        name: 'submitted',
        label: t('RECRUITMENT_DEMANDS.LIST.COL_SUBMITTED'),
        type: 'daterange',
      },
    ];
  });

  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant('RECRUITMENT_DEMANDS.LIST.FILTERS.' + k);
    return {
      title:        t('TITLE'),
      triggerLabel: t('TRIGGER'),
      applyLabel:   t('APPLY'),
      cancelLabel:  t('CANCEL'),
      resetLabel:   t('RESET'),
      align:        'right',
      initialValues: {
        status:     this.filterStatut(),
        department: this.filterDepartment(),
        reason:     this.filterReason(),
        submitted:  this.filterSubmitted(),
      },
    };
  });

  readonly statusVariant = (s: RecruitmentDemandStatus) => STATUS_VARIANT[s];

  /**
   * The page as the server filtered it: `decided` keeps EN_ATTENTE out (it belongs to
   * /rh/requests), and search, department, reason and submission date cover the WHOLE
   * historique, not just the loaded page.
   */
  readonly visibleItems = computed(() => this.items());

  /** Recherche + panneau Filtres de l'onglet « Recrutement », envoyés au serveur. */
  private recruitmentFilter(): RecruitmentDemandListFilter {
    const submitted = instantBounds(this.filterSubmitted());
    return {
      decided: true,
      search: this.searchQuery().trim() || null,
      statuts: this.filterStatut() as DecidedStatus[],
      departments: this.filterDepartment(),
      reasons: this.filterReason(),
      submittedFrom: submitted.from,
      submittedBefore: submitted.before,
    };
  }

  /** Recherche (intitulé, département) : appliquée par le serveur sur tout l'historique. */
  onSearch(value: string): void {
    if (value === this.searchQuery()) return;
    this.searchQuery.set(value);
    this.reload();
  }

  // ── "Autres demandes" tab (employee_requests history) ─────────────────────
  otherItems      = signal<EmployeeRequest[]>([]);
  otherTotal      = signal(0);
  otherTotalPages = signal(0);
  otherPage       = signal(0);
  otherPageSize   = signal(100);
  otherLoading    = signal(false);
  otherSearchQuery = signal('');
  /** Statuts cochés parmi approved / rejected / cancelled ([] = toutes les demandes décidées). */
  otherStatusFilter = signal<string[]>([]);
  /** Ids des types cochés, en chaînes ([] = tous) — côté serveur, `typeId` répété. */
  otherTypeFilter = signal<string[]>([]);
  /** Submission date range: one day or [from, to]; null = no bound — server-side (submittedFrom / submittedBefore). */
  otherSubmittedFilter = signal<Date[] | null>(null);
  /** Decision date range (resolution date, or last update for cancelled ones) — server-side (decidedFrom / decidedBefore). */
  otherDecidedFilter = signal<Date[] | null>(null);
  /** Server-side sort of the "Demande" table (Spring `sort`, e.g. `resolutionDate,desc`) — test of `manualSort`. */
  otherSort = signal<string | null>(null);
  /** Request type catalogue of the current pays — feeds the "Type de demande" filter. */
  private readonly requestTypes = signal<RequestType[]>([]);

  // ── Mémoire de la page ─────────────────────────────────────────────────────
  private pageState = inject(RequestsHistoryStateService);

  /**
   * Les signaux qui décrivent la page telle que l'utilisateur l'a laissée, par nom —
   * l'onglet actif, la vue, et recherche / filtres / tri / pagination des deux onglets.
   */
  private readonly persisted: Record<string, WritableSignal<any>> = {
    mainTab:              this.mainTab,
    viewMode:             this.viewMode,
    searchQuery:          this.searchQuery,
    filterStatut:         this.filterStatut,
    filterDepartment:     this.filterDepartment,
    filterReason:         this.filterReason,
    filterSubmitted:      this.filterSubmitted,
    sort:                 this.sort,
    page:                 this.page,
    pageSize:             this.pageSize,
    otherSearchQuery:     this.otherSearchQuery,
    otherStatusFilter:    this.otherStatusFilter,
    otherTypeFilter:      this.otherTypeFilter,
    otherSubmittedFilter: this.otherSubmittedFilter,
    otherDecidedFilter:   this.otherDecidedFilter,
    otherSort:            this.otherSort,
    otherPage:            this.otherPage,
    otherPageSize:        this.otherPageSize,
  };

  /**
   * Chaque changement est mémorisé, pour que le retour depuis une fiche retrouve la page
   * telle qu'on l'a quittée. Le premier passage a lieu après `ngOnInit`, donc après la
   * restauration : il réécrit l'état restauré, sans l'écraser par des valeurs vides.
   */
  private readonly persistState = effect(() => {
    this.pageState.save(Object.fromEntries(
      Object.entries(this.persisted).map(([key, sig]) => [key, sig()])));
  });

  /** Avant les premiers chargements et le premier rendu : `daf-filter` ne lit `initialValues` qu'une fois. */
  private restoreState(): void {
    const s = this.pageState.restore();
    if (!s) return;
    for (const [key, sig] of Object.entries(this.persisted)) {
      if (key in s) sig.set(MULTI_KEYS.has(key) ? many(s[key]) : s[key]);
    }
    // Ancien état mémorisé : « all » était la valeur « tous les statuts ».
    this.otherStatusFilter.update(v => v.filter(x => x !== 'all'));
  }

  /** "En cours" never appears in this filter — that status lives on /rh/requests only.
   *  "Tout" here means every decided request, not literally every status. */
  readonly otherFilterFields = computed<FilterField[]>(() => {
    const lang = this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return [{
      name: 'status',
      label: this.translate.instant('REQUESTS.LIST.FILTERS.STATUS_LABEL'),
      type: 'multiselect',
      // Rien de coché = toutes les demandes décidées.
      placeholder: this.translate.instant('RECRUITMENT_DEMANDS.LIST.OTHER_FILTER_ALL', { count: this.otherDecidedCount() }),
      options: [
        { value: 'approved', label: this.translate.instant('RECRUITMENT_DEMANDS.LIST.OTHER_FILTER_APPROVED', { count: this.otherApprovedCount() }) },
        { value: 'rejected',  label: this.translate.instant('RECRUITMENT_DEMANDS.LIST.OTHER_FILTER_REJECTED', { count: this.otherRejectedCount() }) },
        { value: 'cancelled', label: this.translate.instant('RECRUITMENT_DEMANDS.LIST.OTHER_FILTER_CANCELLED', { count: this.otherCancelledCount() }) },
      ],
    }, {
      name: 'type',
      label: t('REQUESTS.LIST.COL_TYPE'),
      type: 'multiselect',
      searchable: true,
      placeholder: t('REQUESTS.LIST.FILTERS.TYPE_ALL'),
      options: this.requestTypes().map((rt) => ({
        value: String(rt.id),
        label: (lang === 'en' ? rt.displayNameEn : rt.displayNameFr) || rt.displayNameFr || rt.typeCode,
      })),
    }, {
      name: 'submitted',
      label: t('REQUESTS.LIST.COL_SUBMITTED'),
      type: 'daterange',
    }, {
      name: 'decided',
      label: t('REQUESTS.LIST.FILTERS.DECIDED_LABEL'),
      type: 'daterange',
    }];
  });

  readonly otherFilterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant('REQUESTS.LIST.FILTERS.' + k);
    return {
      title:        t('TITLE'),
      triggerLabel: t('TRIGGER'),
      applyLabel:   t('APPLY'),
      cancelLabel:  t('CANCEL'),
      resetLabel:   t('RESET'),
      align:        'right',
      initialValues: {
        status:    this.otherStatusFilter(),
        type:      this.otherTypeFilter(),
        submitted: this.otherSubmittedFilter(),
        decided:   this.otherDecidedFilter(),
      },
    };
  });

  onOtherFilterApply(result: FilterResult): void {
    // Une réinitialisation vide la sélection : [] = toutes les demandes décidées.
    this.otherStatusFilter.set(many(result['status'])
      .filter(v => v === 'approved' || v === 'rejected' || v === 'cancelled'));
    this.otherTypeFilter.set(many(result['type']));
    const submitted = result['submitted'];
    this.otherSubmittedFilter.set(Array.isArray(submitted) && submitted.length ? submitted as Date[] : null);
    const decided = result['decided'];
    this.otherDecidedFilter.set(Array.isArray(decided) && decided.length ? decided as Date[] : null);
    // Tous ces filtres sont appliqués par le serveur — retour à la page 1.
    this.otherPage.set(0);
    this.loadOther();
  }

  /** Recherche par nom : appliquée par le serveur sur tout l'historique. */
  onOtherSearch(value: string): void {
    if (value === this.otherSearchQuery()) return;
    this.otherSearchQuery.set(value);
    this.otherPage.set(0);
    this.loadOther();
  }

  /** Only decided requests (already have a response) ever reach this tab — "en cours" ones
   *  belong to /rh/requests instead. */
  private readonly otherDecidedItems = computed(() =>
    this.otherItems().filter((r) => !OTHER_ACTIVE_STATUSES.includes(r.status)));

  /**
   * La page déjà filtrée par le serveur (statut, type, dates de dépôt et de décision, nom) :
   * les filtres portent sur TOUT l'historique, pas seulement la page chargée.
   */
  readonly otherVisibleItems = computed(() => this.otherDecidedItems());

  /** Compteurs serveur de tout l'historique décidé (drapeaux de la navbar), hors filtres. */
  private readonly otherCounts = signal<RequestCounts | null>(null);

  readonly otherDecidedCount = computed(() => this.otherCounts()?.['total'] ?? 0);
  readonly otherApprovedCount = computed(() => this.otherCounts()?.['APPROVED'] ?? 0);
  readonly otherRejectedCount = computed(() => this.otherCounts()?.['REJECTED'] ?? 0);
  readonly otherCancelledCount = computed(() => this.otherCounts()?.['CANCELLED'] ?? 0);

  readonly otherStatusKpis = computed(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant('RECRUITMENT_DEMANDS.LIST.' + k);
    return [
      { key: 'approved',  count: this.otherApprovedCount(),  label: t('OTHER_KPI_APPROVED'),
        icon: 'check_circle', iconColor: 'text-success', iconBg: 'bg-success/10' },
      { key: 'rejected',  count: this.otherRejectedCount(),  label: t('OTHER_KPI_REJECTED'),
        icon: 'cancel',       iconColor: 'text-danger',  iconBg: 'bg-danger/10' },
      { key: 'cancelled', count: this.otherCancelledCount(), label: t('OTHER_KPI_CANCELLED'),
        icon: 'block',        iconColor: 'text-outline', iconBg: 'bg-surface-container' },
    ];
  });

  /** Same view model as the /rh/requests cards, flagged as decided: no SLA, no cancel. */
  readonly otherCards = computed<RequestCardItem[]>(() => {
    this.translate.currentLang();
    const categories = new Map(this.requestTypes().map((t) => [t.id, t.category]));
    return this.otherVisibleItems().map((r) => {
      const category = categories.get(r.requestTypeId);
      return {
        id: r.id,
        ref: requestRef(r),
        employeeLabel: r.employeeName
          ?? this.translate.instant('REQUESTS.COMMON.PROFILE_NUMBER', { id: r.employeeProfileId }),
        type: requestTypeName(r, this.translate.currentLang()) ?? this.translate.instant('REQUESTS.COMMON.REQUEST_NUMBER', { id: r.requestTypeId }),
        categoryLabel: category ? this.translate.instant('REQUESTS.CATEGORY.' + category) : '',
        status: statusBadge(r.status, this.translate),
        isActive: false,
        sla: null,
        slaLabel: '',
        slaVariant: 'neutral',
        submissionDate: r.submissionDate,
        cancelDisabledReason: this.translate.instant('REQUESTS.LIST.CANCEL_REASON_CLOSED'),
        source: r,
      };
    });
  });

  /** A header click in the table: the backend sorts, so re-fetch from page 0 in the new order. */
  onOtherSortChange(sort: string | null): void {
    this.otherSort.set(sort);
    this.otherPage.set(0);
    this.loadOther();
  }

  changeOtherPage(p: number): void {
    this.otherPage.set(p);
    this.loadOther();
  }

  /** `pageSizeChange` fires alone — go back to page 0 with the new size (same as /rh/profiles). */
  onOtherPageSizeChange(size: number): void {
    this.otherPageSize.set(size);
    this.otherPage.set(0);
    this.loadOther();
  }

  /**
   * `from=history` : la fiche (partagée avec `/rh/requests`) ramène alors ici, onglet
   * « Demande » restauré, et non à la file des demandes en cours.
   */
  viewOtherDemand(id: number): void {
    this.router.navigate(['/rh/requests', id], { queryParams: { from: 'history' } });
  }

  // ── Pays : les drapeaux cochés dans la navbar du shell ─────────────────────
  /** `179,64` ; undefined = « Tous les pays » (tout le périmètre du rôle, côté serveur). */
  readonly pays = injectHeaderPays();
  /** Pays des données affichées — ne recharger que sur un VRAI changement de drapeaux. */
  private loadedPays: string | undefined;
  /** Incrémentés à chaque chargement : une réponse lente d'une sélection précédente est ignorée. */
  private otherSeq = 0;
  private loadSeq = 0;
  private countsSeq = 0;

  /**
   * Changement de drapeaux : l'onglet « Demande » repart de la page 1 ; « Recrutement »
   * aussi, s'il a déjà été ouvert (sinon il se chargera à la bascule, avec les drapeaux).
   * Sans effet sur la vue « mes demandes » d'un simple collaborateur.
   */
  private readonly followHeaderPays = effect(() => {
    const pays = this.pays();
    untracked(() => {
      if (pays === this.loadedPays) return;
      this.loadedPays = pays;
      if (this.canViewAllRequests()) {
        this.otherPage.set(0);
        this.loadOther();
      }
      if (this.recruitmentLoaded && this.canViewAll()) {
        this.reload();
        this.loadCounts();
      }
    });
  });

  private loadOther(): void {
    this.otherLoading.set(true);
    // Size 100, same as the Demandes page's own "Demande" tab: large enough that the KPI
    // tiles above can be counted straight from this batch, no separate count-per-status call.
    const typeIds = this.otherTypeFilter().map(Number).filter(n => Number.isFinite(n));
    // Vue RH : les drapeaux de la navbar, au lieu du pays de l'utilisateur.
    // Review RH-020: the RH view only (GET /api/hr/requests = HR_UPDATE_PROFILE) — the « mine »
    // branch is gone, the employee has his history in the shell's Self-service.
    const submitted = instantBounds(this.otherSubmittedFilter());
    const decided = instantBounds(this.otherDecidedFilter());
    const filter: RequestFilter = {
      paysId: this.pays(), typeIds, page: this.otherPage(), size: this.otherPageSize(),
      decided: true,
      // Statuts cochés, `statuses` répété ; aucun = toutes les décidées (`decided`).
      statuses: this.otherStatusFilter().map(s => s.toUpperCase() as RequestStatus),
      search: this.otherSearchQuery().trim() || null,
      submittedFrom: submitted.from, submittedBefore: submitted.before,
      // Décision = resolutionDate, ou updatedAt pour une annulation (côté serveur aussi).
      decidedFrom: decided.from, decidedBefore: decided.before,
    };
    const sort = this.otherSort() ?? undefined;
    const seq = ++this.otherSeq;
    // Les cartes KPI : un appel de compteurs à chaque rechargement de l'historique (léger).
    this.loadOtherCounts();

    this.requestsSvc.listRequests({ ...filter, sort })
      .pipe(catchError(() => of(null)))
      .subscribe((res) => {
        if (seq !== this.otherSeq) return;
        // Page restaurée devenue hors limites : on retombe sur la première plutôt que
        // d'afficher une page vide.
        if (res && res.content.length === 0 && this.otherPage() > 0) {
          this.otherPage.set(0);
          this.loadOther();
          return;
        }
        this.otherLoading.set(false);
        // "Demande" is the default tab, so its first fetch is what clears the whole-page
        // skeleton — recruitment's own `load()` only runs once someone switches tabs.
        this.firstLoad.set(false);
        if (res) {
          this.otherItems.set(res.content);
          this.otherTotal.set(res.totalElements);
          this.otherTotalPages.set(res.totalPages);
        }
      });
  }

  /** Cartes KPI de l'onglet « Demande » : tout l'historique décidé des pays cochés. */
  private loadOtherCounts(): void {
    this.requestsSvc.countRequests({ paysId: this.pays(), decided: true })
      .pipe(catchError(() => of(null)))
      .subscribe(c => { if (c) this.otherCounts.set(c); });
  }

  ngOnInit(): void {
    this.restoreState();
    // Default tab = the first one the caller may open (also corrects a restored tab no longer allowed).
    const tabs = this.mainTabs();
    if (tabs.length && !tabs.some(t => t.id === this.mainTab())) {
      this.mainTab.set(tabs[0].id as 'recruitment' | 'other');
    }
    this.loadedPays = this.pays();
    if (this.canViewAllRequests()) this.loadOther();
    // Retour sur l'onglet « Recrutement » : il ne se charge sinon qu'à la bascule
    // (`onMainTabChange`). `load()` et non `reload()`, pour garder la page restaurée.
    if (this.mainTab() === 'recruitment') {
      this.recruitmentLoaded = true;
      this.load();
      this.loadCounts();
    }
    this.requestsSvc.listTypes(this.currentPaysId())
      .pipe(catchError(() => of([] as RequestType[])))
      .subscribe((types) => this.requestTypes.set(types));
  }

  reload(): void {
    this.page.set(0);
    this.load();
  }

  onFilterApply(result: FilterResult): void {
    this.filterStatut.set(many(result['status']));
    this.filterDepartment.set(many(result['department']));
    this.filterReason.set(many(result['reason']));
    const submitted = result['submitted'];
    this.filterSubmitted.set(Array.isArray(submitted) && submitted.length ? submitted as Date[] : null);
    this.reload();
  }

  /** Server-side sort from the table (`manualSort`): the backend orders every page, so re-fetch from page 0. */
  onSortChange(sort: string | null): void {
    this.sort.set(sort);
    this.page.set(0);
    this.load();
  }

  changePage(p: number): void {
    this.page.set(p);
    this.load();
  }

  /** `pageSizeChange` fires alone — go back to page 0 with the new size (same as /rh/profiles). */
  onPageSizeChange(size: number): void {
    this.pageSize.set(size);
    this.page.set(0);
    this.load();
  }

  viewDetail(id: number): void {
    this.router.navigate([id], { relativeTo: this.route });
  }

  private load(): void {
    this.loading.set(true);
    const seq = ++this.loadSeq;

    // Vue RH : les drapeaux de la navbar (absent = tout le périmètre du rôle). Le test
    // `paysId &&` d'avant renvoyait un administrateur sans entité vers « mes demandes ».
    // Les statuts cochés partent dans le filtre (`statuts` répété), plus dans `statut` unique.
    const filter = this.recruitmentFilter();
    const obs$ = this.canViewAll()
      ? this.svc.listByPays(this.pays(), '', this.page(), this.pageSize(), this.sort(), filter)
      : this.svc.listMine('', this.page(), this.pageSize(), this.sort(), filter);

    obs$.pipe(catchError(() => of({ content: [], totalElements: 0, totalPages: 0, number: 0, size: this.pageSize() })))
      .subscribe((r) => {
        if (seq !== this.loadSeq) return;
        // Page restaurée devenue hors limites : on retombe sur la première.
        if (r.content.length === 0 && this.page() > 0) {
          this.page.set(0);
          this.load();
          return;
        }
        this.items.set(r.content);
        this.total.set(r.totalElements);
        this.totalPages.set(r.totalPages);
        this.loading.set(false);
        this.firstLoad.set(false);
      });
  }

  /**
   * One page-of-1 request per status just to read `totalElements` off each response —
   * there is no dedicated counts endpoint, and this is cheaper than fetching every
   * demand to count them client-side.
   */
  private loadCounts(): void {
    const pays = this.pays();
    const seq = ++this.countsSeq;
    // Options du filtre Département : tout l'historique décidé, pas la page chargée.
    (this.canViewAll()
      ? this.svc.summaryByPays(pays, '', { decided: true })
      : this.svc.summaryMine('', { decided: true })
    ).pipe(catchError(() => of(null)))
      .subscribe((s) => { if (s && seq === this.countsSeq) this.recruitmentDepartments.set(s.departments); });
    const countFor = (statut: RecruitmentDemandStatus) =>
      (this.canViewAll()
        ? this.svc.listByPays(pays, statut, 0, 1)
        : this.svc.listMine(statut, 0, 1)
      ).pipe(catchError(() => of(null)));

    forkJoin(Object.fromEntries(STATUS_KPI_ORDER.map((s) => [s, countFor(s)])) as Record<
      DecidedStatus, ReturnType<typeof countFor>
    >).subscribe((res) => {
      if (seq !== this.countsSeq) return;
      this.statusCounts.set(
        STATUS_KPI_ORDER.reduce((acc, s) => {
          acc[s] = res[s]?.totalElements ?? 0;
          return acc;
        }, {} as Record<DecidedStatus, number>),
      );
    });
  }
}
