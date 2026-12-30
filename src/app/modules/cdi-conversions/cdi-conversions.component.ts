import { Component, computed, effect, inject, OnInit, signal, untracked, viewChild } from '@angular/core';
import { injectHeaderPays } from '../../core/header-pays';
import type { SortDirection } from '@khalilrebhiitec/daf360';
import { SortValueFn, TableSort, sortByColumn, toTableSort } from '../../shared/table-sort.utils';
import { ActivatedRoute } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';
import {
  BadgeCell, ButtonComponent, DataTableComponent, FormFieldComponent, MetricCardComponent,
  PageComponent, PageHeaderComponent, TabItem, TableColumn, TableConfig, TableRow,
  TabsComponent, tabParam, BadgeVariant, BreadcrumbItem, SearchToolbarComponent, ToolbarToggleOption,
  FilterField, FilterResult, SearchToolbarFilterConfig, DafCellDirective, TableAction,
} from '@khalilrebhiitec/daf360';
import { RowActionsMenuComponent, rowMenuColumn } from '../../shared/row-actions-menu.component';
import { ExcelExportButtonComponent } from '../../shared/excel-export-button.component';
import { saveBlob } from '../../shared/utils/file-download.utils';
import { NotificationService } from '../../core/notification.service';
import { XlsxExportRequest } from '../../shared/history/history.model';
import { ListViewMode } from '../../shared/view-toggle.component';
import { LifecycleHistoryTableComponent } from '../../shared/history/lifecycle-history-table.component';
import { HistoryEntry, HistoryLabels } from '../../shared/history/history.model';
import { employeeAvatar } from '../../shared/utils/avatar.utils';

import { DafModalComponent } from '../../shared/daf-modal.component';
import { errorMessage, formatAmount, initialsOf, localeDate, localeOf } from '../missions/mission-display';
import { CdiConversionService } from './cdi-conversion.service';
import { CdiConversion, CdiDecisionAction, CdiDecisionPayload, isAwaitingConversion } from './cdi-conversion.model';
import { cdiStatusKey, cdiStatusVariant } from './cdi-conversion-display';
import { CDI_CONVERSION_ACCESS } from './cdi-conversion-access';
import { UserStore } from '../../core/user.store';
import { CdiConversionDetailDrawerComponent, CdiDrawerAction } from './cdi-conversion-detail-drawer.component';
import { CdiConversionDecisionModalComponent } from './cdi-conversion-decision-modal.component';
import { CdiConversionCardsSectionComponent } from './cdi-conversion-cards-section.component';


/** Status as read on screen: an APPROVED request with its CDI contract reads CONVERTED. */
function statusCode(r: CdiConversion): string {
  return cdiStatusKey(r).split('.').pop()!;
}

/** Local calendar day as yyyy-MM-dd — toISOString() would shift it to UTC. */
function isoDay(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

/** A day (yyyy-MM-dd) or an instant inside a panel range (one day, or [from, to], both included). */
function inRange(iso: string | null | undefined, range: Date[]): boolean {
  if (!iso) return false;
  const d = iso.length === 10 ? iso : isoDay(new Date(iso));
  const from = isoDay(range[0]);
  const to = isoDay(range[1] ?? range[0]);
  return d >= from && d <= to;
}

type TabKey = 'todo' | 'all' | 'history';

/** Steps of the page guide, started from « Aide & guides »; `target` = a `data-guide` anchor. */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'waving_hand', titleKey: 'CDI_GUIDE.WELCOME.TITLE', textKey: 'CDI_GUIDE.WELCOME.TEXT' },
  { icon: 'monitoring', titleKey: 'CDI_GUIDE.KPIS.TITLE', textKey: 'CDI_GUIDE.KPIS.TEXT', target: 'kpis' },
  { icon: 'tab', titleKey: 'CDI_GUIDE.TABS.TITLE', textKey: 'CDI_GUIDE.TABS.TEXT', target: 'tabs' },
  { icon: 'workspace_premium', titleKey: 'CDI_GUIDE.TABLE.TITLE', textKey: 'CDI_GUIDE.TABLE.TEXT', target: 'table' },
  { icon: 'visibility', titleKey: 'CDI_GUIDE.DRAWER.TITLE', textKey: 'CDI_GUIDE.DRAWER.TEXT' },
  { icon: 'help', titleKey: 'CDI_GUIDE.END.TITLE', textKey: 'CDI_GUIDE.END.TEXT' },
];

