import { DepartureReasonLabelService } from './departure-reason-labels.service';
import { Component, OnInit, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { injectHeaderPays } from '../../core/header-pays';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';
import { catchError, map, of } from 'rxjs';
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
import { employeeAvatar } from '../../shared/utils/avatar.utils';

import { OffboardingService } from './offboarding.service';
import {
  DEPARTURE_REASONS, DepartureReason, OFFBOARDING_STATUSES, OffboardingStatus,
  OffboardingWorkflowInstance,
} from './models/offboarding.model';
import { StageCode, boardStageOf, isActive, isOverdue, onBoard } from './offboarding-display';
import { OffboardingCardsSectionComponent } from './sections/offboarding-cards-section.component';
import {
  OffboardingSort, OffboardingTableSectionComponent, sortOffboarding,
} from './sections/offboarding-table-section.component';
import { OffboardingBoardSectionComponent } from './sections/offboarding-board-section.component';
import { OffboardingListStateService } from './offboarding-list-state.service';
import {
  OFFBOARDING_KANBAN_COLUMN_DEFS, OffboardingKanbanColumn, byLastWorkingDayAsc,
} from './offboarding-kanban.model';

const PAGE_SIZE = 10;
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

/**
 * `kanban` is the default, matching the recruitment board: its columns are the seven
 * stages, so the board is the view that shows which department each file is waiting on.
 */
type ViewMode = 'kanban' | 'list';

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
  { icon: 'waving_hand', titleKey: 'OFFBOARDING_GUIDE.LIST.WELCOME.TITLE', textKey: 'OFFBOARDING_GUIDE.LIST.WELCOME.TEXT' },
  { icon: 'monitoring', titleKey: 'OFFBOARDING_GUIDE.LIST.KPIS.TITLE', textKey: 'OFFBOARDING_GUIDE.LIST.KPIS.TEXT', target: 'kpis' },
  { icon: 'search', titleKey: 'OFFBOARDING_GUIDE.LIST.TOOLBAR.TITLE', textKey: 'OFFBOARDING_GUIDE.LIST.TOOLBAR.TEXT', target: 'toolbar' },
  { icon: 'view_kanban', titleKey: 'OFFBOARDING_GUIDE.LIST.BOARD.TITLE', textKey: 'OFFBOARDING_GUIDE.LIST.BOARD.TEXT', target: 'items' },
  { icon: 'help', titleKey: 'OFFBOARDING_GUIDE.LIST.END.TITLE', textKey: 'OFFBOARDING_GUIDE.LIST.END.TEXT' },
];

/**
 * /rh/offboarding — canonical page shape (UI-PLAYBOOK §1): `daf-page` +
 * `daf-page-header` + the KPI row + `daf-search-toolbar` + one section per view +
 * `daf-pagination`.
 *
 * Was `/rh/lifecycle` (`LifecycleDashboardComponent`). The module, the route, the
 * nav entry, the files and the `OFFBOARDING.*` i18n block were all renamed: every
 * endpoint it calls is already `/api/hr/offboarding`, and "lifecycle" collided with
 * the *employee* lifecycle (contract status) on `/rh/profiles/:id`, which is a
 * different thing and keeps its name.
 *
 * The endpoint returns the whole list in one call, so search, the status filter and
 * paging are all client-side projections of `items`.
 */
@Component({
  selector: 'rh-offboarding-list',
  standalone: true,
  imports: [
    MetricCardComponent,
    PageComponent,
    PageHeaderComponent,
    PaginationComponent,
    SearchToolbarComponent,
    TabsComponent,
    LifecycleHistoryTableComponent,
    OffboardingCardsSectionComponent,
    OffboardingTableSectionComponent,
    OffboardingBoardSectionComponent,
    PageGuideComponent,
    TranslatePipe,
  ],
  templateUrl: './offboarding-list.component.html',
})
export class OffboardingListComponent implements OnInit {
  readonly guideSteps = GUIDE_STEPS;

