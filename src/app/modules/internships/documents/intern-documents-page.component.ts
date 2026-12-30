import { Component, computed, effect, inject, OnInit, signal, untracked, viewChild } from '@angular/core';
import { catchError, forkJoin, map, of, Subscription } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  ButtonComponent, FilterField, FilterResult, MetricCardComponent, PageComponent, PageHeaderComponent,
  PaginationComponent, SearchToolbarComponent, SearchToolbarFilterConfig,
} from '@khalilrebhiitec/daf360';

import { rememberPageState } from '../../../core/page-state';
import { injectHeaderPays } from '../../../core/header-pays';
import { UserStore } from '../../../core/user.store';
import { NotificationService } from '../../../core/notification.service';
import { ConfigurableListService } from '../../../core/lists/configurable-list.service';
import { ListValue } from '../../../core/lists/configurable-list.model';
import { PageGuideComponent } from '../../../shared/guide/page-guide.component';
import { GuideStep } from '../../../shared/guide/page-guide.types';
import { NoticeComponent } from '../../../shared/notice.component';
import { InternshipService } from '../internship.service';
import { InternDocument, InternListRow, Internship } from '../internship.model';
import { INTERN_PERMS } from '../internship-access';
import { errorMessage, fullName, many, manyIds } from '../internship-display';
import { InternDocumentsPanelComponent } from '../dossier/intern-documents-panel.component';
import { DocumentUploadModalComponent } from './document-upload-modal.component';

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];
/** `INTERN_DOCUMENT_TYPE` value counted by the « Conventions » indicator. */
const AGREEMENT_CODE = 'AGREEMENT';

const GUIDE_STEPS: GuideStep[] = [
  { icon: 'folder_open', titleKey: 'INTERNSHIPS_GUIDE.DOCUMENTS.WELCOME.TITLE', textKey: 'INTERNSHIPS_GUIDE.DOCUMENTS.WELCOME.TEXT' },
  { icon: 'insights', titleKey: 'INTERNSHIPS_GUIDE.DOCUMENTS.KPIS.TITLE', textKey: 'INTERNSHIPS_GUIDE.DOCUMENTS.KPIS.TEXT', target: 'kpis' },
  { icon: 'search', titleKey: 'INTERNSHIPS_GUIDE.DOCUMENTS.TOOLBAR.TITLE', textKey: 'INTERNSHIPS_GUIDE.DOCUMENTS.TOOLBAR.TEXT', target: 'toolbar' },
  { icon: 'table_rows', titleKey: 'INTERNSHIPS_GUIDE.DOCUMENTS.ITEMS.TITLE', textKey: 'INTERNSHIPS_GUIDE.DOCUMENTS.ITEMS.TEXT', target: 'items' },
  { icon: 'upload_file', titleKey: 'INTERNSHIPS_GUIDE.DOCUMENTS.ADD.TITLE', textKey: 'INTERNSHIPS_GUIDE.DOCUMENTS.ADD.TEXT', target: 'header' },
];

/**
 * `/rh/stages/documents` — « Documents et conventions » (§4.3), canonical page shape: header,
 * 4 indicators (computed on the documents listed), search toolbar
 * (type, intern, internship of that intern), lib table, pagination. Every document of the
 * scope (navbar flags). Add (choosing the intern), view, download, delete
 * (RH_DELETE_INTERN_DOCUMENTS, never on an archived dossier, confirmed in the lib modal).
 */
