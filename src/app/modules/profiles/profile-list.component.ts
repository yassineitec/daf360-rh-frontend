import { toSignal } from '@angular/core/rxjs-interop';
import { ConfigurableListService } from '../../core/lists/configurable-list.service';
import { ListValue } from '../../core/lists/configurable-list.model';
import { adminLabel } from '../../shared/utils/admin-label.utils';
import { Component, ElementRef, OnInit, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { Store } from '@ngrx/store';
import { forkJoin, catchError, of } from 'rxjs';
import {
  selectSelectedCountryIds,
  BulkActionBarComponent, BulkAction,
  PageComponent, PageHeaderComponent,
  PaginationComponent,
  SearchToolbarComponent, SearchToolbarFilterConfig,
  SplitValueCardComponent, SplitValueCardItem,
  FilterField, FilterResult,
  MetricCardComponent,
  ToolbarToggleOption,
} from '@khalilrebhiitec/daf360';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

import { ProfileListService, FilterOptions, ProfileFilterOption, EmployeeStats } from './services/profile-list.service';
import { EmployeeListItem } from './models/profile.model';
import { ProfilesCardsSectionComponent } from './sections/profiles-cards-section.component';
import { ProfilesTableSectionComponent } from './sections/profiles-table-section.component';
import { ProfilesInternsSectionComponent } from './sections/profiles-interns-section.component';
import { INTERNS_PAGE } from '../internships/internship-access';
import { CONTRACT_CODES, LIFECYCLE_CODES, contractLabel, lifecycleLabel } from './profile-labels';
import { UserStore } from '../../core/user.store';
import { PROFILE_ACCESS } from './profile-access';
import { ProfileListStateService } from './services/profile-list-state.service';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';

/** Page guide — each `target` is a `data-guide` attribute of the template. */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'waving_hand',    titleKey: 'PROFILES.GUIDE.WELCOME.TITLE',    textKey: 'PROFILES.GUIDE.WELCOME.TEXT' },
  { icon: 'monitoring',     titleKey: 'PROFILES.GUIDE.KPIS.TITLE',       textKey: 'PROFILES.GUIDE.KPIS.TEXT',       target: 'kpis' },
  { icon: 'search',         titleKey: 'PROFILES.GUIDE.SEARCH.TITLE',     textKey: 'PROFILES.GUIDE.SEARCH.TEXT',     target: 'toolbar' },
  { icon: 'badge',          titleKey: 'PROFILES.GUIDE.LIST.TITLE',       textKey: 'PROFILES.GUIDE.LIST.TEXT',       target: 'list' },
  { icon: 'check_box',      titleKey: 'PROFILES.GUIDE.SELECTION.TITLE',  textKey: 'PROFILES.GUIDE.SELECTION.TEXT',  target: 'list' },
  { icon: 'last_page',      titleKey: 'PROFILES.GUIDE.PAGINATION.TITLE', textKey: 'PROFILES.GUIDE.PAGINATION.TEXT', target: 'pagination' },
  { icon: 'help',           titleKey: 'PROFILES.GUIDE.END.TITLE',        textKey: 'PROFILES.GUIDE.END.TEXT' },
];

const DEFAULT_PAGE_SIZE = 12;
const PAGE_SIZE_OPTIONS = [12, 24, 48, 96];
/** Cards view: rows fetched per scroll step (no pagination there, like the shell's annuaire). */
const GRID_BATCH = 24;
/** Starts the next batch this far before the bottom is reached. */
const SCROLL_MARGIN = '400px';

type ViewMode = 'grid' | 'list';

/**
 * The filter panel's field names, which are also the query-param names.
 * No `pays`: the country is the shell header's flag (shared store), not a panel field.
 */
type FilterKey = 'matricule' | 'department' | 'grade' | 'status' | 'contract' | 'hireDate' | 'includeInactive';

/** Multi-sélection (2026-12-29) : ces champs portent un `string[]`, les autres une chaîne. */
type MultiKey = 'department' | 'grade' | 'status' | 'contract';
type ProfileFilters = Partial<Record<Exclude<FilterKey, MultiKey>, string> & Record<MultiKey, string[]>>;