  /** Table view only (undefined in kanban / cards views) — its `daf-data-table` goes to the toolbar's `[table]`. */
  readonly tableSection = viewChild(OffboardingTableSectionComponent);

  private svc       = inject(OffboardingService);
  protected readonly reasons = inject(DepartureReasonLabelService);
  private router    = inject(Router);
  private route     = inject(ActivatedRoute);
  private translate = inject(TranslateService);

  // No `canManage` / UserStore here any more: it existed only to gate the "Démarrer un
  // offboarding" button, which has moved to the employee's profile page. This page is
  // read-only — every mutation happens inside a file, which has its own per-stage gates.

  // ── Tabs ───────────────────────────────────────────────────────────────────
  /** « Dossiers » (the board / list) | « Historique » — in the URL (?tab=history). */
  readonly activeTab = tabParam<'files' | 'history'>(['files', 'history'], 'files');

  readonly tabs = computed<TabItem[]>(() => {
    this.translate.currentLang();
    return [
      { id: 'files',   label: this.translate.instant('OFFBOARDING.LIST.TAB_FILES'), icon: 'logout' },
      { id: 'history', label: this.translate.instant('HISTORY.TAB'),              icon: 'history' },
    ];
  });

  /** Offboarding (— motif) › onglet actif. The title crumb carries no link: the lib renders
   *  it as a button and onCrumb() goes back to the first tab. */
  readonly breadcrumbs = computed<BreadcrumbItem[]>(() => {
    const tab = this.tabs().find(t => t.id === this.activeTab());
    return [
      { label: this.pageTitle() },
      ...(tab ? [{ label: tab.label }] : []),
    ];
  });

  onCrumb(crumb: BreadcrumbItem): void {
    if (!crumb.link) this.activeTab.set('files');
  }

  /**
   * The history of this page's population — one departure reason on a /type/:reason page.
   * The template recreates the table when the reason changes (sibling type pages reuse this
   * component), so each source call reads the current reason.
   */
  readonly historySource = computed(() => {
    // Rebuilt when the navbar flags change: the history table then reloads those countries.
    const pays = this.pays();
    return (from: string | null, to: string | null) => this.svc.getHistory(this.routeReason(), from, to, pays);
  });

  readonly historyAvatar = (e: HistoryEntry) =>
    employeeAvatar(e.subjectProfileId ?? null, e.subjectPhotoUrl ?? null, e.subjectGender ?? null);

  readonly historyLabels: HistoryLabels = {
    subject:      () => this.translate.instant('HISTORY.COL_EMPLOYEE'),
    subtitle:     () => this.translate.instant('OFFBOARDING.HISTORY.REASON'),
    subtitleText: e => (e.subjectSubtitle ? this.reasons.label(e.subjectSubtitle) : ''),
    action:   e => this.tr('OFFBOARDING.AUDIT.ACTION.' + e.action, e.action),
    category: c => this.tr('OFFBOARDING.HISTORY.CATEGORY.' + c, c),
    status:   c => this.tr('OFFBOARDING.HISTORY.STATUS.' + c, c),
    detailPrefix: 'OFFBOARDING.HISTORY.DETAIL.',
    categoryVariant: c => (c === 'FILE' ? 'primary' : 'neutral'),
  };

  /** A history line opens its departure file (breadcrumb back to this type page, as from the board). */
  openHistory(e: HistoryEntry): void {
    if (e.subjectId != null) this.open(e.subjectId);
  }

  /** Key the template tracks to recreate the history table on a reason change. */
  readonly historyKey = computed(() => [this.routeReason() ?? 'ALL']);

  private tr(key: string, fallback: string): string {
    const v = this.translate.instant(key);
    return v && v !== key ? v : fallback;
  }

  // ── Data ───────────────────────────────────────────────────────────────────
  readonly items = signal<OffboardingWorkflowInstance[]>([]);
  /** Whole-page skeleton — first load only (UI-PLAYBOOK §5). */
  readonly firstLoad = signal(true);
  /** Every reload after that — skeletons inside the affected section only. */
  readonly loading = signal(false);