@Component({
  selector: 'rh-intern-documents-page',
  standalone: true,
  imports: [
    PageComponent, PageHeaderComponent, ButtonComponent, MetricCardComponent, SearchToolbarComponent, PaginationComponent,
    InternDocumentsPanelComponent, DocumentUploadModalComponent, TranslatePipe, PageGuideComponent, NoticeComponent,
  ],
  template: `
    <daf-page [loading]="firstLoad()" [kpis]="4">
      <daf-page-header data-guide="header"
        [title]="'INTERNSHIPS.DOCUMENTS.TITLE' | translate"
        [subtitle]="'INTERNSHIPS.DOCUMENTS.SUBTITLE' | translate">
        @if (canManage()) {
          <daf-button pageActions
            [options]="{ variant: 'teal', iconStart: 'upload_file', label: ('INTERNSHIPS.DOCUMENTS.ADD' | translate) }"
            (onClick)="uploading.set(true)" />
        }
      </daf-page-header>

      <section data-guide="kpis" class="grid grid-cols-2 gap-2 sm:gap-6 lg:grid-cols-4">
        <daf-metric-card [label]="'INTERNSHIPS.DOCUMENTS.KPI_TOTAL' | translate" [value]="stats().total"
          [options]="{ icon: 'folder_open', iconColor: 'text-info', iconBg: 'bg-info/10' }" />
        <daf-metric-card [label]="'INTERNSHIPS.DOCUMENTS.KPI_AGREEMENTS' | translate" [value]="stats().agreements"
          [options]="{ icon: 'handshake', iconColor: 'text-success', iconBg: 'bg-success/10' }" />
        <daf-metric-card [label]="'INTERNSHIPS.DOCUMENTS.KPI_THIS_MONTH' | translate" [value]="stats().thisMonth"
          [options]="{ icon: 'calendar_month', iconColor: 'text-warning', iconBg: 'bg-warning/10' }" />
        <daf-metric-card [label]="'INTERNSHIPS.DOCUMENTS.KPI_INTERNS' | translate" [value]="stats().interns"
          [options]="{ icon: 'school', iconColor: 'text-outline', iconBg: 'bg-outline/10' }" />
      </section>

      <div data-guide="toolbar">
        <daf-search-toolbar
          [placeholder]="'INTERNSHIPS.DOCUMENTS.SEARCH' | translate"
          [value]="search()"
          [debounce]="300"
          (valueChange)="onSearch($event)"
          [filterFields]="filterFields()"
          [filterConfig]="filterConfig()"
          (filterApply)="applyFilters($event)"
          [table]="panel()?.table() ?? null" />
      </div>

      @if (error()) {
        <rh-notice tone="danger">{{ error() }}</rh-notice>
      }

      <div data-guide="items">
        <rh-intern-documents-panel
          [documents]="documents()"
          [page]="currentPage()"
          [pageSize]="pageSize()"
          (sortChanged)="currentPage.set(0)"
          [loading]="loading()"
          [showIntern]="true"
          [skeletonRows]="pageSize()"
          [archivedInternIds]="archivedIds()"
          [emptyMessage]="(filtered() ? 'INTERNSHIPS.DOCUMENTS.EMPTY_FILTERED' : 'INTERNSHIPS.DOCUMENTS.EMPTY') | translate"
          (changed)="load()" />
      </div>

      @if (totalPages() > 0) {
        <daf-pagination
          [currentPage]="currentPage()" [totalPages]="totalPages()" [totalElements]="documents().length"
          [pageSize]="pageSize()" [pageSizeOptions]="pageSizeOptions"
          (pageChange)="currentPage.set($event)"
          (pageSizeChange)="pageSize.set($event); currentPage.set(0)" />
      }
    </daf-page>

    <rh-document-upload-modal [open]="uploading()" (closed)="uploading.set(false)" (done)="onUploaded()" />
    <rh-page-guide storageKey="internships-documents" [steps]="guideSteps" />
  `,
})
export class InternDocumentsPageComponent implements OnInit {
  readonly guideSteps = GUIDE_STEPS;
  readonly panel = viewChild(InternDocumentsPanelComponent);

  private svc = inject(InternshipService);
  private lists = inject(ConfigurableListService);
  private userStore = inject(UserStore);
  private translate = inject(TranslateService);
  private notify = inject(NotificationService);

  readonly canManage = computed(() => this.userStore.permissions().includes(INTERN_PERMS.MANAGE));
  readonly headerPays = injectHeaderPays();

  readonly documents = signal<InternDocument[]>([]);
  readonly interns = signal<InternListRow[]>([]);
  readonly types = signal<ListValue[]>([]);
  readonly internInternships = signal<Internship[]>([]);
  readonly firstLoad = signal(true);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly uploading = signal(false);

  readonly search = signal('');
  /** Multi-sélection (2026-12-29) : ids cochés, vide = tous. */
  readonly typeFilter = signal<string[]>([]);
  readonly internFilter = signal<string[]>([]);
  readonly internshipFilter = signal<number[]>([]);
  readonly currentPage = signal(0);
  readonly pageSize = signal(20);
  readonly pageSizeOptions = PAGE_SIZE_OPTIONS;

  private readonly memory = rememberPageState('internships.documents', {
    search: this.search, typeFilter: this.typeFilter, internFilter: this.internFilter,
    internshipFilter: this.internshipFilter, pageSize: this.pageSize,
  });

  private shownPays = this.headerPays();
  private readonly followHeaderPays = effect(() => {
    const pays = this.headerPays();
    untracked(() => {
      if (pays === this.shownPays) return;
      this.shownPays = pays;
      this.currentPage.set(0);
      this.load();
      this.loadInterns();
    });
  });

  ngOnInit(): void {
    // Un état mémorisé avant la multi-sélection porte une valeur seule (chaîne, nombre ou null).
    this.typeFilter.set(many(this.typeFilter()));
    this.internFilter.set(many(this.internFilter()));
    const saved: unknown = this.internshipFilter();
    this.internshipFilter.set(Array.isArray(saved) ? manyIds(saved.map(String))
      : typeof saved === 'number' && saved > 0 ? [saved] : []);
    this.load();
    this.loadInterns();
    this.lists.getListValues('INTERN_DOCUMENT_TYPE').pipe(catchError(() => of([] as ListValue[])))
      .subscribe(v => this.types.set(v));
    if (this.internFilter().length) this.loadInternInternships(this.internFilter());
  }

