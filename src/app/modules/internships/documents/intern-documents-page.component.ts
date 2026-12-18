import { Component, computed, effect, inject, OnInit, signal, untracked } from '@angular/core';
import { catchError, of, Subscription } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  ButtonComponent, FilterField, FilterResult, PageComponent, PageHeaderComponent, PaginationComponent,
  SearchToolbarComponent, SearchToolbarFilterConfig, SelectComponent,
} from '@khalilrebhiitec/daf360';
import type { SelectOption } from '@khalilrebhiitec/daf360';

import { rememberPageState } from '../../../core/page-state';
import { injectHeaderPays } from '../../../core/header-pays';
import { UserStore } from '../../../core/user.store';
import { NotificationService } from '../../../core/notification.service';
import { ConfigurableListService } from '../../../core/lists/configurable-list.service';
import { ListValue } from '../../../core/lists/configurable-list.model';
import { PageGuideComponent } from '../../../shared/guide/page-guide.component';
import { GuideStep } from '../../../shared/guide/page-guide.types';
import { InternshipService } from '../internship.service';
import { InternDocument, InternListRow, Internship } from '../internship.model';
import { INTERN_PERMS } from '../internship-access';
import { errorMessage, fullName } from '../internship-display';
import { InternDocumentsPanelComponent } from '../dossier/intern-documents-panel.component';
import { DocumentUploadModalComponent } from './document-upload-modal.component';

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

const GUIDE_STEPS: GuideStep[] = [
  { icon: 'folder_open', titleKey: 'INTERNSHIPS_GUIDE.DOCUMENTS.WELCOME.TITLE', textKey: 'INTERNSHIPS_GUIDE.DOCUMENTS.WELCOME.TEXT' },
  { icon: 'search', titleKey: 'INTERNSHIPS_GUIDE.DOCUMENTS.TOOLBAR.TITLE', textKey: 'INTERNSHIPS_GUIDE.DOCUMENTS.TOOLBAR.TEXT', target: 'toolbar' },
  { icon: 'upload_file', titleKey: 'INTERNSHIPS_GUIDE.DOCUMENTS.ADD.TITLE', textKey: 'INTERNSHIPS_GUIDE.DOCUMENTS.ADD.TEXT', target: 'header' },
];

/**
 * `/rh/stages/documents` — « Documents et conventions » (§4.3): every document of the
 * scope (navbar flags), filtered by type, intern, internship and a search (name, matricule,
 * file name). Add (choosing the intern), view, download, delete (RH_DELETE_INTERN_DOCUMENTS,
 * never on an archived dossier).
 */
