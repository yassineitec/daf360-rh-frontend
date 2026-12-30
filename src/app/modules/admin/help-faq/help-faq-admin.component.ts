import { Component, TemplateRef, computed, inject, signal, untracked, viewChild } from '@angular/core';
import {
  ButtonComponent, CheckboxComponent, DafCellDirective, DataTableComponent, FilterField, FilterResult,
  FormFieldComponent, ModalRef, SearchToolbarFilterConfig, ModalService, PaginationComponent, SearchToolbarComponent, SelectComponent, SelectOption,
  SortDirection, StatusBadgeComponent, TabItem, TableAction, TableColumn, TableConfig, TableRow, TabsComponent,
} from '@khalilrebhiitec/daf360';
import { RowActionsMenuComponent, rowMenuColumn } from '../../../shared/row-actions-menu.component';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { GUIDE_PAGES } from '../../../shared/guide/guide-pages';
import { TableSort, searchRows, sortByColumn, toTableSort } from '../../../shared/table-sort.utils';
import { rememberAdminState } from '../admin-section-state';
import { HelpFaqCustomService } from '../../../shared/guide/help-faq-custom.service';
import { HelpFaqEntry, HelpFaqService, SaveHelpFaqRequest } from './help-faq.service';

const PAGE_SIZE = 8;

type Lang = 'fr' | 'en' | 'ar';

/**
 * Admin › Assistant & FAQ — the questions and answers HR administrators add themselves, on
 * top of the FAQ shipped with the app, for a given page (the same pages as « Aide &
 * guides »). French is required; English and Arabic are optional (the screens fall back to
 * French). A question is published (shown) or not; it can be edited, unpublished or deleted.
 *
 * Company-wide: no pays picker effect. Writes need RH_ADMIN_HELP_FAQ (backend `HelpFaqService`, review RH-050).
 */
