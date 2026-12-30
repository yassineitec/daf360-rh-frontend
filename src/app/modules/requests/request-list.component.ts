import { Component, computed, effect, inject, OnInit, signal, untracked, viewChild, WritableSignal } from '@angular/core';
import { injectHeaderPays } from '../../core/header-pays';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, of } from 'rxjs';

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

import { RequestsService } from './requests.service';
import { EmployeeRequest, RequestCounts, RequestFilter, RequestStatus, RequestType, requestTypeName } from './models/request.model';
import { SlaCountdownPipe, SlaLevel, SlaResult } from '../../shared/sla-countdown.pipe';
import {
  RequestCardAction, RequestCardItem, RequestCardsSectionComponent, requestRef,
} from './request-cards-section.component';
import { RequestTableSectionComponent } from './request-table-section.component';
import { RequestsListStateService } from './requests-list-state.service';
import { ListViewMode } from '../../shared/view-toggle.component';
import { UserStore } from '../../core/user.store';
import { statusBadge } from '../../shared/status-badge.utils';
import { ConfirmService } from '../../core/confirm.service';
import { NotificationService } from '../../core/notification.service';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';
import {
  RecruitmentValidationSectionComponent,
  RECRUITMENT_APPROVE_PERMISSION,
} from '../recruitment-demands/recruitment-validation-section.component';
import { REQUESTS_ACCESS, decisionAccess } from './requests-access';
import { RequestDecisionModalComponent } from './request-decision-modal.component';
type MainTab = 'other' | 'recruitment';

const ACTIVE_STATUSES: RequestStatus[] = ['SUBMITTED', 'IN_REVIEW', 'PENDING_L2'];

/** Minuit LOCAL du jour `d` (+ `plusDays`), en instant ISO — borne envoyée au serveur. */
function localMidnightIso(d: Date, plusDays = 0): string {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + plusDays).toISOString();
}

/** Valeur d'un filtre à choix multiple : `daf-filter` (ou un état mémorisé ancien) peut
 *  rendre une seule chaîne au lieu d'un tableau. */
function many(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string' && x !== '');
  return typeof v === 'string' && v !== '' ? [v] : [];
}


const SLA_BADGE_VARIANT: Record<SlaLevel, 'success' | 'warning' | 'danger' | 'neutral'> = {
  ok: 'success',
  warning: 'warning',
  critical: 'danger',
  none: 'neutral',
};

/** Steps of the page guide; `tab` opens the « Demande RH » or recruitment tab first. */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'waving_hand', titleKey: 'REQUESTS_GUIDE.LIST.WELCOME.TITLE', textKey: 'REQUESTS_GUIDE.LIST.WELCOME.TEXT', tab: 'other' },
  { icon: 'monitoring', titleKey: 'REQUESTS_GUIDE.LIST.KPIS.TITLE', textKey: 'REQUESTS_GUIDE.LIST.KPIS.TEXT', target: 'kpis', tab: 'other' },
  { icon: 'search', titleKey: 'REQUESTS_GUIDE.LIST.TOOLBAR.TITLE', textKey: 'REQUESTS_GUIDE.LIST.TOOLBAR.TEXT', target: 'toolbar', tab: 'other' },
  { icon: 'inbox', titleKey: 'REQUESTS_GUIDE.LIST.ITEMS.TITLE', textKey: 'REQUESTS_GUIDE.LIST.ITEMS.TEXT', target: 'items', tab: 'other' },
  { icon: 'work', titleKey: 'REQUESTS_GUIDE.LIST.RECRUITMENT.TITLE', textKey: 'REQUESTS_GUIDE.LIST.RECRUITMENT.TEXT', tab: 'recruitment' },
  { icon: 'help', titleKey: 'REQUESTS_GUIDE.LIST.END.TITLE', textKey: 'REQUESTS_GUIDE.LIST.END.TEXT', tab: 'other' },
];

/** Card/row-ready view model — one per visible request, shared by both views. */
interface RequestCard {
  id: number;
  /** Display reference, e.g. `REQ-2026-000123`. */
  ref: string;
  employeeLabel: string;
  type: string;
  /** `RequestType.category`, translated — '' until the type catalog has loaded. */
  categoryLabel: string;
  status: ReturnType<typeof statusBadge>;
  isActive: boolean;
  sla: SlaResult | null;
  slaLabel: string;
  slaVariant: 'success' | 'warning' | 'danger' | 'neutral';
  submissionDate: string;
  /** null when the request can be cancelled; otherwise the reason to show as a tooltip. */
  cancelDisabledReason: string | null;
  /** The caller's own request — four-eyes: no « Approuver » on it (review RH-017). */
  isOwn: boolean;
  /** The caller may decide on it at its current step (V167). */
  canDecide: boolean;
  source: EmployeeRequest;
}

