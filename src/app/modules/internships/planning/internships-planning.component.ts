import { Component, computed, effect, inject, OnInit, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, forkJoin, of, Subscription } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  FilterField, FilterResult, MetricCardComponent, PageComponent, PageHeaderComponent, SearchToolbarComponent, SearchToolbarFilterConfig,
  ToolbarToggleOption,
} from '@khalilrebhiitec/daf360';

import { rememberPageState } from '../../../core/page-state';
import { injectHeaderPays } from '../../../core/header-pays';
import { ConfigurableListService } from '../../../core/lists/configurable-list.service';
import { ListValue } from '../../../core/lists/configurable-list.model';
import { RefDataService } from '../../../core/ref/ref-data.service';
import { RefDataItem } from '../../../core/ref/ref-data.model';
import { dateToIso } from '../../../shared/date-picker.utils';
import { PageGuideComponent } from '../../../shared/guide/page-guide.component';
import { GuideStep } from '../../../shared/guide/page-guide.types';
import { InternshipService } from '../internship.service';
import { InternshipStatus, INTERNSHIP_STATUSES, PlanningItem, PlanningMeeting, SupervisorOption } from '../internship.model';
import { NoticeComponent } from '../../../shared/notice.component';
import { CalendarOpen, PlanningCalendarComponent } from './planning-calendar.component';
import { departmentFilterOptions, dossierLink, errorMessage, localeOf, many, manyIds, statusKey } from '../internship-display';
import { PlanningColumnsComponent } from './planning-columns.component';
import { monthBounds } from './planning-timeline';

type PlanningView = 'calendar' | 'columns';
const VIEWS: PlanningView[] = ['calendar', 'columns'];

const GUIDE_STEPS: GuideStep[] = [
  { icon: 'view_timeline', titleKey: 'INTERNSHIPS_GUIDE.PLANNING.WELCOME.TITLE', textKey: 'INTERNSHIPS_GUIDE.PLANNING.WELCOME.TEXT' },
  { icon: 'monitoring', titleKey: 'INTERNSHIPS_GUIDE.PLANNING.KPIS.TITLE', textKey: 'INTERNSHIPS_GUIDE.PLANNING.KPIS.TEXT', target: 'kpis' },
  { icon: 'calendar_month', titleKey: 'INTERNSHIPS_GUIDE.PLANNING.VIEWS.TITLE', textKey: 'INTERNSHIPS_GUIDE.PLANNING.VIEWS.TEXT', target: 'toolbar' },
];

/**
 * `/rh/stages/planning` — « Planning des stages »: « Par statut » (§4.4, every internship of
 * the scope grouped in five columns) or « Frise mensuelle » (one bar per internship
 * overlapping the month). Filters type / department / supervisor / status / archived and
 * the navbar flags go to the server (`GET /planning`).
 */
@Component({
  selector: 'rh-internships-planning',
  standalone: true,
  imports: [
    PageComponent, PageHeaderComponent, MetricCardComponent, SearchToolbarComponent, PlanningColumnsComponent,
    PlanningCalendarComponent, NoticeComponent, TranslatePipe, PageGuideComponent,
  ],
  template: `
    <daf-page [loading]="firstLoad()" [kpis]="4">
      <daf-page-header data-guide="header"
        [title]="'INTERNSHIPS.PLANNING.TITLE' | translate"
        [subtitle]="'INTERNSHIPS.PLANNING.SUBTITLE' | translate" />

      <!-- KPIs of the month shown (calendar month; the « Par statut » view keeps the same month). -->
      <section data-guide="kpis" class="grid grid-cols-2 gap-2 sm:gap-6 lg:grid-cols-4">
        <daf-metric-card [label]="'INTERNSHIPS.PLANNING.KPI.IN_PROGRESS' | translate" [value]="stats().inProgress"
          [options]="{ icon: 'play_circle', iconColor: 'text-teal', iconBg: 'bg-teal/10' }" />
        <daf-metric-card [label]="'INTERNSHIPS.PLANNING.KPI.ARRIVALS' | translate:{ month: kpiMonth() }" [value]="stats().arrivals"
          [options]="{ icon: 'login', iconColor: 'text-secondary', iconBg: 'bg-secondary/10' }" />
        <daf-metric-card [label]="'INTERNSHIPS.PLANNING.KPI.ENDS' | translate:{ month: kpiMonth() }" [value]="stats().ends"
          [options]="{ icon: 'logout', iconColor: 'text-warning', iconBg: 'bg-warning/10' }" />
        <daf-metric-card [label]="'INTERNSHIPS.PLANNING.KPI.MEETINGS' | translate:{ month: kpiMonth() }" [value]="stats().meetings"
          [options]="{ icon: 'videocam', iconColor: 'text-primary', iconBg: 'bg-primary/10' }" />
      </section>

      <div data-guide="toolbar">
        <daf-search-toolbar
          [placeholder]="'INTERNSHIPS.PLANNING.SEARCH' | translate"
          [value]="search()"
          [debounce]="200"
          (valueChange)="search.set($event)"
          [filterFields]="filterFields()"
          [filterConfig]="filterConfig()"
          (filterApply)="applyFilters($event)"
          [views]="viewOptions()"
          [view]="view()"
          (viewChange)="setView($event)" />
      </div>

      @if (error()) {
        <rh-notice tone="danger">{{ error() }}</rh-notice>
      }

      @if (view() === 'calendar') {
        <rh-planning-calendar [month]="monthDate()" [items]="shown()" [meetings]="shownMeetings()" [loading]="loading()"
          (monthChange)="onMonth($event)" (openIntern)="openFromCalendar($event)" />
      } @else {
        <rh-planning-columns [items]="shown()" [loading]="loading()" (openIntern)="open($event)" />
      }
    </daf-page>
    <rh-page-guide storageKey="internships-planning" [steps]="guideSteps" />
  `,
})
export class InternshipsPlanningComponent implements OnInit {
  readonly guideSteps = GUIDE_STEPS;

