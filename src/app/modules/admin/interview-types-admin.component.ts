import { Component, TemplateRef, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { forkJoin, of, catchError } from 'rxjs';
import { injectAdminViewPays } from './admin-view-pays';
import {
  ButtonComponent, FormFieldComponent, StatusBadgeComponent, PaginationComponent,
  DataTableComponent, DafCellDirective, SortDirection, TableAction, TableColumn, TableConfig, TableRow,
  ModalService, ModalRef, SearchToolbarComponent, SelectComponent,
  FilterField, FilterResult, SearchToolbarFilterConfig,
} from '@khalilrebhiitec/daf360';
import { adminFilterConfig, filterValue, seedSelect, matchesBool } from './admin-filters';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { InterviewService } from '../candidates/interview.service';
import { InterviewType, interviewTypeLabel } from '../candidates/interview.model';
import { InterviewQuestionsAdminComponent } from './interview-questions-admin.component';
import { TableSort, searchRows, sortByColumn, toTableSort } from '../../shared/table-sort.utils';
import { RowActionsMenuComponent, rowMenuColumn } from '../../shared/row-actions-menu.component';
import { rememberAdminState } from './admin-section-state';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';

const PAGE_SIZE = 5;

/** Guide of the « Types d'entretiens » card, started from « Aide & guides ». */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'forum', titleKey: 'ADMIN_INTERVIEW_TYPES_GUIDE.WELCOME.TITLE', textKey: 'ADMIN_INTERVIEW_TYPES_GUIDE.WELCOME.TEXT' },
  { icon: 'search', titleKey: 'ADMIN_INTERVIEW_TYPES_GUIDE.TOOLBAR.TITLE', textKey: 'ADMIN_INTERVIEW_TYPES_GUIDE.TOOLBAR.TEXT', target: 'interview-types-toolbar' },
  { icon: 'add', titleKey: 'ADMIN_INTERVIEW_TYPES_GUIDE.NEW.TITLE', textKey: 'ADMIN_INTERVIEW_TYPES_GUIDE.NEW.TEXT', target: 'interview-types-toolbar' },
  { icon: 'table_rows', titleKey: 'ADMIN_INTERVIEW_TYPES_GUIDE.TABLE.TITLE', textKey: 'ADMIN_INTERVIEW_TYPES_GUIDE.TABLE.TEXT', target: 'interview-types-table' },
  { icon: 'toggle_on', titleKey: 'ADMIN_INTERVIEW_TYPES_GUIDE.STATUS.TITLE', textKey: 'ADMIN_INTERVIEW_TYPES_GUIDE.STATUS.TEXT', target: 'interview-types-table' },
  { icon: 'help', titleKey: 'ADMIN_INTERVIEW_TYPES_GUIDE.END.TITLE', textKey: 'ADMIN_INTERVIEW_TYPES_GUIDE.END.TEXT' },
];

/** What each interview-type column sorts on. No sort = the stored order (`orderIndex`). */
const INTERVIEW_TYPE_SORT: Record<string, (t: InterviewType) => string | number | null> = {
  orderIndex: t => t.orderIndex ?? null,
  paysId:     t => t.paysId ?? null,
  name:      t => t.name || null,
  nameEn:     t => t.nameEn || null,
  isActive:   t => (t.isActive ? 1 : 0),   // inactive first on an ascending sort
};