@Component({
  selector: 'app-request-list',
  standalone: true,
  imports: [
    MetricCardComponent,
    PageComponent,
    PageHeaderComponent,
    PaginationComponent,
    SearchToolbarComponent,
    RecruitmentValidationSectionComponent,
    RequestCardsSectionComponent,
    RequestTableSectionComponent,
    TabsComponent,
    TranslatePipe,
    PageGuideComponent,
    RequestDecisionModalComponent,
  ],
  template: `
    <!-- Canonical page per UI-PLAYBOOK §1: daf-page owns the 32px rhythm, so there are no
         space-y-* / mb-* between sections, and the title is the header's single h1. -->
    <daf-page [loading]="firstLoad()" [kpis]="4" [breadcrumbs]="breadcrumbs().length > 0">

      <!-- No "Nouvelle demande" button here: requests are raised from the shell's
           self-service page — this page is where they are processed. -->
      <daf-page-header
        [title]="'REQUESTS.LIST.TITLE' | translate"
        [subtitle]="'REQUESTS.LIST.INTRO_TITLE' | translate"
        [breadcrumbs]="breadcrumbs()"
        (breadcrumbNavigate)="onCrumb($event)" />

      <!-- KPI row — mounted once, above the tabs, and stays in place across a tab switch:
           only the four values (and what they mean) swap with the active tab, read straight
           off the "Demande de recrutement" section via viewChild when that tab is active, so
           the cards never disappear/reappear the way a per-tab block would. -->
      <section data-guide="kpis" class="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4">
        @if (canValidateRecruitment() && mainTab() === 'recruitment') {
          <daf-metric-card
            [label]="'RECRUITMENT_VALIDATION.KPI_TOTAL' | translate"
            [value]="(recruitmentSection()?.demandKpis()?.total ?? 0).toString()"
            [options]="{ icon: 'hourglass_empty', iconColor: 'text-warning', iconBg: 'bg-warning/10' }" />
          <daf-metric-card
            [label]="'RECRUITMENT_VALIDATION.KPI_HEADCOUNT' | translate"
            [value]="(recruitmentSection()?.demandKpis()?.headcount ?? 0).toString()"
            [options]="{ icon: 'groups', iconColor: 'text-primary', iconBg: 'bg-primary/10' }" />
          <daf-metric-card
            [label]="'RECRUITMENT_VALIDATION.KPI_NO_CANDIDATES' | translate"
            [value]="(recruitmentSection()?.demandKpis()?.noCandidates ?? 0).toString()"
            [options]="{ icon: 'person_search', iconColor: 'text-danger', iconBg: 'bg-danger/10' }" />
          <daf-metric-card
            [label]="'RECRUITMENT_VALIDATION.KPI_OLD' | translate"
            [value]="(recruitmentSection()?.demandKpis()?.old ?? 0).toString()"
            [options]="{ icon: 'schedule', iconColor: 'text-danger', iconBg: 'bg-danger/10' }" />
        } @else {
          <daf-metric-card
            [label]="'REQUESTS.LIST.KPI_TOTAL' | translate"
            [value]="totalActive().toString()"
            [options]="{ icon: 'inbox', iconColor: 'text-primary', iconBg: 'bg-primary/10' }" />
          <daf-metric-card
            [label]="'REQUESTS.LIST.KPI_URGENT' | translate"
            [value]="slaCounts().critical.toString()"
            [options]="{ icon: 'priority_high', iconColor: 'text-danger', iconBg: 'bg-danger/10' }" />
          <daf-metric-card
            [label]="'REQUESTS.LIST.KPI_SOON' | translate"
            [value]="slaCounts().warning.toString()"
            [options]="{ icon: 'schedule', iconColor: 'text-warning', iconBg: 'bg-warning/10' }" />
          <daf-metric-card
            [label]="'REQUESTS.LIST.KPI_OK' | translate"
            [value]="slaCounts().ok.toString()"
            [options]="{ icon: 'check_circle', iconColor: 'text-success', iconBg: 'bg-success/10' }" />
        }
      </section>

      <!-- ── Two top-level tabs, buttons above the content below — same daf-tabs
           pattern as the Affaires detail page and the recruitment popup, but as the
           page's own organizing structure this time: "Demande de recrutement" is a
           different table with a different approval chain than \`employee_requests\`,
           so it earns its own tab rather than living inside the other one.
           Only shown at all for RH_APPROVE_RECRUITMENT_DEMAND holders — everyone else
           has nothing to switch to, so they go straight to their own requests below. -->
      @if (mainTabs().length > 1) {
        <daf-tabs
          variant="underline"
          [tabs]="mainTabs()"
          [active]="mainTab()"
          (activeChange)="onMainTabChange($event)"
          [tabsLabel]="'REQUESTS.LIST.MAIN_TABS_ARIA' | translate" />
      }

      @if (canValidateRecruitment() && mainTab() === 'recruitment') {
        <app-recruitment-validation-section />
      } @else if (canViewInbox()) {
        <!-- Always-on search by employee name — a non-technical user should never need to
             scan a long list by eye to find one person. No status filter here: this list is
             the "en cours" view only (not yet answered) — a request that already has a
             response (approuvée/rejetée/annulée) moves to the /rh/requests-history
             historique instead. The "Filtres" panel narrows by urgency instead, same
             breakdown as the KPI row above. -->
        <daf-search-toolbar data-guide="toolbar"
          [placeholder]="'REQUESTS.LIST.SEARCH_PLACEHOLDER' | translate"
          [value]="searchQuery()"
          (valueChange)="onSearch($event)"
          [debounce]="300"
          [filterFields]="filterFields()"
          [filterConfig]="filterConfig()"
          (filterApply)="onFilterApply($event)"
          [views]="viewOptions()"
          [view]="viewMode()"
          (viewChange)="setView($event)"
          [table]="tableSection()?.table() ?? null" />

        @if (loadError(); as message) {
          <div class="flex flex-wrap items-center gap-2 rounded-xl bg-danger/10 px-4 py-3 text-[13px] text-danger" role="alert">
            <span class="material-symbols-outlined text-[18px]">error</span>
            {{ message }}
          </div>
        }

        <!-- Both views render at every width: the card grid goes 1 → 2 → 3 columns, the
             table scrolls horizontally inside daf-data-table (same as /rh/it-provisioning). -->
        @if (viewMode() === 'grid') {
          <app-request-cards-section data-guide="items"
            [items]="cards()"
            [loading]="loading()"
            [canApprove]="canViewInbox()"
            [emptyIcon]="isNarrowedEmpty() ? 'search_off' : 'task_alt'"
            [emptyMessage]="emptyMessage()"
            [emptyHint]="emptyHint()"
            (action)="onItemAction($event.action, $event.item)" />
        } @else {
          <app-request-table-section data-guide="items"
            [items]="cards()"
            [loading]="loading()"
            [skeletonRows]="pageSize()"
            [canApprove]="canViewInbox()"
            [tools]="true"
            [serverSort]="true"
            [sort]="sort()"
            (serverSortChange)="onSortChange($event)"
            [emptyMessage]="emptyMessage()"
            (action)="onItemAction($event.action, $event.item)" />
        }

        <!-- Same daf-pagination configuration as /rh/profiles — page-size selector +
             "1–20 sur 137" summary, always shown, not just past a first page. -->
        <daf-pagination
          [currentPage]="page()"
          [totalPages]="totalPages()"
          [totalElements]="total()"
          [pageSize]="pageSize()"
          [pageSizeOptions]="pageSizeOptions"
          [perPageLabel]="'PROFILES.LIST.PER_PAGE' | translate"
          [summaryLabel]="'PROFILES.LIST.RANGE_SUMMARY' | translate"
          (pageChange)="goPage($event)"
          (pageSizeChange)="onPageSizeChange($event)" />
      }

    </daf-page>

    <!-- « Accepter »: same window as the request page, it shows what will be done. -->
    <app-request-decision-modal
      [requestId]="acceptId()"
      mode="accept"
      (closed)="acceptId.set(null)"
      (decided)="onDecided($event)" />

    <!-- The guide opens the tab each step is about (tabChange carries the tab id). -->
    <rh-page-guide storageKey="requests" [steps]="guideSteps()" (tabChange)="onMainTabChange($event)" />
  `,
})
export class RequestListComponent implements OnInit {
  /**
   * Without the recruitment right there is no recruitment tab: its step is dropped. Without
   * HR_UPDATE_PROFILE there is no « Demande RH » tab: its list steps are dropped and the
   * general ones (welcome, KPIs, end) stay on the recruitment tab (review RH-017).
   */
  readonly guideSteps = computed(() => {
    const steps = GUIDE_STEPS.filter(st => st.tab !== 'recruitment' || this.canValidateRecruitment());
    if (this.canViewInbox()) return steps;
    return steps
      .filter(st => st.target !== 'toolbar' && st.target !== 'items')
      .map(st => ({ ...st, tab: 'recruitment' }));
  });

