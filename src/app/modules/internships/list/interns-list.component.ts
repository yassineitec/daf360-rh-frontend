import { Component, computed, effect, inject, OnInit, signal, untracked, viewChild } from '@angular/core';
import type { SortDirection } from '@khalilrebhiitec/daf360';
import { Router } from '@angular/router';
import { catchError, of, Subscription } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import type { ActionMenuItem } from '@khalilrebhiitec/daf360';
import {
  ActionMenuComponent, BadgeCell, ButtonComponent, DafCellDirective, DataTableComponent, EntityCardComponent, EntityCardOptions,
  FilterField, FilterResult, MetricCardComponent, PageComponent, PageHeaderComponent, PaginationComponent,
  SearchToolbarComponent, SearchToolbarFilterConfig, SkeletonComponent, StatusBadgeComponent,
  TableColumn, TableConfig, TableRow, ToolbarToggleOption,
} from '@khalilrebhiitec/daf360';

import { rememberPageState } from '../../../core/page-state';
import { injectHeaderPays } from '../../../core/header-pays';
import { UserStore } from '../../../core/user.store';
import { NotificationService } from '../../../core/notification.service';
import { ConfirmService } from '../../../core/confirm.service';
import { ConfigurableListService } from '../../../core/lists/configurable-list.service';
import { ListValue } from '../../../core/lists/configurable-list.model';
import { RefDataService } from '../../../core/ref/ref-data.service';
import { RefDataItem } from '../../../core/ref/ref-data.model';
import { dateToIso } from '../../../shared/date-picker.utils';
import { SortValueFn, TableSort, rankIn, sortByColumn, toTableSort } from '../../../shared/table-sort.utils';
import { PageGuideComponent } from '../../../shared/guide/page-guide.component';
import { NoticeComponent } from '../../../shared/notice.component';
import { EmptyStateComponent } from '../../../shared/empty-state.component';
import { GuideStep } from '../../../shared/guide/page-guide.types';
import { InternshipService } from '../internship.service';
import { InternDossier, InternListRow, InternshipStatus, INTERNSHIP_STATUSES, SupervisorOption } from '../internship.model';
import { archiveNeedsWarning, INTERN_PERMS } from '../internship-access';
import {
  departmentFilterOptions, dossierLink, errorMessage, fullName, initialsOf, localeDate, localeOf, many, manyIds,
  statusKey, statusVariant,
} from '../internship-display';
import { InternEditModalComponent } from '../form/intern-edit-modal.component';

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];
type ViewMode = 'grid' | 'list';
type RowAction = 'view' | 'edit' | 'archive' | 'unarchive';

const GUIDE_STEPS: GuideStep[] = [
  { icon: 'waving_hand', titleKey: 'INTERNSHIPS_GUIDE.LIST.WELCOME.TITLE', textKey: 'INTERNSHIPS_GUIDE.LIST.WELCOME.TEXT' },
  { icon: 'search', titleKey: 'INTERNSHIPS_GUIDE.LIST.TOOLBAR.TITLE', textKey: 'INTERNSHIPS_GUIDE.LIST.TOOLBAR.TEXT', target: 'toolbar' },
  { icon: 'grid_view', titleKey: 'INTERNSHIPS_GUIDE.LIST.ITEMS.TITLE', textKey: 'INTERNSHIPS_GUIDE.LIST.ITEMS.TEXT', target: 'items' },
  { icon: 'inventory_2', titleKey: 'INTERNSHIPS_GUIDE.LIST.ARCHIVE.TITLE', textKey: 'INTERNSHIPS_GUIDE.LIST.ARCHIVE.TEXT' },
];

/**
 * `/rh/stages/stagiaires` — « Liste des stagiaires » (§4.1). One row per intern showing their
 * most recent internship (decision 1); every filter (name, type, department, supervisor,
 * status, period, archived) goes to the server and applies to that internship.
 *
 * Opens on the CARD view (the table is one click away; the choice is then kept while the
 * user stays in the module, like the filters). Row actions: Consulter (dossier), Modifier
 * (blocks A + B), Archiver / Désarchiver confirmed in the lib modal (ConfirmService), with a
 * warning when the current internship is still alive — Modifier and Archiver need
 * RH_MANAGE_INTERNS. Archived dossiers are hidden unless « Afficher les archivés » is ticked.
 */