@Component({
  selector: 'app-interview-types-admin',
  standalone: true,
  imports: [
    ButtonComponent, FormFieldComponent,
    StatusBadgeComponent, PaginationComponent, DataTableComponent, DafCellDirective,
    SearchToolbarComponent, SelectComponent, TranslatePipe, PageGuideComponent,
    InterviewQuestionsAdminComponent, RowActionsMenuComponent,
  ],
  template: `
    <rh-page-guide storageKey="admin-interview-types" [steps]="guideSteps" />

    <div class="ita-wrap">

      <!-- Header -->
      <div class="ita-header">
        <h2 class="ita-title">{{ 'ADMIN.docs.interviews.title' | translate }}</h2>
        <p class="ita-sub">{{ (multiPays() ? 'ADMIN.docs.interviews.subtitleMulti' : 'ADMIN.docs.interviews.subtitle') | translate:{ count: types().length } }}</p>
      </div>

      <!-- Same bar as the other lists: search, "Nouveau type", and [table] puts the
           table's reset + column picker on the right. -->
      <daf-search-toolbar class="mb-4 block" data-guide="interview-types-toolbar"
        [placeholder]="'REQUESTS.TABLE.SEARCH' | translate"
        [value]="searchQuery()"
        [debounce]="200"
        (valueChange)="onSearch($event)"
        [filterFields]="filterFields()"
        [filterConfig]="filterConfig()"
        (filterApply)="applyFilters($event)"
        [table]="itaTable() ?? null">
        <daf-button
          [label]="'ADMIN.docs.interviews.newType' | translate"
          variant="teal"
          [options]="{ iconStart: 'add' }"
          (onClick)="openAdd()" />
      </daf-search-toolbar>

      <!-- Global error -->
      @if (error()) {
        <div class="ita-error">{{ error() }}</div>
      }

      <!-- Add / Edit modal body — projected into the real daf-modal-host via ModalService. -->
      <ng-template #bodyTpl>
        <div class="ita-form-grid">
          <!-- Plusieurs pays affichés : on choisit celui du nouveau type (un type appartient à un pays). -->
          @if (multiPays() && !editTarget()) {
            <div style="grid-column:1/-1">
              <daf-select
                [options]="paysOptions()"
                [selected]="formPaysId() ? [formPaysId()] : []"
                [config]="{ label: ('ADMIN.docs.interviews.paysLabel' | translate), required: true, searchable: true, fullWidth: true }"
                (selectedChange)="onFormPaysChange($any($event))" />
            </div>
          }
          <daf-form-field
            [options]="{ label: ('ADMIN.docs.interviews.nameLabel' | translate), placeholder: ('ADMIN.docs.interviews.namePlaceholder' | translate), maxLength: 150, fullWidth: true }"
            [value]="form.name"
            (valueChange)="form.name = $any($event) ?? ''" />
          <daf-form-field
            [options]="{ label: ('ADMIN.docs.interviews.orderLabel' | translate), type: 'number', fullWidth: true }"
            [value]="form.orderIndex"
            (valueChange)="form.orderIndex = $event === null || $event === '' ? 0 : +$event" />
          <div style="grid-column:1/-1">
            <daf-form-field
              [options]="{ label: ('ADMIN.docs.interviews.nameEnLabel' | translate), placeholder: ('ADMIN.docs.interviews.nameEnPlaceholder' | translate), maxLength: 150, fullWidth: true }"
              [value]="form.nameEn"
              (valueChange)="form.nameEn = $any($event) ?? ''" />
          </div>
          <div style="grid-column:1/-1">
            <daf-form-field
              [options]="{ label: ('ADMIN.docs.interviews.descriptionLabel' | translate), type: 'textarea', rows: 2, placeholder: ('ADMIN.docs.interviews.descriptionPlaceholder' | translate), maxLength: 500, fullWidth: true }"
              [value]="form.description"
              (valueChange)="form.description = $any($event) ?? ''" />
          </div>
        </div>
        @if (modalError()) {
          <p class="ita-field-error">{{ modalError() }}</p>
        }
        <div class="ita-modal-footer">
          <daf-button [label]="'ADMIN.docs.interviews.cancel' | translate" variant="secondary" (onClick)="cancel()" />
          <daf-button
            [label]="(saving() ? 'ADMIN.docs.interviews.saving' : (editTarget() ? 'ADMIN.docs.interviews.save' : 'ADMIN.docs.interviews.add')) | translate"
            variant="teal"
            [options]="{ disabled: saving() || !form.name.trim(), loading: saving() }"
            (onClick)="save()" />
        </div>
      </ng-template>

      <!-- Questionnaire of one type (V135) — projected into a modal like the form above. -->
      <ng-template #questionsTpl>
        @if (questionsTarget(); as qt) {
          <app-interview-questions-admin [type]="qt" (changed)="loadCounts()" />
        }
      </ng-template>

      <!-- List -->
      @if (types().length === 0 && !loading()) {
        <p class="ita-empty">{{ 'ADMIN.docs.interviews.empty' | translate }}</p>
      } @else {
        <div class="table-scroll" data-guide="interview-types-table">
        <daf-data-table #itaTable [columns]="columns()" [rows]="rows()" [config]="tableConfig()"
                        (sortChange)="onSortChange($event.key, $event.dir)"
                        (resetClick)="onSortChange('', null)">
          <ng-template dafCell="name" let-row>
            <div class="ita-row-name">{{ row['name'] }}</div>
            @if (row['description']) {
              <div class="ita-row-desc">{{ row['description'] }}</div>
            }
          </ng-template>
          <ng-template dafCell="paysId" let-row>
            <span class="ita-pays">
              @if (paysFlag(row['paysId']); as flag) { <span [class]="flag"></span> }
              {{ paysLabel(row['paysId']) }}
            </span>
          </ng-template>
          <ng-template dafCell="nameEn" let-row>
            @if (row['nameEn']) {
              <div class="ita-row-name">{{ row['nameEn'] }}</div>
            } @else {
              <span class="ita-row-desc">—</span>
            }
          </ng-template>
          <ng-template dafCell="questionCount" let-row>
            <button type="button" class="ita-q-link" (click)="openQuestions(row['_source'])">
              <span class="material-symbols-outlined text-[16px]">quiz</span>
              {{ row['questionCount'] }}
            </button>
          </ng-template>
          <ng-template dafCell="isActive" let-row>
            <daf-badge
              [label]="(row['isActive'] ? 'ADMIN.docs.interviews.active' : 'ADMIN.docs.interviews.inactive') | translate"
              [options]="{ variant: row['isActive'] ? 'success' : 'neutral', size: 'sm' }" />
          </ng-template>
          <ng-template dafCell="_actions" let-row>
            <rh-row-actions [actions]="rowActions()" [row]="row" />
          </ng-template>
        </daf-data-table>
        </div>

        <!-- Count + Pagination -->
        @if (filteredTypes().length > 0) {
          <div class="ita-footer">
            <span class="ita-count"><strong>{{ filteredTypes().length }}</strong> {{ 'ADMIN.docs.interviews.typesWord' | translate }}</span>
            @if (totalPages() > 1) {
              <daf-pagination
                [currentPage]="currentPage()"
                [totalPages]="totalPages()"
                [totalElements]="filteredTypes().length"
                (pageChange)="onPageChange($event)" />
            }
          </div>
        }
      }
    </div>
  `,
  styles: [`
    .ita-wrap   { width:100% }
    .ita-header { margin-bottom:20px }
    .ita-title  { font-size:var(--text-headline-md);font-weight:600;color:var(--color-on-surface);margin:0 }
    .ita-sub    { font-size:var(--text-body-sm);color:var(--color-on-surface-variant);margin:3px 0 0 }
    .ita-form-grid  { display:grid;grid-template-columns:1fr 120px;gap:12px }
    .ita-field-error { font-size:var(--text-body-sm);color:var(--color-danger);margin:8px 0 0 }
    .ita-modal-footer { display:flex;justify-content:flex-end;gap:12px;margin-top:16px;padding-top:16px;border-top:1px solid var(--color-outline-variant) }
    .ita-error  { background:var(--color-error-container);border:1px solid var(--color-error-container);border-radius:8px;padding:10px 14px;font-size:var(--text-body-sm);color:var(--color-on-error-container);margin-bottom:14px }
    .ita-row-name { font-size:var(--text-body-sm);font-weight:600;color:var(--color-on-surface) }
    .ita-row-desc { font-size:var(--text-body-sm);color:var(--color-on-surface-variant);margin-top:1px }
    .ita-row-actions { display:flex;align-items:center;gap:8px;justify-content:flex-end }
    .ita-empty  { font-size:var(--text-body-sm);color:var(--color-outline);text-align:center;padding:24px }
    .ita-footer { display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:12px }
    .ita-count  { font-size:var(--text-body-sm);color:var(--color-on-surface-variant) }
    .table-scroll { overflow-x:auto }
    .ita-q-link { display:inline-flex;align-items:center;gap:4px;font-size:var(--text-body-sm);font-weight:600;color:var(--color-primary);background:none;border:0;cursor:pointer;padding:2px 6px;border-radius:6px }
    .ita-q-link:hover { background:var(--color-surface-container) }
    .ita-pays { display:inline-flex;align-items:center;gap:6px;font-size:var(--text-body-sm);color:var(--color-on-surface);white-space:nowrap }

    @media (max-width: 480px) {
      .ita-form-grid { grid-template-columns:1fr }
    }
  `],
})
export class InterviewTypesAdminComponent {
  /** L'entité que passe /rh/admin (repli quand aucun pays n'est connu). */
  readonly paysId = input<number | null>(null);

