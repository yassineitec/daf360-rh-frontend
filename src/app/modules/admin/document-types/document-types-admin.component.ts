import { Component, TemplateRef, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { map, tap } from 'rxjs';
import { injectAdminViewPays, loadPerPays } from '../admin-view-pays';
import {
  ButtonComponent, DataTableComponent, DafCellDirective, FormFieldComponent, ModalRef, ModalService,
  PaginationComponent, SearchToolbarComponent, SelectComponent, SortDirection, StatusBadgeComponent,
  TableAction, TableColumn, TableConfig, TableRow, ToggleComponent,
  FilterField, FilterResult, SearchToolbarFilterConfig,
} from '@khalilrebhiitec/daf360';
import { RowActionsMenuComponent, rowMenuColumn } from '../../../shared/row-actions-menu.component';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { DocumentTypeRow, SharePointAdminService } from '../sharepoint/sharepoint-admin.service';
import { TableSort, searchRows, sortByColumn, toTableSort } from '../../../shared/table-sort.utils';
import { rememberAdminState } from '../admin-section-state';
import { adminFilterConfig, filterValue, filterValues, matchesBool, seedSelect, yesNoOptions } from '../admin-filters';

const PAGE_SIZE = 10;

/** « Dossier » filter value for the types without a SharePoint folder (a template is never this). */
const NO_FOLDER_FILTER = '__NONE__';

/**
 * Codes the application uploads with as a fixed value. The backend refuses an upload whose type
 * is inactive for the country, so deactivating one of these would break that flow silently —
 * hence the card refuses to deactivate them. Value = the i18n key of the flow that needs it.
 *
 *   RIB             — onboarding form, RIB attestation (onboarding-form.component.ts)
 *   RESIGNATION     — offboarding, resignation letter (offboarding.service.ts)
 *   EVALUATION_CIVP — CIVP → CDI request, evaluation file (CdiConversionService)
 *   CONTRACT_SIGNED — start of a contract, signed contract (ContractProcessService)
 *
 * The server refuses to deactivate them too: DocumentTypeService.SYSTEM_CODES, same list.
 */
const SYSTEM_TYPES: Record<string, string> = {
  RIB:             'ADMIN.documentTypes.system.ONBOARDING',
  RESIGNATION:     'ADMIN.documentTypes.system.OFFBOARDING',
  EVALUATION_CIVP: 'ADMIN.documentTypes.system.CIVP_CDI',
  CONTRACT_SIGNED: 'ADMIN.documentTypes.system.CONTRACT_START',
};

/** Un type avec son pays (le back ne le renvoie pas : on le tient de l'appel qui l'a lu). */
type DocTypeView = DocumentTypeRow & { paysId: number };

/** What each column sorts on. No sort = the stored order (`sortOrder`). */
const DOC_TYPE_SORT: Record<string, (t: DocTypeView) => string | number | null> = {
  sortOrder: t => t.sortOrder,
  labelFr:   t => t.labelFr || null,
  labelEn:   t => t.labelEn || null,
  code:      t => t.code || null,
  required:  t => (t.requiredForCompletion ? 1 : 0),
  active:    t => (t.active ? 1 : 0),
};

/**
 * « Types de documents » — the per-country document-type catalogue ({@code document_types},
 * V87), as its own Administration card.
 *
 * Deliberately separate from the « SharePoint » card: a type is what may be uploaded into a
 * dossier, whether or not it has a SharePoint folder. The SharePoint card only READS this
 * catalogue (its « Documents requis » checklist and its « Chemins » type dropdown).
 *
 * The API still lives on rh-service's SharePointAdminController (/api/hr/sharepoint/document-types),
 * gated by ADMIN_SHAREPOINT alone (review RH-050).
 */
@Component({
  selector: 'app-document-types-admin',
  standalone: true,
  imports: [
    ButtonComponent, FormFieldComponent, StatusBadgeComponent, PaginationComponent,
    DataTableComponent, DafCellDirective, SearchToolbarComponent, SelectComponent, ToggleComponent, TranslatePipe,
    RowActionsMenuComponent,
  ],
  template: `
    <div class="dta-wrap">

      <div class="dta-header">
        <h2 class="dta-title">{{ 'ADMIN.documentTypes.title' | translate }}</h2>
        <p class="dta-sub">{{ 'ADMIN.documentTypes.subtitle' | translate:{ count: activeCount() } }}</p>
        @if (multiPays()) {
          <p class="dta-sub">{{ 'ADMIN.multiPays.subtitle' | translate:{ pays: paysNames() } }}</p>
        }
      </div>

      <daf-search-toolbar class="dta-toolbar"
        [placeholder]="'REQUESTS.TABLE.SEARCH' | translate"
        [value]="searchQuery()"
        [debounce]="200"
        (valueChange)="onSearch($event)"
        [filterFields]="filterFields()"
        [filterConfig]="filterConfig()"
        (filterApply)="applyFilters($event)"
        [table]="dtaTable">
        <daf-button
          [label]="'ADMIN.documentTypes.add' | translate"
          variant="teal"
          [options]="{ iconStart: 'add' }"
          (onClick)="openForm(null)" />
      </daf-search-toolbar>

      @if (error()) { <div class="dta-error">{{ error() }}</div> }

      <!-- A country with no row runs on the backend's built-in list; the first row added
           replaces that list for the country, so RH has to know before adding one. -->
      @if (!loading() && loaded() && unconfiguredPays().length) {
        <div class="dta-warn">
          @if (multiPays()) {
            {{ 'ADMIN.multiPays.docTypesUnconfigured' | translate:{ pays: paysList(unconfiguredPays()) } }}
          } @else {
            {{ 'ADMIN.documentTypes.unconfigured' | translate }}
          }
        </div>
      }

      <!-- A configured country missing one of the codes the app uploads with: that flow's
           upload is refused until the type exists and is active. -->
      @for (m of missingSystemTypes(); track m.paysId) {
        <div class="dta-warn">
          @if (multiPays()) {
            {{ 'ADMIN.multiPays.docTypesSystemMissing' | translate:{ pays: paysLabel(m.paysId), codes: m.codes.join(', ') } }}
          } @else {
            {{ 'ADMIN.documentTypes.system.missing' | translate:{ codes: m.codes.join(', ') } }}
          }
        </div>
      }

      <div class="table-scroll">
        <daf-data-table #dtaTable [columns]="columns()" [rows]="rows()" [config]="tableConfig()"
                        (sortChange)="onSortChange($event.key, $event.dir)"
                        (resetClick)="onSortChange('', null)">
          <ng-template dafCell="paysId" let-row>
            <span class="dta-pays">
              @if (paysFlag(row['paysId']); as flag) { <span [class]="flag"></span> }
              {{ paysLabel(row['paysId']) }}
            </span>
          </ng-template>
          <ng-template dafCell="labelFr" let-row>
            <span class="dta-name">{{ row['labelFr'] }}</span>
          </ng-template>
          <ng-template dafCell="labelEn" let-row>
            @if (row['labelEn']) { <span>{{ row['labelEn'] }}</span> }
            @else { <span class="dta-muted">—</span> }
          </ng-template>
          <ng-template dafCell="code" let-row>
            <code class="dta-code">{{ row['code'] }}</code>
            @if (row['systemUse']) {
              <span class="dta-system" [title]="row['systemUse']">
                <span class="material-symbols-outlined">lock</span>{{ 'ADMIN.documentTypes.system.badge' | translate }}
              </span>
            }
          </ng-template>
          <ng-template dafCell="folder" let-row>
            @if (row['folder']) {
              <code class="dta-code">{{ row['folder'] }}</code>
            } @else if (row['active']) {
              <span class="dta-nofolder">{{ 'ADMIN.documentTypes.noFolder' | translate }}</span>
            } @else {
              <span class="dta-muted">—</span>
            }
          </ng-template>
          <ng-template dafCell="required" let-row>
            @if (row['required']) {
              <daf-badge [label]="'ADMIN.documentTypes.requiredYes' | translate"
                         [options]="{ variant: 'info', size: 'sm' }" />
            } @else {
              <span class="dta-muted">—</span>
            }
          </ng-template>
          <ng-template dafCell="active" let-row>
            <daf-badge
              [label]="(row['active'] ? 'ADMIN.documentTypes.active' : 'ADMIN.documentTypes.inactive') | translate"
              [options]="{ variant: row['active'] ? 'success' : 'neutral', size: 'sm' }" />
          </ng-template>
          <ng-template dafCell="_actions" let-row>
            <rh-row-actions [actions]="rowActions()" [row]="row" />
          </ng-template>
        </daf-data-table>
      </div>

      @if (filteredTypes().length > 0) {
        <div class="dta-footer">
          <span class="dta-count"><strong>{{ filteredTypes().length }}</strong> {{ 'ADMIN.documentTypes.typesWord' | translate }}</span>
          @if (totalPages() > 1) {
            <daf-pagination
              [currentPage]="currentPage()"
              [totalPages]="totalPages()"
              [totalElements]="filteredTypes().length"
              (pageChange)="currentPage.set($event)" />
          }
        </div>
      }

      <!-- Add / edit form, projected into the daf-modal-host via ModalService. -->
      <ng-template #formTpl>
        <div class="dta-form">
          <!-- Plusieurs pays affichés : on choisit celui du nouveau type (un type appartient à un pays). -->
          @if (multiPays() && !editing()) {
            <daf-select
              [options]="paysOptions()"
              [selected]="formPaysId() ? [formPaysId()] : []"
              [config]="{ label: ('ADMIN.multiPays.paysLabel' | translate), hint: ('ADMIN.multiPays.paysHint' | translate), searchable: true, fullWidth: true }"
              (selectedChange)="onFormPaysChange($event[0] )" />
          }
          <daf-form-field
            [options]="{ label: ('ADMIN.documentTypes.code' | translate),
                         hint: ('ADMIN.documentTypes.codeHint' | translate),
                         error: codeError() ? (codeError()! | translate) : undefined,
                         disabled: !!editing(), required: true, maxLength: 100, fullWidth: true }"
            [value]="fCode()"
            (valueChange)="fCode.set($any($event) )" />

          <div class="dta-form-row">
            <daf-form-field
              [options]="{ label: ('ADMIN.documentTypes.labelFr' | translate), required: true, maxLength: 200, fullWidth: true }"
              [value]="fLabelFr()"
              (valueChange)="fLabelFr.set($any($event) )" />
            <daf-form-field
              [options]="{ label: ('ADMIN.documentTypes.sortOrder' | translate),
                           hint: ('ADMIN.documentTypes.sortOrderHint' | translate), type: 'number', fullWidth: true }"
              [value]="fSortOrder()"
              (valueChange)="fSortOrder.set($event === null || $event === '' ? null : +$event)" />
          </div>

          <daf-form-field
            [options]="{ label: ('ADMIN.documentTypes.labelEn' | translate),
                         hint: ('ADMIN.documentTypes.labelEnHint' | translate), maxLength: 200, fullWidth: true }"
            [value]="fLabelEn()"
            (valueChange)="fLabelEn.set($any($event) )" />

          <daf-toggle
            [checked]="fRequired()"
            [options]="{ label: ('ADMIN.documentTypes.requiredToggle' | translate), labelPosition: 'right' }"
            (checkedChange)="fRequired.set($event)" />

          @if (editing(); as e) {
            <daf-toggle
              [checked]="fActive()"
              [options]="{ label: ('ADMIN.documentTypes.activeToggle' | translate), labelPosition: 'right',
                           disabled: isSystem(e.code) && e.active,
                           hint: isSystem(e.code) && e.active ? systemUse(e.code) : undefined }"
              (checkedChange)="fActive.set($event)" />
          }

          @if (!editing() && !formPaysTypes().length) {
            <div class="dta-warn">{{ 'ADMIN.documentTypes.unconfigured' | translate }}</div>
          }

          @if (formProblems().length) {
            <div class="dta-problems">
              @for (p of formProblems(); track p) { <span class="dta-problem">{{ p | translate }}</span> }
            </div>
          }
        </div>
        <div class="dta-form-footer">
          <daf-button [label]="'ADMIN.documentTypes.cancel' | translate"
                      variant="secondary" (onClick)="closeForm()" />
          <daf-button [label]="'ADMIN.documentTypes.save' | translate"
                      variant="teal"
                      [options]="{ disabled: !canSave() || saving(), loading: saving() }"
                      (onClick)="save()" />
        </div>
      </ng-template>
    </div>
  `,
  styles: [`
    .dta-wrap   { width:100% }
    .dta-header { margin-bottom:20px }
    .dta-title  { font-size:var(--text-headline-md);font-weight:600;color:var(--color-on-surface);margin:0 }
    .dta-sub    { font-size:var(--text-body-sm);color:var(--color-on-surface-variant);margin:3px 0 0;max-width:80ch }
    .dta-toolbar { display:block;margin-bottom:14px }

    .dta-error { background:var(--color-error-container);border-radius:8px;padding:10px 14px;
                 font-size:var(--text-body-sm);color:var(--color-on-error-container);margin-bottom:14px }
    .dta-warn  { background:color-mix(in srgb, var(--color-warning) 14%, transparent);
                 border-radius:8px;padding:9px 13px;font-size:var(--text-body-sm);color:var(--color-warning);margin-bottom:14px }

    .dta-name  { font-size:var(--text-body-sm);font-weight:600;color:var(--color-on-surface) }
    .dta-muted { font-size:var(--text-body-sm);color:var(--color-on-surface-variant) }
    .dta-code  { font-size:var(--text-body-sm);color:var(--color-on-surface);
                 background:var(--color-surface-container);padding:2px 7px;border-radius:6px;word-break:break-all }

    .dta-system { display:inline-flex;align-items:center;gap:3px;margin-left:8px;cursor:help;
                  font-size:var(--text-label-sm);color:var(--color-on-surface-variant);white-space:nowrap }
    .dta-system .material-symbols-outlined { font-size:14px }
    .dta-nofolder { font-size:var(--text-body-sm);color:var(--color-warning) }
    .dta-pays { display:inline-flex;align-items:center;gap:6px;font-size:var(--text-body-sm);color:var(--color-on-surface);white-space:nowrap }

    .dta-footer { display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:12px }
    .dta-count  { font-size:var(--text-body-sm);color:var(--color-on-surface-variant) }

    .dta-form     { display:flex;flex-direction:column;gap:14px }
    .dta-form-row { display:grid;grid-template-columns:1fr 140px;gap:12px }
    .dta-form .dta-warn { margin-bottom:0 }
    .dta-problems { display:flex;flex-wrap:wrap;gap:6px }
    .dta-problem  { font-size:var(--text-body-sm);color:var(--color-danger) }
    .dta-form-footer { display:flex;justify-content:flex-end;gap:10px;margin-top:16px;
                       padding-top:14px;border-top:1px solid var(--color-outline-variant) }

    .table-scroll { overflow-x:auto }

    @media (max-width: 480px) {
      .dta-form-row { grid-template-columns:1fr }
    }
  `],
})
export class DocumentTypesAdminComponent {
  /** L'entité que passe /rh/admin (repli quand aucun pays n'est connu) — les types sont par pays. */
  readonly paysId = input<number | null>(null);

  /** Pays affichés : drapeaux cochés, sinon tous ceux du sélecteur (voir `injectAdminViewPays`). */
  private readonly view = injectAdminViewPays(() => this.paysId());
  /** Plusieurs pays affichés → colonne Pays + choix du pays à la création. */
  readonly multiPays   = this.view.multi;
  readonly paysLabel   = this.view.label;
  readonly paysFlag    = this.view.flag;
  readonly paysOptions = this.view.options;
  readonly paysNames   = computed(() => this.view.ids().map(id => this.view.label(id)).join(', '));

  paysList(ids: number[]): string {
    return ids.map(id => this.paysLabel(id)).join(', ');
  }

  /** Recharge à chaque VRAI changement de pays affichés (drapeaux ou entité). */
  private loadedKey: string | null = null;
  private readonly followPays = effect(() => {
    const key = this.view.key();
    untracked(() => {
      if (key === this.loadedKey) return;
      // Premier passage : la page restaurée (`memory`) doit survivre.
      const first = this.loadedKey === null;
      this.loadedKey = key;
      if (!first) this.currentPage.set(0);
      this.load();
    });
  });

  private readonly svc   = inject(SharePointAdminService);
  private readonly i18n  = inject(TranslateService);
  private readonly modal = inject(ModalService);
  private modalRef: ModalRef | null = null;

  readonly formTpl  = viewChild.required<TemplateRef<unknown>>('formTpl');

  readonly types   = signal<DocTypeView[]>([]);
  /** Pays dont la liste a bien été lue (un pays en échec n'est pas « non configuré »). */
  private readonly loadedPays = signal<number[]>([]);
  readonly loading = signal(false);
  /** False until the first answer — the "no type yet" warning must not flash while loading. */
  readonly loaded  = signal(false);
  readonly error   = signal<string | null>(null);
  /** Id of the row being (de)activated — its action is greyed meanwhile. */
  readonly busyId  = signal<number | null>(null);

  readonly activeCount = computed(() => this.types().filter(t => t.active).length);

  // ── Codes the application relies on ───────────────────────────────────────

  isSystem(code: string): boolean {
    return code in SYSTEM_TYPES;
  }

  /** Which flow uploads with this code — shown as the lock's tooltip and the form hint. */
  systemUse(code: string): string {
    const key = SYSTEM_TYPES[code];
    return key ? this.i18n.instant('ADMIN.documentTypes.system.usedBy', { flow: this.i18n.instant(key) }) : '';
  }

  /**
   * Protected codes absent or inactive in a CONFIGURED country. An unconfigured country runs on
   * the backend's built-in list, which has them all — no warning there.
   */
  readonly missingSystemTypes = computed<{ paysId: number; codes: string[] }[]>(() => {
    const rows = this.types();
    return this.loadedPays()
      .map(paysId => {
        const own = rows.filter(t => t.paysId === paysId);
        if (!own.length) return { paysId, codes: [] };
        return { paysId, codes: Object.keys(SYSTEM_TYPES).filter(code => !own.some(t => t.code === code && t.active)) };
      })
      .filter(m => m.codes.length);
  });

  /** Pays lus sans aucun type : ils tournent sur la liste par défaut du back. */
  readonly unconfiguredPays = computed(() => {
    const rows = this.types();
    return this.loadedPays().filter(p => !rows.some(t => t.paysId === p));
  });

  // ── SharePoint folder per type (read-only here, edited in SharePoint › Chemins) ──

  /** `paysId|code` → configured folder template, valid rows only (all displayed countries). */
  private readonly folders = signal<Record<string, string>>({});

  folderOf(t: DocTypeView): string | null {
    return this.folders()[t.paysId + '|' + t.code] ?? null;
  }

  private loadFolders(): void {
    const ids = this.view.ids();
    this.svc.listLocations().subscribe({
      next: rows => {
        const map: Record<string, string> = {};
        for (const l of rows) {
          // Same filter as the resolver and the SharePoint card: an inactive or invalid row
          // is "not configured" as far as an upload is concerned.
          if (l.paysId != null && ids.includes(l.paysId) && l.docKind && l.active && !l.problems.length) {
            map[l.paysId + '|' + l.docKind] = l.pathTemplate;
          }
        }
        this.folders.set(map);
      },
      // Informative column only — the catalogue stays fully usable without it.
      error: () => this.folders.set({}),
    });
  }

  // ── List: search, sort, page ──────────────────────────────────────────────

  readonly currentPage = signal(0);
  readonly sort        = signal<TableSort | null>(null);
  readonly searchQuery = signal('');
  /** Filtres du panneau « Filtrer » ('' / [] = pas de filtre ; « Dossier » en multi-sélection) — avec la recherche, avant tri et pagination. */
  readonly requiredFilter = signal('');
  readonly activeFilter   = signal('');
  readonly folderFilter   = signal<string[]>([]);

  /** Search, filters, sort and page kept while the user stays in /rh/admin. */
  private readonly memory = rememberAdminState('document-types', {
    currentPage: this.currentPage, sort: this.sort, searchQuery: this.searchQuery,
    requiredFilter: this.requiredFilter, activeFilter: this.activeFilter, folderFilter: this.folderFilter,
  });

  readonly filterFields = computed<FilterField[]>(() => {
    this.i18n.currentLang();
    const t = (k: string) => this.i18n.instant(k);
    // Les dossiers réellement configurés pour les pays affichés, plus « Aucun dossier ».
    const folders = [...new Set(Object.values(this.folders()))].sort((a, b) => a.localeCompare(b));
    return [
      { name: 'required', label: t('ADMIN.documentTypes.colRequired'), type: 'select',
        placeholder: t('ADMIN.filters.all'), options: yesNoOptions(this.i18n) },
      { name: 'active', label: t('ADMIN.documentTypes.colStatus'), type: 'select',
        placeholder: t('ADMIN.filters.all'),
        options: [
          { value: 'true',  label: t('ADMIN.documentTypes.active') },
          { value: 'false', label: t('ADMIN.documentTypes.inactive') },
        ] },
      { name: 'folder', label: t('ADMIN.documentTypes.colFolder'), type: 'multiselect', searchable: true,
        placeholder: t('ADMIN.filters.all'),
        options: [
          { value: NO_FOLDER_FILTER, label: t('ADMIN.documentTypes.noFolder') },
          ...folders.map(f => ({ value: f, label: f })),
        ] },
    ];
  });

  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.i18n.currentLang();
    return adminFilterConfig(this.i18n, {
      required: seedSelect(this.requiredFilter()),
      active:   seedSelect(this.activeFilter()),
      folder:   this.folderFilter(),
    });
  });

  applyFilters(r: FilterResult): void {
    this.requiredFilter.set(filterValue(r['required']));
    this.activeFilter.set(filterValue(r['active']));
    this.folderFilter.set(filterValues(r['folder']));
    this.currentPage.set(0);
  }

  onSearch(value: string): void {
    if (value === this.searchQuery()) return;   // daf-search-toolbar re-emits on blur
    this.searchQuery.set(value);
    this.currentPage.set(0);
  }

  onSortChange(key: string, dir: SortDirection): void {
    this.sort.set(toTableSort(key, dir));
    this.currentPage.set(0);
  }

  readonly filteredTypes = computed(() => {
    this.i18n.currentLang();
    const req = this.requiredFilter(), act = this.activeFilter(), fld = this.folderFilter();
    this.folders();
    const multi = this.multiPays();
    const list = this.types().filter(t => {
      const folder = this.folderOf(t);
      const folderOk = !fld.length || fld.some(f => f === NO_FOLDER_FILTER ? !folder : folder === f);
      return matchesBool(t.requiredForCompletion, req) && matchesBool(t.active, act) && folderOk;
    });
    return searchRows(list, this.searchQuery(), t => [
      t.code, t.labelFr, t.labelEn,
      multi ? this.paysLabel(t.paysId) : null,
      this.i18n.instant(t.active ? 'ADMIN.documentTypes.active' : 'ADMIN.documentTypes.inactive'),
    ]);
  });

  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.filteredTypes().length / PAGE_SIZE)));

  /** Tri : DOC_TYPE_SORT + le pays par son libellé. */
  private readonly sortAccessors: typeof DOC_TYPE_SORT = {
    ...DOC_TYPE_SORT,
    paysId: t => this.paysLabel(t.paysId) || null,
  };

  private readonly pagedTypes = computed(() => {
    const start = this.currentPage() * PAGE_SIZE;
    return sortByColumn(this.filteredTypes(), this.sort(), this.sortAccessors).slice(start, start + PAGE_SIZE);
  });

  readonly columns = computed<TableColumn[]>(() => {
    this.i18n.currentLang();
    const t = (k: string) => this.i18n.instant(k);
    return [
      { key: 'sortOrder', label: t('ADMIN.documentTypes.colOrder'),   align: 'center', width: '80px', sortable: true },
      ...(this.multiPays()
        ? [{ key: 'paysId', label: t('ADMIN.multiPays.colPays'), width: '150px', sortable: true, type: 'custom' } as TableColumn]
        : []),
      { key: 'labelFr',   label: t('ADMIN.documentTypes.colLabelFr'), sortable: true, type: 'custom' },
      { key: 'labelEn',   label: t('ADMIN.documentTypes.colLabelEn'), sortable: true, type: 'custom' },
      { key: 'code',      label: t('ADMIN.documentTypes.colCode'),    width: '230px', sortable: true, type: 'custom' },
      { key: 'folder',    label: t('ADMIN.documentTypes.colFolder'),  type: 'custom' },
      { key: 'required',  label: t('ADMIN.documentTypes.colRequired'), align: 'center', width: '110px', sortable: true, type: 'custom' },
      { key: 'active',    label: t('ADMIN.documentTypes.colStatus'),  align: 'center', width: '120px', sortable: true, type: 'custom' },
      rowMenuColumn(),
    ];
  });

  readonly tableConfig = computed<TableConfig>(() => {
    this.i18n.currentLang();
    const t = (k: string) => this.i18n.instant(k);
    const src = (row: TableRow) => row['_source'] as DocTypeView;
    // A seed read once by the table — tracking it would rebuild the config on every header click.
    const sort = untracked(this.sort);
    return {
      showHeader: false,
      hoverable:  true,
      loading:    this.loading(),
      emptyMessage: t('ADMIN.documentTypes.empty'),
      rowId: (row: TableRow) => src(row).id,
      resizableColumns:  true,
      resizableRows:     true,
      columnPicker:      true,
      columnPickerLabel: t('REQUESTS.TABLE.COLUMN_PICKER'),
      showReset:         true,
      resetLabel:        t('REQUESTS.TABLE.RESET'),
      sortLabel:         t('REQUESTS.TABLE.SORT_BY'),
      manualSort:        true,
      ...(sort ? { defaultSort: sort } : {}),
    };
  });

  /** Actions de ligne, regroupées dans le menu ⋮ de la colonne `_actions`. */
  readonly rowActions = computed<TableAction[]>(() => {
    this.i18n.currentLang();
    const t = (k: string) => this.i18n.instant(k);
    const src = (row: TableRow) => row['_source'] as DocTypeView;
    return [
      {
        id: 'edit', icon: 'edit',
        tooltip: t('ADMIN.documentTypes.edit'),
        onClick: (row: TableRow) => this.openForm(src(row)),
      },
      {
        // A code the app uploads with: shown, greyed, never clickable.
        id: 'locked', icon: 'lock',
        tooltip: t('ADMIN.documentTypes.system.cannotDeactivate'),
        hidden:   (row: TableRow) => !(src(row).active && this.isSystem(src(row).code)),
        disabled: () => true,
        onClick:  () => {},
      },
      {
        id: 'deactivate', icon: 'toggle_on',
        tooltip: t('ADMIN.documentTypes.deactivate'),
        hidden:   (row: TableRow) => !src(row).active || this.isSystem(src(row).code),
        disabled: (row: TableRow) => this.busyId() === src(row).id,
        onClick:  (row: TableRow) => this.deactivate(src(row)),
      },
      {
        id: 'reactivate', icon: 'toggle_off',
        tooltip: t('ADMIN.documentTypes.reactivate'),
        hidden:   (row: TableRow) => src(row).active,
        disabled: (row: TableRow) => this.busyId() === src(row).id,
        onClick:  (row: TableRow) => this.reactivate(src(row)),
      },
    ];
  });

  readonly rows = computed<TableRow[]>(() =>
    this.pagedTypes().map(t => ({
      sortOrder: t.sortOrder,
      paysId:    t.paysId,
      labelFr:   t.labelFr,
      labelEn:   t.labelEn,
      code:      t.code,
      required:  t.requiredForCompletion,
      active:    t.active,
      folder:    this.folderOf(t),
      systemUse: this.isSystem(t.code) ? this.systemUse(t.code) : null,
      _source:   t,
    })));

  // ── Loading ───────────────────────────────────────────────────────────────

  /** Jeton du dernier chargement : une réponse d'une ancienne sélection de pays est ignorée. */
  private loadSeq = 0;

  /**
   * Un appel par pays affiché, fusionnés et rangés par pays (ordre des drapeaux), ordre du
   * back gardé dans chaque pays. Chaque type garde le pays de l'appel qui l'a lu.
   * Un pays refusé ne bloque pas les autres ; il est nommé dans le bandeau d'erreur.
   */
  private load(): void {
    const ids = this.view.ids();
    const seq = ++this.loadSeq;
    const failed: number[] = [];
    this.loadFolders();
    this.loading.set(true);
    this.error.set(null);
    loadPerPays(ids, p => this.svc.listDocumentTypes(p).pipe(
      map(rows => (rows ?? []).map(r => ({ ...r, paysId: p }) as DocTypeView)),
      tap({ error: () => failed.push(p) }),
    )).subscribe(({ items, allFailed }) => {
      if (seq !== this.loadSeq) return;
      this.types.set([...items].sort((a, b) => this.view.rank(a.paysId) - this.view.rank(b.paysId)));
      this.loadedPays.set(ids.filter(p => !failed.includes(p)));
      this.loading.set(false);
      this.loaded.set(true);
      if (allFailed && ids.length) {
        this.error.set(this.i18n.instant('ADMIN.documentTypes.loadError'));
      } else if (failed.length) {
        this.error.set(this.i18n.instant('ADMIN.multiPays.loadErrorPays',
          { pays: this.paysList(failed) }));
      }
      // Restored page beyond the reloaded list → last existing page.
      if (this.currentPage() > this.totalPages() - 1) this.currentPage.set(this.totalPages() - 1);
    });
  }

  // ── Form ──────────────────────────────────────────────────────────────────

  readonly editing      = signal<DocTypeView | null>(null);
  /** Pays choisi dans la fenêtre de création (id en chaîne, pour `daf-select`). */
  readonly formPaysId   = signal<string>('');
  /** Pays du formulaire : celui de la ligne en modification, sinon le choix (défaut : l'entité). */
  private readonly formPays = computed<number | null>(() =>
    this.editing()?.paysId ?? (Number(this.formPaysId()) || this.view.main()));
  /** Les types déjà présents dans le pays du formulaire (code pris, ordre proposé, avertissement). */
  readonly formPaysTypes = computed(() => {
    const pays = this.formPays();
    return this.types().filter(t => t.paysId === pays);
  });
  readonly fCode        = signal('');
  readonly fLabelFr     = signal('');
  readonly fLabelEn     = signal('');
  readonly fSortOrder   = signal<number | null>(100);
  readonly fActive      = signal(true);
  readonly fRequired    = signal(false);
  readonly formProblems = signal<string[]>([]);
  readonly saving       = signal(false);

  /** Same normalisation as DocumentTypeService.save: trimmed, upper-cased. */
  private readonly codeNormalized = computed(() => this.fCode().trim().toUpperCase());

  /**
   * The server's code rule, plus one it does not have: the PUT is an upsert, so typing an
   * existing code would silently overwrite that type's labels instead of creating a new one.
   */
  readonly codeError = computed<string | null>(() => {
    if (this.editing()) return null;
    const code = this.codeNormalized();
    if (!code) return null;
    if (!/^[A-Z0-9_]{1,100}$/.test(code)) return 'ADMIN.documentTypes.errors.CODE_INVALID';
    if (this.formPaysTypes().some(t => t.code === code)) return 'ADMIN.documentTypes.errors.CODE_TAKEN';
    return null;
  });

  readonly canSave = computed(() =>
    (!!this.editing() || !!this.codeNormalized())
    && !this.codeError()
    && !!this.fLabelFr().trim());

  openForm(existing: DocTypeView | null): void {
    this.editing.set(existing);
    const main = this.view.main();
    this.formPaysId.set(main != null ? String(main) : '');
    this.formProblems.set([]);
    this.fCode.set(existing?.code ?? '');
    this.fLabelFr.set(existing?.labelFr ?? '');
    this.fLabelEn.set(existing?.labelEn ?? '');
    // A new type goes to the end of ITS country's list by default.
    this.fSortOrder.set(existing?.sortOrder ?? this.nextSortOrder());
    this.fActive.set(existing?.active ?? true);
    this.fRequired.set(existing?.requiredForCompletion ?? false);
    this.modalRef = this.modal.open({
      title: this.i18n.instant(existing ? 'ADMIN.documentTypes.editTitle' : 'ADMIN.documentTypes.addTitle'),
      body: this.formTpl(),
      size: 'md',
      closeOnBackdrop: false,
      minWidth: '360px', minHeight: '260px', resizable: true, maximizable: true,
    });
  }

  /** Ordre proposé à un nouveau type : après le dernier du pays du formulaire. */
  private nextSortOrder(): number {
    const own = this.formPaysTypes();
    return own.length ? Math.max(0, ...own.map(t => t.sortOrder)) + 10 : 100;
  }

  /** Autre pays choisi à la création : l'ordre proposé suit ce pays. */
  onFormPaysChange(value: string): void {
    this.formPaysId.set(value);
    if (!this.editing()) this.fSortOrder.set(this.nextSortOrder());
  }

  closeForm(): void {
    this.modalRef?.close();
  }

  save(): void {
    if (!this.canSave()) return;
    // Modification : le pays DE LA LIGNE ; création : le pays choisi (défaut : l'entité).
    const paysId = this.formPays();
    if (paysId == null) { this.formProblems.set(['ADMIN.documentTypes.saveError']); return; }
    const editing = this.editing();
    const code = editing?.code ?? this.codeNormalized();
    const required = this.fRequired();
    // The required flag (V121) is its own endpoint: only write it when it actually changes.
    const requiredChanged = required !== (editing?.requiredForCompletion ?? false);
    this.saving.set(true);
    this.formProblems.set([]);
    this.svc.saveDocumentType({
      paysId,
      code,
      labelFr:   this.fLabelFr().trim(),
      labelEn:   this.fLabelEn().trim() || null,
      active:    editing ? this.fActive() : true,
      sortOrder: this.fSortOrder() ?? undefined,
    }).subscribe({
      next: () => {
        if (!requiredChanged) { this.afterSave(); return; }
        // The type is saved either way; a refused flag must not undo it.
        this.svc.setRequired(paysId, code, required).subscribe({
          next:  () => this.afterSave(),
          error: err => {
            const cause = err?.error?.message as string | undefined;
            this.error.set(this.i18n.instant(err?.status === 409
              ? 'ADMIN.documentTypes.needsMigration' : 'ADMIN.documentTypes.saveError')
              + (cause ? ' — ' + cause : ''));
            this.afterSave();
          },
        });
      },
      error: err => {
        this.saving.set(false);
        // 422 carries DocumentTypeService's keys: DOC_TYPE.CODE.BLANK, DOC_TYPE.CODE.INVALID,
        // DOC_TYPE.LABEL.BLANK → ADMIN.documentTypes.errors.CODE_BLANK, …
        const problems: string[] | null = Array.isArray(err?.error) ? err.error : null;
        this.formProblems.set(problems?.length
          ? problems.map(p => 'ADMIN.documentTypes.errors.' + p.replace(/^DOC_TYPE\./, '').replace(/\./g, '_'))
          : ['ADMIN.documentTypes.saveError']);
      },
    });
  }

  private afterSave(): void {
    this.saving.set(false);
    this.modalRef?.close();
    this.error.set(null);
    this.load();
  }

  // ── Activation ────────────────────────────────────────────────────────────

  deactivate(row: DocTypeView): void {
    if (this.isSystem(row.code)) return;   // the action is hidden; this is the belt to its braces
    this.busyId.set(row.id);
    this.error.set(null);
    this.svc.deactivateDocumentType(row.id).subscribe({
      next:  () => { this.busyId.set(null); this.load(); },
      error: () => { this.busyId.set(null); this.error.set(this.i18n.instant('ADMIN.documentTypes.saveError')); },
    });
  }

  /** No dedicated endpoint: the upsert with active=true and every other field unchanged. */
  reactivate(row: DocTypeView): void {
    this.busyId.set(row.id);
    this.error.set(null);
    this.svc.saveDocumentType({
      paysId: row.paysId, code: row.code, labelFr: row.labelFr, labelEn: row.labelEn,
      active: true, sortOrder: row.sortOrder,
    }).subscribe({
      next:  () => { this.busyId.set(null); this.load(); },
      error: () => { this.busyId.set(null); this.error.set(this.i18n.instant('ADMIN.documentTypes.saveError')); },
    });
  }
}