@Component({
  selector: 'app-help-faq-admin',
  standalone: true,
  imports: [
    ButtonComponent, CheckboxComponent, DafCellDirective, DataTableComponent, FormFieldComponent,
    PaginationComponent, SearchToolbarComponent, SelectComponent, StatusBadgeComponent, TabsComponent,
    TranslatePipe, RowActionsMenuComponent,
  ],
  template: `
    <div class="hfa-wrap">
      <div class="hfa-header">
        <div>
          <h2 class="hfa-title">{{ 'ADMIN.helpFaq.title' | translate }}</h2>
          <p class="hfa-sub">{{ 'ADMIN.helpFaq.subtitle' | translate:{ count: entries().length } }}</p>
        </div>
        <daf-button
          [label]="'ADMIN.helpFaq.new' | translate"
          variant="teal"
          [options]="{ iconStart: 'add' }"
          (onClick)="openAdd()" />
      </div>

      <daf-search-toolbar class="mb-4 block"
        [placeholder]="'ADMIN.helpFaq.search' | translate"
        [value]="searchQuery()"
        [debounce]="200"
        (valueChange)="onSearch($event)"
        [filterFields]="filterFields()"
        [filterConfig]="filterConfig()"
        (filterApply)="applyFilters($event)"
        [table]="table() ?? null" />

      @if (error()) {
        <div class="hfa-error">{{ error() }}</div>
      }

      <!-- Add / edit form, projected into the library modal. -->
      <ng-template #bodyTpl>
        <div class="flex flex-col gap-4">
          <daf-select
            [options]="pageOptions()"
            [selected]="form.pageKey ? [form.pageKey] : []"
            [config]="{ label: ('ADMIN.helpFaq.pageLabel' | translate), searchable: true, fullWidth: true }"
            (selectedChange)="form.pageKey = $event[0] || ''" />

          <daf-tabs
            variant="pill"
            [tabs]="langTabs()"
            [active]="lang()"
            (activeChange)="lang.set($any($event))"
            [scrollControls]="false"
            [tabsLabel]="'ADMIN.helpFaq.languages' | translate"
            idPrefix="hfa-lang" />

          <!-- One pair of fields per language; Arabic is typed right-to-left. -->
          @switch (lang()) {
            @case ('fr') {
              <daf-form-field
                [options]="{ label: ('ADMIN.helpFaq.question' | translate) + ' *', maxLength: 300, fullWidth: true,
                             placeholder: ('ADMIN.helpFaq.questionPh' | translate) }"
                [value]="form.questionFr" (valueChange)="form.questionFr = $any($event) ?? ''" />
              <daf-form-field
                [options]="{ label: ('ADMIN.helpFaq.answer' | translate) + ' *', type: 'textarea', rows: 5, maxLength: 2000, fullWidth: true,
                             placeholder: ('ADMIN.helpFaq.answerPh' | translate) }"
                [value]="form.answerFr" (valueChange)="form.answerFr = $any($event) ?? ''" />
            }
            @case ('en') {
              <p class="hfa-hint">{{ 'ADMIN.helpFaq.optionalLang' | translate }}</p>
              <daf-form-field
                [options]="{ label: ('ADMIN.helpFaq.question' | translate), maxLength: 300, fullWidth: true }"
                [value]="form.questionEn" (valueChange)="form.questionEn = $any($event) ?? ''" />
              <daf-form-field
                [options]="{ label: ('ADMIN.helpFaq.answer' | translate), type: 'textarea', rows: 5, maxLength: 2000, fullWidth: true }"
                [value]="form.answerEn" (valueChange)="form.answerEn = $any($event) ?? ''" />
            }
            @case ('ar') {
              <p class="hfa-hint">{{ 'ADMIN.helpFaq.optionalLang' | translate }}</p>
              <div dir="rtl" class="flex flex-col gap-4">
                <daf-form-field
                  [options]="{ label: ('ADMIN.helpFaq.question' | translate), maxLength: 300, fullWidth: true }"
                  [value]="form.questionAr" (valueChange)="form.questionAr = $any($event) ?? ''" />
                <daf-form-field
                  [options]="{ label: ('ADMIN.helpFaq.answer' | translate), type: 'textarea', rows: 5, maxLength: 2000, fullWidth: true }"
                  [value]="form.answerAr" (valueChange)="form.answerAr = $any($event) ?? ''" />
              </div>
            }
          }

          <div class="hfa-row">
            <daf-form-field class="hfa-order"
              [options]="{ label: ('ADMIN.helpFaq.order' | translate), type: 'number', fullWidth: true }"
              [value]="form.orderIndex"
              (valueChange)="form.orderIndex = $event === null || $event === '' ? 0 : +$event" />
            <daf-checkbox
              [options]="{ label: ('ADMIN.helpFaq.publish' | translate) }"
              [checked]="form.isActive"
              (checkedChange)="form.isActive = $event" />
          </div>
        </div>

        @if (modalError()) {
          <p class="hfa-field-error">{{ modalError() }}</p>
        }
        <div class="hfa-modal-footer">
          <daf-button [label]="'ADMIN.helpFaq.cancel' | translate" variant="secondary" (onClick)="modalRef?.close()" />
          <daf-button
            [label]="(saving() ? 'ADMIN.helpFaq.saving' : 'ADMIN.helpFaq.save') | translate"
            variant="teal"
            [options]="{ disabled: saving(), loading: saving() }"
            (onClick)="save()" />
        </div>
      </ng-template>

      <!-- Delete confirmation. -->
      <ng-template #deleteTpl>
        <p class="text-body-md text-on-surface">{{ 'ADMIN.helpFaq.deleteBody' | translate:{ question: deleteTarget()?.questionFr ?? '' } }}</p>
        <div class="hfa-modal-footer">
          <daf-button [label]="'ADMIN.helpFaq.cancel' | translate" variant="secondary" (onClick)="modalRef?.close()" />
          <daf-button [label]="'ADMIN.helpFaq.delete' | translate" variant="danger"
                      [options]="{ iconStart: 'delete' }" (onClick)="confirmDelete()" />
        </div>
      </ng-template>

      @if (entries().length === 0 && !loading()) {
        <p class="hfa-empty">{{ 'ADMIN.helpFaq.empty' | translate }}</p>
      } @else {
        <div class="table-scroll">
          <daf-data-table #table [columns]="columns()" [rows]="rows()" [config]="tableConfig()"
                          (sortChange)="onSortChange($event.key, $event.dir)"
                          (resetClick)="onSortChange('', null)">
            <ng-template dafCell="question" let-row>
              <div class="hfa-q">{{ row['question'] }}</div>
              <div class="hfa-a">{{ row['answer'] }}</div>
            </ng-template>
            <ng-template dafCell="questionEn" let-row>
              @if (row['questionEn']) {
                <div class="hfa-q">{{ row['questionEn'] }}</div>
                <div class="hfa-a">{{ row['answerEn'] }}</div>
              } @else {
                <span class="hfa-missing">{{ 'ADMIN.helpFaq.notTranslated' | translate }}</span>
              }
            </ng-template>
            <ng-template dafCell="langs" let-row>
              <div class="flex flex-wrap gap-1">
                @for (l of row['langs']; track l) {
                  <daf-badge [label]="l" [options]="{ variant: 'neutral', size: 'sm' }" />
                }
              </div>
            </ng-template>
            <ng-template dafCell="isActive" let-row>
              <daf-badge
                [label]="(row['isActive'] ? 'ADMIN.helpFaq.published' : 'ADMIN.helpFaq.unpublished') | translate"
                [options]="{ variant: row['isActive'] ? 'success' : 'neutral', size: 'sm' }" />
            </ng-template>
            <ng-template dafCell="_actions" let-row>
              <rh-row-actions [actions]="rowActions()" [row]="row" />
            </ng-template>
          </daf-data-table>
        </div>

        @if (filtered().length > 0) {
          <div class="hfa-footer">
            <span class="hfa-count"><strong>{{ filtered().length }}</strong> {{ 'ADMIN.helpFaq.word' | translate }}</span>
            @if (totalPages() > 1) {
              <daf-pagination [currentPage]="currentPage()" [totalPages]="totalPages()"
                              [totalElements]="filtered().length" (pageChange)="currentPage.set($event)" />
            }
          </div>
        }
      }
    </div>
  `,
  styles: [`
    .hfa-wrap   { width:100% }
    .hfa-header { display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:20px }
    .hfa-title  { font-size:var(--text-headline-md);font-weight:600;color:var(--color-on-surface);margin:0 }
    .hfa-sub    { font-size:var(--text-body-sm);color:var(--color-on-surface-variant);margin:3px 0 0 }
    .hfa-hint   { font-size:var(--text-body-sm);color:var(--color-on-surface-variant);margin:0 }
    .hfa-row    { display:flex; align-items:flex-end; gap:16px; flex-wrap:wrap }
    .hfa-order  { display:block; width:120px }
    .hfa-field-error { font-size:var(--text-body-sm);color:var(--color-danger);margin:8px 0 0 }
    .hfa-modal-footer { display:flex;justify-content:flex-end;gap:12px;margin-top:16px;padding-top:16px;border-top:1px solid var(--color-outline-variant) }
    .hfa-error  { background:var(--color-error-container);border-radius:8px;padding:10px 14px;font-size:var(--text-body-sm);color:var(--color-on-error-container);margin-bottom:14px }
    .hfa-q      { font-size:var(--text-body-sm);font-weight:600;color:var(--color-on-surface) }
    .hfa-a      { font-size:var(--text-body-sm);color:var(--color-on-surface-variant);margin-top:2px;
                  display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden }
    .hfa-missing { font-size:var(--text-body-sm);font-style:italic;color:var(--color-outline) }
    .hfa-empty  { font-size:var(--text-body-sm);color:var(--color-outline);text-align:center;padding:24px }
    .hfa-footer { display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:12px }
    .hfa-count  { font-size:var(--text-body-sm);color:var(--color-on-surface-variant) }
    .table-scroll { overflow-x:auto }
  `],
})
export class HelpFaqAdminComponent {
  private readonly svc       = inject(HelpFaqService);
  /** The assistant's copy of the published questions: refreshed after each change. */
  private readonly assistant = inject(HelpFaqCustomService);
  private readonly translate = inject(TranslateService);
  private readonly modal     = inject(ModalService);
  modalRef?: ModalRef;
  private readonly bodyTpl   = viewChild.required<TemplateRef<unknown>>('bodyTpl');
  private readonly deleteTpl = viewChild.required<TemplateRef<unknown>>('deleteTpl');
  readonly table = viewChild<DataTableComponent>('table');