/** A multi-select value as a clean array — also reads a single string (older saved state). */
function many(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string' && x !== '');
  return typeof v === 'string' && v !== '' ? [v] : [];
}

const EMPTY_OPTIONS: FilterOptions = {
  departments: [], grades: [], pays: [], contractTypes: [],
};

/**
 * /rh/profiles — the employee directory.
 *
 * Architecture mirrors the dashboard (UI-PLAYBOOK §8b): the template is only
 * `daf-page` + `daf-page-header` + the toolbar + one section component per view
 * + pagination, and every section is a stateless input/output shell.
 *
 * **All view state lives here** — `searchText`, `filters`, `selectedIds`,
 * `currentPage`, `pageSize`. Search, filters and sort survive a switch of view.
 *
 * The two views page differently (2026-12-04): the table keeps `daf-pagination`, the
 * cards load `GRID_BATCH` rows at a time as the user scrolls (`#scrollAnchor`), the way
 * the shell's annuaire does. Switching view therefore reloads from the first page.
 */
@Component({
  selector: 'app-profile-list',
  standalone: true,
  imports: [
    PageComponent,
    PageHeaderComponent,
    MetricCardComponent,
    SplitValueCardComponent,
    SearchToolbarComponent,
    PaginationComponent,
    BulkActionBarComponent,
    ProfilesCardsSectionComponent,
    ProfilesTableSectionComponent,
    ProfilesInternsSectionComponent,
    PageGuideComponent,
    TranslatePipe,
  ],
  templateUrl: './profile-list.component.html',
})
export class ProfileListComponent implements OnInit {
  private svc       = inject(ProfileListService);
  private router    = inject(Router);
  private translate = inject(TranslateService);
  private userStore = inject(UserStore);
  private listSvc   = inject(ConfigurableListService);

  /** Admin › Listes configurables › CONTRACT_TYPE, every entity — labels for the contract filter. */
  private readonly contractTypes = toSignal(
    this.listSvc.getListValues('CONTRACT_TYPE').pipe(catchError(() => of([] as ListValue[]))),
    { initialValue: [] as ListValue[] });

  /** The admin label of a stored code; legacy codes the list does not hold keep the i18n set. */
  private contractFilterLabel(code: string): string {
    const v = this.contractTypes().find(t => t.valueCode === code);
    return v ? adminLabel(v, this.translate) : contractLabel(code, this.translate);
  }

  /** The pagination step only exists in the table view — the cards have no pagination. */
  readonly guideSteps = computed(() =>
    this.isGrid() ? GUIDE_STEPS.filter(s => s.target !== 'pagination') : GUIDE_STEPS);

  // ── Data ───────────────────────────────────────────────────────────────────
  readonly employees     = signal<EmployeeListItem[]>([]);
  readonly filterOptions = signal<FilterOptions>(EMPTY_OPTIONS);
  readonly error         = signal<string | null>(null);
  /** KPI row; null until loaded or when the call fails — the cards then show "—". */
  readonly stats         = signal<EmployeeStats | null>(null);

  /** On leave / on mission, for the right half of the status card (Actifs is the headline). */
  readonly statusSplit = computed<[SplitValueCardItem, SplitValueCardItem]>(() => {
    this.translate.currentLang();
    const s = this.stats();
    return [
      { label: this.translate.instant('PROFILES.KPI.ON_LEAVE'),   value: s ? s.onLeave   : '—' },
      { label: this.translate.instant('PROFILES.KPI.ON_MISSION'), value: s ? s.onMission : '—' },
    ];
  });

  /** CDD / every other contract, for the right half of the contract card (CDI is the headline). */
  readonly contractSplit = computed<[SplitValueCardItem, SplitValueCardItem]>(() => {
    this.translate.currentLang();
    const s = this.stats();
    return [
      { label: this.translate.instant('PROFILES.KPI.CDD'),    value: s ? s.cdd : '—' },
      { label: this.translate.instant('PROFILES.KPI.OTHERS'), value: s ? s.withContract - s.cdi - s.cdd : '—' },
    ];
  });

  /** Whole-page skeleton — first load only (§5). */
  readonly firstLoad = signal(true);
  /** Every subsequent fetch — skeletons inside the section, header stays put. */
  readonly loading   = signal(false);
  /** Cards view: the next batch is on its way — the cards already shown stay on screen. */
  readonly appending = signal(false);