  /** Table view only (undefined in cards view) — its `daf-data-table` goes to the toolbar's `[table]`. */
  readonly tableSection = viewChild(RequestTableSectionComponent);

  private svc = inject(RequestsService);
  private confirm = inject(ConfirmService);
  private notification = inject(NotificationService);
  private userStore = inject(UserStore);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private translate = inject(TranslateService);
  private slaPipe = new SlaCountdownPipe();

  /**
   * Whole-page skeleton, first load only — `daf-page [loading]`.
   *
   * Separate from `loading` on purpose (UI-PLAYBOOK §5): `loading` drives the card list's own
   * skeleton on every refetch, so a tab switch or a page change never blanks the
   * header and the toolbar the way a single flag would.
   */
  firstLoad = signal(true);
  loading = signal(false);
  loadError = signal<string | null>(null);
  /** The request whose « Accepter » window is open. */
  acceptId = signal<number | null>(null);
  allRows = signal<EmployeeRequest[]>([]);
  total = signal(0);
  totalPages = signal(1);
  page = signal(0);
  pageSize = signal(100);
  readonly pageSizeOptions = [20, 50, 100];
  /** Spring `sort` from the table header (e.g. `submissionDate,asc`); null = server default. */
  sort = signal<string | null>(null);
  searchQuery = signal('');
  /** The one filter dimension left once status no longer applies here — same three levels
   *  as the KPI row above ('all' shows everything, matching the unfiltered KPI total). */
  urgencyFilter = signal<'all' | 'critical' | 'warning' | 'ok'>('all');
  /** Ids des types de demande cochés, en chaînes ([] = tous les types). */
  typeFilter = signal<string[]>([]);
  /** Statuts « en cours » cochés ([] = les trois). */
  statusFilter = signal<string[]>([]);
  /** Submission-date range from the panel: one day or [from, to]; null = no bound. */
  submittedRange = signal<Date[] | null>(null);