  // ── View state ─────────────────────────────────────────────────────────────
  readonly viewMode     = signal<ViewMode>('kanban');
  readonly search       = signal('');
  /** Statuts cochés dans le panneau (multi-sélection) ; vide = tous. */
  readonly statusFilter = signal<string[]>([]);
  /** Departure-reason codes (empty = all, multi-sélection) — only offered on the unscoped page. */
  readonly reasonFilter = signal<string[]>([]);
  /** Last-working-day range from the panel: one day or [from, to]; null = no bound. */
  readonly lastDayRange = signal<Date[] | null>(null);
  /** Only running files that are late — SLA breached or next task past its due date. */
  readonly lateOnly     = signal(false);
  readonly currentPage  = signal(0);
  readonly pageSize     = signal(PAGE_SIZE);
  readonly pageSizeOptions = PAGE_SIZE_OPTIONS;

  // ── Departure-reason scope (the sidebar's sub-entries) ─────────────────────
  /**
   * `type/:reason` → the reason CODE, or null on the unscoped `/rh/offboarding`.
   *
   * Read as a signal off `paramMap` rather than from `snapshot`: Angular reuses this
   * component instance when moving between two sibling `type/:reason` URLs, so a
   * snapshot read would keep showing the first reason opened.
   *
   * An unknown code resolves to null — a hand-typed URL then shows the full list
   * rather than an empty page that looks like "no departures of this kind".
   */
  private readonly routeReason = toSignal(
    this.route.paramMap.pipe(
      map(p => {
        const code = p.get('reason');
        return code && (DEPARTURE_REASONS as readonly string[]).includes(code)
          ? (code as DepartureReason)
          : null;
      }),
    ),
    { initialValue: null },
  );

  /**
   * The population this page is about: every file when unscoped, one reason otherwise.
   * Search, the status filter, the KPIs, the board and paging are all projections of
   * THIS, not of `items` — otherwise a category page would show "12 actifs" over a
   * board holding three cards.
   */
  readonly scopedItems = computed(() => {
    const reason = this.routeReason();
    return reason ? this.items().filter(w => w.departureReason === reason) : this.items();
  });

  /**
   * Archived files, fetched only while the status filter asks for them: the default list
   * (`/api/hr/offboarding` without status) leaves ARCHIVED out — the retention state — so
   * filtering « Archivé » on it always gave an empty list. Kept apart from `items` so the
   * KPIs and the board keep counting the working set.
   */
  readonly archivedItems = signal<OffboardingWorkflowInstance[]>([]);
  private readonly scopedArchived = computed(() => {
    const reason = this.routeReason();
    return reason ? this.archivedItems().filter(w => w.departureReason === reason) : this.archivedItems();
  });
  private archivedSeq = 0;
  private archivedLoadedFor: string | undefined | null = null;

  /** Loads the archived files of the flags shown, once per flag set while « Archivé » is on. */
  private loadArchived(force = false): void {
    if (!this.statusFilter().includes('ARCHIVED')) return;
    const pays = this.pays();
    if (!force && this.archivedLoadedFor === pays) return;
    const seq = ++this.archivedSeq;
    this.loading.set(true);
    this.svc.listOffboarding({ paysId: pays, status: 'ARCHIVED' }).pipe(catchError(() => of([])))
      .subscribe(list => {
        if (seq !== this.archivedSeq) return;
        this.archivedItems.set(list);
        this.archivedLoadedFor = pays;
        this.loading.set(false);
      });
  }

  /**
   * Switching category while deep in the pager would land on a page that does not exist
   * in the new, smaller population. Same shape as `holidays-admin` / `role-list`.
   *
   * The panel's reason filter goes too: a category page hides that field, so a value left
   * over from the unscoped page would narrow the list with no visible way to clear it.
   *
   * Seulement sur un VRAI changement de motif, pas au premier passage : celui-ci a lieu
   * après `ngOnInit`, et effacerait la page et le filtre que `restoreState()` vient de
   * remettre au retour d'un dossier.
   */
  private lastReason: DepartureReason | null | undefined = undefined;
  private resetPageOnReasonChange = effect(() => {
    const reason = this.routeReason();
    if (this.lastReason !== undefined && reason !== this.lastReason) {
      this.currentPage.set(0);
      this.reasonFilter.set([]);
    }
    this.lastReason = reason;
  });

