import { Component, OnInit, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { injectHeaderPays } from '../../core/header-pays';
import { Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';
import { catchError, forkJoin, of } from 'rxjs';
import {
  BadgeCell,
  BadgeOptions,
  ButtonComponent,
  DafHasPermissionDirective,
  FilterField,
  FilterResult,
  MetricCardComponent,
  PageComponent,
  PageHeaderComponent,
  PaginationComponent,
  SearchToolbarComponent,
  SearchToolbarFilterConfig,
} from '@khalilrebhiitec/daf360';

import { ConfirmService } from '../../core/confirm.service';
import { UserStore } from '../../core/user.store';
import { statusBadge } from '../../shared/status-badge.utils';
import { RefDataService } from '../../core/ref/ref-data.service';
import { RefDataItem } from '../../core/ref/ref-data.model';
import { RecruitmentDemandService } from '../recruitment-demands/recruitment-demand.service';
import { ApprovedDemandOption } from '../recruitment-demands/recruitment-demand.model';
import { CandidateService } from './candidate.service';
import { RejectModalComponent } from './reject-modal.component';
import { CandidateListStateService } from './candidate-list-state.service';
import {
  CandidateHistoryItem,
  CandidateListItem,
  CandidateListQuery,
  CandidateStats,
  CandidateStatus,
  PageResponse,
} from './candidate.model';
import { CandidatesTableSectionComponent } from './sections/candidates-table-section.component';
import { CandidateDossierPanelComponent } from './sections/candidate-dossier-panel.component';

const PAGE_SIZE = 10;
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

/** Candidate status codes, in workflow order, for the status filter. */
const STATUS_CODES: CandidateStatus[] = [
  'PENDING', 'ACCEPTED', 'OFFER_SENT', 'REJECTED', 'IT_IN_PROGRESS',
  'EMAIL_RECEIVED', 'HR_IN_PROGRESS', 'HIRED', 'ARCHIVED',
];

/** Demand filter value for "no recruitment demand" — never a real demand id. */
const SPONTANEOUS = 'SPONTANEOUS';

/**
 * Valeur d'un filtre multi-sélection : `daf-filter` rend un tableau, parfois une chaîne ;
 * un état mémorisé avant le passage en multi peut encore tenir une chaîne seule.
 */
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
  { icon: 'waving_hand', titleKey: 'CAND_LIST_GUIDE.WELCOME.TITLE', textKey: 'CAND_LIST_GUIDE.WELCOME.TEXT' },
  { icon: 'monitoring', titleKey: 'CAND_LIST_GUIDE.KPIS.TITLE', textKey: 'CAND_LIST_GUIDE.KPIS.TEXT', target: 'kpis' },
  { icon: 'search', titleKey: 'CAND_LIST_GUIDE.TOOLBAR.TITLE', textKey: 'CAND_LIST_GUIDE.TOOLBAR.TEXT', target: 'toolbar' },
  { icon: 'table_rows', titleKey: 'CAND_LIST_GUIDE.TABLE.TITLE', textKey: 'CAND_LIST_GUIDE.TABLE.TEXT', target: 'table' },
  { icon: 'help', titleKey: 'CAND_LIST_GUIDE.END.TITLE', textKey: 'CAND_LIST_GUIDE.END.TEXT' },
];

/**
 * /rh/candidates/list — the flat, server-paginated candidate register.
 *
 * Architecture follows UI-PLAYBOOK §1 + §8b: `daf-page` + `daf-page-header` +
 * the KPI row + `daf-search-toolbar` + `rh-candidates-table-section` +
 * `daf-pagination`, with the per-candidate decision history and the MS365
 * automation explainer moved into `rh-candidate-dossier-panel`, a right-edge
 * `daf-drawer` (§10e). All state lives here; both sections are stateless.
 *
 * The table is the **same component** /rh/recrutement's list view uses — the two
 * were byte-for-byte identical `daf-data-table` blocks maintained separately.
 */
@Component({
  selector: 'app-candidate-list',
  standalone: true,
  imports: [
    ButtonComponent,
    DafHasPermissionDirective,
    MetricCardComponent,
    PageComponent,
    PageHeaderComponent,
    PaginationComponent,
    SearchToolbarComponent,
    CandidatesTableSectionComponent,
    CandidateDossierPanelComponent,
    RejectModalComponent,
    TranslatePipe,
    PageGuideComponent,
  ],
  templateUrl: './candidate-list.component.html',
})
export class CandidateListComponent implements OnInit {
  readonly guideSteps = GUIDE_STEPS;

  /** The candidate table — its `daf-data-table` goes to the toolbar's `[table]`. */
  readonly tableSection = viewChild(CandidatesTableSectionComponent);

  private svc       = inject(CandidateService);
  private confirm   = inject(ConfirmService);
  private router    = inject(Router);
  private translate = inject(TranslateService);
  private refData   = inject(RefDataService);
  private demandSvc = inject(RecruitmentDemandService);
  readonly userStore = inject(UserStore);

  // ── Data ───────────────────────────────────────────────────────────────────
  readonly page  = signal<PageResponse<CandidateListItem> | null>(null);
  readonly stats = signal<CandidateStats>({ total: 0, pending: 0, accepted: 0, hired: 0 });
  /** Filter-panel option sources, loaded once for the user's entity. */
  private readonly departments   = signal<RefDataItem[]>([]);
  private readonly demandOptions = signal<ApprovedDemandOption[]>([]);

  readonly candidates    = computed(() => this.page()?.content ?? []);
  readonly totalElements = computed(() => this.page()?.totalElements ?? 0);
  readonly totalPages    = computed(() => this.page()?.totalPages ?? 0);

  /** Whole-page skeleton — first load only (UI-PLAYBOOK §5). */
  readonly firstLoad = signal(true);
  /** Every subsequent fetch — skeleton rows inside the table only. */
  readonly loading   = signal(false);

  // ── View state ─────────────────────────────────────────────────────────────
  readonly search       = signal('');
  /** Statuts cochés ([] = tous). */
  readonly statusFilter = signal<string[]>([]);
  /** Department ids as strings ([] = all) — the filter panel's multiselect value. */
  readonly departmentFilter = signal<string[]>([]);
  /** Demand ids as strings and/or `SPONTANEOUS` ([] = all). */
  readonly demandFilter     = signal<string[]>([]);
  /** Application-date range from the panel: one day or [from, to]; null = no bound. */
  readonly createdRange     = signal<Date[] | null>(null);
  readonly currentPage  = signal(0);
  /** Server-side sort from the table header (Spring `sort`, e.g. `firstName,asc`); null = server order. */
  readonly sort         = signal<string | null>(null);
  readonly pageSize     = signal(PAGE_SIZE);
  readonly pageSizeOptions = PAGE_SIZE_OPTIONS;

  // ── Mémoire de la liste ────────────────────────────────────────────────────
  private listState = inject(CandidateListStateService);

  /**
   * Chaque changement de recherche, de filtre, de tri ou de page est mémorisé, pour que le
   * retour depuis la fiche d'un candidat retrouve la liste telle qu'on l'a quittée. Pas le
   * panneau du dossier : c'est un aperçu ouvert sur la page, pas un réglage de la liste.
   * Le premier passage a lieu après `ngOnInit`, donc après la restauration.
   */
  private readonly persistState = effect(() => {
    this.listState.save({
      search:           this.search(),
      statusFilter:     this.statusFilter(),
      departmentFilter: this.departmentFilter(),
      demandFilter:     this.demandFilter(),
      createdRange:     this.createdRange(),
      sort:             this.sort(),
      page:             this.currentPage(),
      pageSize:         this.pageSize(),
    });
  });

  /** Avant le premier chargement et le premier rendu : `daf-filter` ne lit `initialValues` qu'une fois. */
  private restoreState(): void {
    const s = this.listState.restore();
    if (!s) return;
    this.search.set(s.search);
    this.statusFilter.set(many(s.statusFilter));
    this.departmentFilter.set(many(s.departmentFilter));
    this.demandFilter.set(many(s.demandFilter));
    this.createdRange.set(s.createdRange);
    this.sort.set(s.sort);
    this.currentPage.set(s.page);
    this.pageSize.set(s.pageSize);
  }

  // ── Dossier drawer ─────────────────────────────────────────────────────────
  readonly selectedId       = signal<number | null>(null);
  readonly dossierOpen      = signal(false);
  readonly history        = signal<CandidateHistoryItem[]>([]);
  readonly historyLoading = signal(false);

  readonly selectedCandidate = computed(() =>
    this.candidates().find(c => c.id === this.selectedId()) ?? null,
  );

  // ── Actions ────────────────────────────────────────────────────────────────
  readonly rejectTarget = signal<CandidateListItem | null>(null);
  readonly actioningId  = signal<number | null>(null);
  readonly actionError  = signal<string | null>(null);

  readonly canAcceptReject = computed(() => this.userStore.hasPermission('ACCEPT_REJECT_CANDIDATE'));

  // ── Toolbar ────────────────────────────────────────────────────────────────
  /** The status dropdown belongs *inside* the filter panel, not loose in a toggled row. */
  readonly filterFields = computed<FilterField[]>(() => {
    const lang = this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return [
      {
        name: 'status',
        label: t('CANDIDATES.LIST.COL_STATUS'),
        type: 'multiselect',
        placeholder: t('CANDIDATES.FILTERS.ALL_STATUSES'),
        options: STATUS_CODES.map(code => ({
          value: code,
          label: t('CANDIDATES.STATUS.' + code),
        })),
      },
      {
        name: 'demand',
        label: t('CANDIDATES.FILTERS.DEMAND'),
        type: 'multiselect',
        searchable: true,
        placeholder: t('CANDIDATES.FILTERS.ALL_DEMANDS'),
        options: [
          { value: SPONTANEOUS, label: t('CANDIDATES.FILTERS.SPONTANEOUS') },
          ...this.demandOptions().map(d => ({ value: String(d.id), label: d.label })),
        ],
      },
      {
        name: 'department',
        label: t('CANDIDATES.FILTERS.DEPARTMENT'),
        type: 'multiselect',
        searchable: true,
        placeholder: t('CANDIDATES.FILTERS.ALL_DEPARTMENTS'),
        options: this.departments().map(d => ({
          value: String(d.id),
          label: (lang === 'en' ? d.labelEn : d.labelFr) || d.labelFr || d.labelEn,
        })),
      },
      {
        name: 'createdAt',
        label: t('CANDIDATES.FILTERS.APPLIED_ON'),
        type: 'daterange',
      },
    ];
  });

  /**
   * `initialValues` is a seed read once on first open, and a `select` needs the
   * panel's internal shape — a `string[]`, not a bare string (§10b).
   */
  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return {
      title:        t('CANDIDATES.FILTERS.TITLE'),
      applyLabel:   t('CANDIDATES.FILTERS.APPLY'),
      cancelLabel:  t('CANDIDATES.FILTERS.CANCEL'),
      resetLabel:   t('CANDIDATES.FILTERS.RESET'),
      triggerLabel: t('CANDIDATES.FILTERS.TRIGGER'),
      align:        'right',
      initialValues: {
        status:     this.statusFilter(),
        demand:     this.demandFilter(),
        department: this.departmentFilter(),
        createdAt:  this.createdRange(),
      },
    };
  });

  // ── Presentation callbacks handed to the sections ──────────────────────────
  readonly statusLabel = computed(() => {
    this.translate.currentLang();
    return (status: string) => this.translate.instant('CANDIDATES.STATUS.' + status);
  });

  /** Translated label + the shared badge variant, for the table's badge column. */
  readonly statusBadgeCell = computed(() => {
    this.translate.currentLang();
    return (status: string): BadgeCell => ({
      label:   this.translate.instant('CANDIDATES.STATUS.' + status),
      options: statusBadge(status).options as BadgeOptions,
    });
  });

  // ── KPI tiles ──────────────────────────────────────────────────────────────
  readonly totalMetricValue   = computed(() => this.stats().total.toLocaleString('fr-FR'));
  readonly pendingMetricValue = computed(() => this.stats().pending.toLocaleString('fr-FR'));
  readonly hiredMetricValue   = computed(() => this.stats().hired.toLocaleString('fr-FR'));

  // ── Load ───────────────────────────────────────────────────────────────────
  ngOnInit(): void {
    this.restoreState();
    this.loadedPays = this.pays();
    forkJoin({
      stats: this.svc.getStats(this.pays()).pipe(catchError(() => of(null))),
      page:  this.svc.getCandidates(this.query()).pipe(catchError(() => of(null))),
    }).subscribe(({ stats, page }) => {
      if (stats) this.stats.set(stats);
      if (page)  this.page.set(page);
      this.firstLoad.set(false);
      // Page restaurée devenue hors limites (candidats archivés entre-temps) : on retombe
      // sur la première plutôt que d'afficher une page vide.
      if (page && page.content.length === 0 && this.currentPage() > 0) {
        this.currentPage.set(0);
        this.loadCandidates();
      }
    });

    this.loadFilterOptions();
  }

  /** Every filter of the panel is applied server-side. */
  private query(): CandidateListQuery {
    const demand = this.demandFilter();
    const range  = this.createdRange();
    return {
      // Les drapeaux de la navbar ; absent = tout le périmètre du rôle (serveur).
      paysId:       this.pays(),
      statuses:      this.statusFilter(),
      search:        this.search()       || undefined,
      departmentIds: this.departmentFilter().map(Number),
      // « Sans demande » coché avec des demandes : le serveur rend l'union des deux.
      spontaneous:   demand.includes(SPONTANEOUS) || undefined,
      demandIds:     demand.filter(d => d !== SPONTANEOUS).map(Number),
      createdFrom:  range?.[0] ? toIsoDay(range[0]) : undefined,
      // A single picked day is a one-day range.
      createdTo:    range?.[0] ? toIsoDay(range[1] ?? range[0]) : undefined,
      sort:         this.sort() ?? undefined,
      page:         this.currentPage(),
      size:         this.pageSize(),
    };
  }

  /**
   * The demand and department options of the filter panel, for the navbar's countries.
   * Both endpoints take ONE pays: one flag → that one; none → the user's own (as before);
   * several → departments unfiltered then narrowed here, demands fetched per country.
   */
  private loadFilterOptions(): void {
    const ids = (this.pays() ?? '').split(',').filter(Boolean).map(Number);
    const own = this.userStore.currentUser()?.paysId;
    const single = ids.length === 1 ? ids[0] : ids.length === 0 ? own : undefined;
    this.refData.getDepartments(single).subscribe(items =>
      this.departments.set((items ?? [])
        .filter(d => d.isActive !== false)
        .filter(d => ids.length < 2 || (d.paysId != null && ids.includes(d.paysId)))));
    const demandPays = single != null ? [single] : ids;
    if (demandPays.length === 0) { this.demandOptions.set([]); return; }
    forkJoin(demandPays.map(id => this.demandSvc.getApprovedOptions(id)
        .pipe(catchError(() => of([] as ApprovedDemandOption[])))))
      .subscribe(lists => this.demandOptions.set(lists.flat()));
  }

  // ── Pays : les drapeaux cochés dans la navbar du shell ─────────────────────
  /** `179,64` ; undefined = « Tous les pays » (tout le périmètre du rôle). */
  readonly pays = injectHeaderPays();
  /** Pays des données affichées — ne recharger que sur un VRAI changement de drapeaux. */
  private loadedPays: string | undefined;

  /**
   * Changement de drapeaux = nouveau jeu de résultats : page 0, liste, KPI et options du
   * panneau rechargés. Le premier passage arrive après `ngOnInit`, qui a déjà tout chargé.
   */
  private readonly followHeaderPays = effect(() => {
    const pays = this.pays();
    untracked(() => {
      if (pays === this.loadedPays) return;
      this.loadedPays = pays;
      this.currentPage.set(0);
      this.loadCandidates();
      this.loadStats();
      this.loadFilterOptions();
    });
  });

  private loadCandidates(): void {
    this.loading.set(true);
    this.svc.getCandidates(this.query()).subscribe({
      next:  r  => { this.page.set(r); this.loading.set(false); },
      error: () => this.loading.set(false),
    });
  }

  private loadStats(): void {
    this.svc.getStats(this.pays()).subscribe({ next: s => this.stats.set(s), error: () => {} });
  }

  // ── Toolbar handlers ───────────────────────────────────────────────────────
  onSearch(value: string): void {
    if (value === this.search()) return; // daf-search-toolbar re-emits on blur
    this.search.set(value ?? '');
    this.currentPage.set(0);
    this.loadCandidates();
  }

  applyFilters(result: FilterResult): void {
    const range = result['createdAt'];
    this.statusFilter.set(many(result['status']));
    this.demandFilter.set(many(result['demand']));
    this.departmentFilter.set(many(result['department']));
    this.createdRange.set(Array.isArray(range) && range.length ? range as Date[] : null);
    this.currentPage.set(0);
    this.loadCandidates();
  }

  onPageChange(page: number): void {
    this.currentPage.set(page);
    this.loadCandidates();
  }

  /** A header click in the table: the backend orders every page, so re-fetch from page 0. */
  onSortChange(sort: string | null): void {
    this.sort.set(sort);
    this.currentPage.set(0);
    this.loadCandidates();
  }

  /** `pageSizeChange` fires alone — the page decides to go back to page 0 (§7). */
  onPageSizeChange(size: number): void {
    this.pageSize.set(size);
    this.currentPage.set(0);
    this.loadCandidates();
  }

  // ── Navigation ─────────────────────────────────────────────────────────────
  onNewCandidate(): void { this.router.navigate(['/rh/candidates', 'new']); }
  /**
   * `from=list` : le fil d'Ariane de la fiche ramène alors ici, et non au Kanban de
   * `/rh/candidates` — c'est ce retour qui retrouve la liste filtrée.
   */
  onView(id: number): void {
    this.router.navigate(['/rh/candidates', id], { queryParams: { from: 'list' } });
  }

  // ── Dossier drawer ─────────────────────────────────────────────────────────
  /** A row click opens the dossier; the row's "Voir" button opens the candidate. */
  openDossier(candidateId: number): void {
    this.dossierOpen.set(true);
    if (this.selectedId() === candidateId) return; // already loaded
    this.selectedId.set(candidateId);
    this.historyLoading.set(true);
    this.history.set([]);
    this.svc.getHistory(candidateId).subscribe({
      next:  h  => { this.history.set(h); this.historyLoading.set(false); },
      error: () => this.historyLoading.set(false),
    });
  }

  // ── Accept / reject (PENDING candidates only) ──────────────────────────────
  async quickAccept({ candidate, event }: { candidate: CandidateListItem; event: Event }): Promise<void> {
    event.stopPropagation();
    if (!(await this.confirm.ask({
      title:   this.translate.instant('CANDIDATES.CONFIRM.ACCEPT_TITLE'),
      message: this.translate.instant('CANDIDATES.CONFIRM.ACCEPT_MESSAGE', { name: `${candidate.firstName} ${candidate.lastName}` }),
      confirmLabel: this.translate.instant('CANDIDATES.ACTIONS.ACCEPT'), icon: 'check_circle',
    }))) return;

    this.actioningId.set(candidate.id);
    this.actionError.set(null);
    this.svc.accept(candidate.id).subscribe({
      next:  () => { this.actioningId.set(null); this.reload(); },
      error: err => {
        this.actioningId.set(null);
        this.actionError.set(err?.error?.detail ?? err?.error?.message ?? this.translate.instant('CANDIDATES.ERRORS.GENERIC'));
      },
    });
  }

  openRejectModal({ candidate, event }: { candidate: CandidateListItem; event: Event }): void {
    event.stopPropagation();
    this.actionError.set(null);
    this.rejectTarget.set(candidate);
  }

  onRejected(): void {
    this.rejectTarget.set(null);
    this.reload();
  }

  /** After an action: the list, the KPIs and — if it's open — the dossier history. */
  private reload(): void {
    this.loadCandidates();
    this.loadStats();
    const id = this.selectedId();
    if (id != null) {
      this.historyLoading.set(true);
      this.svc.getHistory(id).subscribe({
        next:  h  => { this.history.set(h); this.historyLoading.set(false); },
        error: () => this.historyLoading.set(false),
      });
    }
  }
}
