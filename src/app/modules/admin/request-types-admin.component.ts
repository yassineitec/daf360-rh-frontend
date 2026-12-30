import { Component, TemplateRef, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { catchError, of, tap } from 'rxjs';
import { injectAdminViewPays, loadPerPays } from './admin-view-pays';
import { AdminService }        from './admin.service';
import { UserStore }           from '../../core/user.store';
import { RequestAcceptanceAction, RequestTypeCatalog }  from './models/admin.model';
import { SpinnerComponent }    from '../../shared/spinner.component';
import {
  SelectComponent, SelectOption,
  FormFieldComponent,
  ButtonComponent,
  StatusBadgeComponent, DataTableComponent, DafCellDirective, SortDirection, TableAction,
  TableColumn, TableConfig, TableRow, PaginationComponent, ModalService, ModalRef,
  SearchToolbarComponent, SearchToolbarFilterConfig, FilterField, FilterResult,
} from '@khalilrebhiitec/daf360';
import { RowActionsMenuComponent, rowMenuColumn } from '../../shared/row-actions-menu.component';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { TableSort, searchRows, sortByColumn, toTableSort } from '../../shared/table-sort.utils';
import { rememberAdminState } from './admin-section-state';
import { activeOptions, adminFilterConfig, filterValue, filterValues, matchesBool, seedSelect } from './admin-filters';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';

/** Guide of the « Types de demandes » card, started from « Aide & guides ». */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'description', titleKey: 'ADMIN_REQUEST_TYPES_GUIDE.WELCOME.TITLE', textKey: 'ADMIN_REQUEST_TYPES_GUIDE.WELCOME.TEXT' },
  { icon: 'restart_alt', titleKey: 'ADMIN_REQUEST_TYPES_GUIDE.ACTIONS.TITLE', textKey: 'ADMIN_REQUEST_TYPES_GUIDE.ACTIONS.TEXT', target: 'request-types-actions' },
  { icon: 'edit_note',   titleKey: 'ADMIN_REQUEST_TYPES_GUIDE.FORM.TITLE',    textKey: 'ADMIN_REQUEST_TYPES_GUIDE.FORM.TEXT',    target: 'request-types-actions' },
  { icon: 'search',      titleKey: 'ADMIN_REQUEST_TYPES_GUIDE.TOOLBAR.TITLE', textKey: 'ADMIN_REQUEST_TYPES_GUIDE.TOOLBAR.TEXT', target: 'request-types-toolbar' },
  { icon: 'table_rows',  titleKey: 'ADMIN_REQUEST_TYPES_GUIDE.TABLE.TITLE',   textKey: 'ADMIN_REQUEST_TYPES_GUIDE.TABLE.TEXT',   target: 'request-types-table' },
  { icon: 'help',        titleKey: 'ADMIN_REQUEST_TYPES_GUIDE.END.TITLE',     textKey: 'ADMIN_REQUEST_TYPES_GUIDE.END.TEXT' },
];

/** What each request-type column sorts on — the raw values, not the formatted cells.
 *  Name and category sort on the label shown — see `sortAccessors`. */
const REQUEST_TYPE_SORT: Record<string, (t: RequestTypeCatalog) => string | number | null> = {
  paysId:         t => t.paysId ?? null,
  typeCode:       t => t.typeCode || null,
  approvalLevel:  t => t.approvalLevel || null,        // L1 before L2
  defaultSlaDays: t => t.defaultSlaDays ?? null,       // the number, not "2 j"
  isActive:       t => (t.isActive ? 1 : 0),           // inactive first on an ascending sort
};

/**
 * Profile fields a request may change — rh-service `RequestField` (V167): the server refuses any
 * other, so keep them in step. Bank data needs two approvals; the photo only goes with its type.
 */
const PROFILE_FIELDS = [
  'personalAddress', 'personalEmail', 'personalPhone',
  'emergencyContactName', 'emergencyContactRelation', 'emergencyContactPhone',
  'bank', 'iban', 'rib', 'bankAccountNumber',
];
const BANK_FIELDS = ['bank', 'iban', 'rib', 'bankAccountNumber'];
const PHOTO_TYPE  = 'CHANGEMENT_PHOTO';
const ACTIONS: RequestAcceptanceAction[] = ['UPDATE_PROFILE', 'PROVIDE_DOCUMENT', 'REPLY'];