  /** Cards or table — both views take the same `cards()`; always opens on cards, like the other lists. */
  viewMode = signal<ListViewMode>('grid');
  readonly viewOptions = computed<ToolbarToggleOption[]>(() => {
    this.translate.currentLang();
    return [
      { id: 'grid',  icon: 'grid_view', tooltip: this.translate.instant('REQUESTS.LIST.VIEW_GRID') },
      { id: 'table', icon: 'view_list', tooltip: this.translate.instant('REQUESTS.LIST.VIEW_TABLE') },
    ];
  });

  /** Request type catalog by id — gives each card its category. */
  private readonly typesById = signal(new Map<number, RequestType>());

  /** Which of the two top-level tabs is showing — defaults to the employee's own
   *  requests, the reason most visitors land on this page. */
  mainTab = signal<MainTab>('other');

  /** Reactive reference to the child section, present only while its tab is active —
   *  read by the shared KPI row above so the cards don't need their own copy of its data. */
  readonly recruitmentSection = viewChild(RecruitmentValidationSectionComponent);

  protected readonly statusBadge = (s: string) => statusBadge(s, this.translate);

  /**
   * The « Demande RH » tab and its KPIs — review RH-017: what GET /api/hr/requests accepts (the
   * HR desk, or the second approver), not isHrManager | isAdmin. Who may accept: `canDecide`.
   */
  canViewInbox = computed(() =>
    REQUESTS_ACCESS.HR_REQUESTS.some(p => this.userStore.hasPermission(p)));

  /**
   * Gates the recruitment-validation section. Permission-based, not role-based: V31 grants
   * RH_APPROVE_RECRUITMENT_DEMAND to Directeur / DRH / Administrateur today, but the whole
   * point of a permission is that the grant can move without touching this page.
   */
  canValidateRecruitment = computed(() =>
    this.userStore.hasPermission(RECRUITMENT_APPROVE_PERMISSION));

  /** Only the tabs the caller may open; the strip is hidden when that leaves just one. */
  readonly mainTabs = computed<TabItem[]>(() => {
    this.translate.currentLang();
    const tabs: TabItem[] = [];
    if (this.canViewInbox()) {
      tabs.push({ id: 'other', label: this.translate.instant('REQUESTS.LIST.MAIN_TAB_OTHER') });
    }
    if (this.canValidateRecruitment()) {
      tabs.push({ id: 'recruitment', label: this.translate.instant('REQUESTS.LIST.MAIN_TAB_RECRUITMENT') });
    }
    return tabs;
  });

  onMainTabChange(id: string): void {
    if ((id === 'other' || id === 'recruitment') && this.mainTabs().some(t => t.id === id)) {
      this.mainTab.set(id);
    }
  }

  /** Demandes › onglet actif — only while the strip is shown (2 tabs). The title crumb
   *  carries no link: the lib renders it as a button and onCrumb() goes to the first tab. */
  readonly breadcrumbs = computed<BreadcrumbItem[]>(() => {
    const tabs = this.mainTabs();
    if (tabs.length < 2) return [];
    const tab = tabs.find(t => t.id === this.mainTab());
    return [
      { label: this.translate.instant('REQUESTS.LIST.TITLE') },
      ...(tab ? [{ label: tab.label }] : []),
    ];
  });

  onCrumb(crumb: BreadcrumbItem): void {
    const first = this.mainTabs()[0]?.id;
    if (!crumb.link && first) this.onMainTabChange(first);
  }

  // ── Mémoire de la page ─────────────────────────────────────────────────────
  private pageState = inject(RequestsListStateService);

