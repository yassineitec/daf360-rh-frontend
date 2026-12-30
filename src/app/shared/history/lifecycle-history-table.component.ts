import {
  ChangeDetectionStrategy, Component, OnInit, computed, effect, inject, input, output, signal, untracked, viewChild,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Observable } from 'rxjs';
import {
  BadgeCell, BadgeOptions, DataTableComponent, EntityCardComponent, EntityCardOptions, FilterField, FilterResult,
  PaginationComponent, SearchToolbarComponent, SearchToolbarFilterConfig, SkeletonComponent, SortDirection,
  TableColumn, TableConfig, TableRow, ToolbarToggleOption,
} from '@khalilrebhiitec/daf360';

import { getInitials } from '../utils/avatar.utils';
import { EmptyStateComponent } from '../empty-state.component';
import { ListViewMode } from '../view-toggle.component';
import { HistoryEntry, HistoryLabels, XlsxExportRequest } from './history.model';
import { ExcelExportButtonComponent } from '../excel-export-button.component';
import { saveBlob } from '../utils/file-download.utils';
import { NotificationService } from '../../core/notification.service';

const PAGE_SIZE = 20;
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

/** Valeurs cochées des listes du panneau (multi-sélection), par champ ; vide = tous. */
interface ColumnFilters {
  subject: string[];
  subtitle: string[];
  action: string[];
  category: string[];
  actor: string[];
  status: string[];
}

const NO_FILTERS: ColumnFilters = { subject: [], subtitle: [], action: [], category: [], actor: [], status: [] };

/** Un multiselect de `daf-filter` rend un tableau (parfois une chaîne seule) : toujours `string[]`. */
function many(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string' && x !== '');
  return typeof v === 'string' && v ? [v] : [];
}
const FILTER_KEYS = Object.keys(NO_FILTERS) as (keyof ColumnFilters)[];

/** Select value of « Système » in the « Par » filter — never a real user id. */
const SYSTEM_ACTOR = 'SYSTEM';

/** Status words → badge colour, when the page does not say (works across modules' codes). */
const SUCCESS = /(DONE|APPROVED|VALIDATED|CONVERTED|RETURNED|HIRED|PASS|COMPLETED|CREATED|ACCEPTED)$/;
const DANGER  = /(REJECTED|FAIL|REFUSED)$/;
const WARNING = /(PENDING|SUBMITTED|ESCALATED|SENT|DRAFT|PLANNED|STARTED|REOPENED|SKIPPED)$/;

function defaultStatusVariant(code: string): BadgeOptions['variant'] {
  if (SUCCESS.test(code)) return 'success';
  if (DANGER.test(code)) return 'danger';
  if (WARNING.test(code)) return 'warning';
  if (/(CANCELLED|ARCHIVED)$/.test(code)) return 'neutral';
  return 'info';
}