@Component({
  selector: 'rh-interns-list',
  standalone: true,
  imports: [
    ActionMenuComponent, ButtonComponent, DafCellDirective, DataTableComponent, EntityCardComponent, MetricCardComponent, PageComponent,
    PageHeaderComponent, PaginationComponent, SearchToolbarComponent, SkeletonComponent, StatusBadgeComponent,
    InternEditModalComponent, TranslatePipe, PageGuideComponent, NoticeComponent, EmptyStateComponent,
  ],
  templateUrl: './interns-list.component.html',
})
export class InternsListComponent implements OnInit {
  readonly guideSteps = GUIDE_STEPS;
  readonly table = viewChild(DataTableComponent);

  private svc = inject(InternshipService);
  private lists = inject(ConfigurableListService);
  private ref = inject(RefDataService);
  private userStore = inject(UserStore);
  private translate = inject(TranslateService);
  private notify = inject(NotificationService);
  private confirm = inject(ConfirmService);
  private router = inject(Router);

  readonly canManage = computed(() => this.userStore.permissions().includes(INTERN_PERMS.MANAGE));

  // ── Data ─────────────────────────────────────────────────────────────────
  readonly rows = signal<InternListRow[]>([]);
  readonly types = signal<ListValue[]>([]);
  readonly departments = signal<RefDataItem[]>([]);
  /** Country names (`/api/hr/ref/pays`) for the department filter labels. */
  readonly paysNames = signal<Map<number, string>>(new Map());
  readonly supervisors = signal<SupervisorOption[]>([]);
  readonly headerPays = injectHeaderPays();

  readonly firstLoad = signal(true);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  // ── View state ───────────────────────────────────────────────────────────
  /** Cards first: what the page shows on arrival. */
  readonly viewMode = signal<ViewMode>('grid');
  readonly search = signal('');
  /** Multi-sélection (2026-12-29) : ids cochés, vide = tous. */
  readonly typeFilter = signal<string[]>([]);
  readonly departmentFilter = signal<string[]>([]);
  readonly supervisorFilter = signal<string[]>([]);
  readonly statusFilter = signal<InternshipStatus[]>([]);
  readonly periodFilter = signal<Date[] | null>(null);
  readonly showArchived = signal(false);
  readonly currentPage = signal(0);
  readonly pageSize = signal(20);
  readonly pageSizeOptions = PAGE_SIZE_OPTIONS;

  private readonly memory = rememberPageState('internships.list', {
    viewMode: this.viewMode, search: this.search, typeFilter: this.typeFilter,
    departmentFilter: this.departmentFilter, supervisorFilter: this.supervisorFilter,
    statusFilter: this.statusFilter, periodFilter: this.periodFilter, showArchived: this.showArchived,
    currentPage: this.currentPage, pageSize: this.pageSize,
  });

  // ── Dialogs ──────────────────────────────────────────────────────────────
  readonly editing = signal<InternDossier | null>(null);
  /** The dossier being loaded (Modifier) or archived: one action at a time. */
  readonly busyId = signal<number | null>(null);

  private shownPays = this.headerPays();
  private readonly followHeaderPays = effect(() => {
    const pays = this.headerPays();
    untracked(() => {
      if (pays === this.shownPays) return;
      this.shownPays = pays;
      this.currentPage.set(0);
      this.load();
    });
  });

  ngOnInit(): void {
    if (!Array.isArray(this.statusFilter())) this.statusFilter.set([]);
    // Un état mémorisé avant la multi-sélection porte une chaîne seule.
    this.typeFilter.set(many(this.typeFilter()));
    this.departmentFilter.set(many(this.departmentFilter()));
    this.supervisorFilter.set(many(this.supervisorFilter()));
    this.load();
    this.lists.getListValues('INTERNSHIP_TYPE').pipe(catchError(() => of([] as ListValue[])))
      .subscribe(v => this.types.set(v));
    this.ref.getDepartments().subscribe(v => this.departments.set(v));
    this.svc.refPays().subscribe(list => this.paysNames.set(new Map(list.map(x => [x.id, x.frenchLabel ?? '']))));   // scope; narrowed to the flags below
    this.svc.supervisors().pipe(catchError(() => of([] as SupervisorOption[])))
      .subscribe(v => this.supervisors.set(v));
  }

  private listSub?: Subscription;