  /**
   * Les signaux qui décrivent la page telle que l'utilisateur l'a laissée, par nom —
   * l'onglet actif, et la recherche / les filtres / le tri / la pagination de l'onglet
   * « Demande ». L'onglet « Demande de recrutement » mémorise les siens lui-même.
   */
  private readonly persisted: Record<string, WritableSignal<any>> = {
    mainTab:        this.mainTab,
    viewMode:       this.viewMode,
    searchQuery:    this.searchQuery,
    urgencyFilter:  this.urgencyFilter,
    typeFilter:     this.typeFilter,
    statusFilter:   this.statusFilter,
    submittedRange: this.submittedRange,
    sort:           this.sort,
    page:           this.page,
    pageSize:       this.pageSize,
  };

  /**
   * Chaque changement est mémorisé, pour que le retour depuis une fiche retrouve la page
   * telle qu'on l'a quittée. Le premier passage a lieu après `ngOnInit`, donc après la
   * restauration : il réécrit l'état restauré, sans l'écraser par des valeurs vides.
   */
  private readonly persistState = effect(() => {
    this.pageState.save('list', Object.fromEntries(
      Object.entries(this.persisted).map(([key, sig]) => [key, sig()])));
  });

  /** Avant le premier chargement et le premier rendu : `daf-filter` ne lit `initialValues` qu'une fois. */
  private restoreState(): void {
    const s = this.pageState.restore('list');
    if (!s) return;
    for (const [key, sig] of Object.entries(this.persisted)) {
      if (key in s) sig.set(s[key]);
    }
    // Un état mémorisé avant le choix multiple contient une chaîne : on la met en tableau.
    this.typeFilter.set(many(this.typeFilter()));
    this.statusFilter.set(many(this.statusFilter()));
  }

  currentPaysId = computed(() => this.userStore.currentUser()?.paysId ?? 1);
  /** The signed-in user as an approver — distinct from `currentProfileId` (the employee-side
   *  id used for ownership checks and cancelling). */
  currentUserId = computed(() => this.userStore.currentUser()?.userId ?? 0);
  currentProfileId = computed(() => {
    const u = this.userStore.currentUser();
    if (!u) return 0;
    const fromEmployee = parseInt(u.employeeId ?? '', 10);
    return isNaN(fromEmployee) ? u.userId : fromEmployee;
  });

  /** Only "en cours" requests ever show on this page — one that already has a response
   *  (approuvée/rejetée/annulée) belongs to the /rh/requests-history historique instead,
   *  so there is no status filter here, just this one fixed rule. */
  private readonly activeRows = computed(() =>
    this.allRows().filter((r) => ACTIVE_STATUSES.includes(r.status)));