/**
 * `/rh/cdi-conversions` — CIVP → CDI requests, canonical page shape (§1).
 *
 * « À traiter » is what waits for the caller, computed by the backend from their
 * permissions: SUBMITTED for the technical & salary validator, ESCALATED for the arbiter,
 * APPROVED-not-converted for RH. « Toutes » is every request of the caller's pays scope
 * (a pure requester sees only their own). Requests are filed from the profile's contract
 * card, never from here — the contract is the context the requester needs.
 */
@Component({
  selector: 'rh-cdi-conversions',
  standalone: true,
  imports: [
    PageComponent, PageHeaderComponent, MetricCardComponent, TabsComponent, DataTableComponent,
    ButtonComponent, FormFieldComponent, DafModalComponent, SearchToolbarComponent, CdiConversionCardsSectionComponent,
    ExcelExportButtonComponent,
    CdiConversionDetailDrawerComponent, CdiConversionDecisionModalComponent, LifecycleHistoryTableComponent, TranslatePipe,
    PageGuideComponent, DafCellDirective, RowActionsMenuComponent,
  ],
  templateUrl: './cdi-conversions.component.html',
})
export class CdiConversionsComponent implements OnInit {
  readonly guideSteps = GUIDE_STEPS;

  private svc = inject(CdiConversionService);
  private translate = inject(TranslateService);
  private route = inject(ActivatedRoute);
  private userStore = inject(UserStore);
  private notify = inject(NotificationService);

  /**
   * « À traiter par moi » KPI and « À traiter » tab — review RH-025: only for the codes the
   * server ever sets canDecide / canConvert for. A requester or a reader alone (always 0 there)
   * opens the page on « Toutes les demandes ».
   */
  readonly canTreat = CDI_CONVERSION_ACCESS.TODO.some(p => this.userStore.hasPermission(p));

  readonly todo = signal<CdiConversion[]>([]);
  readonly all = signal<CdiConversion[]>([]);
  readonly firstLoad = signal(true);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  readonly activeTab = this.canTreat
    ? tabParam<TabKey>(['todo', 'all', 'history'], 'todo')
    : tabParam<TabKey>(['all', 'history'], 'all');

  // ── Historique tab ───────────────────────────────────────────────────────
  /** Rebuilt when the navbar flags change: the history table then reloads those countries. */
  readonly historySource = computed(() => {
    const pays = this.pays();
    return (from: string | null, to: string | null) => this.svc.history(from, to, pays);
  });

  readonly historyAvatar = (e: HistoryEntry) =>
    employeeAvatar(e.subjectProfileId ?? null, e.subjectPhotoUrl ?? null, e.subjectGender ?? null);

  readonly historyLabels: HistoryLabels = {
    subject:  () => this.translate.instant('HISTORY.COL_EMPLOYEE'),
    action:   e => this.tr('CDI_CONVERSION.STEP.' + e.action, e.action),
    category: c => this.tr('HISTORY.CATEGORY.' + c, c),
    status:   c => this.tr('CDI_CONVERSION.STATUS.' + c, c),
    // The page's own colours (cdiStatusVariant), plus CONVERTED, which is a step, not a status.
    statusVariant: c => ({ SUBMITTED: 'warning', ESCALATED: 'danger', APPROVED: 'success', CONVERTED: 'success',
                           REJECTED: 'neutral', CANCELLED: 'neutral' } as Record<string, BadgeVariant>)[c] ?? 'neutral',
    categoryVariant: () => 'primary',
  };

  /** A history line opens its request in the drawer, like a row of the other tabs. */
  openHistory(e: HistoryEntry): void {
    if (e.subjectId == null) return;
    this.svc.get(e.subjectId).subscribe({
      next: r => this.selected.set(r),
      error: err => this.error.set(errorMessage(err, this.translate)),
    });
  }

  private tr(key: string, fallback: string): string {
    const v = this.translate.instant(key);
    return v && v !== key ? v : fallback;
  }

  readonly selected = signal<CdiConversion | null>(null);
  readonly deciding = signal<CdiDecisionAction | null>(null);
  readonly cancelling = signal(false);
  readonly cancelComment = signal('');
  /** Cancelling an approved request (RH only) goes back on a decision: the reason is required. */
  readonly cancelNeedsReason = computed(() => this.selected()?.status === 'APPROVED');
  readonly submitting = signal(false);
  readonly modalError = signal<string | null>(null);