  // ── View state (survives a view-mode switch) ───────────────────────────────
  readonly viewMode    = signal<ViewMode>('grid');
  readonly isGrid      = computed(() => this.viewMode() === 'grid');
  readonly searchText  = signal('');
  readonly filters     = signal<ProfileFilters>({});

  /** V1.1: interns En cours, visible with any read code of the internships module (InternshipController /active-profiles). */
  readonly canSeeInterns = computed(() => this.userStore.permissions().some(p => INTERNS_PAGE.includes(p)));
  /**
   * Filters meaningless for an intern (status, grade, contract, hiring period) hide the section,
   * as the server drops the users without a profile as soon as one of them is set.
   */
  readonly internsApplicable = computed(() => {
    const f = this.filters();
    return this.canSeeInterns() && !f.matricule && !many(f.status).length && !many(f.grade).length
      && !many(f.contract).length && !f.hireDate;
  });
  readonly selectedIds = signal<Set<number>>(new Set());
  /** Server-side sort from the table header (Spring `sort`, e.g. `hireDate,asc`); null = newest hire first. */
  readonly sort        = signal<string | null>(null);

  // ── Paging ─────────────────────────────────────────────────────────────────
  readonly currentPage   = signal(0);
  readonly pageSize      = signal(DEFAULT_PAGE_SIZE);
  readonly totalPages    = signal(0);
  readonly totalElements = signal(0);
  readonly pageSizeOptions = PAGE_SIZE_OPTIONS;

  readonly selectedCount = computed(() => this.selectedIds().size);

  /** Cards view: the last batch has been loaded (`currentPage` = the last page fetched). */
  readonly endReached = computed(() => this.currentPage() + 1 >= this.totalPages());

  // ── Défilement infini (vue cartes) ─────────────────────────────────────────
  /** Sentinel under the cards; only rendered in the cards view. */
  private readonly scrollAnchor = viewChild<ElementRef<HTMLElement>>('scrollAnchor');
  private anchorInView = false;

  /**
   * Watches the sentinel while it exists: reaching it loads the next batch. Re-created
   * when the view flips back to cards, torn down when it leaves.
   */
  private readonly watchScrollAnchor = effect(onCleanup => {
    const el = this.scrollAnchor()?.nativeElement;
    if (!el) return;
    const observer = new IntersectionObserver(entries => {
      this.anchorInView = entries.some(e => e.isIntersecting);
      if (this.anchorInView) this.loadMore();
    }, { rootMargin: SCROLL_MARGIN });
    observer.observe(el);
    onCleanup(() => { observer.disconnect(); this.anchorInView = false; });
  });

  /** Next batch of cards, unless one is already loading or there is none left. */
  loadMore(): void {
    if (!this.isGrid() || this.firstLoad() || this.loading() || this.appending() || this.endReached()) return;
    this.currentPage.update(p => p + 1);
    this.loadEmployees(true);
  }

  // ── Pays : le drapeau de l'en-tête du shell ────────────────────────────────
  /**
   * Les pays cochés dans la navbar, en `pays_id` séparés par des virgules et triés (ce
   * qu'attend `?pays=179,64`) ; undefined = « Tous les pays ». Le serveur les croise avec
   * la portée du jeton : un pays hors portée ne renverrait rien, mais l'en-tête ne propose
   * de toute façon que les pays permis. Texte trié : deux sélections identiques donnent la
   * même valeur, donc pas de rechargement inutile (voir `loadedPays`).
   */
  readonly paysParam = computed<string | undefined>(() => {
    const ids = [...new Set(this.headerCountryIds()
      .map(id => Number(id))
      .filter(id => Number.isInteger(id) && id > 0))].sort((a, b) => a - b);
    return ids.length ? ids.join(',') : undefined;
  });
  private readonly headerCountryIds = inject(Store).selectSignal(selectSelectedCountryIds);

  /** Pays des données affichées — pour ne recharger que sur un VRAI changement de drapeau. */
  private loadedPays: string | undefined;

