import { Component, computed, effect, inject, OnInit, signal, untracked, viewChild, WritableSignal } from '@angular/core';
import { injectHeaderPays } from '../../core/header-pays';
import { Router } from '@angular/router';
import { catchError, of } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  ButtonComponent, PaginationComponent, FormFieldComponent, SearchToolbarComponent,
  type FilterField, type FilterResult, type SearchToolbarFilterConfig, type ToolbarToggleOption,
} from '@khalilrebhiitec/daf360';

import { DafModalComponent } from '../../shared/daf-modal.component';
import { NotificationService } from '../../core/notification.service';
import { UserStore } from '../../core/user.store';
import { RecruitmentDemandListFilter, RecruitmentDemandListSummary, RecruitmentDemandService } from './recruitment-demand.service';
import { RecruitmentDemandSummary, RecruitmentDemandStatus } from './recruitment-demand.model';
import {
  RecruitmentDemandAction, RecruitmentDemandCardsSectionComponent,
} from './sections/recruitment-demand-cards-section.component';
import { RecruitmentDemandTableSectionComponent } from './sections/recruitment-demand-table-section.component';
import { ListViewMode } from '../../shared/view-toggle.component';
import { toSignal } from '@angular/core/rxjs-interop';
import { ConfigurableListService } from '../../core/lists/configurable-list.service';
import { ListValue } from '../../core/lists/configurable-list.model';
import { adminLabel } from '../../shared/utils/admin-label.utils';
import { RequestsListStateService } from '../requests/requests-list-state.service';

/** The permission that owns this queue — the same code the review endpoint enforces. */
export const RECRUITMENT_APPROVE_PERMISSION = 'RH_APPROVE_RECRUITMENT_DEMAND';

/** Same traffic-light mapping used on /rh/requests-history. */
const STATUS_VARIANT: Record<RecruitmentDemandStatus, 'success' | 'warning' | 'danger' | 'neutral' | 'info'> = {
  EN_ATTENTE: 'warning',
  APPROUVEE:  'success',
  REJETEE:    'danger',
  ANNULEE:    'neutral',
  CLOTUREE:   'info',
};

/** Local-time YYYY-MM-DD — never `toISOString()`, which shifts the day across time zones. */
/** Minuit LOCAL du jour `d` (+ `plusDays`), en instant ISO — borne envoyée au serveur. */
function localMidnightIso(d: Date, plusDays = 0): string {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + plusDays).toISOString();
}

/** Sorted distinct non-empty labels as select options; `keep` stays listed even if absent. */
/**
 * `value` stays the French label (it is what the filter matches on); `display` maps it to
 * the label shown, so only the text follows the UI language.
 */
