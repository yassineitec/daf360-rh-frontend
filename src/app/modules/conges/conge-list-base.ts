import { Injector, WritableSignal, computed, inject, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import {
  FilterField, FilterResult, SearchToolbarFilterConfig, ToolbarToggleOption,
} from '@khalilrebhiitec/daf360';

import { rememberPageState } from '../../core/page-state';
import { CongesService } from './conges.service';
import { CongeCounts, CongeFilter, CongePage, CongeRow, DemandeEtat } from './models/conge.model';

export const PAGE_SIZE = 10;
export const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

export type ViewMode = 'grid' | 'list';

/** A multi-select value as a clean array — also reads a single string (older saved state). */
export function many(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string' && x !== '');
  return typeof v === 'string' && v !== '' ? [v] : [];
}

/** The four states, in the order the KPI row shows them. */
export const ETATS: DemandeEtat[] = ['EN_ATTENTE', 'VALIDE', 'REFUSE', 'ARCHIVE'];

/**
 * Everything the four congé list screens do identically: search, the filter panel, the
 * server-side sort, paging, the table/cards toggle and the KPI counts.
 *
 * A base class rather than four copies because these screens differ in exactly three ways —
 * which endpoint they read, which KPI labels they use, and which row actions they offer —
 * and every other line was the same. The missions module duplicates this shape across two
 * pages and the two have already drifted; four would be worse.
 *
 * WHY EVERY PROJECTION IS SERVER-SIDE HERE
 * -----------------------------------------------------------------------------
 * The missions pages filter, search, sort and page in the browser because their endpoint
 * returns the manager's whole list in one call. Congés cannot: `/global` spans the company
 * and there are already 716 rows on a half-migrated database. So the search box, the filter
 * panel, the sort arrows and the pager all re-query, and the KPI tiles come from their own
 * count endpoint rather than from `rows.filter(...)` — which would otherwise report the
 * current page's totals as the whole set's.
 */
export abstract class CongeListBase {
  protected readonly svc = inject(CongesService);
  protected readonly translate = inject(TranslateService);

  // ── Data ──────────────────────────────────────────────────────────────────
  readonly rows = signal<CongeRow[]>([]);
  readonly counts = signal<CongeCounts | null>(null);
  readonly firstLoad = signal(true);
  readonly loading = signal(false);
  readonly working = signal(false);
  readonly error = signal<string | null>(null);

  // ── View state ────────────────────────────────────────────────────────────
  /** Cards by default, as on /rh/missions and /rh/billeterie — one habit across the module. */
  readonly viewMode = signal<ViewMode>('grid');
  readonly search = signal('');
  /** Multi-sélection (2026-12-29) : états et types cochés ; vide = tous. */
  readonly etat = signal<DemandeEtat[]>([]);
  readonly type = signal<string[]>([]);
  readonly from = signal<string | null>(null);
  readonly to = signal<string | null>(null);
  readonly currentPage = signal(0);
  readonly pageSize = signal(PAGE_SIZE);
  readonly totalElements = signal(0);
  readonly totalPages = signal(0);
  readonly pageSizeOptions = PAGE_SIZE_OPTIONS;

  /** Server-side sort. The key must be one the server accepts — see CongeFilter.sort. */
  readonly sortKey = signal<string>('createdAt');
  readonly sortDir = signal<'asc' | 'desc'>('desc');

  private readonly injector = inject(Injector);

  /**
   * Mémorise recherche, filtres, tri, page et vue de l'écran (voir `rememberPageState`) :
   * ouvrir une autre page RH puis revenir retrouve la liste telle qu'on l'a laissée.
   * À appeler dans `ngOnInit`, APRÈS les valeurs par défaut de l'écran et AVANT le premier
   * chargement — l'état mémorisé prime sur ces défauts.
   */
  protected rememberFilters(key: string, extra: Record<string, WritableSignal<any>> = {}): void {
    rememberPageState(key, {
      viewMode: this.viewMode, search: this.search, etat: this.etat, type: this.type,
      from: this.from, to: this.to, currentPage: this.currentPage, pageSize: this.pageSize,
      sortKey: this.sortKey, sortDir: this.sortDir, ...extra,
    }, this.injector);
    // Un état mémorisé avant la multi-sélection porte une chaîne : remis en tableau.
    this.etat.set(many(this.etat()) as DemandeEtat[]);
    this.type.set(many(this.type()));
  }

  /** The selectable leave types, for the filter dropdown. Fetched, never hardcoded. */
  readonly types = signal<{ label: string; value: string }[]>([]);

  /** Each screen names its own endpoint and its own count call. */
  protected abstract fetch(filter: CongeFilter): import('rxjs').Observable<CongePage>;
  protected abstract fetchCounts(): import('rxjs').Observable<CongeCounts>;
  /** Key of the i18n block this screen's empty/filter strings live under. */
  protected abstract scopeKey(): string;

  // ── Loading ───────────────────────────────────────────────────────────────

  protected currentFilter(): CongeFilter {
    return {
      etat: this.etat(),
      type: this.type(),
      from: this.from(),
      to: this.to(),
      search: this.search() || null,
      sort: this.sortKey(),
      dir: this.sortDir(),
      page: this.currentPage(),
      size: this.pageSize(),
    };
  }

  /** Bumped per list / count fetch: a slow answer for a previous query is dropped. */
  private loadSeq = 0;
  private countsSeq = 0;

  reload(): void {
    if (!this.firstLoad()) this.loading.set(true);
    this.error.set(null);
    const seq = ++this.loadSeq;
    this.fetch(this.currentFilter()).subscribe({
      next: (p) => {
        if (seq !== this.loadSeq) return;
        this.rows.set(p.content ?? []);
        this.totalElements.set(p.totalElements ?? 0);
        this.totalPages.set(p.totalPages ?? 0);
        this.loading.set(false);
        this.firstLoad.set(false);
        this.onRowsReplaced();
      },
      // Never swallowed into an empty table: "nothing matched" and "the call failed" must
      // not look the same to someone checking whether anyone is waiting on them.
      error: () => {
        if (seq !== this.loadSeq) return;
        this.rows.set([]);
        this.totalElements.set(0);
        this.totalPages.set(0);
        this.loading.set(false);
        this.firstLoad.set(false);
        this.error.set(this.translate.instant('CONGES.ERR_LOAD'));
      },
    });
  }

  reloadCounts(): void {
    const seq = ++this.countsSeq;
    this.fetchCounts().subscribe({
      // A failed count leaves the tiles blank rather than showing zeros, which would read
      // as "nothing pending" — the one thing this row must never say by accident.
      next: (c) => { if (seq === this.countsSeq) this.counts.set(c); },
      error: () => { if (seq === this.countsSeq) this.counts.set(null); },
    });
  }

  loadTypes(): void {
    this.svc.types(this.translate.currentLang() ?? 'fr').subscribe({
      next: (list) => this.types.set(list ?? []),
      error: () => this.types.set([]),
    });
  }

  /** Both, and in this order: the list is what the user is waiting to see. */
  refreshAll(): void {
    this.reload();
    this.reloadCounts();
  }

  // ── KPI row ───────────────────────────────────────────────────────────────

  /** A dash, not a zero, while the counts are unknown — see reloadCounts. */
  readonly kpi = computed(() => {
    const c = this.counts();
    const at = (e: DemandeEtat): string | number => (c == null ? '—' : c[e] ?? 0);
    const total = c == null
      ? '—'
      : ETATS.reduce((sum, e) => sum + (c[e] ?? 0), 0);
    return {
      total,
      pending: at('EN_ATTENTE'),
      approved: at('VALIDE'),
      refused: at('REFUSE'),
      archived: at('ARCHIVE'),
    };
  });

  // ── Toolbar ───────────────────────────────────────────────────────────────

  readonly viewOptions = computed<ToolbarToggleOption[]>(() => {
    this.translate.currentLang();
    // Grid first, matching the default and the order the other list pages use.
    return [
      { id: 'grid', icon: 'grid_view', tooltip: this.translate.instant('CONGES.VIEW_GRID') },
      { id: 'list', icon: 'view_list', tooltip: this.translate.instant('CONGES.VIEW_LIST') },
    ];
  });

  /**
   * State, type and period — every filter this screen offers, inside the panel.
   *
   * `daterange` renders the library's own `daf-multi-date-picker` in range mode, so the
   * dates are picked on a calendar rather than typed into two native inputs.
   */
  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return [
      {
        name: 'etat',
        label: t('CONGES.FILTER.ETAT'),
        type: 'multiselect',
        placeholder: t('CONGES.FILTER.ALL'),
        options: ETATS.map((e) => ({ value: e, label: t('CONGES.ETAT.' + e) })),
      },
      {
        name: 'type',
        label: t('CONGES.FILTER.TYPE'),
        type: 'multiselect',
        searchable: true,
        placeholder: t('CONGES.FILTER.ALL'),
        options: this.types().map((x) => ({ value: x.value, label: x.label })),
      },
      { name: 'period', label: t('CONGES.FILTER.PERIOD'), type: 'daterange' },
    ];
  });

  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return {
      title: t('CONGES.FILTER.TITLE'),
      applyLabel: t('CONGES.FILTER.APPLY'),
      cancelLabel: t('CONGES.FILTER.CANCEL'),
      resetLabel: t('CONGES.FILTER.RESET'),
      triggerLabel: t('CONGES.FILTER.TRIGGER'),
      align: 'right',
      // The panel seeds ONCE (`ensureSeed`), and a `multiselect` wants a `string[]` (§10b).
      initialValues: {
        etat: [...this.etat()],
        type: [...this.type()],
        period: this.periodValue(),
      },
    };
  });

  /** `[start, end]` as Dates for the panel, rebuilt from the two ISO signals. */
  private periodValue(): Date[] | null {
    const f = this.from();
    const t = this.to();
    if (!f || !t) return null;
    return [this.parseIso(f), this.parseIso(t)];
  }

  /** Parsed from the parts: `new Date('2026-01-31')` is UTC and can render as the 30th. */
  protected parseIso(iso: string): Date {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  /** Back to ISO without going through UTC, for the same reason. */
  protected toIso(d: Date): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  readonly emptyMessage = computed(() => {
    this.translate.currentLang();
    const filtered = !!this.search().trim() || this.etat().length > 0 || this.type().length > 0 || !!this.from();
    return this.translate.instant(filtered ? 'CONGES.EMPTY_FILTERED' : this.scopeKey() + '.EMPTY');
  });

  // ── Handlers ──────────────────────────────────────────────────────────────

  onSearch(value: string): void {
    if (value === this.search()) return;   // daf-search-toolbar re-emits on blur
    this.search.set(value ?? '');
    this.currentPage.set(0);
    this.reload();
  }

  applyFilters(result: FilterResult): void {
    this.etat.set(many(result['etat']) as DemandeEtat[]);
    this.type.set(many(result['type']));
    const period = result['period'];
    if (Array.isArray(period) && period.length === 2) {
      this.from.set(this.toIso(period[0] as Date));
      this.to.set(this.toIso(period[1] as Date));
    } else {
      this.from.set(null);
      this.to.set(null);
    }
    this.currentPage.set(0);
    this.reload();
  }

  /**
   * The header arrows. `dir: null` is the third click — "no sort" — which the server cannot
   * express, so it goes back to this screen's default rather than sending an empty sort and
   * getting whatever order the database felt like.
   */
  onSort(e: { key: string; dir: 'asc' | 'desc' | null }): void {
    if (e.dir == null) {
      this.sortKey.set(this.defaultSortKey());
      this.sortDir.set('desc');
    } else {
      this.sortKey.set(e.key);
      this.sortDir.set(e.dir);
    }
    this.currentPage.set(0);
    this.reload();
  }

  protected defaultSortKey(): string { return 'createdAt'; }

  /**
   * Called after a page of rows replaces the previous one — a filter, a search, a sort, a
   * page turn or a refresh.
   *
   * A hook rather than four overrides: the queue is the only screen that carries row
   * selection, and selection made on one page must not survive into another. Keeping it
   * would leave a bar counting rows nobody can see any more.
   */
  protected onRowsReplaced(): void { /* nothing by default */ }

  setView(mode: string): void { this.viewMode.set(mode as ViewMode); }

  onPageChange(page: number): void {
    this.currentPage.set(page);
    this.reload();
  }

  onPageSizeChange(size: number): void {
    this.pageSize.set(size);
    this.currentPage.set(0);
    this.reload();
  }
}