  /**
   * Changement de drapeau = nouveau jeu de résultats : page 0, sélection vidée, liste et
   * KPI rechargés. Le premier passage arrive après `ngOnInit`, qui a déjà chargé ce pays.
   */
  private readonly followHeaderCountry = effect(() => {
    const pays = this.paysParam();
    untracked(() => {
      if (pays === this.loadedPays) return;
      this.loadedPays = pays;
      this.resetToFirstPage();
      this.loadStats();
    });
  });

  /** Table view only (undefined in cards view) — its `daf-data-table` goes to the toolbar. */
  readonly tableSection = viewChild(ProfilesTableSectionComponent);

  // ── Mémoire de la liste ────────────────────────────────────────────────────
  private listState = inject(ProfileListStateService);

  /**
   * Chaque changement de recherche, de filtre, de tri, de page ou de vue est mémorisé,
   * pour que le retour depuis une fiche (fil d'Ariane) retrouve la liste telle qu'on l'a
   * quittée. Pas la sélection : elle porte sur une page, et elle est déjà vidée à chaque
   * nouveau jeu de résultats. Le premier passage a lieu après `ngOnInit`, donc après la
   * restauration : il réécrit l'état restauré, sans l'écraser par des valeurs vides.
   */
  private readonly persistState = effect(() => {
    this.listState.save({
      searchText: this.searchText(),
      filters:    this.filters(),
      sort:       this.sort(),
      page:       this.currentPage(),
      pageSize:   this.pageSize(),
      viewMode:   this.viewMode(),
    });
  });

  /**
   * Avant le premier chargement et le premier rendu : `daf-filter` ne lit
   * `initialValues` qu'une fois, le panneau doit donc naître avec les valeurs restaurées.
   */
  private restoreState(): void {
    const s = this.listState.restore();
    if (!s) return;
    this.searchText.set(s.searchText);
    // Un état mémorisé avant le drapeau de l'en-tête peut encore porter `pays` : on l'écarte,
    // le pays ne vient plus que de la navbar.
    const { pays: _legacyPays, ...filters } = s.filters as Partial<Record<FilterKey | 'pays', string | string[]>>;
    this.filters.set({
      ...(filters as ProfileFilters),
      department: many(filters.department),
      grade:      many(filters.grade),
      status:     many(filters.status),
      contract:   many(filters.contract),
    });
    this.sort.set(s.sort);
    this.pageSize.set(s.pageSize);
    this.viewMode.set(s.viewMode);
    // The cards always start from the top: a restored page index would skip the rows above it.
    this.currentPage.set(s.viewMode === 'grid' ? 0 : s.page);
  }