  // ── Pays : les drapeaux cochés dans la navbar du shell ─────────────────────
  /** `179,64` ; undefined = « Tous les pays » (tout le périmètre du rôle). */
  readonly pays = injectHeaderPays();
  /** Pays des données affichées — ne recharger que sur un VRAI changement de drapeaux. */
  private loadedPays: string | undefined;
  /** Incrémenté à chaque chargement : une réponse lente d'une sélection précédente est ignorée. */
  private loadSeq = 0;

  /** Changement de drapeaux = demandes (et onglet « À traiter ») rechargées. */
  private readonly followHeaderPays = effect(() => {
    const pays = this.pays();
    untracked(() => {
      if (pays === this.loadedPays) return;
      this.loadedPays = pays;
      this.load();
    });
  });

  ngOnInit(): void {
    this.loadedPays = this.pays();
    this.load();
    const id = Number(this.route.snapshot.paramMap.get('id'));
    if (id) {
      this.svc.get(id).subscribe({
        next: r => this.selected.set(r),
        error: err => this.error.set(errorMessage(err, this.translate)),
      });
    }
  }

  load(): void {
    if (!this.firstLoad()) this.loading.set(true);
    this.error.set(null);
    const seq = ++this.loadSeq;
    this.svc.list(false, this.pays()).subscribe({
      next: list => {
        if (seq !== this.loadSeq) return;
        this.all.set(list);
        this.todo.set(list.filter(r => r.canDecide || r.canConvert));
        this.loading.set(false);
        this.firstLoad.set(false);
        // Keep an open drawer in step with the refreshed row.
        const open = this.selected();
        if (open) this.selected.set(list.find(r => r.id === open.id) ?? open);
      },
      error: err => {
        this.error.set(errorMessage(err, this.translate));
        this.loading.set(false);
        this.firstLoad.set(false);
      },
    });
  }

  // ── Header / KPIs / tabs ─────────────────────────────────────────────────

  readonly stats = computed(() => {
    const list = this.all();
    return {
      todo: this.todo().length,
      pending: list.filter(r => r.status === 'SUBMITTED' || r.status === 'ESCALATED').length,
      toConvert: list.filter(isAwaitingConversion).length,
      converted: list.filter(r => r.convertedContractId != null).length,
    };
  });