  load(): void {
    if (!this.firstLoad()) this.loading.set(true);
    this.error.set(null);
    this.listSub?.unsubscribe();
    const period = this.periodFilter();
    this.listSub = this.svc.list({
      q: this.search(),
      typeIds: manyIds(this.typeFilter()),
      departmentIds: manyIds(this.departmentFilter()),
      supervisorIds: manyIds(this.supervisorFilter()),
      status: this.statusFilter(),
      from: period?.length ? dateToIso(toDate(period[0])) : null,
      to: period?.length ? dateToIso(toDate(period[1] ?? period[0])) : null,
      archived: this.showArchived(),
      paysId: this.headerPays(),
    }).subscribe({
      next: list => {
        this.rows.set(list);
        this.loading.set(false);
        this.firstLoad.set(false);
        if (this.currentPage() >= Math.max(1, this.totalPages())) this.currentPage.set(0);
      },
      error: err => {
        this.error.set(errorMessage(err, this.translate));
        this.loading.set(false);
        this.firstLoad.set(false);
      },
    });
  }

  // ── Projections ──────────────────────────────────────────────────────────
  readonly totalElements = computed(() => this.rows().length);
  readonly totalPages = computed(() => Math.ceil(this.totalElements() / this.pageSize()));

  /** Header sort of the table (null = the server's order, newest start first). */
  readonly sort = signal<TableSort | null>(null);
  /** What each sortable column sorts on — the raw values, not the localised text shown. */
  private readonly sortAccessors: Record<string, SortValueFn<InternListRow>> = {
    matricule:  r => r.matricule,
    name:       r => `${r.lastName} ${r.firstName}`.trim(),
    school:     r => r.schoolName,
    type:       r => r.typeLabel,
    department: r => r.departmentLabel,
    supervisor: r => r.supervisorName,
    start:      r => r.startDate,
    end:        r => r.endDate,
    status:     r => r.status ? rankIn(INTERNSHIP_STATUSES, r.status) : null,
  };

  /**
   * The whole filtered list sorted, THEN cut into pages: the table only receives one page
   * (`manualSort`), so sorting there would only reorder the 20 rows on screen.
   */
  readonly pagedRows = computed(() => {
    const start = this.currentPage() * this.pageSize();
    return sortByColumn(this.rows(), this.sort(), this.sortAccessors).slice(start, start + this.pageSize());
  });

  /** A header click (or the reset icon): the new order spans every page, back to page 1. */
  onSortChange(key: string, dir: SortDirection): void {
    this.sort.set(toTableSort(key, dir));
    this.currentPage.set(0);
  }

  readonly skeletonSlots = computed(() =>
    Array.from({ length: Math.min(Math.max(1, this.pageSize()), 12) }, (_, i) => i));

  readonly stats = computed(() => {
    const all = this.rows();
    const n = (...s: InternshipStatus[]) => all.filter(r => r.status && s.includes(r.status)).length;
    return {
      preparation: n('PREPARATION'),
      inProgress: n('IN_PROGRESS'),
      completed: n('COMPLETED'),
      stopped: n('SUSPENDED', 'CANCELLED'),
    };
  });

  readonly filtered = computed(() =>
    !!this.search().trim() || this.typeFilter().length > 0 || this.departmentFilter().length > 0
    || this.supervisorFilter().length > 0 || this.statusFilter().length > 0 || !!this.periodFilter());

  readonly emptyMessage = computed(() => {
    this.translate.currentLang();
    return this.translate.instant(this.filtered() ? 'INTERNSHIPS.LIST.EMPTY_FILTERED' : 'INTERNSHIPS.LIST.EMPTY');
  });

  private readonly locale = computed(() => localeOf(this.translate.currentLang()));
  private label(v: { labelFr: string; labelEn: string }): string {
    return this.translate.currentLang() === 'en' ? (v.labelEn || v.labelFr) : (v.labelFr || v.labelEn);
  }

  /** The confirmation text of a row: archive (with the warning) or unarchive. */
  private confirmText(row: InternListRow): string {
    this.translate.currentLang();
    if (row.archived) return this.translate.instant('INTERNSHIPS.ACTIONS.CONFIRM_UNARCHIVE');
    return archiveNeedsWarning(row.status)
      ? this.translate.instant('INTERNSHIPS.ACTIONS.CONFIRM_ARCHIVE_WARN', { status: this.translate.instant(statusKey(row.status)) })
      : this.translate.instant('INTERNSHIPS.ACTIONS.CONFIRM_ARCHIVE');
  }