  readonly filteredItems = computed(() => {
    this.translate.currentLang();
    const term   = this.search().trim().toLowerCase();
    const status = this.statusFilter();
    const reasonCode = this.reasonFilter();
    const range  = this.lastDayRange();
    const from = range?.[0] ? toIsoDay(range[0]) : null;
    const to   = range?.[0] ? toIsoDay(range[1] ?? range[0]) : null; // one day = one-day range
    const lateOnly = this.lateOnly();
    // « Archivé » coché seul : les archivés ; avec d'autres statuts : la liste de travail
    // plus les archivés (la liste par défaut n'en contient aucun, donc pas de doublon).
    const source = !status.includes('ARCHIVED') ? this.scopedItems()
      : status.length === 1 ? this.scopedArchived()
      : [...this.scopedItems(), ...this.scopedArchived()];
    return source.filter(w => {
      const reason = this.reasons.label(w.departureReason).toLowerCase();
      const matchesTerm = !term
        || (w.employeeFullName ?? '').toLowerCase().includes(term)
        || (w.handoverManagerName ?? '').toLowerCase().includes(term)
        || reason.includes(term);
      // `lastWorkingDay` is an ISO date, so string comparison is date order. Null until the
      // declaration sets it — such a file never matches a picked range.
      const lastDay = w.lastWorkingDay?.slice(0, 10) ?? null;
      return matchesTerm
        && (!status.length || status.includes(w.status))
        && (!reasonCode.length || reasonCode.includes(w.departureReason))
        && (!from || (!!lastDay && lastDay >= from && lastDay <= to!))
        && (!lateOnly || (isActive(w) && (w.slaBreachFlag || isOverdue(w))));
    });
  });

  /** List-table header sort — applied to the whole filtered set, before paging. Kept across
   *  views. (The board has its own per-column `columnSort`, unrelated to this one.) */
  readonly tableSort = signal<OffboardingSort | null>(null);
  readonly sortedItems = computed(() => sortOffboarding(this.filteredItems(), this.tableSort()));

  readonly totalElements = computed(() => this.filteredItems().length);
  readonly totalPages    = computed(() => Math.ceil(this.totalElements() / this.pageSize()));

  readonly pagedItems = computed(() => {
    const start = this.currentPage() * this.pageSize();
    return this.sortedItems().slice(start, start + this.pageSize());
  });

  // ── Kanban board ───────────────────────────────────────────────────────────
  /** Per-column sort direction, keyed by column key. Toggled from the column header. */
  private readonly columnSort = signal<Record<string, 'asc' | 'desc'>>({});

  /**
   * Board columns built from the FULL filtered list, not `pagedItems` — a board that only
   * held one page would silently hide files and misreport its column counts. Paging stays
   * bound to the grid/table views.
   *
   * Grouped by stage, resolved once per file through `boardStageOf` and bucketed, rather
   * than re-scanning the list per column: `stageProgressOf` runs the whole stage resolver
   * over every task of the file, so a filter-per-column would run it 7×.
   */
  readonly boardColumns = computed<OffboardingKanbanColumn[]>(() => {
    this.translate.currentLang();
    const sort = this.columnSort();

    // Seeded with every column so an empty stage still renders its column, and the
    // tuple is annotated: a bare `[def.key, []]` infers an array, not a Map entry.
    const buckets = new Map<StageCode, OffboardingWorkflowInstance[]>(
      OFFBOARDING_KANBAN_COLUMN_DEFS.map(
        def => [def.key, []] as [StageCode, OffboardingWorkflowInstance[]],
      ),
    );
    // A finished file stays in Clôture until the end of the month its process ended (onBoard).
    for (const wf of this.filteredItems()) {
      if (onBoard(wf)) buckets.get(boardStageOf(wf))?.push(wf);
    }

    return OFFBOARDING_KANBAN_COLUMN_DEFS.map(def => {
      const dir = sort[def.key] ?? 'asc';
      return {
        key: def.key,
        label: this.translate.instant(def.labelKey),
        icon: def.icon,
        accent: def.accent,
        badgeBg: def.badgeBg,
        sortDir: dir,
        items: (buckets.get(def.key) ?? [])
          .sort((a, b) => dir === 'asc' ? byLastWorkingDayAsc(a, b) : byLastWorkingDayAsc(b, a)),
      };
    });
  });