  // ── Filter panel ───────────────────────────────────────────────────────────
  readonly filterFields = computed<FilterField[]>(() => {
    const isEn = (this.translate.currentLang() ?? '').startsWith('en');
    const t   = (k: string) => this.translate.instant(k);
    // Département / grade arrive from the DB with both labels; only the displayed one
    // follows the language, the `value` sent to /employees does not.
    // (No « Pays » field: the country is the shell header's flag.)
    const loc = (list: ProfileFilterOption[]) =>
      list.map(o => ({ value: o.value, label: (isEn && o.labelEn) || o.label }));
    const raw = this.filterOptions();
    const opt = { departments: loc(raw.departments), grades: loc(raw.grades) };
    return [
      {
        // employee_profiles.payroll_matricule, recherche partielle (« 20 » trouve « 206 »).
        name: 'matricule', label: t('PROFILES.FILTERS.MATRICULE'), type: 'text',
        placeholder: t('PROFILES.FILTERS.MATRICULE_PLACEHOLDER'),
      },
      {
        name: 'department', label: t('PROFILES.FILTERS.DEPARTMENT'), type: 'multiselect',
        placeholder: t('PROFILES.FILTERS.ALL'), searchable: true,
        options: opt.departments,
      },
      {
        name: 'grade', label: t('PROFILES.FILTERS.GRADE'), type: 'multiselect',
        placeholder: t('PROFILES.FILTERS.ALL'), searchable: true,
        options: opt.grades,
      },
      {
        /*
         * Les SEPT statuts restent proposés, alors que la liste n'en montre que trois par
         * défaut (ACTIVE / ON_LEAVE / ON_MISSION — le serveur applique ce défaut).
         *
         * Retirer les quatre autres de cette liste rendrait un profil TERMINATED
         * introuvable depuis l'application : plus de moyen de rouvrir un offboarding
         * validé, ni de consulter une archive. Demander explicitement TERMINATED, c'est
         * le vouloir — et le serveur honore alors ce choix plutôt que son défaut.
         */
        name: 'status', label: t('PROFILES.FILTERS.STATUS'), type: 'multiselect',
        placeholder: t('PROFILES.FILTERS.ALL_IN_SERVICE'),
        options: LIFECYCLE_CODES.map(code => ({
          value: code, label: lifecycleLabel(code, this.translate),
        })),
      },
      {
        name: 'contract', label: t('PROFILES.FILTERS.CONTRACT'), type: 'multiselect',
        placeholder: t('PROFILES.FILTERS.ALL'), searchable: true,
        // Codes come from the DB (a free varchar), so the list is whatever exists
        // rather than the enum; unmapped codes show as themselves.
        options: raw.contractTypes.map(code => ({
          value: code, label: this.contractFilterLabel(code),
        })),
      },
      {
        name: 'hireDate', label: t('PROFILES.FILTERS.HIRE_DATE'), type: 'daterange',
        hint: t('PROFILES.FILTERS.HIRE_DATE_HINT'),
      },
      {
        /*
         * La porte vers les profils sortis.
         *
         * La liste montre l'effectif présent — ACTIVE, ON_LEAVE, ON_MISSION. Sans ce
         * commutateur, un profil TERMINATED ou ARCHIVED n'aurait plus aucune entrée dans
         * l'application : ni pour rouvrir un offboarding validé, ni pour consulter une
         * archive, ni pour retrouver quelqu'un qui revient.
         */
        name: 'includeInactive', label: t('PROFILES.FILTERS.INCLUDE_INACTIVE'),
        type: 'checkbox',
        hint: t('PROFILES.FILTERS.INCLUDE_INACTIVE_HINT'),
      },
    ];
  });