  readonly tabs = computed<TabItem[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const tabs: TabItem[] = [
      { id: 'todo', label: t('CDI_CONVERSION.TABS.TODO'), count: this.firstLoad() ? null : this.stats().todo },
      { id: 'all', label: t('CDI_CONVERSION.TABS.ALL') },
      { id: 'history', label: t('HISTORY.TAB'), icon: 'history' },
    ];
    return this.canTreat ? tabs : tabs.filter(tab => tab.id !== 'todo');
  });

  /** Passages en CDI › onglet actif. The title crumb carries no link: the lib renders it as
   *  a button and onCrumb() goes back to the first tab. */
  readonly breadcrumbs = computed<BreadcrumbItem[]>(() => {
    const tab = this.tabs().find(t => t.id === this.activeTab());
    return [
      { label: this.translate.instant('CDI_CONVERSION.TITLE') },
      ...(tab ? [{ label: tab.label }] : []),
    ];
  });

  onCrumb(crumb: BreadcrumbItem): void {
    if (!crumb.link) this.activeTab.set(this.canTreat ? 'todo' : 'all');
  }

  // ── Search + view ────────────────────────────────────────────────────────

  readonly search = signal('');
  /** Cards or table — always opens on cards; the choice holds across « À traiter » / « Toutes ». */
  readonly viewMode = signal<ListViewMode>('grid');
  /** Table view only (undefined in cards view) — handed to the toolbar's `[table]`. */
  readonly table = viewChild(DataTableComponent);

  readonly viewOptions = computed<ToolbarToggleOption[]>(() => {
    this.translate.currentLang();
    return [
      { id: 'grid',  icon: 'grid_view', tooltip: this.translate.instant('CDI_CONVERSION.VIEW_GRID') },
      { id: 'table', icon: 'view_list', tooltip: this.translate.instant('CDI_CONVERSION.VIEW_TABLE') },
    ];
  });

  setView(mode: string): void {
    const view: ListViewMode = mode === 'table' ? 'table' : 'grid';
    this.viewMode.set(view);
  }

  onSearch(value: string): void {
    this.search.set(value ?? '');
  }

  // ── Filtres (« À traiter » / « Toutes ») ──────────────────────────────────

  /** Status as read on screen (CONVERTED = APPROVED + contract created); [] = all. */
  readonly statusFilter = signal<string[]>([]);
  /** Ids (en chaînes) des collaborateurs et des demandeurs cochés ; vide = tous. */
  readonly employeeFilter = signal<string[]>([]);
  readonly requesterFilter = signal<string[]>([]);
  readonly startRange = signal<Date[] | null>(null);
  readonly requestedRange = signal<Date[] | null>(null);

  private readonly hasFilters = computed(() =>
    !!(this.statusFilter().length || this.employeeFilter().length || this.requesterFilter().length
       || this.startRange() || this.requestedRange()));

  /** Options tirées des demandes de l'onglet actif seulement (aucun choix ne peut le vider). */
  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const list = this.activeTab() === 'todo' ? this.todo() : this.all();
    const options = (pairs: [string, string][]) =>
      [...new Map(pairs.filter(([v]) => v)).entries()]
        .map(([value, label]) => ({ value, label }))
        .sort((a, b) => a.label.localeCompare(b.label));
    const statuses = [...new Set(list.map(statusCode))];
    return [
      { name: 'status', label: t('CDI_CONVERSION.COLS.STATUS'), type: 'multiselect',
        placeholder: t('HISTORY.ALL_STATUSES'),
        options: statuses.map(code => ({ value: code, label: t('CDI_CONVERSION.STATUS.' + code) })) },
      { name: 'employee', label: t('CDI_CONVERSION.COLS.EMPLOYEE'), type: 'multiselect', searchable: true,
        placeholder: t('HISTORY.ALL'),
        options: options(list.map(r => [String(r.employeeProfileId), r.employeeName ?? '—'])) },
      { name: 'requester', label: t('CDI_CONVERSION.COLS.REQUESTER'), type: 'multiselect', searchable: true,
        placeholder: t('HISTORY.ALL'),
        options: options(list.map(r => [String(r.requestedBy), r.requestedByName ?? '—'])) },
      { name: 'start', label: t('CDI_CONVERSION.COLS.START'), type: 'daterange' },
      { name: 'requested', label: t('CDI_CONVERSION.COLS.REQUESTED_AT'), type: 'daterange' },
    ];
  });

  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return {
      title:        t('HISTORY.FILTERS.TITLE'),
      applyLabel:   t('HISTORY.FILTERS.APPLY'),
      cancelLabel:  t('HISTORY.FILTERS.CANCEL'),
      resetLabel:   t('HISTORY.FILTERS.RESET'),
      triggerLabel: t('HISTORY.FILTERS.TRIGGER'),
      align:        'right',
      initialValues: {
        status:    [...this.statusFilter()],
        employee:  [...this.employeeFilter()],
        requester: [...this.requesterFilter()],
        start:     this.startRange(),
        requested: this.requestedRange(),
      },
    };
  });

  applyFilters(result: FilterResult): void {
    // Valeurs cochées d'un multiselect (`daf-filter` renvoie parfois une chaîne seule).
    const many = (k: string) => {
      const v = result[k];
      return (Array.isArray(v) ? v : v ? [v] : []).filter((s): s is string => typeof s === 'string' && s !== '');
    };
    const range = (k: string) => {
      const v = result[k];
      return Array.isArray(v) && v.length ? v as Date[] : null;
    };
    this.statusFilter.set(many('status'));
    this.employeeFilter.set(many('employee'));
    this.requesterFilter.set(many('requester'));
    this.startRange.set(range('start'));
    this.requestedRange.set(range('requested'));
  }

  /** The active tab's requests, narrowed by the filters and the search (employee, requester, decider, status). */
  readonly visible = computed(() => {
    const list = this.activeTab() === 'todo' ? this.todo() : this.all();
    const q = this.search().trim().toLowerCase();
    const statuses = this.statusFilter();
    const employee = this.employeeFilter();
    const requester = this.requesterFilter();
    const start = this.startRange();
    const requested = this.requestedRange();
    this.translate.currentLang();
    return list.filter(r => {
      if (statuses.length && !statuses.includes(statusCode(r))) return false;
      if (employee.length && !employee.includes(String(r.employeeProfileId))) return false;
      if (requester.length && !requester.includes(String(r.requestedBy))) return false;
      if (start && !inRange(r.validatedStartDate ?? r.requestedStartDate, start)) return false;
      if (requested && !inRange(r.requestedAt, requested)) return false;
      if (q && ![r.employeeName, r.requestedByName, r.decidedByName, this.translate.instant(cdiStatusKey(r))]
        .filter(Boolean).join(' ').toLowerCase().includes(q)) return false;
      return true;
    });
  });

  // ── Export Excel ─────────────────────────────────────────────────────────

  readonly exporting = signal(false);
  /** Handed to the « Historique » table, which builds its own rows. */
  readonly historyExporter = (r: XlsxExportRequest) => this.svc.exportXlsx(r);

  /** Header sort of the table, kept so the Excel file comes out in the order on screen. */
  readonly tableSort = signal<TableSort | null>(null);
  onTableSort(key: string, dir: SortDirection): void { this.tableSort.set(toTableSort(key, dir)); }

  /** Same values the table's columns sort on (see `columns`). */
  private readonly exportSortValues: Record<string, SortValueFn<CdiConversion>> = {
    employee:  r => r.employeeName,
    status:    r => this.translate.instant(cdiStatusKey(r)),
    start:     r => r.validatedStartDate ?? r.requestedStartDate,
    salary:    r => r.validatedNetSalary ?? r.proposedNetSalary,
    requester: r => r.requestedByName,
    requested: r => r.requestedAt,
  };

  /** What the active tab shows (filters + search, every line, in the table's order) as an Excel file. */
  exportExcel(): void {
    const list = sortByColumn(this.visible(), this.tableSort(), this.exportSortValues);
    if (!list.length || this.exporting()) return;
    const t = (k: string) => this.translate.instant(k);
    const day = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : null);
    const tab = this.tabs().find(x => x.id === this.activeTab());
    const request: XlsxExportRequest = {
      fileName: `Passages_CDI_${this.activeTab() === 'todo' ? 'a_traiter_' : ''}${isoDay(new Date())}.xlsx`,
      sheetName: (tab?.label ?? t('CDI_CONVERSION.TITLE')).slice(0, 31),
      headers: [
        t('CDI_CONVERSION.COLS.EMPLOYEE'), t('CDI_CONVERSION.COLS.STATUS'), t('CDI_CONVERSION.COLS.START'),
        t('CDI_CONVERSION.COLS.SALARY'), t('CDI_CONVERSION.COLS.REQUESTER'), t('CDI_CONVERSION.COLS.REQUESTED_AT'),
        t('CDI_CONVERSION.FIELDS.JUSTIFICATION'), t('CDI_CONVERSION.FIELDS.DECIDED_BY'),
      ],
      rows: list.map(r => [
        r.employeeName ?? '',
        t(cdiStatusKey(r)),
        day(r.validatedStartDate ?? r.requestedStartDate),
        r.validatedNetSalary ?? r.proposedNetSalary ?? null,
        r.requestedByName ?? '',
        day(r.requestedAt),
        r.justification ?? '',
        r.decidedByName ?? '',
      ]),
    };
    this.exporting.set(true);
    this.svc.exportXlsx(request).subscribe({
      next: blob => { saveBlob(blob, request.fileName); this.exporting.set(false); },
      error: () => { this.exporting.set(false); this.notify.error(t('COMMON.exportError')); },
    });
  }

  readonly emptyMessage = computed(() => {
    this.translate.currentLang();
    if (this.search().trim() || this.hasFilters()) return this.translate.instant('CDI_CONVERSION.EMPTY_SEARCH');
    return this.translate.instant(this.activeTab() === 'todo' ? 'CDI_CONVERSION.EMPTY_TODO' : 'CDI_CONVERSION.EMPTY_ALL');
  });

  // ── Table ────────────────────────────────────────────────────────────────

  private readonly locale = computed(() => localeOf(this.translate.currentLang()));

  readonly columns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const src = (row: TableRow) => row['_source'] as CdiConversion;
    const time = (iso: string | null) => (iso ? new Date(iso).getTime() || null : null);
    return [
      { key: 'employee', label: t('CDI_CONVERSION.COLS.EMPLOYEE'), type: 'avatar', sortable: true },
      { key: 'status',   label: t('CDI_CONVERSION.COLS.STATUS'), type: 'badge', sortable: true },
      { key: 'start',    label: t('CDI_CONVERSION.COLS.START'), sortable: true,
        sortAccessor: row => time(src(row).validatedStartDate ?? src(row).requestedStartDate) },
      { key: 'salary',   label: t('CDI_CONVERSION.COLS.SALARY'), sortable: true, align: 'right',
        sortAccessor: row => src(row).validatedNetSalary ?? src(row).proposedNetSalary },
      { key: 'requester', label: t('CDI_CONVERSION.COLS.REQUESTER'), sortable: true },
      { key: 'requested', label: t('CDI_CONVERSION.COLS.REQUESTED_AT'), sortable: true,
        sortAccessor: row => time(src(row).requestedAt) },
      rowMenuColumn(),
    ];
  });

  readonly rows = computed<TableRow[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return this.visible().map(r => ({
      employee: { name: r.employeeName ?? '—', initials: initialsOf(r.employeeName), subtitle: 'CIVP → CDI' },
      status: {
        label: t(cdiStatusKey(r)),
        options: { variant: cdiStatusVariant(r), size: 'sm', dot: true },
      } satisfies BadgeCell,
      start: localeDate(r.validatedStartDate ?? r.requestedStartDate, this.locale()),
      salary: formatAmount(r.validatedNetSalary ?? r.proposedNetSalary, null, this.locale()),
      requester: r.requestedByName ?? '—',
      requested: localeDate(r.requestedAt, this.locale()),
      _source: r,
    }));
  });

  readonly config = computed<TableConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const src = (row: TableRow) => row['_source'] as CdiConversion;
    return {
      showHeader: false,
      hoverable: true,
      loading: this.loading(),
      skeletonRows: 5,
      emptyMessage: this.emptyMessage(),
      rowId: row => src(row).id,
      // Same table tools as the other RH lists (missions, demandes…): beside « Filtres ».
      resizableColumns:  true,
      resizableRows:     true,
      columnPicker:      true,
      columnPickerLabel: t('REQUESTS.TABLE.COLUMN_PICKER'),
      showReset:         true,
      resetLabel:        t('REQUESTS.TABLE.RESET'),
      sortLabel:         t('REQUESTS.TABLE.SORT_BY'),
    };
  });

  /** Actions de ligne, dans le menu ⋮ de la colonne `_actions`. */
  readonly rowActions = computed<TableAction[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return [
      { id: 'open', icon: 'visibility', tooltip: t('CDI_CONVERSION.ACTIONS.OPEN'),
        onClick: row => this.selected.set(row['_source'] as CdiConversion) },
    ];
  });

  // ── Actions ──────────────────────────────────────────────────────────────

  onCardOpen(r: CdiConversion): void {
    this.selected.set(r);
  }

  onRowClick(row: TableRow): void {
    this.selected.set(row['_source'] as CdiConversion);
  }

  onDrawerAction(action: CdiDrawerAction): void {
    this.modalError.set(null);
    if (action === 'CANCEL') {
      this.cancelComment.set('');
      this.cancelling.set(true);
    } else {
      this.deciding.set(action);
    }
  }

  applyDecision(payload: CdiDecisionPayload): void {
    const r = this.selected();
    if (!r || this.submitting()) return;
    this.submitting.set(true);
    this.modalError.set(null);
    this.svc.decide(r.id, payload).subscribe({
      next: updated => {
        this.submitting.set(false);
        this.deciding.set(null);
        this.selected.set(updated);
        this.load();
      },
      error: err => {
        this.submitting.set(false);
        this.modalError.set(errorMessage(err, this.translate));
      },
    });
  }

  confirmCancel(): void {
    const r = this.selected();
    if (!r || this.submitting()) return;
    this.submitting.set(true);
    this.modalError.set(null);
    this.svc.cancel(r.id, this.cancelComment().trim() || null).subscribe({
      next: updated => {
        this.submitting.set(false);
        this.cancelling.set(false);
        this.selected.set(updated);
        this.load();
      },
      error: err => {
        this.submitting.set(false);
        this.modalError.set(errorMessage(err, this.translate));
      },
    });
  }

  onCancelComment(v: string | number | null): void {
    this.cancelComment.set(v == null ? '' : String(v));
  }
}