  // ── Table ────────────────────────────────────────────────────────────────
  readonly columns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const col = (key: string, label: string, extra: Partial<TableColumn> = {}): TableColumn =>
      ({ key, label: t(label), sortable: true, ...extra });
    // Sorted by the page over the whole list (sortAccessors, manualSort), not by the table.
    return [
      col('matricule', 'INTERNSHIPS.LIST.COL_MATRICULE'),
      col('name', 'INTERNSHIPS.LIST.COL_NAME', { type: 'avatar' }),
      col('school', 'INTERNSHIPS.LIST.COL_SCHOOL'),
      col('type', 'INTERNSHIPS.LIST.COL_TYPE'),
      col('department', 'INTERNSHIPS.LIST.COL_DEPARTMENT'),
      col('supervisor', 'INTERNSHIPS.LIST.COL_SUPERVISOR'),
      col('start', 'INTERNSHIPS.LIST.COL_START'),
      col('end', 'INTERNSHIPS.LIST.COL_END', { type: 'custom' }),
      col('status', 'INTERNSHIPS.LIST.COL_STATUS', { type: 'custom' }),
      { key: '_actions', label: '', type: 'custom', align: 'right', width: '56px', sortable: false },
    ];
  });

  readonly tableRows = computed<TableRow[]>(() => {
    this.translate.currentLang();
    const loc = this.locale();
    return this.pagedRows().map(r => {
      const name = fullName(r.firstName, r.lastName);
      return {
        matricule: r.matricule,
        name: { name, initials: initialsOf(name), subtitle: r.paysName ?? '' },
        school: r.schoolName ?? '—',
        type: r.typeLabel ?? '—',
        department: r.departmentLabel ?? '—',
        supervisor: r.supervisorName ?? '—',
        start: localeDate(r.startDate, loc),
        end: localeDate(r.endDate, loc),
        endTooltip: r.actualEndDate
          ? this.translate.instant('INTERNSHIPS.LIST.ACTUAL_END_TOOLTIP', { date: localeDate(r.actualEndDate, loc) })
          : '',
        status: {
          label: this.translate.instant(statusKey(r.status)),
          options: { variant: statusVariant(r.status), size: 'sm', dot: true },
        } satisfies BadgeCell,
        _menu: this.menuOf(r),
        _source: r,
      };
    });
  });

  readonly tableConfig = computed<TableConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const src = (row: TableRow) => row['_source'] as InternListRow;
    return {
      showHeader: false,
      hoverable: true,
      loading: this.loading(),
      skeletonRows: Math.min(this.pageSize(), 20),
      emptyMessage: this.emptyMessage(),
      rowId: (row) => src(row).internId,
      resizableColumns: true,
      columnPicker: true,
      columnPickerLabel: t('REQUESTS.TABLE.COLUMN_PICKER'),
      sortLabel: t('REQUESTS.TABLE.SORT_BY'),
      showReset: true,
      resetLabel: t('REQUESTS.TABLE.RESET'),
      // The page sorts the whole list then slices (pagedRows): the table keeps the given order.
      manualSort: true,
      // Read once: the arrow is placed when the table is (re)created (back from the cards view).
      ...(untracked(this.sort) ? { defaultSort: untracked(this.sort)! } : {}),
    };
  });

  /** The row's ⋮ menu (lib daf-action-menu): Consulter, then Modifier / Archiver or Désarchiver with RH_MANAGE_INTERNS. */
  private menuOf(r: InternListRow): ActionMenuItem[] {
    const t = (k: string) => this.translate.instant(k);
    const busy = this.busyId() === r.internId;
    const items: ActionMenuItem[] = [{ id: 'view', icon: 'visibility', label: t('INTERNSHIPS.ACTIONS.VIEW') }];
    if (!this.canManage()) return items;
    if (r.archived) {
      items.push({ id: 'unarchive', icon: 'unarchive', label: t('INTERNSHIPS.ACTIONS.UNARCHIVE'), disabled: busy });
    } else {
      items.push(
        { id: 'edit', icon: 'edit', label: t('INTERNSHIPS.ACTIONS.EDIT_DOSSIER'), disabled: busy },
        { id: 'archive', icon: 'inventory_2', label: t('INTERNSHIPS.ACTIONS.ARCHIVE'), variant: 'danger', disabled: busy },
      );
    }
    return items;
  }

  // ── Cards ────────────────────────────────────────────────────────────────
  readonly cards = computed<{ row: InternListRow; options: EntityCardOptions }[]>(() => {
    this.translate.currentLang();
    const t = (k: string, p?: object) => this.translate.instant(k, p);
    const loc = this.locale();
    const manage = this.canManage();
    return this.pagedRows().map(r => {
      const name = fullName(r.firstName, r.lastName);
      const busy = this.busyId() !== null;
      const base = !manage ? [] : r.archived
        ? [{ id: 'unarchive', icon: 'unarchive', tooltip: t('INTERNSHIPS.ACTIONS.UNARCHIVE') }]
        : [
            { id: 'edit', icon: 'edit', tooltip: t('INTERNSHIPS.ACTIONS.EDIT_DOSSIER') },
            { id: 'archive', icon: 'inventory_2', tooltip: t('INTERNSHIPS.ACTIONS.ARCHIVE'), variant: 'danger' as const },
          ];
      // Une action en cours (busyId) : sablier, les clics sont déjà ignorés par act().
      const actions = busy ? base.map(x => ({ ...x, icon: 'hourglass_top' })) : base;
      return {
        row: r,
        options: {
          variant: 'glass',
          clickable: true,
          image: { initials: initialsOf(name), badgeBg: r.status === 'CANCELLED' ? 'bg-danger' : undefined },
          metadata: {
            title: name,
            subtitle: r.archived ? `${r.matricule} · ${t('INTERNSHIPS.COMMON.ARCHIVED_BADGE')}` : r.matricule,
            status: r.status === 'IN_PROGRESS' ? 'active' : r.status === 'PREPARATION' || r.status === 'SUSPENDED' ? 'pending' : 'inactive',
            statusLabel: t(statusKey(r.status)),
          },
          metricsColumns: 2,
          metrics: [
            { label: t('INTERNSHIPS.LIST.COL_SCHOOL'), value: r.schoolName ?? '—' },
            { label: t('INTERNSHIPS.LIST.COL_TYPE'), value: r.typeLabel ?? '—' },
            { label: t('INTERNSHIPS.LIST.COL_DEPARTMENT'), value: r.departmentLabel ?? '—' },
            { label: t('INTERNSHIPS.LIST.COL_SUPERVISOR'), value: r.supervisorName ?? '—' },
            { label: t('INTERNSHIPS.LIST.PERIOD'), value: `${localeDate(r.startDate, loc)} → ${localeDate(r.endDate, loc)}` },
            { label: t('INTERNSHIPS.LIST.INTERNSHIPS'), value: String(r.internshipCount) },
          ],
          actions,
          viewLabel: t('INTERNSHIPS.ACTIONS.VIEW'),
        } satisfies EntityCardOptions,
      };
    });
  });

  // ── Toolbar ──────────────────────────────────────────────────────────────
  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return [
      { name: 'type', label: t('INTERNSHIPS.LIST.COL_TYPE'), type: 'multiselect', placeholder: t('INTERNSHIPS.LIST.FILTERS.ALL_TYPES'),
        options: this.types().map(v => ({ value: String(v.id), label: this.label(v) })) },
      { name: 'department', label: t('INTERNSHIPS.LIST.COL_DEPARTMENT'), type: 'multiselect', searchable: true,
        placeholder: t('INTERNSHIPS.LIST.FILTERS.ALL_DEPARTMENTS'),
        options: departmentFilterOptions(this.departments(), this.headerPays(), d => this.label(d),
          id => this.paysNames().get(id) || null) },
      { name: 'supervisor', label: t('INTERNSHIPS.LIST.COL_SUPERVISOR'), type: 'multiselect', searchable: true,
        placeholder: t('INTERNSHIPS.LIST.FILTERS.ALL_SUPERVISORS'),
        options: this.supervisors().map(s => ({ value: String(s.id), label: s.fullName })) },
      { name: 'status', label: t('INTERNSHIPS.LIST.COL_STATUS'), type: 'multiselect', placeholder: t('INTERNSHIPS.LIST.FILTERS.ALL_STATUSES'),
        options: INTERNSHIP_STATUSES.map(s => ({ value: s, label: t(statusKey(s)) })) },
      { name: 'period', label: t('INTERNSHIPS.LIST.FILTERS.PERIOD'), type: 'daterange', hint: t('INTERNSHIPS.LIST.FILTERS.PERIOD_HINT') },
      { name: 'archived', label: t('INTERNSHIPS.LIST.FILTERS.SHOW_ARCHIVED'), type: 'checkbox' },
    ];
  });

  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return {
      title: t('INTERNSHIPS.LIST.FILTERS.TITLE'),
      applyLabel: t('INTERNSHIPS.LIST.FILTERS.APPLY'),
      cancelLabel: t('INTERNSHIPS.LIST.FILTERS.CANCEL'),
      resetLabel: t('INTERNSHIPS.LIST.FILTERS.RESET'),
      triggerLabel: t('INTERNSHIPS.LIST.FILTERS.TRIGGER'),
      align: 'right',
      initialValues: {
        type: [...this.typeFilter()],
        department: [...this.departmentFilter()],
        supervisor: [...this.supervisorFilter()],
        status: [...this.statusFilter()],
        period: this.periodFilter()?.map(toDate) ?? null,
        archived: this.showArchived(),
      },
    };
  });

  readonly viewOptions = computed<ToolbarToggleOption[]>(() => {
    this.translate.currentLang();
    return [
      { id: 'grid', icon: 'grid_view', tooltip: this.translate.instant('INTERNSHIPS.LIST.VIEW_GRID') },
      { id: 'list', icon: 'view_list', tooltip: this.translate.instant('INTERNSHIPS.LIST.VIEW_LIST') },
    ];
  });

  // ── Handlers ─────────────────────────────────────────────────────────────
  onSearch(value: string): void {
    if ((value ?? '') === this.search()) return;
    this.search.set(value ?? '');
    this.currentPage.set(0);
    this.load();
  }

  applyFilters(result: FilterResult): void {
    const rawStatus = result['status'];
    this.statusFilter.set((Array.isArray(rawStatus) ? rawStatus : rawStatus ? [rawStatus] : [])
      .filter((s): s is InternshipStatus => typeof s === 'string' && (INTERNSHIP_STATUSES as string[]).includes(s)));
    this.typeFilter.set(many(result['type']));
    this.departmentFilter.set(many(result['department']));
    this.supervisorFilter.set(many(result['supervisor']));
    const period = result['period'];
    this.periodFilter.set(Array.isArray(period) && period.length ? period as Date[] : null);
    this.showArchived.set(result['archived'] === true);
    this.currentPage.set(0);
    this.load();
  }

  setView(mode: string): void {
    this.viewMode.set(mode === 'list' ? 'list' : 'grid');
  }

  onPageChange(page: number): void { this.currentPage.set(page); }
  onPageSizeChange(size: number): void { this.pageSize.set(size); this.currentPage.set(0); }

  newIntern(): void { void this.router.navigate(['/rh/stages/stagiaires/nouveau']); }

  act(row: InternListRow, action: RowAction | string): void {
    switch (action) {
      case 'view': void this.router.navigate(dossierLink(row.internId)); break;
      case 'edit':
        if (this.busyId()) return;
        this.busyId.set(row.internId);
        this.svc.get(row.internId).subscribe({
          next: d => { this.busyId.set(null); this.editing.set(d); },
          error: err => { this.busyId.set(null); this.notify.error(errorMessage(err, this.translate)); },
        });
        break;
      case 'archive':
      case 'unarchive': void this.toggleArchive(row); break;
    }
  }

  /** Archive / unarchive after the lib modal’s confirmation. */
  private async toggleArchive(row: InternListRow): Promise<void> {
    if (this.busyId()) return;
    const t = (k: string) => this.translate.instant(k);
    const ok = await this.confirm.ask({
      title: t(row.archived ? 'INTERNSHIPS.ACTIONS.UNARCHIVE' : 'INTERNSHIPS.ACTIONS.ARCHIVE'),
      message: `${fullName(row.firstName, row.lastName)} (${row.matricule}) — ${this.confirmText(row)}`,
      confirmLabel: t('INTERNSHIPS.COMMON.YES'),
      cancelLabel: t('INTERNSHIPS.COMMON.NO'),
      icon: row.archived ? 'unarchive' : 'inventory_2',
    });
    if (!ok || this.busyId()) return;
    this.busyId.set(row.internId);
    const call = row.archived ? this.svc.unarchive(row.internId) : this.svc.archive(row.internId);
    call.subscribe({
      next: () => {
        this.busyId.set(null);
        this.notify.success(this.translate.instant(row.archived ? 'INTERNSHIPS.TOAST.UNARCHIVED' : 'INTERNSHIPS.TOAST.ARCHIVED'));
        this.load();
      },
      error: err => {
        this.busyId.set(null);
        this.notify.error(errorMessage(err, this.translate));
      },
    });
  }

  onSaved(): void {
    this.editing.set(null);
    this.notify.success(this.translate.instant('INTERNSHIPS.TOAST.INTERN_SAVED'));
    this.load();
  }
}

/** The page state comes back from storage as strings: dates are rebuilt. */
function toDate(d: Date | string): Date {
  return d instanceof Date ? d : new Date(d);
}