  /**
   * Seeds the panel from the applied filters.
   *
   * Two things about `daf-filter` this has to respect:
   * - `initialValues` is read **once**, on first open (`ensureSeed` short-circuits
   *   after that). It is a seed, not a binding — the panel then owns its own
   *   `applied` snapshot. That snapshot survives a view switch because the toolbar
   *   sits in the page template, outside the per-view `@if`, so it is never torn
   *   down; the seed here is what covers a genuine remount.
   * - Values must be in the panel's **internal** shape, which for a `select` is a
   *   `string[]` (it normalises down to a scalar only when emitting). A bare
   *   string would read back as empty and silently show a blank control.
   */
  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.translate.currentLang();
    const f = this.filters();
    return {
      title:        this.translate.instant('PROFILES.FILTERS.TITLE'),
      applyLabel:   this.translate.instant('PROFILES.FILTERS.APPLY'),
      cancelLabel:  this.translate.instant('PROFILES.FILTERS.CANCEL'),
      resetLabel:   this.translate.instant('PROFILES.FILTERS.RESET'),
      triggerLabel: this.translate.instant('PROFILES.LIST.ADVANCED_FILTERS'),
      align:        'right',
      panelWidth:   340,
      initialValues: {
        matricule:  f.matricule ?? '',
        department: many(f.department),
        grade:      many(f.grade),
        status:     many(f.status),
        contract:   many(f.contract),
        hireDate:   this.hireDateRangeValue(f),
        includeInactive: f.includeInactive === 'true',
      },
    };
  });

  readonly viewOptions = computed<ToolbarToggleOption[]>(() => {
    this.translate.currentLang();
    return [
      { id: 'grid', icon: 'grid_view', tooltip: this.translate.instant('PROFILES.LIST.GRID_TOOLTIP') },
      { id: 'list', icon: 'view_list', tooltip: this.translate.instant('PROFILES.LIST.LIST_TOOLTIP') },
    ];
  });

  readonly bulkActions = computed<BulkAction[]>(() => {
    this.translate.currentLang();
    return [
      { id: 'export', label: this.translate.instant('PROFILES.BULK.EXPORT'), icon: 'download' },
      { id: 'email',  label: this.translate.instant('PROFILES.BULK.EMAIL'),  icon: 'mail'     },
    ];
  });

  // ── Load ───────────────────────────────────────────────────────────────────
  ngOnInit(): void {
    this.restoreState();
    this.loadedPays = this.paysParam();
    forkJoin({
      list: this.svc.getEmployees(this.queryParams()).pipe(catchError(() => of(null))),
      opts: this.svc.getFilterOptions(),
    }).subscribe(({ list, opts }) => {
      this.applyPage(list);
      this.filterOptions.set(opts);
      this.firstLoad.set(false);
    });
    this.loadStats();
  }

  /** Bumped per stats call: only the latest answer may land (a slow one would show stale counts). */
  private statsSeq = 0;

  /**
   * On load, then on every new result set — header country, search, panel filters (not on a
   * page, page-size, sort or view change: the result set stays the same). The cards count the
   * whole filtered result, every page included. A failure blanks the cards rather than the page.
   */
  private loadStats(): void {
    const seq = ++this.statsSeq;
    const { page: _p, size: _s, sort: _o, ...criteria } = this.queryParams();
    this.svc.getStats(criteria)
      .pipe(catchError(() => of(null)))
      .subscribe(s => { if (seq === this.statsSeq) this.stats.set(s); });
  }

  /** `append`: cards view, next batch added under the cards already shown. */
  loadEmployees(append = false): void {
    (append ? this.appending : this.loading).set(true);
    this.svc.getEmployees(this.queryParams())
      .pipe(catchError(() => of(null)))
      .subscribe(res => {
        // Avant `applyPage` : s'il relance un chargement (page hors limites), c'est lui
        // qui rallume l'indicateur.
        this.loading.set(false);
        this.appending.set(false);
        this.applyPage(res, append);
        // A batch that does not fill the screen leaves the sentinel in view, and the
        // observer only fires on a change — so ask again once the cards are rendered.
        if (this.isGrid()) setTimeout(() => { if (this.anchorInView) this.loadMore(); }, 150);
      });
  }

  private applyPage(res: { content: EmployeeListItem[]; totalElements: number; totalPages: number } | null,
                    append = false): void {
    if (!res) {
      this.error.set(this.translate.instant('PROFILES.LIST.LOAD_ERROR'));
      // A failed batch is not consumed: scrolling again retries the same page.
      if (append) this.currentPage.update(p => Math.max(0, p - 1));
      return;
    }
    this.error.set(null);
    if (append) {
      // Rows can shift between two batches (a hire, a departure): never show one twice.
      this.employees.update(prev => {
        const seen = new Set(prev.map(e => e.userId));
        return [...prev, ...res.content.filter(e => !seen.has(e.userId))];
      });
      this.totalElements.set(res.totalElements);
      this.totalPages.set(res.totalPages);
      return;
    }
    // Page restaurée devenue hors limites (profils sortis entre-temps) : on retombe sur
    // la première plutôt que d'afficher une liste vide.
    if (res.content.length === 0 && this.currentPage() > 0) {
      this.currentPage.set(0);
      this.loadEmployees();
      return;
    }
    this.employees.set(res.content);
    this.totalElements.set(res.totalElements);
    this.totalPages.set(res.totalPages);
  }

  private queryParams() {
    const f = this.filters();
    return {
      page:         this.currentPage(),
      size:         this.isGrid() ? GRID_BATCH : this.pageSize(),
      search:       this.searchText() || undefined,
      pays:         this.paysParam(),
      matricule:    f.matricule,
      department:   many(f.department),
      grade:        many(f.grade),
      status:       many(f.status),
      contract:     many(f.contract),
      hireDateFrom: f.hireDate ? f.hireDate.split('..')[0] || undefined : undefined,
      hireDateTo:   f.hireDate ? f.hireDate.split('..')[1] || undefined : undefined,
      includeInactive: f.includeInactive === 'true' ? true : undefined,
      sort:         this.sort() ?? undefined,
    };
  }

  // ── Toolbar handlers ───────────────────────────────────────────────────────
  /**
   * A new result set invalidates the page index and the selection (the selected
   * rows may no longer be in it), but never the search text or the filters.
   */
  private resetToFirstPage(): void {
    this.currentPage.set(0);
    this.clearSelection();
    this.loadEmployees();
  }

  /** Cards ⇄ table: the two page differently, so the list restarts from the top. */
  onViewChange(mode: ViewMode): void {
    if (mode === this.viewMode()) return;
    this.viewMode.set(mode);
    this.resetToFirstPage();
  }

  onSearchChange(text: string): void {
    if (text === this.searchText()) return;   // daf-search-toolbar re-emits on blur
    this.searchText.set(text);
    this.resetToFirstPage();
    this.loadStats();
  }

  applyFilters(result: FilterResult): void {
    this.filters.set({
      matricule:  this.asString(typeof result['matricule'] === 'string' ? result['matricule'].trim() : null),
      department: many(result['department']),
      grade:      many(result['grade']),
      status:     many(result['status']),
      contract:   many(result['contract']),
      hireDate:   this.asDateRange(result['hireDate']),
      // Un booléen rangé dans un Record<FilterKey, string> : `undefined` vaut « non
      // coché », donc le paramètre n'est envoyé que lorsqu'il est vrai.
      includeInactive: result['includeInactive'] === true ? 'true' : undefined,
    });
    this.resetToFirstPage();
    this.loadStats();
  }

  /** A new order is a new result set — back to page 0, selection cleared (like a filter). */
  onSortChange(sort: string | null): void {
    this.sort.set(sort);
    this.resetToFirstPage();
  }

  onPageChange(page: number): void {
    this.currentPage.set(page);
    this.clearSelection();
    this.loadEmployees();
  }

  /** `pageSizeChange` fires alone — the page decides to go back to page 0 (§7). */
  onPageSizeChange(size: number): void {
    this.pageSize.set(size);
    this.resetToFirstPage();
  }

  // ── Selection ──────────────────────────────────────────────────────────────
  toggleSelect({ userId, checked }: { userId: number; checked: boolean }): void {
    this.selectedIds.update(set => {
      const next = new Set(set);
      if (checked) next.add(userId); else next.delete(userId);
      return next;
    });
  }

  /**
   * `daf-bulk-action-bar` only *asks*; the parent owns the state. This selects
   * the loaded page — the bar's `totalCount` is therefore the page length, not
   * `totalElements`, because selecting rows we haven't fetched would let the
   * bulk actions operate on data the page doesn't have (§7b).
   */
  selectAll(): void {
    this.selectedIds.set(new Set(this.employees().map(e => e.userId)));
  }

  /** The table's own selection column (checkbox, header "select all", reset) sends the whole set. */
  setSelection(ids: number[]): void {
    this.selectedIds.set(new Set(ids));
  }

  clearSelection(): void {
    this.selectedIds.set(new Set());
  }

  // ── Bulk actions ───────────────────────────────────────────────────────────
  onBulkAction(actionId: string): void {
    switch (actionId) {
      case 'export': this.onBulkExport(); break;
      case 'email':  this.onBulkEmail();  break;
    }
  }

  private selectedEmployees(): EmployeeListItem[] {
    const ids = this.selectedIds();
    return this.employees().filter(e => ids.has(e.userId));
  }

  private onBulkExport(): void {
    const header = this.translate.instant('PROFILES.BULK.CSV_HEADER');
    const rows = this.selectedEmployees().map(e => [
      `"${e.fullName}"`,
      `"${e.email ?? ''}"`,
      `"${e.paysLabel ?? ''}"`,
      `"${e.lifecycleStatus ?? ''}"`,
      `"${e.hireDate ?? ''}"`,
    ].join(','));
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url  = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href     = url;
    link.download = `profils-export-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    this.clearSelection();
  }

  private onBulkEmail(): void {
    const emails = this.selectedEmployees()
      .map(e => e.email)
      .filter((m): m is string => !!m)
      .join(',');
    if (emails) window.open(`mailto:${emails}`, '_blank');
    this.clearSelection();
  }

  // ── Permissions ────────────────────────────────────────────────────────────
  //
  // The page itself carries no route guard on purpose — `/rh/profiles` is the annuaire,
  // and every authenticated user may read it (the backend's `/employees` endpoint agrees).
  // What the row ACTIONS do is another matter: both of them write, and both were rendered
  // unconditionally, so a reader saw a Modifier button that could only ever end in a 403.
  //
  // The two codes are exactly what the endpoints behind the buttons enforce —
  // `PATCH /api/hr/profiles/{id}` and `POST /api/hr/profiles`.

  // Review RH-001 (2026-12-04): one code per action, exactly what the server checks — the
  // role-admin codes (isAdmin) no longer show buttons that ended in a 403.

  /** « Voir profil » on a row that has a dossier — the codes of /rh/profiles/:id (2026-12-10). */
  readonly canView = computed(() => PROFILE_ACCESS.VIEW.some(c => this.userStore.hasPermission(c)));

  /** Opens `/rh/profiles/:id?edit=true`, i.e. `PATCH /api/hr/profiles/{id}`. */
  readonly canEdit = computed(() => this.userStore.hasPermission('HR_UPDATE_PROFILE'));

  /** Opens `/rh/profiles/user/:userId`, i.e. `POST /api/hr/profiles`. */
  readonly canCreateProfile = computed(() => this.userStore.hasPermission('HR_CREATE_PROFILE'));

  // ── Navigation ─────────────────────────────────────────────────────────────
  /**
   * Consulter.
   *
   * A row with no `profileId` is a user with no HR dossier — which is a normal thing to
   * be here, since this list is `Users LEFT JOIN employee_profiles`. That case used to
   * fall through a `!= null` check and the click simply did nothing; it now opens the
   * page that creates the dossier, keyed by user id.
   */
  onViewProfile(employee: EmployeeListItem): void {
    if (employee.profileId != null) {
      this.router.navigate(['/rh/profiles', employee.profileId]);
    } else {
      this.router.navigate(['/rh/profiles/user', employee.userId]);
    }
  }

  onEdit(employee: EmployeeListItem): void {
    if (employee.profileId != null) {
      this.router.navigate(['/rh/profiles', employee.profileId], { queryParams: { edit: 'true' } });
    } else {
      // Nothing to edit yet — same destination as Consulter for this row, and the only
      // thing "modifier" can mean for someone without a dossier.
      this.router.navigate(['/rh/profiles/user', employee.userId]);
    }
  }

  // ── FilterResult coercion ──────────────────────────────────────────────────
  /** A `select` field yields `string | null`; '' means "no choice". */
  private asString(value: unknown): string | undefined {
    return typeof value === 'string' && value !== '' ? value : undefined;
  }

  /**
   * A `daterange` field yields `Date[] | Date | null` — a single `Date` while only
   * the start of the range has been picked. Collapsed to `from..to` with ISO
   * `yyyy-MM-dd` halves (either side may be empty) so the whole filter set stays a
   * flat string record, which is what lets `initialValues` be rebuilt from it.
   */
  private asDateRange(value: unknown): string | undefined {
    const dates = Array.isArray(value) ? value : value instanceof Date ? [value] : [];
    if (!dates.length) return undefined;
    const [from, to] = dates;
    const range = `${this.isoDate(from)}..${this.isoDate(to)}`;
    return range === '..' ? undefined : range;
  }

  /**
   * Local-calendar `yyyy-MM-dd`. Deliberately NOT `toISOString()`: the picker hands
   * back local midnight, and in any positive-offset zone (Tunisia is UTC+1) that
   * converts to 23:00 the *previous* day — so the sent date would be off by one.
   */
  private isoDate(d: unknown): string {
    if (!(d instanceof Date) || Number.isNaN(d.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  /** Inverse of `asDateRange`, back into the picker's `Date[]`. */
  private hireDateRangeValue(f: ProfileFilters): Date[] | null {
    if (!f.hireDate) return null;
    const dates = f.hireDate.split('..')
      .filter(Boolean)
      // `yyyy-MM-dd` parses as UTC midnight; split the parts so the Date lands on
      // the same calendar day the user picked rather than possibly the day before.
      .map(s => {
        const [y, m, day] = s.split('-').map(Number);
        return new Date(y, (m ?? 1) - 1, day ?? 1);
      })
      .filter(d => !Number.isNaN(d.getTime()));
    return dates.length ? dates : null;
  }
}