const CATEGORIES = ['DOCUMENT','PERSONAL_DATA_CHANGE','BANK_DETAILS','CAREER','OTHER'];
const PAGE_SIZE = 5;

@Component({
  selector: 'app-request-types-admin',
  standalone: true,
  imports: [
    SpinnerComponent, SelectComponent, FormFieldComponent, ButtonComponent,
    StatusBadgeComponent, DataTableComponent, DafCellDirective, PaginationComponent, RowActionsMenuComponent,
    SearchToolbarComponent, TranslatePipe, PageGuideComponent,
  ],
  template: `
    <rh-page-guide storageKey="admin-request-types" [steps]="guideSteps" />

    <div class="section-header">
      <div>
        <h3 class="col-title">{{ 'ADMIN.catalog.requestTypes.title' | translate }}</h3>
        <p class="col-sub">{{ 'ADMIN.catalog.requestTypes.subtitle' | translate }}</p>
        @if (multiPays()) {
          <p class="col-sub">{{ 'ADMIN.multiPays.subtitle' | translate:{ pays: paysNames() } }}</p>
        }
      </div>
      @if (canEdit()) {
      <div class="header-actions" data-guide="request-types-actions">
        <daf-button
          class="desktop-only"
          [label]="'ADMIN.catalog.requestTypes.initDefault' | translate"
          variant="ghost"
          [options]="{ disabled: seeding(), loading: seeding() }"
          (onClick)="seed()"
        />
        <daf-button class="desktop-only" [label]="'ADMIN.catalog.requestTypes.add' | translate" variant="teal" [options]="{ iconStart: 'add' }" (onClick)="openAdd()" />

        <daf-button
          class="icon-btn-toggle mobile-only"
          [label]="'ADMIN.catalog.requestTypes.initDefault' | translate"
          variant="ghost"
          [options]="{ iconStart: 'restart_alt', size: 'sm', disabled: seeding(), loading: seeding() }"
          (onClick)="seed()"
        />
        <daf-button
          class="icon-btn-toggle mobile-only"
          [title]="'ADMIN.catalog.requestTypes.add' | translate"
          variant="teal"
          [options]="{ iconStart: 'add', size: 'sm' }"
          (onClick)="openAdd()"
        />
      </div>
      }
    </div>

    @if (loading()) { <div class="center"><app-spinner /></div> }
    @else if (types().length === 0) {
      <div class="empty-state">
        <p>{{ 'ADMIN.catalog.requestTypes.empty' | translate }}</p>
        @if (canEdit()) {
          <daf-button [label]="'ADMIN.catalog.requestTypes.initFull' | translate" variant="ghost" (onClick)="seed()" />
        }
      </div>
    } @else {
      <!-- Same toolbar as the other list pages: the search filters the rows, and [table]
           puts the table's reset + column picker on the right of the bar. -->
      <daf-search-toolbar class="mb-4 block" data-guide="request-types-toolbar"
        [placeholder]="'REQUESTS.TABLE.SEARCH' | translate"
        [value]="searchQuery()"
        [debounce]="200"
        (valueChange)="onSearch($event)"
        [filterFields]="filterFields()"
        [filterConfig]="filterConfig()"
        (filterApply)="applyFilters($event)"
        [table]="typesTable" />

      <div class="table-scroll" data-guide="request-types-table">
      <daf-data-table #typesTable [columns]="columns()" [rows]="rows()" [config]="tableConfig()"
                      (sortChange)="onSortChange($event.key, $event.dir)"
                      (resetClick)="onSortChange('', null)">
        <ng-template dafCell="_actions" let-row>
          <rh-row-actions [actions]="rowActions()" [row]="row" />
        </ng-template>
        <ng-template dafCell="paysId" let-row>
          <span class="rta-pays">
            @if (paysFlag(row['paysId']); as flag) { <span [class]="flag"></span> }
            {{ paysLabel(row['paysId']) }}
          </span>
        </ng-template>
        <ng-template dafCell="category" let-row>
          <daf-badge [label]="row['category']" [options]="{ variant: 'neutral', size: 'sm' }" />
        </ng-template>
        <ng-template dafCell="approvalLevel" let-row>
          <daf-badge [label]="row['approvalLevel']" [options]="{ variant: row['approvalLevel'] === 'L2' ? 'warning' : 'success', size: 'sm' }" />
        </ng-template>
        <ng-template dafCell="isActive" let-row>
          <daf-badge [label]="(row['_source'].isActive ? 'ADMIN.catalog.requestTypes.statusActive' : 'ADMIN.catalog.requestTypes.statusInactive') | translate" [options]="{ variant: row['_source'].isActive ? 'success' : 'neutral', size: 'sm' }" />
        </ng-template>
      </daf-data-table>
      </div>

      <!-- Count + Pagination -->
      <div class="rta-footer">
        <span class="rta-count"><strong>{{ totalElements() }}</strong> {{ 'ADMIN.catalog.requestTypes.countUnit' | translate }}</span>
        @if (totalPages() > 1) {
          <daf-pagination
            [currentPage]="currentPage()"
            [totalPages]="totalPages()"
            [totalElements]="totalElements()"
            (pageChange)="onPageChange($event)" />
        }
      </div>
    }

    @if (loadError()) { <div class="error-banner" role="alert">{{ loadError() }}</div> }

    <!-- Add/Edit Modal body — projected into the real daf-modal-host via ModalService.
         The footer lives in here too (not in ModalConfig.buttons), because that config is
         a one-shot snapshot that can't react to saving() / form afterward. -->
    <ng-template #bodyTpl>
      <div class="modal-form">
        <!-- Plusieurs pays affichés : on choisit celui du nouveau type (un type appartient à un pays). -->
        @if (multiPays() && !editTarget()) {
          <div class="field-row">
            <daf-select
              [options]="paysOptions()"
              [selected]="formPaysId() ? [formPaysId()] : []"
              [config]="{ label: ('ADMIN.multiPays.paysLabel' | translate), hint: ('ADMIN.multiPays.paysHint' | translate), searchable: true, fullWidth: true }"
              (selectedChange)="formPaysId.set($event.at(0) ?? '')" />
          </div>
        }
        <div class="field-row">
          <daf-form-field
            [options]="{ label: ('ADMIN.catalog.requestTypes.fieldCode' | translate), placeholder: ('ADMIN.catalog.requestTypes.placeholderCode' | translate), required: true, disabled: !!editTarget(), fullWidth: true }"
            [value]="form.typeCode"
            (valueChange)="form.typeCode = $any($event).toUpperCase()"
          />
        </div>
        <div class="field-row">
          <daf-form-field
            [options]="{ label: ('ADMIN.catalog.requestTypes.fieldLabelFr' | translate), required: true, fullWidth: true }"
            [value]="form.displayNameFr"
            (valueChange)="form.displayNameFr = $any($event)"
          />
        </div>
        <div class="field-row">
          <daf-form-field
            [options]="{ label: ('ADMIN.catalog.requestTypes.fieldLabelEn' | translate), required: true, fullWidth: true }"
            [value]="form.displayNameEn"
            (valueChange)="form.displayNameEn = $any($event)"
          />
        </div>
        <div class="form-row">
          <div class="field-row">
            <daf-select
              [selected]="[form.category]"
              [options]="categoryOptions()"
              [config]="{ label: ('ADMIN.catalog.requestTypes.fieldCategory' | translate), required: true, fullWidth: true }"
              (selectedChange)="form.category = $event[0]"
            />
          </div>
          <div class="field-row">
            <daf-select
              [selected]="[form.approvalLevel]"
              [options]="approvalLevelOptions()"
              [config]="{ label: ('ADMIN.catalog.requestTypes.fieldApprovalLevel' | translate), fullWidth: true, disabled: needsTwo(),
                          hint: needsTwo() ? ('ADMIN.catalog.requestTypes.bankNeedsTwo' | translate) : '' }"
              (selectedChange)="onApprovalLevelChange($event[0])"
            />
          </div>
          <div class="field-row">
            <daf-form-field
              [options]="{ label: ('ADMIN.catalog.requestTypes.fieldSla' | translate), type: 'number', fullWidth: true }"
              [value]="form.defaultSlaDays"
              (valueChange)="form.defaultSlaDays = $any($event)"
            />
          </div>
        </div>
        <!-- What « Accepter » does on /rh/requests; the fields also make the self-service form. -->
        <div class="field-row">
          <daf-select
            [selected]="[form.acceptanceAction]"
            [options]="actionOptions()"
            [config]="{ label: ('ADMIN.catalog.requestTypes.fieldAction' | translate), required: true, fullWidth: true,
                        hint: ('ADMIN.catalog.requestTypes.actionHint.' + form.acceptanceAction | translate) }"
            (selectedChange)="onActionChange($event[0])"
          />
        </div>
        @if (form.acceptanceAction === 'UPDATE_PROFILE') {
          <div class="field-row">
            <daf-select
              [selected]="form.targetFields"
              [options]="targetFieldOptions()"
              [config]="{ label: ('ADMIN.catalog.requestTypes.fieldTargets' | translate), required: true, multiple: true, fullWidth: true,
                          hint: ('ADMIN.catalog.requestTypes.targetsHint' | translate) }"
              (selectedChange)="onTargetFieldsChange($event)"
            />
          </div>
        }
        <div class="field-row">
          <daf-form-field
            [options]="{ label: ('ADMIN.catalog.requestTypes.fieldDescription' | translate), type: 'textarea', rows: 2, fullWidth: true }"
            [value]="form.description"
            (valueChange)="form.description = $any($event)"
          />
        </div>
        <div class="field-row">
          <daf-form-field
            [options]="{ label: ('ADMIN.catalog.requestTypes.fieldDescriptionEn' | translate), type: 'textarea', rows: 2, fullWidth: true }"
            [value]="form.descriptionEn"
            (valueChange)="form.descriptionEn = $any($event) ?? ''"
          />
        </div>
      </div>
      @if (modalError()) { <div class="error-banner" role="alert">{{ modalError() }}</div> }
      <div class="rta-modal-footer">
        <daf-button [label]="'ADMIN.catalog.requestTypes.cancel' | translate" variant="secondary" (onClick)="cancel()" />
        <daf-button
          [label]="(editTarget() ? 'ADMIN.catalog.requestTypes.save' : 'ADMIN.catalog.requestTypes.create') | translate"
          variant="teal"
          [options]="{ disabled: !form.typeCode || !form.displayNameFr || saving() || (form.acceptanceAction === 'UPDATE_PROFILE' && !form.targetFields.length), loading: saving() }"
          (onClick)="save()"
        />
      </div>
    </ng-template>
  `,
  styles: [`
    .section-header { display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:16px }
    .col-title { font-size:13px;font-weight:700;margin:0 }
    .col-sub   { font-size:12px;color:var(--color-text-muted);margin:2px 0 0 }
    .header-actions { display:flex;flex-wrap:wrap;gap:8px;align-items:center }
    .center   { display:flex;justify-content:center;padding:24px }
    .table-scroll { overflow-x:auto }
    .rta-footer { display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:12px }
    .rta-count  { font-size:12px;color:var(--color-text-muted) }
    .rta-pays   { display:inline-flex;align-items:center;gap:6px;font-size:12px;white-space:nowrap }
    .empty-state { text-align:center;padding:36px;color:var(--color-text-muted);display:flex;flex-direction:column;align-items:center;gap:12px }
    .empty-state p { margin:0;font-size:13px }
    .modal-form { display:flex;flex-direction:column;gap:12px }
    .form-row   { display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px }
    .field-row  { display:flex;flex-direction:column;gap:4px }
    .error-banner { margin-top:8px;padding:8px 12px;border-radius:8px;background:var(--color-error-container);color:var(--color-on-error-container);font-size:12px }

    /* The footer lives inside the body template (see the component class), so it needs its
       own separator — daf-modal-host only draws one around config.buttons. */
    .rta-modal-footer { display:flex;justify-content:flex-end;gap:12px;margin-top:16px;padding-top:16px;border-top:1px solid var(--color-outline-variant) }

    @media (max-width: 560px) {
      .form-row { grid-template-columns:1fr }
    }

    .mobile-only { display:none }
    @media (max-width: 640px) {
      .desktop-only { display:none }
      .mobile-only  { display:inline-flex }
    }
  `],
})
export class RequestTypesAdminComponent {
  private svc   = inject(AdminService);
  private modal = inject(ModalService);
  private translate = inject(TranslateService);
  private userStore = inject(UserStore);