  toggleColumnSort(key: string): void {
    this.columnSort.update(s => ({ ...s, [key]: (s[key] ?? 'asc') === 'asc' ? 'desc' : 'asc' }));
  }

  // ── Mémoire de la liste ────────────────────────────────────────────────────
  private listState = inject(OffboardingListStateService);

  /**
   * Chaque changement de vue, de recherche, de filtre, de tri ou de page est mémorisé, avec
   * le motif de la page, pour que le retour depuis un dossier retrouve la liste telle qu'on
   * l'a quittée. Le premier passage a lieu après `ngOnInit`, donc après la restauration.
   */
  private readonly persistState = effect(() => {
    this.listState.save({
      scope:        this.routeReason(),
      viewMode:     this.viewMode(),
      search:       this.search(),
      statusFilter: this.statusFilter(),
      reasonFilter: this.reasonFilter(),
      lastDayRange: this.lastDayRange(),
      lateOnly:     this.lateOnly(),
      tableSort:    this.tableSort(),
      columnSort:   this.columnSort(),
      page:         this.currentPage(),
      pageSize:     this.pageSize(),
    });
  });

  /** Avant le premier rendu : `daf-filter` ne lit `initialValues` qu'une fois. */
  private restoreState(): void {
    const s = this.listState.restore(this.routeReason());
    if (!s) return;
    this.viewMode.set(s.viewMode);
    this.search.set(s.search);
    // Un ancien état peut contenir une chaîne seule.
    this.statusFilter.set(many(s.statusFilter));
    this.reasonFilter.set(many(s.reasonFilter));
    this.lastDayRange.set(s.lastDayRange);
    this.lateOnly.set(s.lateOnly);
    this.tableSort.set(s.tableSort);
    this.columnSort.set(s.columnSort);
    this.currentPage.set(s.page);
    this.pageSize.set(s.pageSize);
  }

  /** The table and the cards share one empty message, and it knows about the filter. */
  readonly emptyMessage = computed(() => {
    this.translate.currentLang();
    // EMPTY_FILTERED names the status, so it only fits when one status is all that is set.
    if (this.search() || this.reasonFilter().length || this.lastDayRange() || this.lateOnly()
        || this.statusFilter().length > 1) {
      return this.translate.instant('OFFBOARDING.LIST.EMPTY_NO_MATCH');
    }
    if (this.statusFilter().length) {
      return this.translate.instant('OFFBOARDING.LIST.EMPTY_FILTERED');
    }
    // A category page with nothing in it is not the same as an empty module.
    return this.translate.instant(
      this.routeReason() ? 'OFFBOARDING.LIST.EMPTY_REASON' : 'OFFBOARDING.LIST.EMPTY',
    );
  });

  // ── Header ─────────────────────────────────────────────────────────────────
  /** Translated label of the scoped reason, e.g. "Démission". */
  private readonly reasonLabel = computed(() => {
    this.translate.currentLang();
    const reason = this.routeReason();
    return reason ? this.reasons.label(reason) : '';
  });

  readonly pageTitle = computed(() => {
    this.translate.currentLang();
    return this.routeReason()
      ? this.translate.instant('OFFBOARDING.LIST.TITLE_REASON', { reason: this.reasonLabel() })
      : this.translate.instant('OFFBOARDING.LIST.TITLE');
  });

