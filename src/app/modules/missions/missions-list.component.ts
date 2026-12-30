import { ExcelExportButtonComponent } from '../../shared/excel-export-button.component';
import { saveBlob } from '../../shared/utils/file-download.utils';
import { missionExportRequest } from './mission-export';
import { Component, computed, effect, inject, OnInit, signal, untracked, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, of, Subscription } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  ButtonComponent,
  FilterField,
  FilterResult,
  MetricCardComponent,
  PageComponent,
  PageHeaderComponent,
  PageHeaderBadge,
  PaginationComponent,
  SearchToolbarComponent,
  SearchToolbarFilterConfig,
  ToolbarToggleOption,
} from '@khalilrebhiitec/daf360';

import { rememberPageState } from '../../core/page-state';
import { injectHeaderPays } from '../../core/header-pays';
import { UserStore } from '../../core/user.store';
import { NotificationService } from '../../core/notification.service';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';
import { MissionService } from './mission.service';
import {
  Mission, MissionCalendarEvent, MissionEligibleEmployee, MissionPayload, MissionPaysOption,
  MissionStatus, MISSION_SCOPES, MISSION_STATUSES,
} from './mission.model';
import { MISSION_PERMS, MissionActions, missionActions, NO_MISSION_ACTIONS } from './mission-access';
import { MissionFormModalComponent } from './mission-form-modal.component';
import { MissionDetailDrawerComponent } from './mission-detail-drawer.component';
import { MissionDecisionDialogComponent, MissionDecisionMode } from './mission-decision-dialog.component';
import { MissionsCalendarComponent, calendarRange } from './missions-calendar.component';
import {
  employeeOptions, errorMessage, isLate, isUpcoming, matchesPeriod, toIsoDay,
} from './mission-display';
import { MissionCardAction, MissionsCardsSectionComponent } from './sections/missions-cards-section.component';
import { MissionSort, MissionsTableSectionComponent, sortMissions } from './sections/missions-table-section.component';
import { ConfirmService } from '../../core/confirm.service';
import { NoticeComponent } from '../../shared/notice.component';

const PAGE_SIZE = 10;
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

/** What « Gestion des missions » lists when no status is picked (§3.1). */
const DEFAULT_STATUSES: MissionStatus[] = ['PENDING_VALIDATION', 'VALIDATED'];

type ViewMode = 'grid' | 'list' | 'calendar';

const GUIDE_STEPS: GuideStep[] = [
  { icon: 'waving_hand', titleKey: 'MISSIONS_GUIDE.LIST.WELCOME.TITLE', textKey: 'MISSIONS_GUIDE.LIST.WELCOME.TEXT' },
  { icon: 'add', titleKey: 'MISSIONS_GUIDE.LIST.NEW.TITLE', textKey: 'MISSIONS_GUIDE.LIST.NEW.TEXT', target: 'header' },
  { icon: 'monitoring', titleKey: 'MISSIONS_GUIDE.LIST.KPIS.TITLE', textKey: 'MISSIONS_GUIDE.LIST.KPIS.TEXT', target: 'kpis' },
  { icon: 'search', titleKey: 'MISSIONS_GUIDE.LIST.TOOLBAR.TITLE', textKey: 'MISSIONS_GUIDE.LIST.TOOLBAR.TEXT', target: 'toolbar' },
  { icon: 'gavel', titleKey: 'MISSIONS_GUIDE.LIST.ITEMS.TITLE', textKey: 'MISSIONS_GUIDE.LIST.ITEMS.TEXT', target: 'items' },
  { icon: 'calendar_month', titleKey: 'MISSIONS_GUIDE.LIST.CALENDAR.TITLE', textKey: 'MISSIONS_GUIDE.LIST.CALENDAR.TEXT', target: 'toolbar' },
  { icon: 'help', titleKey: 'MISSIONS_GUIDE.LIST.END.TITLE', textKey: 'MISSIONS_GUIDE.LIST.END.TEXT' },
];

/**
 * `/rh/missions` — « Gestion des missions » (§3): the missions of the caller's perimeter,
 * `PENDING_VALIDATION` and `VALIDATED` by default, as a month calendar (default), cards or a table.
 *
 * Valider / Refuser / Reporter / Modifier sit on each card and row, offered from the
 * caller's rights AND the mission's status (`missionActions`); the server re-checks
 * everything (404 out of perimeter, 403 missing right, 422 invalid transition).
 *
 * The status filter and the navbar flags go to the server; the search, employee, type and
 * period filters are client-side projections of the returned list.
 */