function distinctOptions(
  labels: (string | null)[], keep: string[], display: (fr: string) => string = l => l,
): { value: string; label: string }[] {
  const set = new Set(labels.filter((l): l is string => !!l));
  for (const k of keep) set.add(k);
  return [...set]
    .map(l => ({ value: l, label: display(l) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * Valeurs d'un filtre à choix multiple : `daf-filter` renvoie un tableau, parfois une chaîne,
 * et un état mémorisé avant le choix multiple tient une seule chaîne ('' = tout).
 */
function many(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string' && x !== '');
  return typeof v === 'string' && v !== '' ? [v] : [];
}

/** Signaux mémorisés devenus des tableaux (choix multiple) : normalisés à la restauration. */
const MULTI_KEYS = new Set(['departmentFilter', 'urgencyFilter']);


/**
 * Recruitment validation queue — a section of the RH Demandes page.
 *
 * Only rendered for holders of RH_APPROVE_RECRUITMENT_DEMAND (V31 grants it to Directeur /
 * DRH / Administrateur), which is the same code `POST /recruitment-demands/{id}/review`
 * enforces — so nothing here is ever a dead end for whoever can see it.
 *
 * Managers raise these from the shell's self-service catalogue; approving one is what lets a
 * candidate be attached to it in the recruitment pipeline. The parent page's own tabs cover
 * `employee_requests`, an unrelated table — hence a section of its own rather than a third
 * tab, which would have implied the two share a workflow.
 *
 * Only EN_ATTENTE demands ever show here — the "en cours" queue that still needs a decision.
 * One a manager has decided (approuvée/rejetée/annulée/clôturée), it moves to the
 * /rh/requests-history historique instead, same split as the "Demande" tab next to it.
 */
@Component({
  selector: 'app-recruitment-validation-section',
  standalone: true,
  imports: [
    ButtonComponent, PaginationComponent, FormFieldComponent, SearchToolbarComponent, DafModalComponent,
    RecruitmentDemandCardsSectionComponent, RecruitmentDemandTableSectionComponent,
    TranslatePipe,
  ],
  template: `
    <!-- flex-col + gap-8: same 32px rhythm as daf-page's own — this section sits inside the
         Demandes page's daf-page but isn't a direct child of it, so it needs its own gap
         between the header, KPI row, search toolbar and card list. -->
    <div class="flex flex-col gap-8">

    <!-- ── Section header — title only. -->
    <div class="flex items-center gap-2.5">
      <span class="material-symbols-outlined text-tertiary">how_to_reg</span>
      <h2 class="text-[18px] font-bold text-on-surface">
        {{ 'RECRUITMENT_VALIDATION.TITLE' | translate }}
      </h2>
    </div>

    @if (error()) {
      <p class="m-0 mt-2 text-[12px] text-danger">{{ error() }}</p>
    }

    <!-- No KPI row here: the parent Demandes page renders one shared KPI row above both
         tabs (reading total() / demandKpis() off this component via viewChild) so the
         cards stay mounted across a tab switch and only their values change. -->

    <!-- No status filter: every card here is already EN_ATTENTE by construction. The
         "Filtres" panel narrows by the same two signals as the KPI row instead — sourcing
         progress and age — plus department, urgency and submission date. All applied by the
         server before pagination: they cover the whole queue, not the loaded page. -->
    <daf-search-toolbar
      [placeholder]="'RECRUITMENT_VALIDATION.SEARCH_PLACEHOLDER' | translate"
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

    <!-- Same two views as the "Demande" tab next to it and /rh/it-provisioning:
         daf-entity-card grid or daf-data-table. Every demand here is EN_ATTENTE, so
         approve / reject always show. -->
    @if (viewMode() === 'grid') {
      <app-recruitment-demand-cards-section
        [items]="visibleDemands()"
        [loading]="loading()"
        [decisions]="true"
        [emptyMessage]="'RECRUITMENT_VALIDATION.EMPTY' | translate"
        (action)="onDemandAction($event.action, $event.demand)" />
    } @else {
      <app-recruitment-demand-table-section
        [items]="visibleDemands()"
        [loading]="loading()"
        [skeletonRows]="pageSize()"
        [decisions]="true"
        [tools]="true"
        [serverSort]="true"
        [sort]="sort()"
        (serverSortChange)="onSortChange($event)"
        [emptyMessage]="'RECRUITMENT_VALIDATION.EMPTY' | translate"
        (action)="onDemandAction($event.action, $event.demand)" />
    }

    <!-- Same daf-pagination configuration as /rh/profiles — page-size selector + "1–20 sur
         137" summary, always shown, same as the other three sections on these two pages. -->
    <daf-pagination
      [currentPage]="page()"
      [totalPages]="totalPages()"
      [totalElements]="total()"
      [pageSize]="pageSize()"
      [pageSizeOptions]="pageSizeOptions"
      [perPageLabel]="'PROFILES.LIST.PER_PAGE' | translate"
      [summaryLabel]="'PROFILES.LIST.RANGE_SUMMARY' | translate"
      (pageChange)="changePage($event)"
      (pageSizeChange)="onPageSizeChange($event)" />

    </div>

    <!-- ── Verdict modal ──────────────────────────────────────────────── -->
    <app-daf-modal
      [title]="(approving() ? 'RECRUITMENT_VALIDATION.APPROVE_TITLE' : 'RECRUITMENT_VALIDATION.REJECT_TITLE') | translate"
      [visible]="target() !== null"
      [hasFooter]="true"
      (closed)="closeVerdict()">
      @if (target(); as d) {
        <p class="mb-3 text-[13px] text-on-surface">
          <strong>{{ d.jobTitle }}</strong>
          @if (d.headcount > 1) {
            · {{ 'RECRUITMENT_VALIDATION.POSITIONS' | translate: { n: d.headcount } }}
          }
        </p>
        <daf-form-field
          [options]="{
            label: ((approving() ? 'RECRUITMENT_VALIDATION.COMMENT_OPTIONAL' : 'RECRUITMENT_VALIDATION.COMMENT_REQUIRED') | translate),
            type: 'textarea', rows: 3, fullWidth: true,
            required: !approving(),
            error: commentError()
          }"
          [value]="comment"
          (valueChange)="comment = asText($event); commentError.set('')" />
      }
      <div slot="footer">
        <daf-button [options]="{ variant: 'secondary', label: ('RECRUITMENT_VALIDATION.CANCEL' | translate) }"
                    (onClick)="closeVerdict()" />
        <daf-button
          [options]="{
            variant: approving() ? 'teal' : 'danger',
            label: submitting()
              ? ('RECRUITMENT_VALIDATION.SAVING' | translate)
              : ((approving() ? 'RECRUITMENT_VALIDATION.APPROVE' : 'RECRUITMENT_VALIDATION.REJECT') | translate),
            disabled: submitting(), loading: submitting()
          }"
          (onClick)="submitVerdict()" />
      </div>
    </app-daf-modal>
  `,
})
export class RecruitmentValidationSectionComponent implements OnInit {
  /** Table view only (undefined in cards view) — its `daf-data-table` goes to the toolbar's `[table]`. */
  readonly tableSection = viewChild(RecruitmentDemandTableSectionComponent);

  private svc          = inject(RecruitmentDemandService);
  private userStore    = inject(UserStore);
  private router       = inject(Router);
  private translate    = inject(TranslateService);
  private notification = inject(NotificationService);
  private listSvc      = inject(ConfigurableListService);

  /** rh/admin URGENCY_LEVEL — the summary only carries the French label, matched here. */
  private readonly urgencyLevels = toSignal(
    this.listSvc.getListValues('URGENCY_LEVEL').pipe(catchError(() => of([] as ListValue[]))),
    { initialValue: [] as ListValue[] });

  readonly demands = signal<RecruitmentDemandSummary[]>([]);
  readonly loading = signal(true);
  readonly error   = signal<string | null>(null);

  readonly page       = signal(0);
  readonly totalPages = signal(0);
  readonly total      = signal(0);
  readonly pageSize   = signal(100);
  /** Spring `sort` from the table header (e.g. `candidateCount,desc`); null = server default. */
  readonly sort       = signal<string | null>(null);
  readonly pageSizeOptions = [20, 50, 100];

  readonly searchQuery   = signal('');

  /** Cards or table — separate from the "Demande" tab next to it; always opens on cards. */
  readonly viewMode = signal<ListViewMode>('grid');
  readonly viewOptions = computed<ToolbarToggleOption[]>(() => {
    this.translate.currentLang();
    return [
      { id: 'grid',  icon: 'grid_view', tooltip: this.translate.instant('REQUESTS.LIST.VIEW_GRID') },
      { id: 'table', icon: 'view_list', tooltip: this.translate.instant('REQUESTS.LIST.VIEW_TABLE') },
    ];
  });

  setView(id: string): void {
    if (id !== 'grid' && id !== 'table') return;
    this.viewMode.set(id);
  }

  /** One handler for both views. */
  onDemandAction(action: RecruitmentDemandAction, d: RecruitmentDemandSummary): void {
    if (action === 'view') { this.openDemand(d.id); return; }
    // Four-eyes: the backend refuses a verdict on one's own request — say so up front
    // instead of letting the modal fail on submit.
    if (d.createdByUserId === this.userStore.currentUser()?.userId) {
      this.error.set(this.translate.instant('RECRUITMENT_VALIDATION.ERR_OWN_REQUEST'));
      return;
    }
    this.error.set(null);
    this.askVerdict(d, action === 'approve');
  }
  /** The two filter dimensions that match the KPI row — status has nothing left to
   *  break down since every card here is already EN_ATTENTE. */
  readonly candidateFilter = signal<'all' | 'none' | 'some'>('all');
  readonly ageFilter       = signal<'all' | 'old'>('all');
  /** Libellés de département cochés ([] = tous) — côté serveur, `department` répété. */
  readonly departmentFilter = signal<string[]>([]);
  /** Libellés d'urgence cochés ([] = tous) — le résumé ne porte que le libellé, pas l'id. */
  readonly urgencyFilter    = signal<string[]>([]);
  /** Submission date range: one day or [from, to]; null = no bound. */
  readonly submittedFilter  = signal<Date[] | null>(null);

  // ── Mémoire de l'onglet ────────────────────────────────────────────────────
  private pageState = inject(RequestsListStateService);

  /**
   * Les signaux qui décrivent l'onglet tel que l'utilisateur l'a laissé, par nom — sa
   * partie de l'état de `/rh/requests` (la page mémorise la sienne, onglet actif compris).
   */
  private readonly persisted: Record<string, WritableSignal<any>> = {
    viewMode:         this.viewMode,
    searchQuery:      this.searchQuery,
    candidateFilter:  this.candidateFilter,
    ageFilter:        this.ageFilter,
    departmentFilter: this.departmentFilter,
    urgencyFilter:    this.urgencyFilter,
    submittedFilter:  this.submittedFilter,
    sort:             this.sort,
    page:             this.page,
    pageSize:         this.pageSize,
  };

  /**
   * Chaque changement est mémorisé, pour que le retour depuis la fiche d'une demande de
   * recrutement retrouve l'onglet tel qu'on l'a quitté. Le premier passage a lieu après
   * `ngOnInit`, donc après la restauration.
   */
  private readonly persistState = effect(() => {
    this.pageState.save('validation', Object.fromEntries(
      Object.entries(this.persisted).map(([key, sig]) => [key, sig()])));
  });

  /** Avant le premier chargement et le premier rendu : `daf-filter` ne lit `initialValues` qu'une fois. */
  private restoreState(): void {
    const s = this.pageState.restore('validation');
    if (!s) return;
    for (const [key, sig] of Object.entries(this.persisted)) {
      if (key in s) sig.set(MULTI_KEYS.has(key) ? many(s[key]) : s[key]);
    }
  }

  /** KPI + options des filtres de toute la file EN_ATTENTE (pays cochés), comptés par le serveur. */
  private readonly summary = signal<RecruitmentDemandListSummary | null>(null);

  /** Departments of the whole queue (plus the selected one, so it never vanishes). */
  private readonly departmentOptions = computed(() => {
    const en = this.translate.currentLang() === 'en';
    const depts = this.summary()?.departments ?? [];
    const enByFr = new Map(depts.map(d => [d.labelFr, d.labelEn] as const));
    return distinctOptions(depts.map(d => d.labelFr), this.departmentFilter(),
      fr => (en && enByFr.get(fr)) || fr);
  });

  /** Urgency levels of the whole queue (plus the selected one). */
  private readonly urgencyOptions = computed(() => {
    this.translate.currentLang();
    const levels = this.urgencyLevels();
    return distinctOptions(this.summary()?.urgencies ?? [], this.urgencyFilter(),
      fr => { const v = levels.find(l => l.labelFr === fr); return v ? adminLabel(v, this.translate) : fr; });
  });

  readonly statusVariant = (s: RecruitmentDemandStatus) => STATUS_VARIANT[s];

  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant('RECRUITMENT_VALIDATION.FILTERS.' + k);
    return [
      {
        name: 'candidates',
        label: t('CANDIDATES_LABEL'),
        type: 'select',
        options: [
          { value: 'all',  label: t('CANDIDATES_ALL') },
          { value: 'none', label: this.translate.instant('RECRUITMENT_VALIDATION.KPI_NO_CANDIDATES') },
          { value: 'some', label: t('CANDIDATES_SOME') },
        ],
      },
      {
        name: 'age',
        label: t('AGE_LABEL'),
        type: 'select',
        options: [
          { value: 'all', label: t('AGE_ALL') },
          { value: 'old', label: this.translate.instant('RECRUITMENT_VALIDATION.KPI_OLD') },
        ],
      },
      {
        name: 'department',
        label: this.translate.instant('RECRUITMENT_DEMANDS.FORM.DEPARTMENT'),
        type: 'multiselect',
        searchable: true,
        placeholder: t('DEPARTMENT_ALL'),
        options: this.departmentOptions(),
      },
      {
        name: 'urgency',
        label: this.translate.instant('RECRUITMENT_DEMANDS.LIST.COL_URGENCY'),
        type: 'multiselect',
        placeholder: this.translate.instant('REQUESTS.LIST.FILTERS.URGENCY_ALL'),
        options: this.urgencyOptions(),
      },
      {
        name: 'submitted',
        label: this.translate.instant('RECRUITMENT_DEMANDS.LIST.COL_SUBMITTED'),
        type: 'daterange',
      },
    ];
  });

  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant('RECRUITMENT_VALIDATION.FILTERS.' + k);
    return {
      title:        t('TITLE'),
      triggerLabel: t('TRIGGER'),
      applyLabel:   t('APPLY'),
      cancelLabel:  t('CANCEL'),
      resetLabel:   t('RESET'),
      align:        'right',
      initialValues: {
        candidates: [this.candidateFilter()],
        age:        [this.ageFilter()],
        department: this.departmentFilter(),
        urgency:    this.urgencyFilter(),
        submitted:  this.submittedFilter(),
      },
    };
  });

  onFilterApply(result: FilterResult): void {
    const candidates = result['candidates'];
    if (candidates === 'all' || candidates === 'none' || candidates === 'some') {
      this.candidateFilter.set(candidates);
    }
    const age = result['age'];
    if (age === 'all' || age === 'old') {
      this.ageFilter.set(age);
    }
    this.departmentFilter.set(many(result['department']));
    this.urgencyFilter.set(many(result['urgency']));
    const submitted = result['submitted'];
    this.submittedFilter.set(Array.isArray(submitted) && submitted.length ? submitted as Date[] : null);
    this.page.set(0);
    this.load();
  }

  /** Recherche (intitulé, département) : appliquée par le serveur sur toute la file. */
  onSearch(value: string): void {
    if (value === this.searchQuery()) return;
    this.searchQuery.set(value);
    this.page.set(0);
    this.load();
  }

  /** Recherche + panneau Filtres, envoyés au serveur. */
  private listFilter(): RecruitmentDemandListFilter {
    const range = this.submittedFilter();
    const candidates = this.candidateFilter();
    return {
      search: this.searchQuery().trim() || null,
      candidates: candidates === 'all' ? null : candidates,
      olderThanDays: this.ageFilter() === 'old' ? 7 : null,
      departments: this.departmentFilter(),
      urgencies: this.urgencyFilter(),
      submittedFrom: range?.[0] ? localMidnightIso(range[0]) : null,
      // One day = one-day range; end bound exclusive (next local midnight).
      submittedBefore: range?.[0] ? localMidnightIso(range[1] ?? range[0], 1) : null,
    };
  }

  readonly target     = signal<RecruitmentDemandSummary | null>(null);
  readonly approving  = signal(true);
  readonly submitting = signal(false);
  comment = '';
  readonly commentError = signal('');

  /** The page as the server filtered it (EN_ATTENTE + search + panel), nothing left to do here. */
  readonly visibleDemands = computed(() => this.demands());

  /**
   * Counted by the server on the WHOLE pending queue (not the loaded page, not narrowed by
   * the search or the panel) — the row describes the queue. "Sans candidat" and "> 7 jours"
   * stand in for a status/SLA breakdown: every demand here is already EN_ATTENTE.
   */
  readonly demandKpis = computed(() => {
    const s = this.summary();
    return {
      total:        s?.total ?? 0,
      headcount:    s?.headcount ?? 0,
      noCandidates: s?.noCandidates ?? 0,
      old:          s?.older ?? 0,
    };
  });

  /** Cartes KPI + options des filtres : toute la file EN_ATTENTE des pays cochés. */
  private loadSummary(): void {
    this.svc.summaryByPays(this.pays(), 'EN_ATTENTE')
      .pipe(catchError(() => of(null)))
      .subscribe(s => { if (s) this.summary.set(s); });
  }

  ngOnInit(): void {
    this.restoreState();
    this.loadedPays = this.pays();
    this.load();
    this.loadSummary();
  }

  // ── Pays : les drapeaux cochés dans la navbar du shell ─────────────────────
  /**
   * `179,64` ; undefined = « Tous les pays » : le serveur applique tout le périmètre du rôle.
   * Remplace le pays de l'utilisateur — sans lui, un compte non rattaché à une entité
   * (administrateur) n'avait qu'un message d'erreur à la place de la file.
   */
  readonly pays = injectHeaderPays();
  /** Pays des données affichées — ne recharger que sur un VRAI changement de drapeaux. */
  private loadedPays: string | undefined;
  /** Incrémenté à chaque chargement : une réponse lente d'une sélection précédente est ignorée. */
  private loadSeq = 0;

  private readonly followHeaderPays = effect(() => {
    const pays = this.pays();
    untracked(() => {
      if (pays === this.loadedPays) return;
      this.loadedPays = pays;
      this.page.set(0);
      this.load();
      this.loadSummary();
    });
  });

  /** Fetches the EN_ATTENTE queue — on init, on a page or page-size change, and on new flags. */
  load(): void {
    this.loading.set(true);
    this.error.set(null);
    const seq = ++this.loadSeq;
    // Filtered server-side to EN_ATTENTE — the backend takes one exact status, and that's
    // exactly what this queue needs, so page/total/totalPages are all real counts here,
    // unlike the client-side approximation the multi-status "Demande" tabs fall back to.
    this.svc.listByPays(this.pays(), 'EN_ATTENTE', this.page(), this.pageSize(), this.sort(), this.listFilter())
      .pipe(catchError(() => of(null)))
      .subscribe(res => {
        if (seq !== this.loadSeq) return;
        // Page restaurée devenue hors limites (demandes décidées entre-temps) : on retombe
        // sur la première plutôt que d'afficher une page vide.
        if (res && !res.content?.length && this.page() > 0) {
          this.page.set(0);
          this.load();
          return;
        }
        this.loading.set(false);
        if (!res) {
          this.error.set(this.translate.instant('RECRUITMENT_VALIDATION.ERR_LOAD'));
          return;
        }
        this.demands.set(res.content ?? []);
        this.total.set(res.totalElements);
        this.totalPages.set(res.totalPages);
      });
  }

  /** Server-side sort from the table (`manualSort`): the backend orders every page, so re-fetch from page 0. */
  onSortChange(sort: string | null): void {
    this.sort.set(sort);
    this.page.set(0);
    this.load();
  }

  changePage(p: number): void {
    this.page.set(p);
    this.load();
  }

  /** `pageSizeChange` fires alone — go back to page 0 with the new size (same as /rh/profiles). */
  onPageSizeChange(size: number): void {
    this.pageSize.set(size);
    this.page.set(0);
    this.load();
  }

  askVerdict(d: RecruitmentDemandSummary, approve: boolean): void {
    this.approving.set(approve);
    this.target.set(d);
    this.comment = '';
    this.commentError.set('');
  }

  closeVerdict(): void {
    this.target.set(null);
    this.comment = '';
    this.commentError.set('');
  }

  submitVerdict(): void {
    const d = this.target();
    if (!d || this.submitting()) return;

    // A rejection without a reason leaves the manager with no idea what to change, so the
    // comment is required there and optional on approval.
    if (!this.approving() && !this.comment.trim()) {
      this.commentError.set(this.translate.instant('RECRUITMENT_VALIDATION.ERR_COMMENT_REQUIRED'));
      return;
    }

    this.submitting.set(true);
    this.svc.review(d.id, {
      approved: this.approving(),
      comment: this.comment.trim() || undefined,
    }).subscribe({
      next: () => {
        this.submitting.set(false);
        // Removed rather than updated in place: a decided demand no longer belongs to this
        // "en cours" queue — it moves to the /rh/requests-history historique instead.
        this.demands.update(list => list.filter(x => x.id !== d.id));
        this.total.update(n => Math.max(0, n - 1));
        this.loadSummary();
        this.notification.success(
          this.translate.instant(this.approving()
            ? 'RECRUITMENT_VALIDATION.APPROVE_SUCCESS'
            : 'RECRUITMENT_VALIDATION.REJECT_SUCCESS'),
          this.translate.instant('RECRUITMENT_VALIDATION.SUCCESS_TITLE'));
        this.closeVerdict();
      },
      error: (err) => {
        this.submitting.set(false);
        this.commentError.set(err?.error?.detail ?? err?.error?.message
          ?? this.translate.instant('RECRUITMENT_VALIDATION.ERR_REVIEW'));
      },
    });
  }

  /**
   * `from=requests` : la fiche ramène alors ici (`/rh/requests`, onglet « Demande de
   * recrutement » restauré), et non à l'Historique des demandes.
   */
  openDemand(id: number): void {
    this.router.navigate(['/rh/requests-history', id], { queryParams: { from: 'requests' } });
  }

  asText(v: string | number | null): string {
    return v == null ? '' : String(v);
  }
}