/** Local calendar day as yyyy-MM-dd — toISOString() would shift it to UTC. */
function toIsoDay(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T/;

/**
 * The « Historique » table shared by the RH lifecycle pages (Candidats, Onboarding, Passage en
 * CDI, Offboarding): who did what, when, on which file.
 *
 * Owns the whole tab body: the toolbar (search + one filter per column), the table (every
 * column sortable, over the whole filtered list — `manualSort`, since the rows handed to the
 * table are one page), the pagination. The page owns what is around it — its KPIs and its
 * tab strip — and says how to load and how to label its codes.
 *
 * The period is asked of the server through `source` (none = the server's default window,
 * the last 12 months); the other filters and the search apply to what came back. The server
 * window is a day wider each side (it ignores the user's time zone), the exact local days are
 * applied here.
 */
/** Lines a history endpoint returns at most (server: HistorySupport.MAX_ROWS = 3000). */
const HISTORY_MAX_ROWS = 3000;

@Component({
  selector: 'rh-lifecycle-history-table',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DataTableComponent, EntityCardComponent, EmptyStateComponent, ExcelExportButtonComponent, PaginationComponent,
    SearchToolbarComponent,
    SkeletonComponent, TranslatePipe,
  ],
  host: { class: 'flex flex-col gap-4' },
  template: `
    <daf-search-toolbar
      [placeholder]="'HISTORY.SEARCH' | translate"
      [value]="search()"
      [debounce]="300"
      (valueChange)="onSearch($event)"
      [filterFields]="filterFields()"
      [filterConfig]="filterConfig()"
      (filterApply)="applyFilters($event)"
      [views]="viewOptions()"
      [view]="viewMode()"
      (viewChange)="setView($event)"
      [table]="table() ?? null">
      @if (exporter()) {
        <!-- Projected just left of « Filtres », like the other RH lists. -->
        <app-excel-export-button
          [title]="'COMMON.exportExcel' | translate"
          [disabled]="!filtered().length"
          [loading]="exporting()"
          (pressed)="exportExcel()" />
      }
    </daf-search-toolbar>

    @if (!range()) {
      <p class="m-0 text-xs text-outline">{{ 'HISTORY.DEFAULT_WINDOW' | translate }}</p>
    }

    <!-- The server stops at HISTORY_MAX_ROWS lines (HistorySupport.MAX_ROWS): say so, rather than
         let a search miss the older lines without a word. -->
    @if (truncated()) {
      <div class="flex items-center gap-2 rounded-xl bg-warning/10 px-4 py-3 text-sm text-on-surface">
        <span class="material-symbols-outlined text-[18px] text-warning">info</span>
        <span>{{ 'HISTORY.TRUNCATED' | translate:{ n: maxRows } }}</span>
      </div>
    }

    @if (error()) {
      <div class="flex items-center gap-2 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
        <span class="material-symbols-outlined text-[18px]">error</span>
        <span class="flex-1">{{ error() }}</span>
        <button type="button" class="font-semibold underline" (click)="load()">
          {{ 'HISTORY.RETRY' | translate }}
        </button>
      </div>
    }

    @if (viewMode() === 'grid') {
      <!-- Cards: same page of lines as the table, in the same order. -->
      <div class="grid grid-cols-1 gap-6 min-[420px]:grid-cols-2 xl:grid-cols-3">
        @if (loading()) {
          @for (i of skeletonSlots; track i) {
            <daf-skeleton variant="block" radius="xl" width="100%" height="232px" />
          }
        } @else {
          @for (card of pagedCards(); track card.entry.id) {
            <daf-entity-card
              [options]="card.options"
              (cardClick)="onRow(card.entry)"
              (viewClick)="onRow(card.entry)" />
          } @empty {
            <rh-empty-state class="col-span-full" icon="history" [message]="emptyMessage()" />
          }
        }
      </div>
    } @else {
      <!-- manualSort: the rows handed in are one page, so the header only reports the sort
           and this component orders the whole filtered list. Reset clears it too. -->
      <daf-data-table
        [columns]="columns()"
        [rows]="pagedRows()"
        [config]="tableConfig()"
        (rowClick)="onRow($any($event)['_source'])"
        (sortChange)="onSort($event.key, $event.dir)"
        (resetClick)="onSort('', null)" />
    }

    @if (totalPages() > 0) {
      <daf-pagination
        [currentPage]="page()"
        [totalPages]="totalPages()"
        [totalElements]="filtered().length"
        [pageSize]="pageSize()"
        [pageSizeOptions]="pageSizeOptions"
        (pageChange)="page.set($event)"
        (pageSizeChange)="onPageSize($event)" />
    }
  `,
})
export class LifecycleHistoryTableComponent implements OnInit {
  private readonly translate = inject(TranslateService);