  /** Pays affichés : drapeaux cochés, sinon tous ceux du sélecteur (voir `injectAdminViewPays`). */
  private readonly view = injectAdminViewPays(() => this.paysId());
  readonly viewPaysIds = this.view.ids;
  /** Plusieurs pays affichés → colonne Pays + choix du pays à la création. */
  readonly multiPays = this.view.multi;
  /** Pays proposé par défaut à la création. */
  private readonly mainPaysId = this.view.main;
  readonly paysLabel = this.view.label;
  readonly paysFlag = this.view.flag;
  /** Pays proposés à la création : ceux affichés. */
  readonly paysOptions = this.view.options;

  /** Pays choisi dans la fenêtre de création (id en chaîne, pour `daf-select`). */
  readonly formPaysId = signal<string>('');

  onFormPaysChange(value: string | string[] | null): void {
    const v = Array.isArray(value) ? value[0] : value;
    this.formPaysId.set(v ?? '');
    // Ordre proposé = suivant dans CE pays.
    const pays = Number(v);
    this.form.orderIndex = this.types().filter(t => t.paysId === pays)
      .reduce((m, t) => Math.max(m, t.orderIndex), 0) + 1;
  }

  /** Recharge à chaque VRAI changement de pays affichés (drapeaux ou entité). */
  private loadedKey: string | null = null;
  private readonly followPays = effect(() => {
    const key = this.view.key();
    untracked(() => {
      if (key === this.loadedKey) return;
      this.loadedKey = key;
      this.load();
      this.loadCounts();
    });
  });