  /** The i18n keys already used for the KPI labels double as the filter's option labels,
   *  so the two never drift out of sync ("Urgentes" means the same thing in both). */
  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return [
      {
        name: 'urgency',
        label: t('REQUESTS.LIST.FILTERS.URGENCY_LABEL'),
        type: 'select',
        options: [
          { value: 'all',      label: t('REQUESTS.LIST.FILTERS.URGENCY_ALL') },
          { value: 'critical', label: t('REQUESTS.LIST.KPI_URGENT') },
          { value: 'warning',  label: t('REQUESTS.LIST.KPI_SOON') },
          { value: 'ok',       label: t('REQUESTS.LIST.KPI_OK') },
        ],
      },
      {
        name: 'type',
        label: t('REQUESTS.LIST.COL_TYPE'),
        type: 'multiselect',
        searchable: true,
        placeholder: t('REQUESTS.LIST.FILTERS.ALL_TYPES'),
        options: this.typeOptions(),
      },
      {
        name: 'status',
        label: t('REQUESTS.LIST.FILTERS.STATUS_LABEL'),
        type: 'multiselect',
        placeholder: t('REQUESTS.LIST.FILTERS.ALL_STATUSES'),
        options: ACTIVE_STATUSES.map(code => ({ value: code, label: t('REQUESTS.STATUS.' + code) })),
      },
      {
        name: 'submitted',
        label: t('REQUESTS.LIST.COL_SUBMITTED'),
        type: 'daterange',
      },
    ];
  });

  /**
   * Les types du catalogue (pas seulement ceux de la page chargée : le filtre porte sur toutes
   * les demandes), triés par libellé. Le libellé suit la langue (EN du catalogue, sinon FR).
   */
  private readonly typeOptions = computed(() => {
    const isEn = (this.translate.currentLang() ?? '').startsWith('en');
    return [...this.typesById().values()]
      .map(t => ({ value: String(t.id), label: (isEn && t.displayNameEn) || t.displayNameFr || t.typeCode }))
      .sort((a, b) => a.label.localeCompare(b.label, isEn ? 'en' : 'fr'));
  });

  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => {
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
        urgency:   [this.urgencyFilter()],
        type:      this.typeFilter(),
        status:    this.statusFilter(),
        submitted: this.submittedRange(),
      },
    };
  });

  onFilterApply(result: FilterResult): void {
    const value = result['urgency'];
    // A reset clears the select — back to "all", the unfiltered default.
    this.urgencyFilter.set(
      value === 'critical' || value === 'warning' || value === 'ok' ? value : 'all');
    this.typeFilter.set(many(result['type']));
    this.statusFilter.set(many(result['status']));
    const range = result['submitted'];
    this.submittedRange.set(Array.isArray(range) && range.length ? range as Date[] : null);
    this.reload();
  }

  /** Recherche par nom : appliquée par le serveur sur toutes les demandes en cours. */
  onSearch(value: string): void {
    if (value === this.searchQuery()) return;
    this.searchQuery.set(value);
    this.reload();
  }

  /** True when any filter-panel field (not the search box) narrows the queue. */
  private readonly hasPanelFilter = computed(() =>
    this.urgencyFilter() !== 'all' || this.typeFilter().length > 0 || this.statusFilter().length > 0 || !!this.submittedRange());

  /**
   * La page déjà filtrée par le serveur (recherche, urgence, type, statut, date de dépôt) :
   * les filtres portent sur TOUTES les demandes en cours, pas seulement la page chargée.
   */
  visibleRows = computed(() => this.activeRows());

  /** Compteurs serveur de toute la file « en cours » (drapeaux de la navbar), hors recherche
   *  et panneau — les cartes décrivent la file entière, comme avant. */
  private readonly counts = signal<RequestCounts | null>(null);

  readonly totalActive = computed(() => this.counts()?.['total'] ?? 0);

  /** Répartition SLA de la file « en cours », comptée par le serveur (dépôt + 72 h). */
  readonly slaCounts = computed(() => {
    const c = this.counts();
    return { critical: c?.['critical'] ?? 0, warning: c?.['warning'] ?? 0, ok: c?.['ok'] ?? 0 };
  });

  readonly skeletonPlaceholders = computed(() =>
    Array.from({ length: Math.min(Math.max(this.visibleRows().length, 5), 20) }, (_, i) => i));

  /** True once search or a filter-panel field has narrowed a non-empty queue down to
   *  nothing — as opposed to the queue itself being empty, which needs different wording. */
  readonly isNarrowedEmpty = computed(() =>
    this.totalActive() > 0 && (!!this.searchQuery().trim() || this.hasPanelFilter()));

  readonly emptyMessage = computed(() => this.translate.instant(
    this.isNarrowedEmpty() ? 'REQUESTS.LIST.SEARCH_EMPTY' : 'REQUESTS.LIST.EMPTY_ACTIVE'));

  readonly emptyHint = computed(() => this.translate.instant(
    this.isNarrowedEmpty() ? 'REQUESTS.LIST.SEARCH_EMPTY_HINT' : 'REQUESTS.LIST.EMPTY_HINT'));

  readonly cards = computed<RequestCard[]>(() => {
    this.translate.currentLang();
    return this.visibleRows().map((r) => {
      const isActive = this.isActive(r.status);
      const sla = isActive ? this.requestSla(r) : null;
      const category = this.typesById().get(r.requestTypeId)?.category;
      return {
        id: r.id,
        ref: requestRef(r),
        employeeLabel: r.employeeName
          ?? this.translate.instant('REQUESTS.COMMON.PROFILE_NUMBER', { id: r.employeeProfileId }),
        type: requestTypeName(r, this.translate.currentLang()) ?? this.translate.instant('REQUESTS.COMMON.REQUEST_NUMBER', { id: r.requestTypeId }),
        categoryLabel: category ? this.translate.instant('REQUESTS.CATEGORY.' + category) : '',
        status: this.statusBadge(r.status),
        isActive,
        sla,
        slaLabel: sla ? this.slaHumanLabel(sla) : '',
        slaVariant: sla ? SLA_BADGE_VARIANT[sla.level] : 'neutral',
        submissionDate: r.submissionDate,
        cancelDisabledReason: this.cancelDisabledReason(r),
        isOwn: r.employeeProfileId === this.currentProfileId(),
        canDecide: decisionAccess(r, {
          userId: this.currentUserId(),
          profileId: this.currentProfileId(),
          has: code => this.userStore.hasPermission(code),
        }) === 'OK',
        source: r,
      };
    });
  });

  viewDetail(id: number): void {
    this.router.navigate([id], { relativeTo: this.route });
  }

  /** One handler for both views — the card grid and the table emit the same actions. */
  onItemAction(action: RequestCardAction, item: RequestCardItem): void {
    switch (action) {
      case 'view':    this.viewDetail(item.id); break;
      case 'approve': this.acceptId.set(item.id); break;
      case 'cancel':
        // The table greys the button out; this guard also covers a stale click.
        if (!item.cancelDisabledReason) this.cancel(item.source);
        break;
    }
  }

  setView(id: string): void {
    if (id !== 'grid' && id !== 'table') return;
    this.viewMode.set(id);
  }

  isActive(status: string): boolean {
    return ACTIVE_STATUSES.includes(status as RequestStatus);
  }

  /**
   * Human-readable replacement for the raw SLA countdown ("2h restantes"): a non-technical
   * reader needs to know whether to act now, today, or not yet — not a duration.
   */
  slaHumanLabel(sla: SlaResult): string {
    switch (sla.level) {
      case 'critical':
        return this.translate.instant('REQUESTS.LIST.SLA_URGENT');
      case 'warning':
        return this.translate.instant('REQUESTS.LIST.SLA_TODAY');
      case 'ok':
        return this.translate.instant('REQUESTS.LIST.SLA_OK');
      default:
        return '';
    }
  }

  /**
   * Null when the request can be cancelled (only while SUBMITTED, unchanged business rule).
   * Otherwise the reason shown on the disabled cancel button's tooltip, so the action stays
   * visible rather than disappearing — a non-technical user shouldn't have to wonder why a
   * button they expect isn't there.
   *
   * Ownership matters now that HR managers/admins can see everyone's requests here
   * (`canViewInbox`): cancelling submits the CURRENT user's profileId as the actor, so a
   * manager must never be able to cancel someone else's request from this list.
   */
  cancelDisabledReason(r: EmployeeRequest): string | null {
    if (r.employeeProfileId !== this.currentProfileId()) {
      return this.translate.instant('REQUESTS.LIST.CANCEL_REASON_NOT_OWNER');
    }
    if (r.status === 'SUBMITTED') return null;
    if (r.status === 'IN_REVIEW' || r.status === 'PENDING_L2') {
      return this.translate.instant('REQUESTS.LIST.CANCEL_REASON_PROCESSING');
    }
    return this.translate.instant('REQUESTS.LIST.CANCEL_REASON_CLOSED');
  }

  // ── Pays : les drapeaux cochés dans la navbar du shell ─────────────────────
  /** `179,64` ; undefined = « Tous les pays » (tout le périmètre du rôle). */
  readonly pays = injectHeaderPays();
  /** Pays des données affichées — ne recharger que sur un VRAI changement de drapeaux. */
  private loadedPays: string | undefined;
  /** Incrémenté à chaque chargement : une réponse lente d'une sélection précédente est ignorée. */
  private loadSeq = 0;

  /**
   * Changement de drapeaux : liste rechargée depuis la page 1. La section « Demande de
   * recrutement » suit les drapeaux d'elle-même. Sans effet sur la vue d'un simple
   * collaborateur (ses propres demandes), qui ne dépend d'aucun pays.
   */
  private readonly followHeaderPays = effect(() => {
    const pays = this.pays();
    untracked(() => {
      if (pays === this.loadedPays) return;
      this.loadedPays = pays;
      if (this.canViewInbox()) this.reload();
    });
  });

  ngOnInit() {
    this.restoreState();
    // The default tab is the first one the caller may open (a recruitment approver alone has
    // no « Demande RH » tab) — also corrects a restored tab that is no longer allowed.
    const tabs = this.mainTabs();
    if (tabs.length && !tabs.some(t => t.id === this.mainTab())) this.mainTab.set(tabs[0].id as MainTab);
    this.loadedPays = this.pays();
    // Nothing to list without the « Demande RH » tab (GET /api/hr/requests is HR_UPDATE_PROFILE).
    if (!this.canViewInbox()) {
      this.firstLoad.set(false);
      return;
    }
    // `false` : garder la page restaurée — `reload()` repart sinon de la première.
    this.reload(false);
    this.loadCounts();
    this.svc.listTypes(this.currentPaysId())
      .pipe(catchError(() => of([] as RequestType[])))
      .subscribe((types) => this.typesById.set(new Map(types.map((t) => [t.id, t]))));
  }

  reload(resetPage = true) {
    if (resetPage) this.page.set(0);
    this.loading.set(true);
    // Review RH-017: the HR view only — the « own requests » branch is gone (the route never let
    // a plain employee in, and the shell's Self-service › Mes demandes is that view).
    const sort = this.sort() ?? undefined;
    // Vue RH : les drapeaux de la navbar (absent = tout le périmètre du rôle), au lieu du
    // pays de l'utilisateur (`?? 1`) — que le serveur, sans statut, ignorait (tous les pays).
    // `open` : les demandes à traiter seulement. Sans lui, la page rapportait tous les statuts et
    // une demande ouverte pouvait rester cachée derrière une page de demandes déjà décidées.
    // Recherche + panneau Filtres envoyés au serveur : ils portent sur toutes les demandes.
    const range = this.submittedRange();
    const urgency = this.urgencyFilter();
    const filter: RequestFilter = {
      paysId: this.pays(), sort, page: this.page(), size: this.pageSize(), open: true,
      search: this.searchQuery().trim() || null,
      urgency: urgency === 'all' ? null : urgency,
      // Choix multiples : `typeId` et `statuses` répétés ; avec `open`, le serveur garde les
      // demandes en cours dont le statut est coché.
      typeIds: this.typeFilter().map(Number).filter(id => !isNaN(id)),
      statuses: this.statusFilter() as RequestStatus[],
      submittedFrom: range?.[0] ? localMidnightIso(range[0]) : null,
      submittedBefore: range?.[0] ? localMidnightIso(range[1] ?? range[0], 1) : null,
    };
    if (resetPage) this.loadCounts();
    const seq = ++this.loadSeq;
    this.svc
      .listRequests(filter)
      .pipe(catchError(() => of(null)))
      .subscribe((res) => {
        if (seq !== this.loadSeq) return;
        // Page restaurée devenue hors limites (demandes traitées entre-temps) : on retombe
        // sur la première plutôt que d'afficher une page vide.
        if (res && res.content.length === 0 && this.page() > 0) {
          this.reload();
          return;
        }
        this.loading.set(false);
        // Cleared whether or not the call succeeded: on failure the page must render its
        // real (empty) state, not sit on a skeleton forever.
        this.firstLoad.set(false);
        // A failed load must not read as « no request ».
        this.loadError.set(res ? null : this.translate.instant('REQUESTS.LIST.ERR_LOAD'));
        if (res) {
          this.allRows.set(res.content);
          this.total.set(res.totalElements);
          this.totalPages.set(res.totalPages);
        }
      });
  }

  /** Cartes KPI : toute la file « en cours » des pays cochés, comptée par le serveur. */
  private loadCounts(): void {
    this.svc.countRequests({ paysId: this.pays(), open: true })
      .pipe(catchError(() => of(null)))
      .subscribe(c => { if (c) this.counts.set(c); });
  }

  /** Server-side sort from the table (`manualSort`): the backend orders every page, so re-fetch from page 0. */
  onSortChange(sort: string | null): void {
    this.sort.set(sort);
    this.reload();
  }

  goPage(p: number) {
    this.page.set(p);
    this.reload(false);
  }

  /** `pageSizeChange` fires alone — go back to page 0 with the new size (same as /rh/profiles). */
  onPageSizeChange(size: number) {
    this.pageSize.set(size);
    this.reload();
  }

  async cancel(row: EmployeeRequest) {
    if (!(await this.confirm.ask({
      title: this.translate.instant('REQUESTS.CANCEL.TITLE'),
      message: this.translate.instant('REQUESTS.CANCEL.MESSAGE'),
      confirmLabel: this.translate.instant('REQUESTS.CANCEL.CONFIRM'),
      cancelLabel: this.translate.instant('REQUESTS.CANCEL.BACK'),
    }))) return;
    this.svc
      .cancelRequest(row.id, this.currentProfileId())
      .pipe(catchError(() => of(null)))
      .subscribe((updated) => {
        if (updated) {
          this.allRows.update((rs) => rs.map((r) => (r.id === updated.id ? updated : r)));
          this.notification.success(
            this.translate.instant('REQUESTS.CANCEL.SUCCESS'),
            this.translate.instant('REQUESTS.CANCEL.SUCCESS_TITLE'));
        } else {
          this.notification.error(this.translate.instant('REQUESTS.CANCEL.ERROR'));
        }
      });
  }

  /** Accepted: a closed request leaves the page (activeRows), a first approval changes status. */
  onDecided(updated: EmployeeRequest): void {
    this.allRows.update((rs) => rs.map((r) => (r.id === updated.id ? updated : r)));
    this.loadCounts();
  }

  /**
   * The request's SLA level, same rule as the server (EmployeeRequestService.urgencyIs) so a
   * badge, the KPI cards and the Urgence filter agree: overdue = critical, 24 h or less left =
   * warning (« Bientôt »), more than 24 h left = ok. The shared pipe calls everything under
   * 72 h « warning », and the deadline being submission + 72 h, it never said « ok ».
   */
  private requestSla(row: EmployeeRequest): SlaResult | null {
    const sla = this.slaPipe.transform(this.slaDeadline(row));
    return sla.level === 'warning' && (sla.hours ?? 0) > 24 ? { ...sla, level: 'ok' } : sla;
  }

  /** Computes a pseudo SLA deadline from submission + defaultSlaDays (we use 3 days as default). */
  slaDeadline(row: EmployeeRequest): string | null {
    if (!row.submissionDate) return null;
    const d = new Date(row.submissionDate);
    d.setDate(d.getDate() + 3);
    return d.toISOString();
  }
}