  private svc = inject(InternshipService);
  private lists = inject(ConfigurableListService);
  private ref = inject(RefDataService);
  private translate = inject(TranslateService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);

  readonly headerPays = injectHeaderPays();
  readonly items = signal<PlanningItem[]>([]);
  readonly meetings = signal<PlanningMeeting[]>([]);
  readonly types = signal<ListValue[]>([]);
  readonly departments = signal<RefDataItem[]>([]);
  /** Country names (`/api/hr/ref/pays`) for the department filter labels. */
  readonly paysNames = signal<Map<number, string>>(new Map());
  readonly supervisors = signal<SupervisorOption[]>([]);
  readonly firstLoad = signal(true);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  readonly view = signal<PlanningView>('calendar');
  readonly search = signal('');
  /** Multi-sélection (2026-12-29) : ids cochés, vide = tous. */
  readonly typeFilter = signal<string[]>([]);
  readonly departmentFilter = signal<string[]>([]);
  readonly supervisorFilter = signal<string[]>([]);
  readonly statusFilter = signal<InternshipStatus[]>([]);
  readonly showArchived = signal(false);
  /** First day of the month of the timeline, as ISO (survives the page-state storage). */
  readonly month = signal(dateToIso(new Date(new Date().getFullYear(), new Date().getMonth(), 1)));

  private readonly memory = rememberPageState('internships.planning', {
    view: this.view, typeFilter: this.typeFilter, departmentFilter: this.departmentFilter,
    supervisorFilter: this.supervisorFilter, statusFilter: this.statusFilter, showArchived: this.showArchived, month: this.month,
  });

  readonly monthDate = computed(() => {
    const [y, m] = this.month().split('-').map(Number);
    return new Date(y, (m || 1) - 1, 1);
  });

  private shownPays = this.headerPays();
  private readonly followHeaderPays = effect(() => {
    const pays = this.headerPays();
    untracked(() => {
      if (pays === this.shownPays) return;
      this.shownPays = pays;
      this.load();
    });
  });

  ngOnInit(): void {
    if (!Array.isArray(this.statusFilter())) this.statusFilter.set([]);
    // Un état mémorisé avant la multi-sélection porte une chaîne seule.
    this.typeFilter.set(many(this.typeFilter()));
    this.departmentFilter.set(many(this.departmentFilter()));
    this.supervisorFilter.set(many(this.supervisorFilter()));
    if (!VIEWS.includes(this.view())) this.view.set('calendar');
    // « Voir dans le calendrier » (dossier, meetings tab): ?month=YYYY-MM opens the calendar on that month.
    const month = this.route.snapshot.queryParamMap.get('month');
    if (month && /^\d{4}-\d{2}$/.test(month)) { this.month.set(`${month}-01`); this.view.set('calendar'); }
    this.load();
    this.lists.getListValues('INTERNSHIP_TYPE').pipe(catchError(() => of([] as ListValue[]))).subscribe(v => this.types.set(v));
    this.ref.getDepartments().subscribe(v => this.departments.set(v));
    this.svc.refPays().subscribe(list => this.paysNames.set(new Map(list.map(x => [x.id, x.frenchLabel ?? '']))));
    this.svc.supervisors().pipe(catchError(() => of([] as SupervisorOption[]))).subscribe(v => this.supervisors.set(v));
  }