  readonly pageSubtitle = computed(() => {
    this.translate.currentLang();
    return this.routeReason()
      ? this.translate.instant('OFFBOARDING.LIST.SUBTITLE_REASON', { reason: this.reasonLabel() })
      : this.translate.instant('OFFBOARDING.LIST.SUBTITLE');
  });

  // ── KPIs ───────────────────────────────────────────────────────────────────
  // Off `scopedItems`, so on a category page the tiles count that category. They stay
  // blind to the search box and the status filter — a KPI row that moved with the
  // filters could never be read as "the state of this population".
  readonly stats = computed(() => {
    const all = this.scopedItems();
    const active = all.filter(isActive);
    return {
      active:    active.length,
      blocked:   active.filter(w => w.status === 'BLOCKED').length,
      slaBreach: active.filter(w => w.slaBreachFlag).length,
      validated: all.filter(w => w.status === 'VALIDATED').length,
    };
  });

  readonly activeDelta = computed<MetricDelta | null>(() => {
    this.translate.currentLang();
    const overdue = this.scopedItems().filter(w => isActive(w) && isOverdue(w)).length;
    return overdue === 0
      ? { value: this.translate.instant('OFFBOARDING.LIST.DELTA_ON_TRACK'), direction: 'up' }
      : { value: this.translate.instant('OFFBOARDING.LIST.DELTA_OVERDUE_TASKS', { count: overdue }), direction: 'down' };
  });

  readonly blockedDelta = computed<MetricDelta | null>(() => {
    this.translate.currentLang();
    const blocked = this.stats().blocked;
    if (blocked === 0) return null;
    return {
      value: this.translate.instant('OFFBOARDING.LIST.DELTA_BLOCKING', { count: blocked }),
      direction: 'down',
    };
  });

  readonly slaDelta = computed<MetricDelta | null>(() => {
    this.translate.currentLang();
    const breach = this.stats().slaBreach;
    if (breach === 0) return null;
    return {
      value: this.translate.instant('OFFBOARDING.LIST.DELTA_SLA', { count: breach }),
      direction: 'down',
    };
  });

  readonly validatedDelta = computed<MetricDelta | null>(() => {
    this.translate.currentLang();
    const total = this.scopedItems().length;
    if (total === 0) return null;
    const pct = Math.round((this.stats().validated / total) * 100);
    return {
      value: this.translate.instant('OFFBOARDING.LIST.DELTA_VALIDATED', { pct }),
      direction: pct >= 50 ? 'up' : 'neutral',
    };
  });

