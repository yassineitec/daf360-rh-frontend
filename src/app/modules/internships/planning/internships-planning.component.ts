import { Component, computed, effect, inject, OnInit, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, of, Subscription } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  FilterField, FilterResult, PageComponent, PageHeaderComponent, SearchToolbarComponent, SearchToolbarFilterConfig,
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
import { InternshipStatus, INTERNSHIP_STATUSES, PlanningItem, SupervisorOption } from '../internship.model';
import { departmentFilterOptions, dossierLink, errorMessage, statusKey } from '../internship-display';
import { PlanningColumnsComponent } from './planning-columns.component';
import { PlanningTimelineComponent } from './planning-timeline.component';
import { monthBounds } from './planning-timeline';

type PlanningView = 'columns' | 'timeline';

const GUIDE_STEPS: GuideStep[] = [
  { icon: 'view_timeline', titleKey: 'INTERNSHIPS_GUIDE.PLANNING.WELCOME.TITLE', textKey: 'INTERNSHIPS_GUIDE.PLANNING.WELCOME.TEXT' },
  { icon: 'view_kanban', titleKey: 'INTERNSHIPS_GUIDE.PLANNING.VIEWS.TITLE', textKey: 'INTERNSHIPS_GUIDE.PLANNING.VIEWS.TEXT', target: 'toolbar' },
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
    PageComponent, PageHeaderComponent, SearchToolbarComponent, PlanningColumnsComponent, PlanningTimelineComponent,
    TranslatePipe, PageGuideComponent,
  ],
  template: `
    <daf-page [loading]="firstLoad()" [kpis]="0">
      <daf-page-header data-guide="header"
        [title]="'INTERNSHIPS.PLANNING.TITLE' | translate"
        [subtitle]="'INTERNSHIPS.PLANNING.SUBTITLE' | translate" />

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
        <div class="flex items-center gap-2 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
          <span class="material-symbols-outlined text-[18px]">error</span>{{ error() }}
        </div>
      }

      @if (view() === 'columns') {
        <rh-planning-columns [items]="shown()" [loading]="loading()" (openIntern)="open($event)" />
      } @else {
        <rh-planning-timeline [month]="monthDate()" [items]="shown()" [loading]="loading()"
          (monthChange)="onMonth($event)" (openIntern)="open($event)" />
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

  readonly headerPays = injectHeaderPays();
  readonly items = signal<PlanningItem[]>([]);
  readonly types = signal<ListValue[]>([]);
  readonly departments = signal<RefDataItem[]>([]);
  /** Country names (`/api/hr/ref/pays`) for the department filter labels. */
  readonly paysNames = signal<Map<number, string>>(new Map());
  readonly supervisors = signal<SupervisorOption[]>([]);
  readonly firstLoad = signal(true);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  readonly view = signal<PlanningView>('columns');
  readonly search = signal('');
  readonly typeFilter = signal('');
  readonly departmentFilter = signal('');
  readonly supervisorFilter = signal('');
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
    const num = (s: string) => (s ? Number(s) : null);
    const window = this.view() === 'timeline' ? monthBounds(this.monthDate()) : null;
    this.sub = this.svc.planning({
      typeId: num(this.typeFilter()), departmentId: num(this.departmentFilter()), supervisorId: num(this.supervisorFilter()),
      status: this.statusFilter(), archived: this.showArchived(), paysId: this.headerPays(),
      from: window ? dateToIso(window.from) : null, to: window ? dateToIso(window.to) : null,
    }).subscribe({
      next: list => { this.items.set(list); this.loading.set(false); this.firstLoad.set(false); },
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

  private label(v: { labelFr: string; labelEn: string }): string {
    return this.translate.currentLang() === 'en' ? (v.labelEn || v.labelFr) : (v.labelFr || v.labelEn);
  }

  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return [
      { name: 'type', label: t('INTERNSHIPS.LIST.COL_TYPE'), type: 'select', placeholder: t('INTERNSHIPS.LIST.FILTERS.ALL_TYPES'),
        options: this.types().map(v => ({ value: String(v.id), label: this.label(v) })) },
      { name: 'department', label: t('INTERNSHIPS.LIST.COL_DEPARTMENT'), type: 'select', searchable: true,
        placeholder: t('INTERNSHIPS.LIST.FILTERS.ALL_DEPARTMENTS'),
        options: departmentFilterOptions(this.departments(), this.headerPays(), d => this.label(d),
          id => this.paysNames().get(id) || null) },
      { name: 'supervisor', label: t('INTERNSHIPS.LIST.COL_SUPERVISOR'), type: 'select', searchable: true,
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
        type: this.typeFilter() ? [this.typeFilter()] : [],
        department: this.departmentFilter() ? [this.departmentFilter()] : [],
        supervisor: this.supervisorFilter() ? [this.supervisorFilter()] : [],
        status: [...this.statusFilter()],
        archived: this.showArchived(),
      },
    };
  });

  readonly viewOptions = computed<ToolbarToggleOption[]>(() => {
    this.translate.currentLang();
    return [
      { id: 'columns', icon: 'view_kanban', tooltip: this.translate.instant('INTERNSHIPS.PLANNING.VIEW_COLUMNS') },
      { id: 'timeline', icon: 'view_timeline', tooltip: this.translate.instant('INTERNSHIPS.PLANNING.VIEW_TIMELINE') },
    ];
  });

  applyFilters(result: FilterResult): void {
    const str = (key: string) => {
      const v = result[key];
      return typeof v === 'string' ? v : Array.isArray(v) && typeof v[0] === 'string' ? v[0] as string : '';
    };
    const rawStatus = result['status'];
    this.statusFilter.set((Array.isArray(rawStatus) ? rawStatus : rawStatus ? [rawStatus] : [])
      .filter((s): s is InternshipStatus => typeof s === 'string' && (INTERNSHIP_STATUSES as string[]).includes(s)));
    this.typeFilter.set(str('type'));
    this.departmentFilter.set(str('department'));
    this.supervisorFilter.set(str('supervisor'));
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
}