@Component({
  selector: 'rh-missions-list',
  standalone: true,
  imports: [
    ExcelExportButtonComponent,
    NoticeComponent, ButtonComponent, MetricCardComponent, PageComponent, PageHeaderComponent,
    PaginationComponent, SearchToolbarComponent, MissionsCardsSectionComponent,
    MissionsTableSectionComponent, MissionFormModalComponent, MissionDetailDrawerComponent,
    MissionDecisionDialogComponent, MissionsCalendarComponent, TranslatePipe, PageGuideComponent,
  ],
  templateUrl: './missions-list.component.html',
})
export class MissionsListComponent implements OnInit {
  readonly guideSteps = GUIDE_STEPS;
  readonly tableSection = viewChild(MissionsTableSectionComponent);

  private svc = inject(MissionService);
  private userStore = inject(UserStore);
  private translate = inject(TranslateService);
  private notify = inject(NotificationService);

  /** Excel export in progress: the button's spinner, and a guard against a double click. */
  readonly exporting = signal(false);

  /** Every mission the screen lists (filters, search, sort; all pages) as an Excel file. */
  exportExcel(): void {
    const items = this.sortedItems();
    if (!items.length || this.exporting()) return;
    const request = missionExportRequest('manage', items, k => this.translate.instant(k));
    this.exporting.set(true);
    this.svc.exportXlsx(request).subscribe({
      next: blob => { saveBlob(blob, request.fileName); this.exporting.set(false); },
      error: () => {
        this.exporting.set(false);
        this.notify.error(this.translate.instant('COMMON.exportError'));
      },
    });
  }
  private confirm = inject(ConfirmService);
  private router = inject(Router);

  readonly has = (code: string) => this.userStore.hasPermission(code);
  readonly canCreate = computed(() => this.userStore.permissions().includes(MISSION_PERMS.CREATE));
  readonly canSeeExpenses = computed(() => this.userStore.permissions().includes(MISSION_PERMS.EXPENSES));
  /** Re-created when the permissions change, so the sections recompute their buttons. */
  readonly actionsFor = computed<(m: Mission) => MissionActions>(() => {
    this.userStore.permissions();
    return (m: Mission) => missionActions(m, this.has);
  });

  // ── Data ─────────────────────────────────────────────────────────────────
  readonly missions = signal<Mission[]>([]);
  readonly employees = signal<MissionEligibleEmployee[]>([]);
  readonly pays = signal<MissionPaysOption[]>([]);
  readonly calendarEvents = signal<MissionCalendarEvent[]>([]);

  /** Navbar flags (`179,64`), sent to the server; undefined = the role's whole scope. */
  readonly headerPays = injectHeaderPays();

  readonly firstLoad = signal(true);
  readonly loading = signal(false);
  readonly calendarLoading = signal(false);
  readonly error = signal<string | null>(null);

  // ── View state ───────────────────────────────────────────────────────────
  /** Opens on the calendar; the toggle reads calendar → cards → table. */
  readonly viewMode = signal<ViewMode>('calendar');
  readonly search = signal('');
  /** Picked statuses; empty = the default set (list) / every status (calendar, §3.4). */
  readonly statusFilter = signal<MissionStatus[]>([]);
  readonly employeeFilter = signal<string[]>([]);
  readonly scopeFilter = signal<string[]>([]);
  readonly periodFilter = signal<Date[] | null>(null);
  readonly currentPage = signal(0);
  readonly pageSize = signal(PAGE_SIZE);
  readonly pageSizeOptions = PAGE_SIZE_OPTIONS;
  readonly sort = signal<MissionSort | null>(null);
  /** First day of the month the calendar shows. */
  readonly calendarMonth = signal<Date>(firstOfMonth(new Date()));

  private readonly memory = rememberPageState('missions.list', {
    viewMode: this.viewMode, search: this.search, statusFilter: this.statusFilter,
    employeeFilter: this.employeeFilter, scopeFilter: this.scopeFilter,
    periodFilter: this.periodFilter, currentPage: this.currentPage, pageSize: this.pageSize,
    sort: this.sort, calendarMonth: this.calendarMonth,
  });

  // ── Dialogs ──────────────────────────────────────────────────────────────
  readonly showForm = signal(false);
  readonly editing = signal<Mission | null>(null);
  readonly submitting = signal(false);
  readonly formError = signal<string | null>(null);
  readonly selected = signal<Mission | null>(null);
  readonly decision = signal<{ mode: MissionDecisionMode; mission: Mission } | null>(null);
  /** Inline « Confirmer la validation ? » on this mission's card / row. */
  readonly busyId = signal<number | null>(null);