  /** Every intern of the scope, archived included (filter + read-only marking). */
  private loadInterns(): void {
    this.svc.list({ archived: true, paysId: this.headerPays() }).pipe(catchError(() => of([] as InternListRow[])))
      .subscribe(v => this.interns.set(v));
  }

  private sub?: Subscription;
  load(): void {
    if (!this.firstLoad()) this.loading.set(true);
    this.error.set(null);
    this.sub?.unsubscribe();
    this.sub = this.svc.documents({
      q: this.search(),
      typeIds: manyIds(this.typeFilter()),
      internIds: manyIds(this.internFilter()),
      internshipIds: this.internshipFilter(),
      paysId: this.headerPays(),
    }).subscribe({
      next: list => {
        this.documents.set(list);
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

  private internshipsSub?: Subscription;
  /** Les stages des stagiaires cochés (un dossier par stagiaire ; un dossier illisible n'apporte rien). */
  private loadInternInternships(ids: string[]): void {
    this.internshipsSub?.unsubscribe();
    this.internshipsSub = forkJoin(manyIds(ids).map(id => this.svc.get(id).pipe(
      map(d => d.internships), catchError(() => of([] as Internship[])))))
      .subscribe(lists => this.internInternships.set(lists.flat()));
  }

  readonly archivedIds = computed<ReadonlySet<number>>(() =>
    new Set(this.interns().filter(r => r.archived).map(r => r.internId)));

  readonly filtered = computed(() =>
    !!this.search().trim() || this.typeFilter().length > 0 || this.internFilter().length > 0
    || this.internshipFilter().length > 0);
  readonly totalPages = computed(() => Math.ceil(this.documents().length / this.pageSize()));

  /** Indicators over the documents listed (they follow the search and the filters). */
  readonly stats = computed(() => {
    const docs = this.documents();
    const agreementIds = new Set(this.types().filter(v => v.valueCode === AGREEMENT_CODE).map(v => v.id));
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    return {
      total: docs.length,
      agreements: docs.filter(d => agreementIds.has(d.typeId)).length,
      thisMonth: docs.filter(d => (d.uploadedAt ?? '').startsWith(month)).length,
      interns: new Set(docs.map(d => d.internId)).size,
    };
  });

  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const en = this.translate.currentLang() === 'en';
    const internships = this.internFilter().length ? this.internInternships() : [];
    return [
      { name: 'type', label: t('INTERNSHIPS.DOCUMENTS.FILTER_TYPE'), type: 'multiselect', placeholder: t('INTERNSHIPS.DOCUMENTS.ALL_TYPES'),
        options: this.types().map(v => ({ value: String(v.id), label: en ? (v.labelEn || v.labelFr) : (v.labelFr || v.labelEn) })) },
      { name: 'intern', label: t('INTERNSHIPS.DOCUMENTS.FILTER_INTERN'), type: 'multiselect', searchable: true,
        placeholder: t('INTERNSHIPS.DOCUMENTS.ALL_INTERNS'),
        options: this.interns().map(r => ({ value: String(r.internId), label: `${r.matricule} — ${fullName(r.firstName, r.lastName)}` })) },
      { name: 'internship', label: t('INTERNSHIPS.DOCUMENTS.FILTER_INTERNSHIP'), type: 'multiselect',
        placeholder: t('INTERNSHIPS.DOCUMENTS.ALL_INTERNSHIPS'),
        hint: this.internFilter().length ? undefined : t('INTERNSHIPS.DOCUMENTS.FILTER_INTERNSHIP_HINT'),
        options: internships.map(s => ({ value: String(s.id), label: `${s.reference} — ${s.subject}` })) },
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
        intern: [...this.internFilter()],
        internship: this.internshipFilter().map(String),
      },
    };
  });

  onSearch(value: string): void {
    if ((value ?? '') === this.search()) return;
    this.search.set(value ?? '');
    this.currentPage.set(0);
    this.load();
  }

  /**
   * The internship filter belongs to the chosen interns: another set of interns (or none) clears it
   * and loads their internships, offered the next time the panel opens.
   */
  applyFilters(result: FilterResult): void {
    const interns = many(result['intern']);
    const same = (a: string[], b: string[]) => a.length === b.length && a.every(x => b.includes(x));
    if (!same(interns, this.internFilter())) {
      this.internshipFilter.set([]);
      this.internInternships.set([]);
      this.internshipsSub?.unsubscribe();
      if (interns.length) this.loadInternInternships(interns);
    } else {
      this.internshipFilter.set(interns.length ? manyIds(result['internship']) : []);
    }
    this.typeFilter.set(many(result['type']));
    this.internFilter.set(interns);
    this.currentPage.set(0);
    this.load();
  }

  onUploaded(): void {
    this.uploading.set(false);
    this.notify.success(this.translate.instant('INTERNSHIPS.TOAST.DOC_ADDED'));
    this.load();
  }
}