  /**
   * Initialiser / Ajouter / Modifier / Désactiver = ADMIN_LISTS, what RequestTypeCatalogController
   * writes with since review RH-050 (was HR_ADMIN_ROLES; the card opened with GET_ROLES).
   */
  readonly canEdit = computed(() => this.userStore.hasPermission('ADMIN_LISTS'));

  /** L'entité que passe /rh/admin (repli quand aucun pays n'est connu). */
  readonly paysId = input<number | null>(null);

  /** Pays affichés : drapeaux cochés, sinon tous ceux du sélecteur (voir `injectAdminViewPays`). */
  private readonly view = injectAdminViewPays(() => this.paysId());
  /** Plusieurs pays affichés → colonne Pays + choix du pays à la création. */
  readonly multiPays   = this.view.multi;
  readonly paysLabel   = this.view.label;
  readonly paysFlag    = this.view.flag;
  readonly paysOptions = this.view.options;
  readonly paysNames   = computed(() => this.view.ids().map(id => this.view.label(id)).join(', '));

  /** Pays choisi dans la fenêtre de création (id en chaîne, pour `daf-select`). */
  readonly formPaysId = signal<string>('');

  /** Chargement en échec (tous les pays, ou ceux nommés). */
  readonly loadError = signal<string | null>(null);