  /** Reload when the navbar flags really change (not on the first pass). */
  private shownPays = this.headerPays();
  private readonly followHeaderPays = effect(() => {
    const pays = this.headerPays();
    untracked(() => {
      if (pays === this.shownPays) return;
      this.shownPays = pays;
      this.currentPage.set(0);
      this.load();
      if (this.viewMode() === 'calendar') this.loadCalendar();
    });
  });

  ngOnInit(): void {
    if (!Array.isArray(this.statusFilter())) this.statusFilter.set([]);
    // Un état mémorisé avant la multi-sélection peut contenir une chaîne.
    this.employeeFilter.set(many(this.employeeFilter()));
    this.scopeFilter.set(many(this.scopeFilter()));
    this.load();
    if (this.viewMode() === 'calendar') this.loadCalendar();
    this.svc.paysOptions().pipe(catchError(() => of([] as MissionPaysOption[])))
      .subscribe(list => this.pays.set(list));
    // Only a creator / editor may call /eligible-employees (the form's picker).
    if (this.has(MISSION_PERMS.CREATE) || this.has(MISSION_PERMS.EDIT)) {
      this.svc.eligibleEmployees()
        .pipe(catchError(() => of([] as MissionEligibleEmployee[])))
        .subscribe(list => this.employees.set(list));
    }
  }

  /** The statuses asked to the server for the list. */
  private readonly listStatuses = computed(() =>
    this.statusFilter().length ? this.statusFilter() : DEFAULT_STATUSES);

  /** In-flight requests: a newer load cancels the older one, so a stale answer never lands. */
  private listSub?: Subscription;
  private calendarSub?: Subscription;