  // ── Toolbar ────────────────────────────────────────────────────────────────
  /** The status dropdown belongs *inside* the filter panel, not loose above the table. */
  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const fields: FilterField[] = [
      {
        name: 'status',
        label: t('OFFBOARDING.LIST.COL_STATUS'),
        type: 'multiselect',
        placeholder: t('OFFBOARDING.LIST.ALL_STATUSES'),
        options: OFFBOARDING_STATUSES.map((code: OffboardingStatus) => ({
          value: code,
          label: t('OFFBOARDING.STATUS.' + code),
        })),
      },
      {
        name: 'lastDay',
        label: t('OFFBOARDING.LIST.COL_LAST_DAY'),
        type: 'daterange',
      },
      {
        name: 'late',
        label: t('OFFBOARDING.LIST.FILTERS.LATE_ONLY'),
        type: 'checkbox',
      },
    ];
    // A category page is already one reason — the field would offer a single choice.
    if (!this.routeReason()) {
      fields.splice(1, 0, {
        name: 'reason',
        label: t('OFFBOARDING.LIST.COL_REASON'),
        type: 'multiselect',
        placeholder: t('OFFBOARDING.LIST.FILTERS.ALL_REASONS'),
        options: DEPARTURE_REASONS.map(code => ({
          value: code,
          label: this.reasons.label(code),
        })),
      });
    }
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
      title:        t('OFFBOARDING.LIST.FILTERS.TITLE'),
      applyLabel:   t('OFFBOARDING.LIST.FILTERS.APPLY'),
      cancelLabel:  t('OFFBOARDING.LIST.FILTERS.CANCEL'),
      resetLabel:   t('OFFBOARDING.LIST.FILTERS.RESET'),
      triggerLabel: t('OFFBOARDING.LIST.FILTERS.TRIGGER'),
      align:        'right',
      initialValues: {
        status:  this.statusFilter(),
        reason:  this.reasonFilter(),
        lastDay: this.lastDayRange(),
        late:    this.lateOnly(),
      },
    };
  });

  readonly viewOptions = computed<ToolbarToggleOption[]>(() => {
    this.translate.currentLang();
    return [
      { id: 'kanban', icon: 'view_kanban', tooltip: this.translate.instant('OFFBOARDING.LIST.VIEW_KANBAN') },
      { id: 'list', icon: 'view_list', tooltip: this.translate.instant('OFFBOARDING.LIST.VIEW_LIST') },
    ];
  });

  // ── Load ───────────────────────────────────────────────────────────────────
  // ── Pays : les drapeaux cochés dans la navbar du shell ─────────────────────
  /** `179,64` ; undefined = « Tous les pays » (tout le périmètre du rôle). */
  readonly pays = injectHeaderPays();
  /** Pays des données affichées — ne recharger que sur un VRAI changement de drapeaux. */
  private loadedPays: string | undefined;
  /** Incrémenté à chaque chargement : une réponse lente d'une sélection précédente est ignorée. */
  private loadSeq = 0;

  /** Changement de drapeaux = page 1 et dossiers rechargés (filtrés côté serveur). */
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
  }

  load(): void {
    if (!this.firstLoad()) this.loading.set(true);
    const seq = ++this.loadSeq;
    this.svc.listOffboarding({ paysId: this.pays() }).pipe(catchError(() => of([]))).subscribe(list => {
      if (seq !== this.loadSeq) return;
      this.items.set(list);
      // Page restaurée devenue hors limites (dossiers clos entre-temps) : on retombe sur
      // la dernière page qui existe plutôt que sur une page vide.
      if (this.currentPage() > 0 && this.currentPage() >= this.totalPages()) {
        this.currentPage.set(Math.max(0, this.totalPages() - 1));
      }
      this.loading.set(false);
      this.firstLoad.set(false);
    });
    // New flags (or a reload after an action): the archived set is refetched too.
    this.loadArchived(true);
  }

  // ── Handlers ───────────────────────────────────────────────────────────────
  onSearch(value: string): void {
    if (value === this.search()) return; // daf-search-toolbar re-emits on blur
    this.search.set(value ?? '');
    this.currentPage.set(0);
  }

  applyFilters(result: FilterResult): void {
    const lastDay = result['lastDay'];
    this.statusFilter.set(many(result['status']));
    this.reasonFilter.set(many(result['reason']));
    this.lastDayRange.set(Array.isArray(lastDay) && lastDay.length ? lastDay as Date[] : null);
    this.lateOnly.set(result['late'] === true);
    this.currentPage.set(0);
    this.loadArchived();
  }

  setView(mode: string): void {
    this.viewMode.set(mode as ViewMode);
  }

  /** A new order makes the current page meaningless — back to the first one. */
  onTableSortChange(sort: OffboardingSort | null): void {
    this.tableSort.set(sort);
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

  /**
   * Absolute, not `relativeTo: this.route`.
   *
   * This page is mounted on two routes. Relative navigation resolved to
   * `/rh/offboarding/42` from the list but to `/rh/offboarding/type/RESIGNATION/42`
   * from a departure-type page — which matches nothing, so `{ path: '**' }` in
   * app.routes bounced the user to `accueil` instead of opening the file.
   */
  open(id: number): void {
    // `reason` : depuis la page d'un motif, le fil d'Ariane du dossier y ramène — et non à
    // la liste complète, qui n'est pas celle que l'utilisateur a filtrée.
    const reason = this.routeReason();
    this.router.navigate(['/rh/offboarding', id], reason ? { queryParams: { reason } } : {});
  }
}