@Component({
  selector: 'rh-intern-documents-page',
  standalone: true,
  imports: [
    PageComponent, PageHeaderComponent, ButtonComponent, SearchToolbarComponent, SelectComponent, PaginationComponent,
    InternDocumentsPanelComponent, DocumentUploadModalComponent, TranslatePipe, PageGuideComponent,
  ],
  template: `
    <daf-page [loading]="firstLoad()" [kpis]="0">
      <daf-page-header data-guide="header"
        [title]="'INTERNSHIPS.DOCUMENTS.TITLE' | translate"
        [subtitle]="'INTERNSHIPS.DOCUMENTS.SUBTITLE' | translate">
        @if (canManage()) {
          <daf-button pageActions
            [options]="{ variant: 'teal', iconStart: 'upload_file', label: ('INTERNSHIPS.DOCUMENTS.ADD' | translate) }"
            (onClick)="uploading.set(true)" />
        }
      </daf-page-header>

      <div data-guide="toolbar" class="flex flex-col gap-3">
        <daf-search-toolbar
          [placeholder]="'INTERNSHIPS.DOCUMENTS.SEARCH' | translate"
          [value]="search()"
          [debounce]="300"
          (valueChange)="onSearch($event)"
          [filterFields]="filterFields()"
          [filterConfig]="filterConfig()"
          (filterApply)="applyFilters($event)" />
        @if (internFilter()) {
          <div class="max-w-md">
            <daf-select
              [options]="internshipOptions()"
              [config]="{ label: ('INTERNSHIPS.DOCUMENTS.FILTER_INTERNSHIP' | translate), placeholder: ('INTERNSHIPS.DOCUMENTS.ALL_INTERNSHIPS' | translate) }"
              [selected]="[internshipFilter() ? '' + internshipFilter() : '']"
              (selectedChange)="onInternship($event)" />
          </div>
        }
      </div>

      @if (error()) {
        <div class="flex items-center gap-2 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
          <span class="material-symbols-outlined text-[18px]">error</span>{{ error() }}
        </div>
      }

      <rh-intern-documents-panel
        [documents]="paged()"
        [loading]="loading()"
        [showIntern]="true"
        [archivedInternIds]="archivedIds()"
        [emptyMessage]="(filtered() ? 'INTERNSHIPS.DOCUMENTS.EMPTY_FILTERED' : 'INTERNSHIPS.DOCUMENTS.EMPTY') | translate"
        (changed)="load()" />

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
  readonly typeFilter = signal('');
  readonly internFilter = signal('');
  readonly internshipFilter = signal<number | null>(null);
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
    this.load();
    this.loadInterns();
    this.lists.getListValues('INTERN_DOCUMENT_TYPE').pipe(catchError(() => of([] as ListValue[])))
      .subscribe(v => this.types.set(v));
    if (this.internFilter()) this.loadInternInternships(Number(this.internFilter()));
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
      typeId: this.typeFilter() ? Number(this.typeFilter()) : null,
      internId: this.internFilter() ? Number(this.internFilter()) : null,
      internshipId: this.internshipFilter(),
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
  private loadInternInternships(id: number): void {
    this.internshipsSub?.unsubscribe();
    this.internshipsSub = this.svc.get(id).subscribe({ next: d => this.internInternships.set(d.internships), error: () => this.internInternships.set([]) });
  }

  readonly archivedIds = computed<ReadonlySet<number>>(() =>
    new Set(this.interns().filter(r => r.archived).map(r => r.internId)));

  readonly filtered = computed(() =>
    !!this.search().trim() || !!this.typeFilter() || !!this.internFilter() || !!this.internshipFilter());
  readonly totalPages = computed(() => Math.ceil(this.documents().length / this.pageSize()));
  readonly paged = computed(() => {
    const start = this.currentPage() * this.pageSize();
    return this.documents().slice(start, start + this.pageSize());
  });

  readonly internshipOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    return [
      { value: '', label: this.translate.instant('INTERNSHIPS.DOCUMENTS.ALL_INTERNSHIPS') },
      ...this.internInternships().map(s => ({ value: String(s.id), label: `${s.reference} — ${s.subject}` })),
    ];
  });

  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const en = this.translate.currentLang() === 'en';
    return [
      { name: 'type', label: t('INTERNSHIPS.DOCUMENTS.FILTER_TYPE'), type: 'select', placeholder: t('INTERNSHIPS.DOCUMENTS.ALL_TYPES'),
        options: this.types().map(v => ({ value: String(v.id), label: en ? (v.labelEn || v.labelFr) : (v.labelFr || v.labelEn) })) },
      { name: 'intern', label: t('INTERNSHIPS.DOCUMENTS.FILTER_INTERN'), type: 'select', searchable: true,
        placeholder: t('INTERNSHIPS.DOCUMENTS.ALL_INTERNS'),
        options: this.interns().map(r => ({ value: String(r.internId), label: `${r.matricule} — ${fullName(r.firstName, r.lastName)}` })) },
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
        intern: this.internFilter() ? [this.internFilter()] : [],
      },
    };
  });

  onSearch(value: string): void {
    if ((value ?? '') === this.search()) return;
    this.search.set(value ?? '');
    this.currentPage.set(0);
    this.load();
  }

  applyFilters(result: FilterResult): void {
    const str = (key: string) => {
      const v = result[key];
      return typeof v === 'string' ? v : Array.isArray(v) && typeof v[0] === 'string' ? v[0] as string : '';
    };
    const intern = str('intern');
    if (intern !== this.internFilter()) {
      this.internshipFilter.set(null);
      this.internInternships.set([]);
      this.internshipsSub?.unsubscribe();
      if (intern) this.loadInternInternships(Number(intern));
    }
    this.typeFilter.set(str('type'));
    this.internFilter.set(intern);
    this.currentPage.set(0);
    this.load();
  }

  onInternship(values: string[]): void {
    this.internshipFilter.set(values[0] ? Number(values[0]) : null);
    this.currentPage.set(0);
    this.load();
  }

  onUploaded(): void {
    this.uploading.set(false);
    this.notify.success(this.translate.instant('INTERNSHIPS.TOAST.DOC_ADDED'));
    this.load();
  }
}