  private sub?: Subscription;
  load(): void {
    if (!this.firstLoad()) this.loading.set(true);
    this.error.set(null);
    this.sub?.unsubscribe();
    const window = this.view() !== 'columns' ? monthBounds(this.monthDate()) : null;
    const filter = {
      typeIds: manyIds(this.typeFilter()), departmentIds: manyIds(this.departmentFilter()),
      supervisorIds: manyIds(this.supervisorFilter()),
      status: this.statusFilter(), archived: this.showArchived(), paysId: this.headerPays(),
      from: window ? dateToIso(window.from) : null, to: window ? dateToIso(window.to) : null,
    };
    // The meetings of the month (same filters, same scope): the calendar and the KPIs.
    const month = monthBounds(this.monthDate());
    const meetings$ = this.svc.planningMeetings({ ...filter, from: dateToIso(month.from), to: dateToIso(month.to) })
      .pipe(catchError(() => of([] as PlanningMeeting[])));
    this.sub = forkJoin([this.svc.planning(filter), meetings$]).subscribe({
      next: ([list, meetings]) => {
        this.items.set(list); this.meetings.set(meetings); this.loading.set(false); this.firstLoad.set(false);
      },
      error: err => { this.error.set(errorMessage(err, this.translate)); this.loading.set(false); this.firstLoad.set(false); },
    });
  }

  /** The search box narrows the loaded internships by name, matricule or reference. */
  readonly shown = computed(() => {
    const term = this.search().trim().toLowerCase();
    if (!term) return this.items();
    return this.items().filter(i => i.internName.toLowerCase().includes(term) || i.matricule.toLowerCase().includes(term)
      || i.reference.toLowerCase().includes(term));
  });

  /** « décembre 2026 » — the month the KPIs count. */
  readonly kpiMonth = computed(() => {
    this.translate.currentLang();
    return this.monthDate().toLocaleDateString(localeOf(this.translate.currentLang()), { month: 'long', year: 'numeric' });
  });

  /** KPIs of the month shown, on what the filters and the search keep. */
  readonly stats = computed(() => {
    const { from, to } = monthBounds(this.monthDate());
    const first = dateToIso(from), last = dateToIso(to);
    const items = this.shown();
    const inMonth = (iso: string | null) => !!iso && iso.slice(0, 10) >= first && iso.slice(0, 10) <= last;
    return {
      inProgress: items.filter(i => i.status === 'IN_PROGRESS').length,
      arrivals: items.filter(i => inMonth(i.startDate)).length,
      ends: items.filter(i => inMonth(i.effectiveEndDate || i.endDate)).length,
      meetings: this.shownMeetings().filter(m => m.status === 'PLANNED' || m.status === 'POSTPONED').length,
    };
  });

  /** Meetings of the internships the search keeps. */
  readonly shownMeetings = computed(() => {
    if (!this.search().trim()) return this.meetings();
    const ids = new Set(this.shown().map(i => i.internshipId));
    return this.meetings().filter(m => ids.has(m.internshipId));
  });

  private label(v: { labelFr: string; labelEn: string }): string {
    return this.translate.currentLang() === 'en' ? (v.labelEn || v.labelFr) : (v.labelFr || v.labelEn);
  }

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
      { name: 'archived', label: t('INTERNSHIPS.LIST.FILTERS.SHOW_ARCHIVED'), type: 'checkbox' },
    ];
  });

  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return {
      title: t('INTERNSHIPS.LIST.FILTERS.TITLE'), applyLabel: t('INTERNSHIPS.LIST.FILTERS.APPLY'),
      cancelLabel: t('INTERNSHIPS.LIST.FILTERS.CANCEL'), resetLabel: t('INTERNSHIPS.LIST.FILTERS.RESET'),
      triggerLabel: t('INTERNSHIPS.LIST.FILTERS.TRIGGER'), align: 'right',
      initialValues: {
        type: [...this.typeFilter()],
        department: [...this.departmentFilter()],
        supervisor: [...this.supervisorFilter()],
        status: [...this.statusFilter()],
        archived: this.showArchived(),
      },
    };
  });

  readonly viewOptions = computed<ToolbarToggleOption[]>(() => {
    this.translate.currentLang();
    return [
      { id: 'calendar', icon: 'calendar_month', tooltip: this.translate.instant('INTERNSHIPS.PLANNING.VIEW_CALENDAR') },
      { id: 'columns', icon: 'view_kanban', tooltip: this.translate.instant('INTERNSHIPS.PLANNING.VIEW_COLUMNS') },
    ];
  });

  applyFilters(result: FilterResult): void {
    const rawStatus = result['status'];
    this.statusFilter.set((Array.isArray(rawStatus) ? rawStatus : rawStatus ? [rawStatus] : [])
      .filter((s): s is InternshipStatus => typeof s === 'string' && (INTERNSHIP_STATUSES as string[]).includes(s)));
    this.typeFilter.set(many(result['type']));
    this.departmentFilter.set(many(result['department']));
    this.supervisorFilter.set(many(result['supervisor']));
    this.showArchived.set(result['archived'] === true);
    this.load();
  }

  setView(v: string): void {
    this.view.set(v as PlanningView);
    this.load();
  }

  onMonth(month: Date): void {
    this.month.set(dateToIso(month));
    this.load();
  }

  open(internId: number): void {
    void this.router.navigate(dossierLink(internId));
  }

  openFromCalendar(e: CalendarOpen): void {
    void this.router.navigate(dossierLink(e.internId), { queryParams: { tab: e.tab } });
  }
}