  load(): void {
    if (!this.firstLoad()) this.loading.set(true);
    this.error.set(null);
    this.listSub?.unsubscribe();
    this.listSub = this.svc.list({ paysId: this.headerPays(), status: this.listStatuses() }).subscribe({
      next: list => {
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
  }

  loadCalendar(): void {
    const { from, to } = calendarRange(this.calendarMonth());
    this.calendarLoading.set(true);
    this.error.set(null);
    this.calendarSub?.unsubscribe();
    this.calendarSub = this.svc.calendar({
      paysId: this.headerPays(),
      status: this.statusFilter(),
      from: toIsoDay(from),
      to: toIsoDay(to),
    }).subscribe({
      next: events => {
        this.calendarEvents.set(events);
        this.calendarLoading.set(false);
      },
      error: err => {
        this.error.set(errorMessage(err, this.translate));
        this.calendarLoading.set(false);
      },
    });
  }

  // ── Projections ──────────────────────────────────────────────────────────
  readonly filteredItems = computed(() => {
    const term = this.search().trim().toLowerCase();
    const employee = this.employeeFilter();
    const scope = this.scopeFilter();
    const period = this.periodFilter();
    return this.missions().filter(m => {
      const matchesTerm = !term
        || (m.employeeName ?? '').toLowerCase().includes(term)
        || m.title.toLowerCase().includes(term)
        || (m.destinationLabel ?? m.city).toLowerCase().includes(term);
      return matchesTerm
        && (!employee.length || employee.includes(String(m.employeeUserId)))
        && (!scope.length || scope.includes(m.scope))
        && matchesPeriod(m, period);
    });
  });

  /** The calendar shows the same employee / type filters (pays and status went to the server). */
  readonly filteredEvents = computed(() => {
    const employee = this.employeeFilter();
    const scope = this.scopeFilter();
    const term = this.search().trim().toLowerCase();
    return this.calendarEvents().filter(e =>
      (!employee.length || employee.includes(String(e.employeeUserId)))
      && (!scope.length || scope.includes(e.scope))
      && (!term || (e.employeeName ?? '').toLowerCase().includes(term)
        || e.title.toLowerCase().includes(term)
        || (e.destinationLabel ?? '').toLowerCase().includes(term)));
  });

  readonly sortedItems = computed(() => sortMissions(this.filteredItems(), this.sort()));
  readonly totalElements = computed(() => this.filteredItems().length);
  readonly totalPages = computed(() => Math.ceil(this.totalElements() / this.pageSize()));
  readonly pagedItems = computed(() => {
    const start = this.currentPage() * this.pageSize();
    return this.sortedItems().slice(start, start + this.pageSize());
  });

  readonly emptyMessage = computed(() => {
    this.translate.currentLang();
    const filtered = !!this.search().trim() || this.statusFilter().length > 0 || this.employeeFilter().length > 0
      || this.scopeFilter().length > 0 || !!this.periodFilter();
    return this.translate.instant(filtered ? 'MISSIONS.LIST.EMPTY_FILTERED' : 'MISSIONS.LIST.EMPTY');
  });

  // ── KPIs ─────────────────────────────────────────────────────────────────
  readonly stats = computed(() => {
    const all = this.missions();
    return {
      pending:   all.filter(m => m.status === 'PENDING_VALIDATION').length,
      validated: all.filter(m => m.status === 'VALIDATED').length,
      upcoming:  all.filter(m => isUpcoming(m)).length,
      late:      all.filter(m => isLate(m)).length,
    };
  });

  readonly headerBadges = computed<PageHeaderBadge[]>(() => {
    const pending = this.stats().pending;
    return pending > 0 ? [{ label: String(pending), variant: 'teal', pill: true }] : [];
  });

  // ── Toolbar ──────────────────────────────────────────────────────────────
  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return [
      {
        name: 'status', label: t('MISSIONS.LIST.COL_STATUS'), type: 'multiselect',
        placeholder: t('MISSIONS.LIST.FILTER_DEFAULT_STATUSES'),
        options: MISSION_STATUSES.map(code => ({ value: code, label: t('MISSIONS.STATUS.' + code) })),
      },
      {
        name: 'employee', label: t('MISSIONS.LIST.COL_EMPLOYEE'), type: 'multiselect', searchable: true,
        placeholder: t('MISSIONS.LIST.FILTERS.ALL_EMPLOYEES'),
        options: employeeOptions(this.missions(), this.employees()),
      },
      {
        name: 'scope', label: t('MISSIONS.LIST.COL_SCOPE'), type: 'multiselect',
        placeholder: t('MISSIONS.LIST.FILTERS.ALL_SCOPES'),
        options: MISSION_SCOPES.map(s => ({ value: s, label: t('MISSIONS.SCOPE.' + s) })),
      },
      { name: 'period', label: t('MISSIONS.LIST.COL_PERIOD'), type: 'daterange' },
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
      initialValues: {
        status:   [...this.statusFilter()],
        employee: [...this.employeeFilter()],
        scope:    [...this.scopeFilter()],
        period:   this.periodFilter(),
      },
    };
  });

  readonly viewOptions = computed<ToolbarToggleOption[]>(() => {
    this.translate.currentLang();
    return [
      { id: 'calendar', icon: 'calendar_month', tooltip: this.translate.instant('MISSIONS.LIST.VIEW_CALENDAR') },
      { id: 'grid', icon: 'grid_view', tooltip: this.translate.instant('MISSIONS.LIST.VIEW_GRID') },
      { id: 'list', icon: 'view_list', tooltip: this.translate.instant('MISSIONS.LIST.VIEW_LIST') },
    ];
  });

  // ── Handlers ─────────────────────────────────────────────────────────────
  onSearch(value: string): void {
    if (value === this.search()) return;
    this.search.set(value ?? '');
    this.currentPage.set(0);
  }

  applyFilters(result: FilterResult): void {
    const rawStatus = result['status'];
    const statuses = (Array.isArray(rawStatus) ? rawStatus : rawStatus ? [rawStatus] : [])
      .filter((s): s is MissionStatus => typeof s === 'string' && (MISSION_STATUSES as string[]).includes(s));
    const period = result['period'];
    const statusChanged = statuses.join(',') !== this.statusFilter().join(',');
    this.statusFilter.set(statuses);
    this.employeeFilter.set(many(result['employee']));
    this.scopeFilter.set(many(result['scope']));
    this.periodFilter.set(Array.isArray(period) && period.length ? period as Date[] : null);
    this.currentPage.set(0);
    if (statusChanged) {
      this.load();
      if (this.viewMode() === 'calendar') this.loadCalendar();
    }
  }

  setView(mode: string): void {
    this.viewMode.set(mode as ViewMode);
    if (mode === 'calendar') this.loadCalendar();
  }

  onMonthChange(month: Date): void {
    this.calendarMonth.set(firstOfMonth(month));
    this.loadCalendar();
  }

  onSortChange(sort: MissionSort | null): void {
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

  openForm(mission: Mission | null = null): void {
    this.formError.set(null);
    this.editing.set(mission);
    this.showForm.set(true);
  }

  closeForm(): void {
    this.showForm.set(false);
    this.editing.set(null);
    this.formError.set(null);
  }

  openDetail(id: number): void {
    const row = this.missions().find(m => m.id === id) ?? null;
    // Refetched: the detail carries the history, the changes and the expense lines.
    this.svc.get(id).subscribe({
      next: full => this.selected.set(full),
      error: err => {
        if (row) this.selected.set(row);
        else this.notify.error(errorMessage(err, this.translate));
      },
    });
  }

  /** « Ouvrir dans Frais des missions »: the Frais page opens this mission's editor (`?mission=`). */
  openExpenses(mission: Mission): void {
    this.selected.set(null);
    void this.router.navigate(['/rh/missions/frais'], { queryParams: { mission: mission.id } });
  }

  onAction(event: { mission: Mission; action: MissionCardAction }): void {
    const { mission, action } = event;
    switch (action) {
      case 'view':            this.openDetail(mission.id); break;
      case 'validate': void this.confirmValidate(mission); break;
      case 'refuse':   this.decision.set({ mode: 'refuse', mission }); break;
      case 'postpone': this.decision.set({ mode: 'postpone', mission }); break;
      case 'edit':     this.openForm(mission); break;
    }
  }

  protected readonly noActions = NO_MISSION_ACTIONS;

  /**
   * A decision button of the detail drawer (the only way to decide from the calendar):
   * the drawer closes first so the confirmation, the decision dialog or the form is not
   * stacked under it, then the same path as a card / row action.
   */
  onDrawerAction(event: { mission: Mission; action: MissionCardAction }): void {
    this.selected.set(null);
    this.onAction(event);
  }

  /** « Valider » is confirmed in the lib modal (same dialog from the cards and the table). */
  private async confirmValidate(mission: Mission): Promise<void> {
    if (this.busyId()) return;
    const t = (k: string, p?: object) => this.translate.instant(k, p);
    const ok = await this.confirm.ask({
      title: t('MISSIONS.ACTIONS.CONFIRM_VALIDATE'),
      message: t('MISSIONS.ACTIONS.CONFIRM_VALIDATE_MSG', {
        title: mission.title, name: mission.employeeName ?? t('MISSIONS.LIST.EMPLOYEE_UNKNOWN'),
      }),
      confirmLabel: t('MISSIONS.ACTIONS.VALIDATE'),
      cancelLabel: t('MISSIONS.COMMON.CANCEL'),
      icon: 'check_circle',
    });
    if (ok) this.validate(mission);
  }

  private validate(mission: Mission): void {
    if (this.busyId()) return;
    this.busyId.set(mission.id);
    this.svc.validate(mission.id).subscribe({
      next: saved => {
        this.busyId.set(null);
        this.replace(saved);
        this.notify.success(this.translate.instant('MISSIONS.TOAST.VALIDATED'));
      },
      error: err => {
        this.busyId.set(null);
        this.notify.error(errorMessage(err, this.translate));
      },
    });
  }

  onDecisionDone(saved: Mission): void {
    const mode = this.decision()?.mode;
    this.decision.set(null);
    this.replace(saved);
    this.notify.success(this.translate.instant(mode === 'refuse' ? 'MISSIONS.TOAST.REFUSED' : 'MISSIONS.TOAST.POSTPONED'));
  }

  save(payload: MissionPayload): void {
    const editing = this.editing();
    this.submitting.set(true);
    this.formError.set(null);
    const call = editing ? this.svc.update(editing.id, payload) : this.svc.create(payload);
    call.subscribe({
      next: saved => {
        this.submitting.set(false);
        this.closeForm();
        if (editing) this.replace(saved);
        else this.load();
        this.notify.success(this.translate.instant(editing ? 'MISSIONS.TOAST.UPDATED' : 'MISSIONS.TOAST.CREATED'));
      },
      error: err => {
        this.submitting.set(false);
        this.formError.set(errorMessage(err, this.translate));
      },
    });
  }

  /**
   * Swaps the server's version of a mission into the list — or drops it when its new
   * status is outside the statuses listed (a refusal leaves the default view). The
   * calendar and an open drawer follow.
   */
  private replace(saved: Mission): void {
    const keep = this.listStatuses().includes(saved.status);
    this.missions.update(list => keep
      ? list.map(m => (m.id === saved.id ? saved : m))
      : list.filter(m => m.id !== saved.id));
    if (this.selected()?.id === saved.id) this.selected.set(saved);
    if (this.viewMode() === 'calendar') this.loadCalendar();
  }
}

function firstOfMonth(d: Date): Date {
  const date = d instanceof Date ? d : new Date(d);
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

/** Valeurs d'un filtre multi-sélection (`daf-filter` peut aussi renvoyer une chaîne). */
function many(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string' && x !== '');
  return typeof v === 'string' && v !== '' ? [v] : [];
}