  /** Loads the lines of a period (yyyy-MM-dd, both included; null = the server's default). */
  readonly source = input.required<(from: string | null, to: string | null) => Observable<HistoryEntry[]>>();
  readonly labels = input.required<HistoryLabels>();
  /** Avatar of a line's subject; none = initials only. */
  readonly avatar = input<((e: HistoryEntry) => string | undefined) | null>(null);
  /**
   * true = the toolbar offers cards / table and the tab opens on cards;
   * false = table only, as before.
   */
  readonly cardView = input(false);
  /** Lines without a subject to open (e.g. a deleted file) are not clickable. */
  readonly open = output<HistoryEntry>();

  /** Given = an Excel button beside « Filtres »: every filtered, sorted line, not just the page. */
  readonly exporter = input<((r: XlsxExportRequest) => Observable<Blob>) | null>(null);
  /** File name without date nor extension, e.g. `Historique_passages_CDI`. */
  readonly exportName = input('Historique');

  readonly exporting = signal(false);
  private readonly notify = inject(NotificationService);

  exportExcel(): void {
    const exporter = this.exporter();
    const lines = this.sorted(this.filtered());
    if (!exporter || !lines.length || this.exporting()) return;
    const t = (k: string) => this.translate.instant(k);
    const l = this.labels();
    const system = t('HISTORY.SYSTEM');
    const request: XlsxExportRequest = {
      fileName: `${this.exportName()}_${toIsoDay(new Date())}.xlsx`,
      sheetName: t('HISTORY.TAB').slice(0, 31),
      headers: [t('HISTORY.COL_DATE'), l.subject(), ...(l.subtitle ? [l.subtitle()] : []),
                t('HISTORY.COL_ACTION'), t('HISTORY.COL_CATEGORY'), t('HISTORY.COL_ACTOR'),
                t('HISTORY.COL_STATUS'), t('HISTORY.COL_DETAIL')],
      rows: lines.map(e => [
        this.dateTime(e.timestamp),
        e.subjectName ?? '',
        ...(l.subtitle ? [this.subtitleOf(e)] : []),
        l.action(e),
        e.category ? l.category(e.category) : '',
        e.actorName || system,
        e.status ? l.status(e.status) : '',
        this.detailOf(e),
      ]),
    };
    this.exporting.set(true);
    exporter(request).subscribe({
      next: blob => { saveBlob(blob, request.fileName); this.exporting.set(false); },
      error: () => { this.exporting.set(false); this.notify.error(t('COMMON.exportError')); },
    });
  }

  readonly viewMode = signal<ListViewMode>('table');
  protected readonly skeletonSlots = [0, 1, 2, 3, 4, 5];

  readonly viewOptions = computed<ToolbarToggleOption[]>(() => {
    this.translate.currentLang();
    if (!this.cardView()) return [];
    return [
      { id: 'grid',  icon: 'grid_view', tooltip: this.translate.instant('HISTORY.VIEW_GRID') },
      { id: 'table', icon: 'view_list', tooltip: this.translate.instant('HISTORY.VIEW_TABLE') },
    ];
  });

  setView(mode: string): void {
    const view: ListViewMode = mode === 'table' ? 'table' : 'grid';
    this.viewMode.set(view);
  }

  /** Handed to the toolbar: column picker and sort reset sit beside Filtres. */
  readonly table = viewChild(DataTableComponent);

  readonly items   = signal<HistoryEntry[]>([]);
  readonly loading = signal(true);
  readonly error   = signal<string | null>(null);

  readonly search  = signal('');
  readonly filters = signal<ColumnFilters>(NO_FILTERS);
  /** One day or [from, to] from the panel; null = the server's default window. */
  readonly range   = signal<Date[] | null>(null);
  /** Header sort over the whole filtered list; null = newest first (the server's order). */
  readonly sort    = signal<{ key: string; dir: 'asc' | 'desc' } | null>(null);
  readonly page    = signal(0);
  readonly pageSize = signal(PAGE_SIZE);
  readonly pageSizeOptions = PAGE_SIZE_OPTIONS;