  readonly entries    = signal<HelpFaqEntry[]>([]);
  readonly loading    = signal(false);
  readonly error      = signal<string | null>(null);
  readonly saving     = signal(false);
  readonly modalError = signal<string | null>(null);
  readonly editTarget   = signal<HelpFaqEntry | null>(null);
  readonly deleteTarget = signal<HelpFaqEntry | null>(null);
  /** Language tab of the form. */
  readonly lang = signal<Lang>('fr');

  form: SaveHelpFaqRequest = emptyForm();

  readonly currentPage = signal(0);
  readonly sort        = signal<TableSort | null>(null);
  readonly searchQuery = signal('');
  /** Pages cochées ([] = toutes les pages). */
  readonly pageFilter  = signal<string[]>([]);

  private readonly memory = rememberAdminState('help-faq', {
    currentPage: this.currentPage, sort: this.sort, searchQuery: this.searchQuery, pageFilter: this.pageFilter,
  });

  constructor() { this.load(); }

  /** Page label by guide key — the same pages as « Aide & guides ». */
  private readonly pageLabels = computed(() => {
    this.translate.currentLang();
    return new Map(GUIDE_PAGES.map(p => [p.guideKey, this.translate.instant(p.labelKey) as string]));
  });

  pageLabel(key: string): string {
    return this.pageLabels().get(key) ?? key;
  }