  private svc = inject(InterviewService);
  private translate = inject(TranslateService);
  private modal = inject(ModalService);
  private modalRef?: ModalRef;
  bodyTpl = viewChild.required<TemplateRef<unknown>>('bodyTpl');

  types      = signal<InterviewType[]>([]);
  loading    = signal(false);
  error      = signal<string | null>(null);

  editTarget  = signal<InterviewType | null>(null);
  saving      = signal(false);
  modalError  = signal<string | null>(null);

  form = { name: '', nameEn: '', description: '', orderIndex: 1 };

  /** Steps of the card's page guide. */
  readonly guideSteps = GUIDE_STEPS;

  // Pagination — 5 per page
  currentPage = signal(0);
  /** Table header sort — applied to the whole list, before paging (`manualSort`). */
  readonly sort = signal<TableSort | null>(null);
  /** Toolbar search text — filters the whole list, before sorting and paging. */
  readonly searchQuery = signal('');
  /** « Filtrer » panel: 'true' / 'false' / '' (no filter). */
  readonly activeFilter = signal('');

  // ── Mémoire de la section ──────────────────────────────────────────────────
  /** Recherche, filtres, tri et page gardés tant qu'on reste dans /rh/admin (voir `rememberAdminState`). */
  private readonly memory = rememberAdminState('interview-types', {
    currentPage: this.currentPage, sort: this.sort, searchQuery: this.searchQuery,
    activeFilter: this.activeFilter,
  });

  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    return [
      {
        name: 'active', label: this.translate.instant('ADMIN.docs.interviews.colStatus'), type: 'select',
        placeholder: this.translate.instant('ADMIN.filters.all'),
        options: [
          { value: 'true',  label: this.translate.instant('ADMIN.docs.interviews.active') },
          { value: 'false', label: this.translate.instant('ADMIN.docs.interviews.inactive') },
        ],
      },
    ];
  });

  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.translate.currentLang();
    return adminFilterConfig(this.translate, { active: seedSelect(this.activeFilter()) });
  });

  applyFilters(r: FilterResult): void {
    this.activeFilter.set(filterValue(r['active']));
    this.currentPage.set(0);
  }

  /** The table (absent when the list is empty) — handed to the toolbar's `[table]`. */
  readonly itaTable = viewChild<DataTableComponent>('itaTable');

  /** New search → back to the first page (otherwise one can sit on an empty page). */
  onSearch(value: string): void {
    if (value === this.searchQuery()) return;
    this.searchQuery.set(value);
    this.currentPage.set(0);
  }

  readonly filteredTypes = computed(() => {
    this.translate.currentLang();
    const active = this.activeFilter();
    const list = this.types().filter(t => matchesBool(t.isActive, active));
    return searchRows(list, this.searchQuery(), t => [
      t.orderIndex, t.name, t.nameEn, t.description,
      this.multiPays() ? this.paysLabel(t.paysId) : null,
      this.translate.instant(t.isActive ? 'ADMIN.docs.interviews.active' : 'ADMIN.docs.interviews.inactive'),
    ]);
  });

  readonly totalPages = computed(() => Math.ceil(this.filteredTypes().length / PAGE_SIZE));

  readonly pagedTypes = computed(() => {
    const start = this.currentPage() * PAGE_SIZE;
    return sortByColumn(this.filteredTypes(), this.sort(), INTERVIEW_TYPE_SORT).slice(start, start + PAGE_SIZE);
  });

  onPageChange(page: number): void {
    this.currentPage.set(page);
  }

  /** Header click (or the reset icon): a new order makes the current page meaningless. */
  onSortChange(key: string, dir: SortDirection): void {
    this.sort.set(toTableSort(key, dir));
    this.currentPage.set(0);
  }

  readonly columns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    return [
      { key: 'orderIndex', label: this.translate.instant('ADMIN.docs.interviews.colOrder'), align: 'center', width: '70px', sortable: true },
      ...(this.multiPays()
        ? [{ key: 'paysId', label: this.translate.instant('ADMIN.docs.interviews.colPays'), width: '150px', sortable: true } as TableColumn]
        : []),
      { key: 'name', label: this.translate.instant('ADMIN.docs.interviews.colNameFr'), sortable: true },
      { key: 'nameEn', label: this.translate.instant('ADMIN.docs.interviews.colNameEn'), sortable: true },
      { key: 'questionCount', label: this.translate.instant('ADMIN.docs.interviews.colQuestions'), align: 'center', width: '110px' },
      { key: 'isActive', label: this.translate.instant('ADMIN.docs.interviews.colStatus'), align: 'center', width: '110px', sortable: true },
      rowMenuColumn(),
    ];
  });

  readonly tableConfig = computed<TableConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    // A seed read once by the table — tracking it would rebuild the config on every header click.
    const sort = untracked(this.sort);
    return {
    showHeader: false,
    hoverable: true,
    loading: this.loading(),
    emptyMessage: this.translate.instant('ADMIN.docs.interviews.tableEmpty'),
    // Stable row identity: row heights are keyed by it, not by render index.
    rowId: (row: TableRow) => (row['_source'] as InterviewType).id,
    resizableColumns:  true,
    resizableRows:     true,
    columnPicker:      true,
    columnPickerLabel: t('REQUESTS.TABLE.COLUMN_PICKER'),
    showReset:         true,
    resetLabel:        t('REQUESTS.TABLE.RESET'),
    sortLabel:         t('REQUESTS.TABLE.SORT_BY'),
    // Rows are one client-side page; this component sorts the whole list (sortByColumn).
    manualSort:        true,
    ...(sort ? { defaultSort: sort } : {}),
    };
  });

  /** Actions de ligne, regroupées dans le menu ⋮ de la colonne `_actions`. */
  readonly rowActions = computed<TableAction[]>(() => {
    this.translate.currentLang();
    return [
      {
        id: 'edit', icon: 'edit',
        tooltip: this.translate.instant('ADMIN.docs.interviews.edit'),
        onClick: (row: TableRow) => this.openEdit(row['_source'] as InterviewType),
      },
      {
        id: 'questions', icon: 'quiz',
        tooltip: this.translate.instant('ADMIN.docs.interviews.questions.MANAGE'),
        onClick: (row: TableRow) => this.openQuestions(row['_source'] as InterviewType),
      },
      {
        id: 'deactivate', icon: 'toggle_on',
        tooltip: this.translate.instant('ADMIN.docs.interviews.deactivate'),
        hidden: (row: TableRow) => !(row['_source'] as InterviewType).isActive,
        onClick: (row: TableRow) => this.toggleActive(row['_source'] as InterviewType),
      },
      {
        id: 'activate', icon: 'toggle_off',
        tooltip: this.translate.instant('ADMIN.docs.interviews.activate'),
        hidden: (row: TableRow) => (row['_source'] as InterviewType).isActive,
        onClick: (row: TableRow) => this.toggleActive(row['_source'] as InterviewType),
      },
    ];
  });

  readonly rows = computed<TableRow[]>(() =>
    this.pagedTypes().map(t => ({
      orderIndex: t.orderIndex,
      paysId: t.paysId,
      name: t.name,
      nameEn: t.nameEn,
      description: t.description,
      questionCount: this.questionCounts()[t.id] ?? 0,
      isActive: t.isActive,
      _source: t,
    })),
  );

  // ── Questionnaire (V135) ───────────────────────────────────────────────────
  /** typeId → active question count. */
  readonly questionCounts = signal<Record<number, number>>({});
  /** The type whose questionnaire the modal is showing. */
  readonly questionsTarget = signal<InterviewType | null>(null);
  questionsTpl = viewChild.required<TemplateRef<unknown>>('questionsTpl');

  /** Un appel par pays affiché (le back ne lit qu'un pays), fusionnés : les ids de type sont uniques. */
  loadCounts(): void {
    const ids = this.viewPaysIds();
    if (!ids.length) { this.questionCounts.set({}); return; }
    forkJoin(ids.map(p => this.svc.getQuestionCounts(p).pipe(catchError(() => of({} as Record<number, number>)))))
      .subscribe(all => this.questionCounts.set(Object.assign({}, ...all.map(c => c ?? {}))));
  }

  openQuestions(t: InterviewType): void {
    this.questionsTarget.set(t);
    const ref = this.modal.open({
      title: this.translate.instant('ADMIN.docs.interviews.questions.TITLE'),
      subtitle: interviewTypeLabel(t.name, t.nameEn, this.translate.currentLang()),
      icon: 'quiz',
      body: this.questionsTpl(),
      size: 'lg',
      closeOnBackdrop: false,
      resizable: true,
      maximizable: true,
      minWidth: '360px',
    });
    // Unmount the manager once closed, so the next type opens on a fresh one.
    const destroy = ref._destroy.bind(ref);
    ref._destroy = () => { destroy(); this.questionsTarget.set(null); };
  }

  /** Premier chargement déjà fait — le tout premier garde la page restaurée par `memory`. */
  private loadedOnce = false;

  /** Jeton du dernier chargement : une réponse d'une ancienne sélection de pays est ignorée. */
  private loadSeq = 0;

  /**
   * Un appel par pays affiché, fusionnés et rangés par pays (ordre des drapeaux) puis par ordre.
   * Un pays refusé (hors périmètre) ne bloque pas les autres : il ne donne aucun type.
   */
  private load(): void {
    const ids = this.viewPaysIds();
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.error.set(null);
    if (this.loadedOnce) this.currentPage.set(0);
    this.loadedOnce = true;
    if (!ids.length) { this.types.set([]); this.loading.set(false); return; }
    let failed = 0;
    forkJoin(ids.map(p => this.svc.getTypes(p).pipe(
      catchError(() => { failed++; return of([] as InterviewType[]); }),
    ))).subscribe({
      next:  lists => {
        if (seq !== this.loadSeq) return;
        if (failed === ids.length) {
          this.error.set(this.translate.instant('ADMIN.docs.interviews.loadError'));
        }
        const rank = new Map(ids.map((p, i) => [p, i] as const));
        const t = lists.flat().sort((a, b) =>
          ((rank.get(a.paysId) ?? 0) - (rank.get(b.paysId) ?? 0)) || (a.orderIndex - b.orderIndex));
        this.types.set(t); this.loading.set(false);
        // Page restaurée au-delà de la liste rechargée → dernière page existante.
        const last = Math.max(0, this.totalPages() - 1);
        if (this.currentPage() > last) this.currentPage.set(last);
      },
      error: () => { this.error.set(this.translate.instant('ADMIN.docs.interviews.loadError')); this.loading.set(false); },
    });
  }

  openAdd(): void {
    const pays = this.mainPaysId();
    const maxOrder = this.types().filter(t => pays == null || t.paysId === pays)
      .reduce((m, t) => Math.max(m, t.orderIndex), 0);
    this.editTarget.set(null);
    this.formPaysId.set(pays != null ? String(pays) : '');
    this.form = { name: '', nameEn: '', description: '', orderIndex: maxOrder + 1 };
    this.modalError.set(null);
    this.openModal(this.translate.instant('ADMIN.docs.interviews.newTypeTitle'));
  }

  openEdit(t: InterviewType): void {
    this.editTarget.set(t);
    this.form = { name: t.name, nameEn: t.nameEn ?? '', description: t.description ?? '', orderIndex: t.orderIndex };
    this.modalError.set(null);
    this.openModal(this.translate.instant('ADMIN.docs.interviews.editTitle'));
  }

  private openModal(title: string): void {
    this.modalRef = this.modal.open({ title, body: this.bodyTpl(), closeOnBackdrop: false, minWidth: '360px', minHeight: '260px', resizable: true, maximizable: true });
  }

  cancel(): void {
    this.modalRef?.close();
  }

  save(): void {
    if (!this.form.name.trim()) { this.modalError.set(this.translate.instant('ADMIN.docs.interviews.nameRequired')); return; }
    const target = this.editTarget();
    const createPays = Number(this.formPaysId()) || this.mainPaysId();
    if (!target && createPays == null) { this.modalError.set(this.translate.instant('ADMIN.docs.interviews.saveError')); return; }
    this.saving.set(true);
    this.modalError.set(null);

    const dto = {
      name: this.form.name.trim(),
      // Chaîne vide (et non undefined) pour qu'une modification puisse effacer le libellé.
      nameEn: this.form.nameEn.trim(),
      description: this.form.description.trim() || undefined,
      orderIndex: this.form.orderIndex,
    };

    const obs = target
      ? this.svc.updateType(target.id, dto)
      : this.svc.createType({ paysId: createPays!, ...dto });

    obs.subscribe({
      next:  () => { this.saving.set(false); this.modalRef?.close(); this.load(); this.loadCounts(); },
      error: err => {
        this.saving.set(false);
        this.modalError.set(err?.error?.detail ?? this.translate.instant('ADMIN.docs.interviews.saveError'));
      },
    });
  }

  toggleActive(t: InterviewType): void {
    this.error.set(null);
    const obs = t.isActive ? this.svc.deactivateType(t.id) : this.svc.activateType(t.id);
    obs.subscribe({
      next:  updated => this.types.update(list => list.map(x => x.id === updated.id ? updated : x)),
      error: err     => this.error.set(err?.error?.detail ?? this.translate.instant('ADMIN.docs.interviews.toggleError')),
    });
  }
}