  /** The server's cap on a history (HistorySupport.MAX_ROWS / CandidateHistoryService.GLOBAL_MAX_ROWS). */
  readonly maxRows = HISTORY_MAX_ROWS;
  /** The answer hit the cap: older lines of the period were left out by the server. */
  readonly truncated = computed(() => this.items().length >= HISTORY_MAX_ROWS);

  /** The source the lines on screen came from (null before ngOnInit's first load). */
  private loadedSource: unknown = null;
  private loadSeq = 0;

  /**
   * A new `source` (the host rebuilds it when the navbar flags change) reloads the lines:
   * the history then shows the same countries as the list beside it. The first run is the
   * initial load of ngOnInit.
   */
  private readonly followSource = effect(() => {
    const source = this.source();
    untracked(() => {
      // Same source as the lines shown (the effect's first run, right after ngOnInit): nothing to do.
      if (this.loadedSource === null || source === this.loadedSource) return;
      this.page.set(0);
      this.load();
    });
  });

  ngOnInit(): void {
    if (this.cardView()) this.viewMode.set('grid');
    this.load();
  }

  load(): void {
    const r = this.range();
    this.loadedSource = this.source();
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.error.set(null);
    this.source()(r?.[0] ? toIsoDay(r[0]) : null, r?.[0] ? toIsoDay(r[1] ?? r[0]) : null).subscribe({
      next: list => { if (seq !== this.loadSeq) return; this.items.set(list ?? []); this.loading.set(false); },
      error: err => {
        if (seq !== this.loadSeq) return;
        this.loading.set(false);
        this.error.set(err?.error?.detail ?? err?.error?.message ?? this.translate.instant('HISTORY.ERR_LOAD'));
      },
    });
  }

  protected onRow(e: HistoryEntry | undefined): void {
    if (e?.subjectId != null) this.open.emit(e);
  }

  // ── Labels ─────────────────────────────────────────────────────────────────

  /** Translation if there is one, else the fallback (a missing key comes back as itself). */
  private tr(key: string, fallback: string, params?: Record<string, unknown>): string {
    const v = this.translate.instant(key, params);
    return v && v !== key ? v : fallback;
  }

  private locale(): string {
    const lang = this.translate.currentLang();
    return lang === 'en' ? 'en-GB' : lang === 'ar' ? 'ar-TN' : 'fr-FR';
  }