  /** Recharge à chaque VRAI changement de pays affichés (drapeaux ou entité). */
  private loadedKey: string | null = null;
  private readonly followPays = effect(() => {
    const key = this.view.key();
    untracked(() => {
      if (key === this.loadedKey) return;
      // Premier passage : pas de retour à la page 0, la page restaurée (`memory`) doit survivre.
      const first = this.loadedKey === null;
      this.loadedKey = key;
      this.load(!first);
    });
  });

  /** Steps of this card's guide (see `GUIDE_STEPS`). */
  readonly guideSteps = GUIDE_STEPS;

  loading    = signal(false);
  seeding    = signal(false);
  saving     = signal(false);
  types      = signal<RequestTypeCatalog[]>([]);
  editTarget = signal<RequestTypeCatalog | null>(null);
  modalError = signal<string | null>(null);

  private modalRef?: ModalRef;
  bodyTpl = viewChild.required<TemplateRef<unknown>>('bodyTpl');

  readonly categories = CATEGORIES;
  readonly categoryOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    return CATEGORIES.map(c => ({ value: c, label: this.categoryLabel(c) }));
  });

  /** A type's name in the UI language (English when the UI is English and one exists). */
  typeName(t: RequestTypeCatalog): string {
    return (this.translate.currentLang() === 'en' && t.displayNameEn) || t.displayNameFr || '';
  }

  /** A category code as its translated label (REQUESTS.CATEGORY.*); unknown code → itself. */
  categoryLabel(code: string): string {
    const key = 'REQUESTS.CATEGORY.' + code;
    const label = this.translate.instant(key);
    return label !== key ? label : code;
  }

  private readonly sortAccessors: typeof REQUEST_TYPE_SORT = {
    ...REQUEST_TYPE_SORT,
    displayNameFr: t => this.typeName(t) || null,
    category:      t => (t.category ? this.categoryLabel(t.category) : null),
    acceptanceAction: t => this.actionLabel(t.acceptanceAction) || null,
  };
  readonly approvalLevelOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    return [
      { value: 'L1', label: this.translate.instant('ADMIN.catalog.requestTypes.approvalL1') },
      { value: 'L2', label: this.translate.instant('ADMIN.catalog.requestTypes.approvalL2') },
    ];
  });

  form = this.emptyForm();

  private emptyForm() {
    return { typeCode:'', displayNameFr:'', displayNameEn:'', description:'', descriptionEn:'', category:'DOCUMENT', approvalLevel:'L1' as 'L1'|'L2', defaultSlaDays:2,
             acceptanceAction:'PROVIDE_DOCUMENT' as RequestAcceptanceAction, targetFields:[] as string[] };
  }

  /** What accepting does, in words. */
  actionLabel(a: RequestAcceptanceAction | undefined): string {
    return a ? this.translate.instant('ADMIN.catalog.requestTypes.action.' + a) : '';
  }
  readonly actionOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    return ACTIONS.map(a => ({ value: a, label: this.actionLabel(a) }));
  });

  /** The photo goes alone, with its own type. */
  targetFieldOptions(): SelectOption[] {
    this.translate.currentLang();
    const codes = this.form.typeCode.trim() === PHOTO_TYPE ? ['photo'] : PROFILE_FIELDS;
    return codes.map(c => ({ value: c, label: this.translate.instant('REQUESTS.FIELDS.' + c) }));
  }

  /** Bank data: two approvals, always — the server refuses less. */
  needsTwo(): boolean {
    return this.form.acceptanceAction === 'UPDATE_PROFILE' && this.form.targetFields.some(f => BANK_FIELDS.includes(f));
  }

  onActionChange(value: string | undefined): void {
    this.form.acceptanceAction = ACTIONS.find(a => a === value) ?? 'REPLY';
    if (this.form.acceptanceAction !== 'UPDATE_PROFILE') this.form.targetFields = [];
  }

  onTargetFieldsChange(values: string[]): void {
    this.form.targetFields = [...values];
    if (this.needsTwo()) this.form.approvalLevel = 'L2';
  }

  readonly columns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    return [
      ...(this.multiPays()
        ? [{ key: 'paysId', label: this.translate.instant('ADMIN.multiPays.colPays'), width: '150px', sortable: true } as TableColumn]
        : []),
      { key: 'typeCode', label: this.translate.instant('ADMIN.catalog.requestTypes.colCode'), sortable: true },
      { key: 'displayNameFr', label: this.translate.instant('ADMIN.catalog.requestTypes.colLabel'), sortable: true },
      { key: 'category', label: this.translate.instant('ADMIN.catalog.requestTypes.colCategory'), sortable: true },
      { key: 'approvalLevel', label: this.translate.instant('ADMIN.catalog.requestTypes.colApproval'), sortable: true },
      { key: 'acceptanceAction', label: this.translate.instant('ADMIN.catalog.requestTypes.colAction'), sortable: true },
      { key: 'defaultSlaDays', label: this.translate.instant('ADMIN.catalog.requestTypes.colSla'), align: 'center', sortable: true },
      { key: 'isActive', label: this.translate.instant('ADMIN.catalog.requestTypes.colActive'), align: 'center', sortable: true },
      // Menu ⋮ des actions de ligne (rowActions).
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
      // Stable row identity: row heights are keyed by it, not by render index.
      rowId: (row: TableRow) => (row['_source'] as RequestTypeCatalog).id,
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

  /** Actions de ligne, dans le menu ⋮ de la dernière colonne (`rh-row-actions`). */
  readonly rowActions = computed<TableAction[]>(() => {
    this.translate.currentLang();
    return !this.canEdit() ? [] : [
      {
        id: 'edit', icon: 'edit',
        tooltip: this.translate.instant('ADMIN.catalog.requestTypes.actionEdit'),
        onClick: (row: TableRow) => this.openEdit(row['_source'] as RequestTypeCatalog),
      },
      {
        id: 'deactivate', icon: 'toggle_on',
        tooltip: this.translate.instant('ADMIN.catalog.requestTypes.actionDeactivate'),
        hidden: (row: TableRow) => !(row['_source'] as RequestTypeCatalog).isActive,
        onClick: (row: TableRow) => this.deactivate(row['_source'] as RequestTypeCatalog),
      },
    ];
  });

  // Pagination — 5 per page
  currentPage = signal(0);
  /** Table header sort — applied to the whole list, before paging (`manualSort`). */
  readonly sort = signal<TableSort | null>(null);
  /** Toolbar search — filters the whole list, before sort and paging. */
  readonly searchQuery = signal('');
  /** Filtres du panneau « Filtrer » ('' ou liste vide = pas de filtre) — appliqués avec la recherche, avant tri et pagination. */
  readonly categoryFilter = signal<string[]>([]);
  readonly approvalFilter = signal('');
  readonly activeFilter   = signal('');

  // ── Mémoire de la section ──────────────────────────────────────────────────
  /** Recherche, tri et page gardés tant qu'on reste dans /rh/admin (voir `rememberAdminState`). */
  private readonly memory = rememberAdminState('request-types', {
    searchQuery: this.searchQuery, sort: this.sort, currentPage: this.currentPage,
    categoryFilter: this.categoryFilter, approvalFilter: this.approvalFilter, activeFilter: this.activeFilter,
  });

  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    // Les catégories connues, plus toute autre présente dans les données (code inconnu → lui-même).
    const cats = [...new Set([...CATEGORIES, ...this.types().map(x => x.category).filter(Boolean)])];
    return [
      { name: 'category', label: t('ADMIN.catalog.requestTypes.colCategory'), type: 'multiselect',
        placeholder: t('ADMIN.filters.allFem'),
        options: cats.map(c => ({ value: c, label: this.categoryLabel(c) })) },
      { name: 'approvalLevel', label: t('ADMIN.catalog.requestTypes.colApproval'), type: 'select',
        placeholder: t('ADMIN.filters.all'), options: this.approvalLevelOptions() },
      { name: 'active', label: t('ADMIN.filters.status'), type: 'select',
        placeholder: t('ADMIN.filters.all'), options: activeOptions(this.translate) },
    ];
  });

  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.translate.currentLang();
    return adminFilterConfig(this.translate, {
      category:      filterValues(this.categoryFilter()),
      approvalLevel: seedSelect(this.approvalFilter()),
      active:        seedSelect(this.activeFilter()),
    });
  });

  applyFilters(r: FilterResult): void {
    this.categoryFilter.set(filterValues(r['category']));
    this.approvalFilter.set(filterValue(r['approvalLevel']));
    this.activeFilter.set(filterValue(r['active']));
    this.currentPage.set(0);
  }

  /** Searches what the cells show (the SLA as "2 j", the translated status). */
  readonly filteredTypes = computed(() => {
    this.translate.currentLang();
    const suffix = this.translate.instant('ADMIN.catalog.requestTypes.slaSuffix');
    // filterValues : l'état mémorisé peut encore être une valeur unique.
    const cats = filterValues(this.categoryFilter()), lvl = this.approvalFilter(), act = this.activeFilter();
    const list = this.types().filter(t =>
      (!cats.length || cats.includes(t.category)) && (!lvl || t.approvalLevel === lvl) && matchesBool(t.isActive, act));
    return searchRows(list, this.searchQuery(), t => [
      t.typeCode, this.typeName(t), this.categoryLabel(t.category), t.approvalLevel, t.defaultSlaDays + suffix,
      this.multiPays() ? this.paysLabel(t.paysId) : null,
      this.translate.instant(t.isActive ? 'ADMIN.catalog.requestTypes.statusActive' : 'ADMIN.catalog.requestTypes.statusInactive'),
    ]);
  });

  readonly totalElements = computed(() => this.filteredTypes().length);
  readonly totalPages    = computed(() => Math.ceil(this.totalElements() / PAGE_SIZE));

  readonly pagedTypes = computed(() => {
    const start = this.currentPage() * PAGE_SIZE;
    return sortByColumn(this.filteredTypes(), this.sort(), this.sortAccessors).slice(start, start + PAGE_SIZE);
  });

  /** New search → back to the first page (otherwise it can land on an empty one). */
  onSearch(value: string): void {
    if (value === this.searchQuery()) return;   // daf-search-toolbar re-emits on blur
    this.searchQuery.set(value);
    this.currentPage.set(0);
  }

  readonly rows = computed<TableRow[]>(() => {
    this.translate.currentLang();
    const suffix = this.translate.instant('ADMIN.catalog.requestTypes.slaSuffix');
    return this.pagedTypes().map(t => ({
      paysId: t.paysId,
      typeCode: t.typeCode,
      displayNameFr: this.typeName(t),
      category: this.categoryLabel(t.category),
      approvalLevel: t.approvalLevel,
      acceptanceAction: this.actionLabel(t.acceptanceAction),
      defaultSlaDays: t.defaultSlaDays + suffix,
      isActive: t.isActive,
      _source: t,
    }));
  });

  onPageChange(page: number): void {
    this.currentPage.set(page);
  }

  /** Header click (or the reset icon): a new order makes the current page meaningless. */
  onSortChange(key: string, dir: SortDirection): void {
    this.sort.set(toTableSort(key, dir));
    this.currentPage.set(0);
  }

  /** Jeton du dernier chargement : une réponse d'une ancienne sélection de pays est ignorée. */
  private loadSeq = 0;

  /**
   * Un appel par pays affiché, fusionnés et rangés par pays (ordre des drapeaux).
   * Un pays refusé ne bloque pas les autres ; il est nommé dans le bandeau d'erreur.
   */
  private load(resetPage = true) {
    const ids = this.view.ids();
    const seq = ++this.loadSeq;
    const failed: number[] = [];
    this.loading.set(true);
    this.loadError.set(null);
    if (resetPage) this.currentPage.set(0);
    loadPerPays(ids, p => this.svc.listRequestTypes(p).pipe(tap({ error: () => failed.push(p) })))
      .subscribe(({ items, allFailed }) => {
        if (seq !== this.loadSeq) return;
        this.types.set([...items].sort((a, b) => this.view.rank(a.paysId) - this.view.rank(b.paysId)));
        if (allFailed && ids.length) {
          this.loadError.set(this.translate.instant('ADMIN.catalog.requestTypes.error'));
        } else if (failed.length) {
          this.loadError.set(this.translate.instant('ADMIN.multiPays.loadErrorPays',
            { pays: failed.map(id => this.paysLabel(id)).join(', ') }));
        }
        this.loading.set(false);
        // Page restaurée au-delà de la liste : retour à la dernière page existante.
        this.currentPage.update(p => Math.min(p, Math.max(0, this.totalPages() - 1)));
      });
  }

  onApprovalLevelChange(value: string): void {
    this.form.approvalLevel = (value === 'L2' ? 'L2' : 'L1');
  }

  openAdd() {
    this.editTarget.set(null);
    const main = this.view.main();
    this.formPaysId.set(main != null ? String(main) : '');
    this.form = this.emptyForm();
    this.modalError.set(null);
    this.openModal(this.translate.instant('ADMIN.catalog.requestTypes.modalTitleNew'));
  }

  openEdit(t: RequestTypeCatalog) {
    this.editTarget.set(t);
    this.form = { typeCode:t.typeCode, displayNameFr:t.displayNameFr, displayNameEn:t.displayNameEn, description:t.description??'', descriptionEn:t.descriptionEn??'', category:t.category, approvalLevel:t.approvalLevel, defaultSlaDays:t.defaultSlaDays, acceptanceAction:t.acceptanceAction ?? 'REPLY', targetFields:[...(t.targetFields ?? [])] };
    this.modalError.set(null);
    this.openModal(this.translate.instant('ADMIN.catalog.requestTypes.modalTitleEdit'));
  }

  private openModal(title: string): void {
    // closeOnBackdrop: false — the form has unsaved input the moment it's open, unlike the
    // plain confirm dialog `deactivate()` opens below.
    this.modalRef = this.modal.open({ title, body: this.bodyTpl(), size: 'md', closeOnBackdrop: false, minWidth: '360px', minHeight: '260px', resizable: true, maximizable: true });
  }

  cancel(): void {
    this.modalRef?.close();
  }

  /** Modification : le pays de la LIGNE ; création : le pays choisi (défaut : l'entité). */
  save() {
    const target = this.editTarget();
    const pays = target ? (target.paysId ?? this.view.main()) : (Number(this.formPaysId()) || this.view.main());
    if (pays == null) { this.modalError.set(this.translate.instant('ADMIN.catalog.requestTypes.error')); return; }
    this.saving.set(true);
    const dto = { paysId: pays, ...this.form };
    const obs = target ? this.svc.updateRequestType(target.id, dto) : this.svc.createRequestType(dto);
    obs.pipe(catchError(err => { this.modalError.set(err?.error?.detail ?? err?.error?.message ?? this.translate.instant('ADMIN.catalog.requestTypes.error')); this.saving.set(false); return of(null); }))
       .subscribe(r => { this.saving.set(false); if (r) { this.modalRef?.close(); this.load(); } });
  }

  deactivate(t: RequestTypeCatalog) {
    this.modal.open({
      title: this.translate.instant('ADMIN.catalog.requestTypes.deactivateTitle'),
      body:  this.translate.instant('ADMIN.catalog.requestTypes.deactivateBody', { name: this.typeName(t) }),
      buttons: [
        { label: this.translate.instant('ADMIN.catalog.requestTypes.cancel'),            variant: 'secondary', action: r => r.close() },
        { label: this.translate.instant('ADMIN.catalog.requestTypes.actionDeactivate'),  variant: 'primary',   action: r => {
          this.svc.deactivateRequestType(t.id).pipe(catchError(() => of(null))).subscribe(() => this.load());
          r.close();
        } },
      ],
    });
  }

  seed() {
    this.seeding.set(true);
    this.svc.seedRequestTypes().pipe(catchError(() => of(null))).subscribe(() => { this.seeding.set(false); this.load(); });
  }
}