  readonly pageOptions = computed<SelectOption[]>(() =>
    GUIDE_PAGES.map(p => ({ value: p.guideKey, label: this.pageLabel(p.guideKey), icon: p.icon }))
      .sort((a, b) => a.label.localeCompare(b.label)));


  readonly langTabs = computed<TabItem[]>(() => {
    this.translate.currentLang();
    return [
      { id: 'fr', label: 'Français *' },
      { id: 'en', label: 'English' },
      // Arabe masqué pour l'instant : décommenter pour le réafficher dans le formulaire.
      // { id: 'ar', label: 'العربية' },
    ];
  });

  onSearch(value: string): void {
    if (value === this.searchQuery()) return;
    this.searchQuery.set(value);
    this.currentPage.set(0);
  }

  /** « Filtres » button of the toolbar: the page only. */
  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k) as string;
    return [{
      name: 'page',
      label: t('ADMIN.helpFaq.page'),
      type: 'multiselect',
      searchable: true,
      placeholder: t('ADMIN.helpFaq.allPages'),
      options: this.pageOptions().map(o => ({ value: String(o.value), label: o.label })),
    }];
  });

  /** `daf-filter` reads `initialValues` once — the remembered pages are restored before. */
  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k) as string;
    return {
      title:        t('ADMIN.helpFaq.filters.title'),
      applyLabel:   t('ADMIN.helpFaq.filters.apply'),
      cancelLabel:  t('ADMIN.helpFaq.cancel'),
      resetLabel:   t('ADMIN.helpFaq.filters.reset'),
      triggerLabel: t('ADMIN.helpFaq.filters.trigger'),
      align:        'right',
      initialValues: { page: untracked(this.pageFilter) },
    };
  });

  applyFilters(result: FilterResult): void {
    const v = result['page'];
    // Un multiselect renvoie un tableau, parfois une chaîne seule.
    this.pageFilter.set((Array.isArray(v) ? v : [v]).filter((x): x is string => typeof x === 'string' && x !== ''));
    this.currentPage.set(0);
  }

  readonly filtered = computed(() => {
    const page = this.pageFilter();
    const list = page.length ? this.entries().filter(e => page.includes(e.pageKey)) : this.entries();
    return searchRows(list, this.searchQuery(), e => [
      this.pageLabel(e.pageKey), e.questionFr, e.answerFr, e.questionEn, e.answerEn, e.questionAr, e.answerAr,
    ]);
  });

  readonly totalPages = computed(() => Math.ceil(this.filtered().length / PAGE_SIZE));

  private readonly paged = computed(() => {
    const start = this.currentPage() * PAGE_SIZE;
    return sortByColumn(this.filtered(), this.sort(), {
      page:     e => this.pageLabel(e.pageKey),
      question: e => e.questionFr,
      questionEn: e => e.questionEn ?? '',
      order:    e => e.orderIndex,
      isActive: e => (e.isActive ? 1 : 0),
    }).slice(start, start + PAGE_SIZE);
  });

  onSortChange(key: string, dir: SortDirection): void {
    this.sort.set(toTableSort(key, dir));
    this.currentPage.set(0);
  }

  readonly columns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k) as string;
    return [
      { key: 'page',     label: t('ADMIN.helpFaq.colPage'), width: '180px', sortable: true },
      { key: 'question', label: t('ADMIN.helpFaq.colQuestion'), sortable: true },
      { key: 'questionEn', label: t('ADMIN.helpFaq.colQuestionEn'), sortable: true },
      { key: 'langs',    label: t('ADMIN.helpFaq.colLangs'), width: '120px' },
      { key: 'order',    label: t('ADMIN.helpFaq.colOrder'), align: 'center', width: '80px', sortable: true },
      { key: 'isActive', label: t('ADMIN.helpFaq.colStatus'), align: 'center', width: '120px', sortable: true },
      rowMenuColumn(),
    ];
  });

  readonly tableConfig = computed<TableConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k) as string;
    const sort = untracked(this.sort);
    const src = (row: TableRow) => row['_source'] as HelpFaqEntry;
    return {
      showHeader: false,
      hoverable: true,
      loading: this.loading(),
      emptyMessage: t('ADMIN.helpFaq.noMatch'),
      rowId: (row: TableRow) => src(row).id,
      resizableColumns: true,
      columnPicker: true,
      columnPickerLabel: t('REQUESTS.TABLE.COLUMN_PICKER'),
      showReset: true,
      resetLabel: t('REQUESTS.TABLE.RESET'),
      sortLabel: t('REQUESTS.TABLE.SORT_BY'),
      manualSort: true,
      ...(sort ? { defaultSort: sort } : {}),
    };
  });

  /** Actions de ligne, regroupées dans le menu ⋮ de la colonne `_actions`. */
  readonly rowActions = computed<TableAction[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k) as string;
    const src = (row: TableRow) => row['_source'] as HelpFaqEntry;
    return [
      { id: 'edit', icon: 'edit', tooltip: t('ADMIN.helpFaq.edit'), onClick: (row: TableRow) => this.openEdit(src(row)) },
      { id: 'unpublish', icon: 'toggle_on', tooltip: t('ADMIN.helpFaq.unpublish'),
        hidden: (row: TableRow) => !src(row).isActive, onClick: (row: TableRow) => this.toggle(src(row)) },
      { id: 'publish', icon: 'toggle_off', tooltip: t('ADMIN.helpFaq.publishAction'),
        hidden: (row: TableRow) => src(row).isActive, onClick: (row: TableRow) => this.toggle(src(row)) },
      { id: 'delete', icon: 'delete', tooltip: t('ADMIN.helpFaq.delete'), variant: 'danger', onClick: (row: TableRow) => this.askDelete(src(row)) },
    ];
  });

  readonly rows = computed<TableRow[]>(() =>
    this.paged().map(e => ({
      page: this.pageLabel(e.pageKey),
      question: e.questionFr,
      answer: e.answerFr,
      questionEn: e.questionEn && e.answerEn ? e.questionEn : '',
      answerEn: e.answerEn ?? '',
      langs: ['FR', ...(e.questionEn && e.answerEn ? ['EN'] : []), ...(e.questionAr && e.answerAr ? ['AR'] : [])],
      order: e.orderIndex,
      isActive: e.isActive,
      _source: e,
    })));

  private loadedOnce = false;

  private load(): void {
    this.loading.set(true);
    if (this.loadedOnce) this.currentPage.set(0);
    this.loadedOnce = true;
    this.svc.list().subscribe({
      next: list => {
        this.entries.set(list);
        this.loading.set(false);
        const last = Math.max(0, this.totalPages() - 1);
        if (this.currentPage() > last) this.currentPage.set(last);
      },
      error: () => { this.error.set(this.translate.instant('ADMIN.helpFaq.loadError')); this.loading.set(false); },
    });
  }

  openAdd(): void {
    // Une seule page cochée : elle est proposée et l'ordre suit ses questions ; sinon comme « toutes ».
    const filter = this.pageFilter();
    const page = filter.length === 1 ? filter[0] : '';
    const max = this.entries().filter(e => !page || e.pageKey === page).reduce((m, e) => Math.max(m, e.orderIndex), 0);
    this.editTarget.set(null);
    this.form = { ...emptyForm(), pageKey: page, orderIndex: max + 1 };
    this.openForm(this.translate.instant('ADMIN.helpFaq.newTitle'));
  }

  openEdit(e: HelpFaqEntry): void {
    this.editTarget.set(e);
    this.form = {
      pageKey: e.pageKey, questionFr: e.questionFr, answerFr: e.answerFr,
      questionEn: e.questionEn ?? '', answerEn: e.answerEn ?? '',
      questionAr: e.questionAr ?? '', answerAr: e.answerAr ?? '',
      orderIndex: e.orderIndex, isActive: e.isActive,
    };
    this.openForm(this.translate.instant('ADMIN.helpFaq.editTitle'));
  }

  private openForm(title: string): void {
    this.lang.set('fr');
    this.modalError.set(null);
    this.modalRef = this.modal.open({
      title, icon: 'smart_toy', body: this.bodyTpl(), width: '720px',
      closeOnBackdrop: false, resizable: true, maximizable: true,
    });
  }

  save(): void {
    const f = this.form;
    const t = (k: string) => this.translate.instant(k) as string;
    if (!f.pageKey) { this.modalError.set(t('ADMIN.helpFaq.pageRequired')); return; }
    if (!f.questionFr.trim() || !f.answerFr.trim()) {
      this.lang.set('fr');
      this.modalError.set(t('ADMIN.helpFaq.frRequired'));
      return;
    }
    // A language is either complete (question AND answer) or empty: half a translation
    // would show an English question with the French answer.
    if (!!f.questionEn.trim() !== !!f.answerEn.trim()) { this.lang.set('en'); this.modalError.set(t('ADMIN.helpFaq.pairRequired')); return; }
    if (!!f.questionAr.trim() !== !!f.answerAr.trim()) { this.lang.set('ar'); this.modalError.set(t('ADMIN.helpFaq.pairRequired')); return; }

    this.saving.set(true);
    this.modalError.set(null);
    const target = this.editTarget();
    (target ? this.svc.update(target.id, f) : this.svc.create(f)).subscribe({
      next: () => { this.saving.set(false); this.modalRef?.close(); this.load(); this.assistant.reload(); },
      error: err => {
        this.saving.set(false);
        this.modalError.set(err?.error?.detail ?? t('ADMIN.helpFaq.saveError'));
      },
    });
  }

  toggle(e: HelpFaqEntry): void {
    this.error.set(null);
    this.svc.setActive(e.id, !e.isActive).subscribe({
      next: updated => {
        this.entries.update(list => list.map(x => (x.id === updated.id ? updated : x)));
        this.assistant.reload();
      },
      error: err => this.error.set(err?.error?.detail ?? this.translate.instant('ADMIN.helpFaq.saveError')),
    });
  }

  askDelete(e: HelpFaqEntry): void {
    this.deleteTarget.set(e);
    this.modalRef = this.modal.open({
      title: this.translate.instant('ADMIN.helpFaq.deleteTitle'), icon: 'delete', size: 'sm', body: this.deleteTpl(),
    });
  }

  confirmDelete(): void {
    const e = this.deleteTarget();
    this.modalRef?.close();
    if (!e) return;
    this.svc.delete(e.id).subscribe({
      next: () => { this.load(); this.assistant.reload(); },
      error: err => this.error.set(err?.error?.detail ?? this.translate.instant('ADMIN.helpFaq.deleteError')),
    });
  }
}

function emptyForm(): SaveHelpFaqRequest {
  return { pageKey: '', questionFr: '', answerFr: '', questionEn: '', answerEn: '', questionAr: '', answerAr: '', orderIndex: 1, isActive: true };
}