  private dateTime(iso: string): string {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString(this.locale(), {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  }

  private day(iso: string): string {
    const d = new Date(iso + 'T00:00:00');
    return isNaN(d.getTime()) ? iso : d.toLocaleDateString(this.locale(), { day: '2-digit', month: 'short', year: 'numeric' });
  }

  private subtitleOf(e: HistoryEntry): string {
    const l = this.labels();
    return (l.subtitleText ? l.subtitleText(e) : e.subjectSubtitle) ?? '';
  }

  /** The facts of the action (dates and amounts formatted), then what the actor typed. */
  private detailOf(e: HistoryEntry): string {
    const l = this.labels();
    if (l.detail) return l.detail(e);
    const parts: string[] = [];
    for (const [k, raw] of Object.entries(e.details ?? {})) {
      if (!raw) continue;
      let value = raw;
      if (ISO_DATE.test(raw)) value = this.day(raw);
      else if (ISO_INSTANT.test(raw)) value = this.dateTime(raw);
      else if (/^-?\d+(\.\d+)?$/.test(raw) && /(salary|amount|prorata|net)/i.test(k)) {
        value = Number(raw).toLocaleString(this.locale());
      }
      const generic = this.tr('HISTORY.DETAIL.' + k, k + ' : ' + value, { value });
      parts.push(l.detailPrefix ? this.tr(l.detailPrefix + k, generic, { value }) : generic);
    }
    if (e.comment) parts.push('« ' + e.comment + ' »');
    return parts.join(' · ');
  }

  /** The value a line has for a panel select — what its options are built from too. */
  private filterValue(e: HistoryEntry, key: keyof ColumnFilters): string {
    switch (key) {
      case 'subject':  return e.subjectId != null ? String(e.subjectId) : '';
      case 'subtitle': return this.subtitleOf(e);
      // By label, not code: two codes for the same action read as one.
      case 'action':   return this.labels().action(e);
      case 'category': return e.category ?? '';
      case 'actor':    return e.actorName && e.actorId != null ? String(e.actorId) : SYSTEM_ACTOR;
      case 'status':   return e.status ?? '';
    }
  }

  // ── Filtering ──────────────────────────────────────────────────────────────

  readonly filtered = computed<HistoryEntry[]>(() => {
    this.translate.currentLang();
    const l = this.labels();
    const q = this.search().trim().toLowerCase();
    const f = this.filters();
    const active = FILTER_KEYS.filter(k => f[k].length);
    const range = this.range();
    const from = range?.[0] ? toIsoDay(range[0]) : null;
    const to   = range?.[0] ? toIsoDay(range[1] ?? range[0]) : null;
    return this.items().filter(e => {
      if (active.some(k => !f[k].includes(this.filterValue(e, k)))) return false;
      if (from && to) {
        const d = toIsoDay(new Date(e.timestamp));
        if (d < from || d > to) return false;
      }
      if (q) {
        const hay = [e.subjectName, this.subtitleOf(e), l.action(e), e.actorName, this.detailOf(e),
                     e.status ? l.status(e.status) : null, e.category ? l.category(e.category) : null]
          .filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  });

  readonly totalPages = computed(() => Math.ceil(this.filtered().length / this.pageSize()));

  onSearch(value: string): void {
    if (value === this.search()) return; // the toolbar re-emits on blur
    this.search.set(value ?? '');
    this.page.set(0);
  }

  applyFilters(result: FilterResult): void {
    const raw = result['date'];
    const range = Array.isArray(raw) && raw.length ? raw as Date[] : null;
    const key = (r: Date[] | null) => r?.map(toIsoDay).join('|') ?? '';
    const periodChanged = key(this.range()) !== key(range);
    const next = { ...NO_FILTERS } as ColumnFilters;
    for (const k of FILTER_KEYS) {
      next[k] = many(result[k]);
    }
    this.filters.set(next);
    this.range.set(range);
    this.page.set(0);
    if (periodChanged) this.load();
  }

  onPageSize(size: number): void {
    this.pageSize.set(size);
    this.page.set(0);
  }

  /**
   * One filter per column (the detail is free text — the search covers it). Every select
   * offers only the values the loaded history holds, so no choice can empty the table.
   * Types and statuses keep the order they first happened in; the others are A→Z.
   */
  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    const l = this.labels();
    const t = (k: string) => this.translate.instant(k);
    const oldestFirst = [...this.items()].reverse();
    const all = t('HISTORY.ALL');
    const system = t('HISTORY.SYSTEM');

    const optionsOf = (key: keyof ColumnFilters, label: (e: HistoryEntry) => string, sort: boolean) => {
      const map = new Map<string, string>();
      for (const e of oldestFirst) {
        const value = this.filterValue(e, key);
        if (value && !map.has(value)) map.set(value, label(e));
      }
      const opts = [...map].map(([value, lab]) => ({ value, label: lab }));
      return sort ? opts.sort((a, b) => a.label.localeCompare(b.label)) : opts;
    };

    const fields: FilterField[] = [
      { name: 'date', label: t('HISTORY.FILTER_DATE'), type: 'daterange' },
      { name: 'subject', label: l.subject(), type: 'multiselect', searchable: true, placeholder: all,
        options: optionsOf('subject', e => e.subjectName || '—', true) },
    ];
    if (l.subtitle) {
      fields.push({ name: 'subtitle', label: l.subtitle(), type: 'multiselect', searchable: true, placeholder: all,
        options: optionsOf('subtitle', e => this.subtitleOf(e), true) });
    }
    fields.push(
      { name: 'action', label: t('HISTORY.COL_ACTION'), type: 'multiselect', searchable: true, placeholder: all,
        options: optionsOf('action', e => l.action(e), true) },
      { name: 'category', label: t('HISTORY.COL_CATEGORY'), type: 'multiselect', placeholder: all,
        options: optionsOf('category', e => l.category(e.category ?? ''), false) },
      { name: 'actor', label: t('HISTORY.COL_ACTOR'), type: 'multiselect', searchable: true, placeholder: all,
        options: optionsOf('actor', e => e.actorName || system, true) },
      { name: 'status', label: t('HISTORY.COL_STATUS'), type: 'multiselect', placeholder: t('HISTORY.ALL_STATUSES'),
        options: optionsOf('status', e => l.status(e.status ?? ''), false) },
    );
    return fields;
  });

  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const f = this.filters();
    return {
      title:        t('HISTORY.FILTERS.TITLE'),
      applyLabel:   t('HISTORY.FILTERS.APPLY'),
      cancelLabel:  t('HISTORY.FILTERS.CANCEL'),
      resetLabel:   t('HISTORY.FILTERS.RESET'),
      triggerLabel: t('HISTORY.FILTERS.TRIGGER'),
      align:        'right',
      initialValues: {
        ...Object.fromEntries(FILTER_KEYS.map(k => [k, f[k]])),
        date: this.range(),
      },
    };
  });

  // ── Sorting ────────────────────────────────────────────────────────────────

  onSort(key: string, dir: SortDirection | null): void {
    this.sort.set(key && (dir === 'asc' || dir === 'desc') ? { key, dir } : null);
    this.page.set(0);
  }

  /** What each column sorts on: what it reads (labels), the date on the instant itself. */
  private sortValue(key: string, e: HistoryEntry): string | null {
    const l = this.labels();
    switch (key) {
      case 'date':     return e.timestamp;                 // ISO: string order = time order
      case 'subject':  return e.subjectName || null;
      case 'action':   return l.action(e);
      case 'category': return e.category ? l.category(e.category) : null;
      case 'actor':    return e.actorName || null;
      case 'status':   return e.status ? l.status(e.status) : null;
      case 'detail':   return this.detailOf(e) || null;
      default:         return null;
    }
  }

  private sorted(items: HistoryEntry[]): HistoryEntry[] {
    const s = this.sort();
    if (!s) return items;
    const sign = s.dir === 'asc' ? 1 : -1;
    const keyed = items.map(e => ({ e, v: this.sortValue(s.key, e) }));
    keyed.sort((a, b) => {
      if (a.v === null || b.v === null) return a.v === b.v ? 0 : a.v === null ? 1 : -1;
      return a.v.localeCompare(b.v, undefined, { sensitivity: 'base', numeric: true }) * sign;
    });
    return keyed.map(k => k.e);
  }

  // ── Table ──────────────────────────────────────────────────────────────────

  readonly columns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return [
      { key: 'date',     label: t('HISTORY.COL_DATE'), sortable: true },
      { key: 'subject',  label: this.labels().subject(), type: 'avatar', sortable: true },
      { key: 'action',   label: t('HISTORY.COL_ACTION'), sortable: true },
      { key: 'category', label: t('HISTORY.COL_CATEGORY'), type: 'badge', sortable: true },
      { key: 'actor',    label: t('HISTORY.COL_ACTOR'), sortable: true },
      { key: 'status',   label: t('HISTORY.COL_STATUS'), type: 'badge', sortable: true },
      { key: 'detail',   label: t('HISTORY.COL_DETAIL'), sortable: true },
    ];
  });

  private readonly rows = computed<TableRow[]>(() => {
    this.translate.currentLang();
    const l = this.labels();
    const avatar = this.avatar();
    const system = this.translate.instant('HISTORY.SYSTEM');
    const statusVariant = l.statusVariant ?? defaultStatusVariant;
    return this.sorted(this.filtered()).map(e => ({
      date:     this.dateTime(e.timestamp),
      subject:  {
        name:     e.subjectName || '—',
        initials: e.subjectName ? getInitials(e.subjectName) : '?',
        avatar:   avatar ? avatar(e) : undefined,
        subtitle: this.subtitleOf(e),
      },
      action:   l.action(e),
      category: e.category
        ? { label: l.category(e.category), options: { variant: l.categoryVariant?.(e.category) ?? 'neutral' } } as BadgeCell
        : { label: '—', options: { variant: 'neutral' } } as BadgeCell,
      actor:    e.actorName || system,
      status:   e.status
        ? { label: l.status(e.status), options: { variant: statusVariant(e.status), dot: true } } as BadgeCell
        : { label: '—', options: { variant: 'neutral' } } as BadgeCell,
      detail:   this.detailOf(e) || '—',
      _source:  e,
    }));
  });

  readonly pagedRows = computed(() => {
    const start = this.page() * this.pageSize();
    return this.rows().slice(start, start + this.pageSize());
  });

  readonly emptyMessage = computed(() => {
    this.translate.currentLang();
    return this.translate.instant(this.items().length ? 'HISTORY.EMPTY_FILTERED' : 'HISTORY.EMPTY');
  });

  /** Card view of the same page: who, what (status badge), when, by whom, on what, detail. */
  readonly pagedCards = computed(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const l = this.labels();
    const system = t('HISTORY.SYSTEM');
    const statusVariant = l.statusVariant ?? defaultStatusVariant;
    return this.pagedRows().map(row => {
      const e = row['_source'] as HistoryEntry;
      const subject = row['subject'] as { avatar?: string; initials: string; subtitle: string };
      const variant = e.status ? statusVariant(e.status) : null;
      const subtitle = subject.subtitle;
      return {
        entry: e,
        options: {
          variant: 'glass',
          clickable: e.subjectId != null,
          image: { avatar: subject.avatar, initials: subject.initials,
                   badgeBg: variant === 'danger' ? 'bg-danger' : undefined },
          metadata: {
            title: e.subjectName || '—',
            subtitle: subtitle ? l.action(e) + ' · ' + subtitle : l.action(e),
            status: variant === 'success' ? 'active' : variant === 'warning' || variant === 'danger' ? 'pending' : 'inactive',
            statusLabel: e.status ? l.status(e.status) : undefined,
          },
          metricsColumns: 2,
          metrics: [
            { label: t('HISTORY.COL_DATE'), value: this.dateTime(e.timestamp) },
            { label: t('HISTORY.COL_ACTOR'), value: e.actorName || system },
            { label: t('HISTORY.COL_CATEGORY'), value: e.category ? l.category(e.category) : '—' },
            { label: t('HISTORY.COL_DETAIL'), value: this.detailOf(e) || '—' },
          ],
        } satisfies EntityCardOptions,
      };
    });
  });

  readonly tableConfig = computed<TableConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return {
      showHeader:   false,
      hoverable:    true,
      loading:      this.loading(),
      skeletonRows: 10,
      emptyMessage: t(this.items().length ? 'HISTORY.EMPTY_FILTERED' : 'HISTORY.EMPTY'),
      rowId:        (row) => (row['_source'] as HistoryEntry).id,
      resizableColumns:  true,
      resizableRows:     true,
      columnPicker:      true,
      columnPickerLabel: t('REQUESTS.TABLE.COLUMN_PICKER'),
      showReset:         true,
      resetLabel:        t('REQUESTS.TABLE.RESET'),
      sortLabel:         t('REQUESTS.TABLE.SORT_BY'),
      manualSort:        true,
      // A seed read once by the table — tracking it would rebuild the config on every click.
      ...(untracked(this.sort) ? { defaultSort: untracked(this.sort)! } : {}),
    };
  });
}
