import {
  Component, computed, effect, ElementRef, inject, input, OnInit, signal, TemplateRef, untracked, ViewChild, viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { catchError, of, tap } from 'rxjs';
import { injectAdminViewPays, loadPerPays } from './admin-view-pays';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

import { AdminService } from './admin.service';
import {
  DocumentTemplate, SaveDocumentTemplateRequest,
  TEMPLATE_CATEGORIES, VariableDef,
} from './models/admin.model';
import {
  ButtonComponent, StatusBadgeComponent, SelectComponent,
  DataTableComponent, DafCellDirective, TableAction, TableColumn, TableConfig, TableRow,
  ModalService, ModalRef,
  SearchToolbarComponent, SearchToolbarFilterConfig, FilterField, FilterResult, ToolbarAction,
} from '@khalilrebhiitec/daf360';
import { searchRows } from '../../shared/table-sort.utils';
import { RowActionsMenuComponent, rowMenuColumn } from '../../shared/row-actions-menu.component';
import { rememberAdminState } from './admin-section-state';
import { filterValues } from './admin-filters';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';

/** Guide of the « Maquettes documents » card, started from « Aide & guides ». */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'article', titleKey: 'ADMIN_DOCUMENT_TEMPLATES_GUIDE.WELCOME.TITLE', textKey: 'ADMIN_DOCUMENT_TEMPLATES_GUIDE.WELCOME.TEXT' },
  { icon: 'search', titleKey: 'ADMIN_DOCUMENT_TEMPLATES_GUIDE.TOOLBAR.TITLE', textKey: 'ADMIN_DOCUMENT_TEMPLATES_GUIDE.TOOLBAR.TEXT', target: 'document-templates-toolbar' },
  { icon: 'add', titleKey: 'ADMIN_DOCUMENT_TEMPLATES_GUIDE.NEW.TITLE', textKey: 'ADMIN_DOCUMENT_TEMPLATES_GUIDE.NEW.TEXT', target: 'document-templates-toolbar' },
  { icon: 'code', titleKey: 'ADMIN_DOCUMENT_TEMPLATES_GUIDE.CONTENT.TITLE', textKey: 'ADMIN_DOCUMENT_TEMPLATES_GUIDE.CONTENT.TEXT', target: 'document-templates-toolbar' },
  { icon: 'table_rows', titleKey: 'ADMIN_DOCUMENT_TEMPLATES_GUIDE.TABLE.TITLE', textKey: 'ADMIN_DOCUMENT_TEMPLATES_GUIDE.TABLE.TEXT', target: 'document-templates-table' },
  { icon: 'picture_as_pdf', titleKey: 'ADMIN_DOCUMENT_TEMPLATES_GUIDE.USAGE.TITLE', textKey: 'ADMIN_DOCUMENT_TEMPLATES_GUIDE.USAGE.TEXT', target: 'document-templates-table' },
  { icon: 'help', titleKey: 'ADMIN_DOCUMENT_TEMPLATES_GUIDE.END.TITLE', textKey: 'ADMIN_DOCUMENT_TEMPLATES_GUIDE.END.TEXT' },
];

const DEFAULT_HTML = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<style>
  body        { font-family: Arial, sans-serif; margin: 50px; font-size: 14px; line-height: 1.8; color: #333; }
  .header     { text-align: center; margin-bottom: 40px; }
  .company    { font-size: 16px; font-weight: bold; }
  .title      { font-size: 18px; font-weight: bold; text-align: center; margin: 30px 0; text-transform: uppercase; text-decoration: underline; }
  .content    { margin: 20px 0; }
  .signature  { margin-top: 60px; text-align: right; }
  p           { margin: 10px 0; }
</style>
</head>
<body>
  <div class="header">
    <div class="company">{{company.name}}</div>
  </div>

  <div class="title">Attestation de travail</div>

  <div class="content">
    <p>Je soussigné(e), <strong>{{company.dgName}}</strong>, {{company.dgTitle}},</p>
    <p>certifie que <strong>{{employee.fullName}}</strong> est employé(e) au sein de notre entreprise
    depuis le <strong>{{employee.startDate}}</strong>, en qualité de <strong>{{employee.position}}</strong>.</p>
    <p>La présente attestation est délivrée à l'intéressé(e) pour servir et valoir ce que de droit.</p>
  </div>

  <div class="signature">
    <p>Tunis, le {{date.today}}</p>
    <br/><br/>
    <p>Le Directeur Général</p>
    <p><strong>{{company.dgName}}</strong></p>
  </div>
</body>
</html>`;

@Component({
  selector: 'app-document-templates-admin',
  standalone: true,
  imports: [FormsModule, ButtonComponent, StatusBadgeComponent, SelectComponent, DataTableComponent, DafCellDirective, SearchToolbarComponent, TranslatePipe, PageGuideComponent, RowActionsMenuComponent],
  template: `
    <rh-page-guide storageKey="admin-document-templates" [steps]="guideSteps" />

    <!-- Header -->
    <div class="tmpl-header">
      <h3 class="section-title">{{ 'ADMIN.docs.templates.title' | translate }}</h3>
      <p class="section-sub">{{ 'ADMIN.docs.templates.subtitle' | translate }} ({{'{{'}}variable.clé{{'}}'}}).</p>
      @if (multiPays()) {
        <p class="section-sub">{{ 'ADMIN.multiPays.subtitle' | translate:{ pays: paysNames() } }}</p>
      }
    </div>

    @if (loadError()) { <div class="error-banner load-error">{{ loadError() }}</div> }

    <!-- Same bar as the other lists: search, the category / inactive filters (server-side,
         they reload the list) in the Filtres panel, "Nouvelle maquette", and [table] puts
         the table's reset + column picker right of Filtres. -->
    <daf-search-toolbar class="mb-4 block" data-guide="document-templates-toolbar"
      [placeholder]="'REQUESTS.TABLE.SEARCH' | translate"
      [value]="searchQuery()"
      [debounce]="200"
      (valueChange)="onSearch($event)"
      [filterFields]="filterFields()"
      [filterConfig]="filterConfig()"
      (filterApply)="onFilterApply($event)"
      [actions]="toolbarActions()"
      (action)="onToolbarAction($event)"
      [table]="tmplTable() ?? null" />

    <!-- List -->
    @if (loading()) {
      <div class="skeleton-wrap" data-guide="document-templates-table">
        @for (_ of [1,2,3]; track $index) { <div class="skeleton-row"></div> }
      </div>
    } @else if (tableRows().length === 0) {
      <div class="empty-state" data-guide="document-templates-table">
        <span class="material-symbols-outlined">description</span>
        <p>{{ 'ADMIN.docs.templates.empty' | translate }}</p>
      </div>
    } @else {
      <!-- Real daf-data-table, same convention as the other admin catalog pages. -->
      <div class="table-scroll" data-guide="document-templates-table">
      <daf-data-table #tmplTable [columns]="columns()" [rows]="tableRows()" [config]="tableConfig()">
        <ng-template dafCell="paysId" let-row>
          <span class="tmpl-pays">
            @if (paysFlag(row['paysId']); as flag) { <span [class]="flag"></span> }
            {{ paysLabel(row['paysId']) }}
          </span>
        </ng-template>

        <ng-template dafCell="name" let-row>
          <span class="tmpl-name">{{ row['_source'].name }}</span>
          @if (row['_source'].description) { <span class="tmpl-desc">{{ row['_source'].description }}</span> }
          @if (row['_source'].sharepointLocation) {
            <span class="tmpl-sharepoint">
              <span class="material-symbols-outlined">folder</span>{{ row['_source'].sharepointLocation }}
            </span>
          }
        </ng-template>

        <ng-template dafCell="category" let-row>
          <span class="cat-badge cat-{{ row['_source'].category.toLowerCase() }}">{{ categoryLabel(row['_source'].category) }}</span>
        </ng-template>

        <ng-template dafCell="variables" let-row>
          @if (row['_source'].variables?.length) {
            <span class="var-count">{{ row['_source'].variables.length }} {{ (row['_source'].variables.length > 1 ? 'ADMIN.docs.templates.variablePlural' : 'ADMIN.docs.templates.variableSingular') | translate }}</span>
          } @else {
            <span class="no-vars">—</span>
          }
        </ng-template>

        <ng-template dafCell="isActive" let-row>
          <daf-badge [label]="(row['_source'].isActive ? 'ADMIN.docs.templates.active' : 'ADMIN.docs.templates.inactive') | translate"
            [options]="{ variant: row['_source'].isActive ? 'success' : 'neutral', size: 'sm' }" />
        </ng-template>

        <ng-template dafCell="_actions" let-row>
          <rh-row-actions [actions]="rowActions()" [row]="row" />
        </ng-template>
      </daf-data-table>
      </div>
    }

    <!-- Create / Edit modal body — projected into the real daf-modal-host via ModalService. -->
    <ng-template #bodyTpl>
      <!-- Meta fields -->
      <div class="meta-grid">
        <!-- Plusieurs pays affichés : on choisit celui de la nouvelle maquette. -->
        @if (multiPays() && !editingId()) {
          <div class="field-full">
            <daf-select
              [options]="paysOptions()"
              [selected]="form.paysId ? [form.paysId + ''] : []"
              [config]="{ label: ('ADMIN.multiPays.paysLabel' | translate), hint: ('ADMIN.multiPays.paysHint' | translate), searchable: true, fullWidth: true }"
              (selectedChange)="onFormPaysChange($event[0])" />
          </div>
        }
        <div>
          <label class="form-label">{{ 'ADMIN.docs.templates.nameLabel' | translate }}</label>
          <input class="form-input" type="text" [(ngModel)]="form.name"
            [placeholder]="'ADMIN.docs.templates.namePlaceholder' | translate" />
        </div>
        <div>
          <label class="form-label">{{ 'ADMIN.docs.templates.categoryLabel' | translate }}</label>
          <select class="form-input" [(ngModel)]="form.category">
            <option value="">{{ 'ADMIN.docs.templates.selectPlaceholder' | translate }}</option>
            @for (c of TEMPLATE_CATEGORIES; track c) {
              <option [value]="c">{{ categoryLabel(c) }}</option>
            }
          </select>
        </div>
        <div class="field-full">
          <label class="form-label">{{ 'ADMIN.docs.templates.descriptionLabel' | translate }}</label>
          <input class="form-input" type="text" [(ngModel)]="form.description"
            [placeholder]="'ADMIN.docs.templates.descriptionPlaceholder' | translate" />
        </div>
        <div class="field-full">
          <label class="form-label">{{ 'ADMIN.docs.templates.sharepointLocationLabel' | translate }}</label>
          <input class="form-input" type="text" [(ngModel)]="form.sharepointLocation"
            [placeholder]="'ADMIN.docs.templates.sharepointLocationPlaceholder' | translate" />
          <p class="field-hint">{{ 'ADMIN.docs.templates.sharepointLocationHint' | translate }}</p>
        </div>
      </div>

      <!-- Editor + Variable picker -->
      <div class="editor-layout">
        <!-- Left: HTML editor -->
        <div class="editor-pane">
          <div class="editor-toolbar">
            <label class="form-label" style="margin:0">{{ 'ADMIN.docs.templates.htmlLabel' | translate }}</label>
            <button class="toolbar-btn" [title]="'ADMIN.docs.templates.insertDefaultTooltip' | translate"
              (click)="insertDefaultTemplate()">
              <span class="material-symbols-outlined">restart_alt</span> {{ 'ADMIN.docs.templates.templateBtn' | translate }}
            </button>
          </div>
          <textarea
            #htmlEditor
            id="html-editor"
            class="html-textarea"
            [(ngModel)]="form.htmlContent"
            rows="22"
            spellcheck="false"
            [placeholder]="'ADMIN.docs.templates.htmlPlaceholder' | translate"
          ></textarea>
        </div>

        <!-- Right: Variable picker -->
        <div class="var-panel">
          <div class="var-panel-title">{{ 'ADMIN.docs.templates.availableVariables' | translate }}</div>
          <p class="var-hint">{{ 'ADMIN.docs.templates.variableHint' | translate }}</p>

          @if (variableGroups().length === 0) {
            <div class="var-loading">{{ 'ADMIN.docs.templates.loading' | translate }}</div>
          } @else {
            @for (group of variableGroups(); track group.name) {
              <div class="var-group">
                <div class="var-group-label">{{ groupLabel(group.name) }}</div>
                @for (v of group.vars; track v.key) {
                  <button class="var-chip" (click)="insertVariable(v.key)">
                    <code class="var-code">{{ '{{' + v.key + '}}' }}</code>
                    <span class="var-label-text">{{ variableLabel(v) }}</span>
                  </button>
                }
              </div>
            }
          }

          <!-- Preview profile ID -->
          <div class="preview-section">
            <div class="var-group-label" style="margin-top:16px">{{ 'ADMIN.docs.templates.preview' | translate }}</div>
            <label class="form-label" style="margin-top:8px">{{ 'ADMIN.docs.templates.previewProfileLabel' | translate }}</label>
            <input class="form-input" type="number" [(ngModel)]="previewProfileId"
              [placeholder]="'ADMIN.docs.templates.previewProfilePlaceholder' | translate" />
            <daf-button [label]="'ADMIN.docs.templates.previewPdf' | translate" variant="ghost"
              [options]="{ iconStart: 'visibility', loading: previewing(), size: 'sm' }"
              (onClick)="preview()" style="margin-top:8px;display:block" />
          </div>
        </div>
      </div>

      @if (formError()) {
        <div class="error-banner">{{ formError() }}</div>
      }

      <div class="modal-footer">
        <daf-button [label]="'ADMIN.docs.templates.cancel' | translate" variant="secondary" (onClick)="closeForm()" />
        <daf-button
          [label]="(editingId() ? 'ADMIN.docs.templates.save' : 'ADMIN.docs.templates.create') | translate"
          variant="teal"
          [options]="{ loading: saving(), disabled: !isFormValid() }"
          (onClick)="save()"
        />
      </div>
    </ng-template>
  `,
  styles: [`
    .tmpl-header    { margin-bottom:16px }
    .section-title  { font-size:15px;font-weight:700;color:var(--color-text);margin:0 0 4px }
    .section-sub    { font-size:13px;color:var(--color-text-muted);margin:0 }

    .skeleton-wrap  { display:flex;flex-direction:column;gap:8px }
    .skeleton-row   { height:52px;background:var(--color-bg-secondary);border-radius:6px;animation:pulse 1.4s ease-in-out infinite }
    @keyframes pulse{ 0%,100%{opacity:1}50%{opacity:.5} }

    .empty-state    { display:flex;flex-direction:column;align-items:center;gap:8px;padding:48px;color:var(--color-text-muted);text-align:center }
    .empty-state .material-symbols-outlined { font-size:40px;opacity:.4 }
    .empty-state p  { font-size:13px;margin:0 }

    .table-scroll   { overflow-x:auto }
    .load-error     { margin:0 0 12px }
    .tmpl-pays      { display:inline-flex;align-items:center;gap:6px;font-size:13px;white-space:nowrap }
    .tmpl-name      { display:block;font-weight:600;font-size:13px }
    .tmpl-desc      { display:block;font-size:11px;color:var(--color-text-muted);margin-top:2px }
    .tmpl-sharepoint{ display:flex;align-items:center;gap:3px;font-size:10.5px;color:var(--color-text-muted);margin-top:2px;font-family:monospace }
    .tmpl-sharepoint .material-symbols-outlined { font-size:12px }
    .cat-badge      { font-size:11px;font-weight:600;padding:2px 8px;border-radius:999px;background:var(--color-bg-secondary) }
    .cat-badge.cat-attestation { background:#dbeafe;color:#1d4ed8 }
    .cat-badge.cat-contract    { background:#d1fae5;color:#065f46 }
    .cat-badge.cat-lettre      { background:#fef9c3;color:#854d0e }
    .cat-badge.cat-entretien   { background:#ede9fe;color:#5b21b6 }
    .cat-badge.cat-autre       { background:var(--color-bg-secondary);color:var(--color-text-muted) }
    .var-count      { font-size:12px;color:var(--color-text-muted) }
    .no-vars        { color:var(--color-text-muted);opacity:.4 }
    .col-actions    { display:flex;gap:2px }
    .icon-btn       { background:none;border:none;cursor:pointer;padding:4px;border-radius:6px;color:var(--color-text-muted);display:flex;align-items:center;transition:background .12s }
    .icon-btn:hover { background:var(--color-bg-secondary);color:var(--color-text) }
    .icon-btn .material-symbols-outlined { font-size:18px }

    /* Modal body */
    .modal-footer   { display:flex;justify-content:flex-end;gap:8px;margin-top:16px;padding-top:16px;border-top:1px solid var(--color-border) }

    .meta-grid      { display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:16px }
    .field-full     { grid-column:1/-1 }
    .form-label     { display:block;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.4px;color:var(--color-text-muted);margin-bottom:4px }
    .form-input     { width:100%;padding:8px 12px;border:1px solid var(--color-border);border-radius:8px;font-size:13px;font-family:inherit;background:var(--color-surface);color:var(--color-text);outline:none;box-sizing:border-box }
    .form-input:focus { border-color:var(--color-primary) }
    .field-hint     { font-size:11px;color:var(--color-text-muted);margin:4px 0 0;line-height:1.5 }

    /* Editor layout */
    .editor-layout  { display:grid;grid-template-columns:1fr 260px;gap:16px;align-items:start }
    .editor-pane    { display:flex;flex-direction:column;gap:8px }
    .editor-toolbar { display:flex;justify-content:space-between;align-items:center }
    .toolbar-btn    { display:flex;align-items:center;gap:4px;padding:5px 10px;border:1px solid var(--color-border);border-radius:7px;background:var(--color-surface);color:var(--color-text-muted);font-size:12px;cursor:pointer;transition:background .12s }
    .toolbar-btn:hover { background:var(--color-bg-secondary);color:var(--color-text) }
    .toolbar-btn .material-symbols-outlined { font-size:16px }
    .html-textarea  { width:100%;box-sizing:border-box;padding:12px;border:1px solid var(--color-border);border-radius:8px;font-family:'Cascadia Code','Fira Code',monospace;font-size:12px;line-height:1.6;background:var(--color-bg-secondary);color:var(--color-text);resize:vertical;outline:none;tab-size:2 }
    .html-textarea:focus { border-color:var(--color-primary) }

    /* Variable panel */
    .var-panel       { background:var(--color-bg-secondary);border:1px solid var(--color-border);border-radius:10px;padding:14px;display:flex;flex-direction:column;gap:4px;max-height:600px;overflow-y:auto }
    .var-panel-title { font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--color-text-muted);margin-bottom:4px }
    .var-hint        { font-size:11px;color:var(--color-text-muted);margin:0 0 10px;line-height:1.5 }
    .var-group       { margin-bottom:8px }
    .var-group-label { font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--color-primary);margin-bottom:4px }
    .var-chip        { width:100%;text-align:left;padding:5px 8px;border:1px solid var(--color-border);border-radius:6px;background:var(--color-surface);cursor:pointer;display:flex;flex-direction:column;gap:1px;transition:background .12s }
    .var-chip:hover  { background:var(--color-primary);border-color:var(--color-primary) }
    .var-chip:hover .var-code,
    .var-chip:hover .var-label-text { color:#fff }
    .var-code        { font-family:monospace;font-size:10px;color:var(--color-primary) }
    .var-label-text  { font-size:10px;color:var(--color-text-muted) }
    .var-loading     { font-size:12px;color:var(--color-text-muted);padding:8px }
    .preview-section { border-top:1px solid var(--color-border);margin-top:12px;padding-top:12px }

    .error-banner   { margin-top:12px;padding:10px 14px;border-radius:8px;background:#fee2e2;color:#991b1b;font-size:13px }

    @media(max-width:800px) {
      .editor-layout   { grid-template-columns:1fr }
      .var-panel       { max-height:250px }
    }
    @media(max-width:500px) { .meta-grid { grid-template-columns:1fr } }
  `],
})
export class DocumentTemplatesAdminComponent implements OnInit {
  private svc = inject(AdminService);
  private translate = inject(TranslateService);
  private modal = inject(ModalService);
  private modalRef?: ModalRef;
  bodyTpl = viewChild.required<TemplateRef<unknown>>('bodyTpl');

  /** L'entité que passe /rh/admin (repli quand aucun pays n'est connu) — les maquettes sont par pays. */
  readonly paysId = input<number | null>(null);

  /** Pays affichés : drapeaux cochés, sinon tous ceux du sélecteur (voir `injectAdminViewPays`). */
  private readonly view = injectAdminViewPays(() => this.paysId());
  /** Plusieurs pays affichés → colonne Pays + choix du pays à la création. */
  readonly multiPays   = this.view.multi;
  readonly paysLabel   = this.view.label;
  readonly paysFlag    = this.view.flag;
  readonly paysOptions = this.view.options;
  readonly paysNames   = computed(() => this.view.ids().map(id => this.view.label(id)).join(', '));

  /** Recharge à chaque VRAI changement de pays affichés (drapeaux ou entité). */
  private loadedKey: string | null = null;
  private readonly followPays = effect(() => {
    const key = this.view.key();
    untracked(() => {
      if (key === this.loadedKey) return;
      this.loadedKey = key;
      this.load();
    });
  });

  /** Pays dont le chargement a échoué (les autres restent affichés). */
  readonly loadError = signal<string | null>(null);

  readonly guideSteps = GUIDE_STEPS;

  @ViewChild('htmlEditor') htmlEditorRef!: ElementRef<HTMLTextAreaElement>;

  protected readonly TEMPLATE_CATEGORIES = TEMPLATE_CATEGORIES;

  // ── State ──────────────────────────────────────────────────────────────────
  /**
   * Server-side filters (they reload the list) — set from the toolbar's Filtres panel.
   * Catégories cochées : une seule part au serveur (comme avant), plusieurs se filtrent ici.
   */
  filterCategory = signal<string[]>([]);
  showInactive   = signal(false);
  /** Toolbar search text — narrows the loaded list on what each row shows. */
  searchQuery    = signal('');

  /** La catégorie cochée quand il n'y en a qu'une ('' sinon) : filtre serveur et catégorie proposée à la création. */
  private singleCategory(): string {
    const cats = this.filterCategory();
    return cats.length === 1 ? cats[0] : '';
  }

  // ── Mémoire de la section ──────────────────────────────────────────────────
  /** Recherche et filtres gardés tant qu'on reste dans /rh/admin (voir `rememberAdminState`). */
  private readonly memory = rememberAdminState('document-templates', {
    filterCategory: this.filterCategory, showInactive: this.showInactive, searchQuery: this.searchQuery,
  });

  loading        = signal(false);
  rows           = signal<DocumentTemplate[]>([]);
  variables      = signal<VariableDef[]>([]);

  editingId = signal<number | null>(null);
  saving    = signal(false);
  previewing = signal(false);
  formError = signal<string | null>(null);

  previewProfileId: number | null = null;

  form: SaveDocumentTemplateRequest & { description: string; sharepointLocation: string } = {
    paysId:             0,
    category:           '',
    name:               '',
    description:        '',
    htmlContent:        '',
    sharepointLocation: '',
  };

  /**
   * Library table tools are on, same as the other RH tables. **No `manualSort`**: the template
   * list is not paginated — every row is already rendered — so the library's own client-side
   * sort orders the whole set, through `sortAccessor`s on the raw values.
   */
  readonly columns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    const tpl = (row: TableRow) => row['_source'] as DocumentTemplate;
    return [
      ...(this.multiPays()
        ? [{ key: 'paysId', label: this.translate.instant('ADMIN.multiPays.colPays'), width: '150px', sortable: true,
             sortAccessor: (row: TableRow) => this.paysLabel(tpl(row).paysId) || null } as TableColumn]
        : []),
      { key: 'name',     label: this.translate.instant('ADMIN.docs.templates.colName'), sortable: true,
        sortAccessor: (row) => tpl(row).name || null },
      // The translated category label — what the badge shows — not the stored code.
      { key: 'category',  label: this.translate.instant('ADMIN.docs.templates.colCategory'), sortable: true,
        sortAccessor: (row) => this.categoryLabel(tpl(row).category) || null },
      { key: 'variables', label: this.translate.instant('ADMIN.docs.templates.colVariables'), sortable: true,
        sortAccessor: (row) => tpl(row).variables?.length ?? 0 },
      { key: 'isActive',  label: this.translate.instant('ADMIN.docs.templates.colStatus'), sortable: true,
        sortAccessor: (row) => (tpl(row).isActive ? 1 : 0) },
      rowMenuColumn(),
    ];
  });

  /** The table (absent while loading / when empty) — handed to the toolbar's `[table]`. */
  readonly tmplTable = viewChild<DataTableComponent>('tmplTable');

  // "Nouvelle maquette" stays a primary toolbar action (blue), not a teal daf-button: the
  // Filtres trigger right next to it is teal, and two teal buttons side by side read as one.
  readonly toolbarActions = computed<ToolbarAction[]>(() => {
    this.translate.currentLang();
    return [
      { id: 'create', label: this.translate.instant('ADMIN.docs.templates.newTemplate'), icon: 'add',
        position: 'right', variant: 'primary' },
    ];
  });

  onToolbarAction(id: string): void {
    if (id === 'create') this.openAdd();
  }

  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    return [
      {
        name: 'category',
        label: this.translate.instant('ADMIN.docs.templates.colCategory'),
        type: 'multiselect',
        placeholder: this.translate.instant('ADMIN.docs.templates.allCategories'),
        options: TEMPLATE_CATEGORIES.map(c => ({ value: c, label: this.categoryLabel(c) })),
      },
      {
        name: 'showInactive',
        label: this.translate.instant('ADMIN.docs.templates.showInactive'),
        type: 'checkbox',
      },
    ];
  });

  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => ({
    initialValues: {
      category: this.filterCategory(),
      showInactive: this.showInactive(),
    },
  }));

  onSearch(value: string): void {
    if (value !== this.searchQuery()) this.searchQuery.set(value);
  }

  /** Apply (or the panel's Reset, which applies the cleared result): reload only on a change. */
  onFilterApply(result: FilterResult): void {
    const category = filterValues(result['category']);
    const showInactive = result['showInactive'] === true;
    if (category.join('|') === this.filterCategory().join('|') && showInactive === this.showInactive()) return;
    this.filterCategory.set(category);
    this.showInactive.set(showInactive);
    this.load();
  }

  /** Not paginated: the search simply narrows the loaded list. */
  readonly tableRows = computed<TableRow[]>(() => {
    this.translate.currentLang();
    const varWord = (n: number) => this.translate.instant(
      n > 1 ? 'ADMIN.docs.templates.variablePlural' : 'ADMIN.docs.templates.variableSingular');
    const multi = this.multiPays();
    const cats = this.filterCategory();
    const rows = cats.length > 1 ? this.rows().filter(t => cats.includes(t.category)) : this.rows();
    const visible = searchRows(rows, this.searchQuery(), t => [
      multi ? this.paysLabel(t.paysId) : null,
      t.name, t.description, t.sharepointLocation, this.categoryLabel(t.category),
      t.variables?.length ? `${t.variables.length} ${varWord(t.variables.length)}` : null,
      this.translate.instant(t.isActive ? 'ADMIN.docs.templates.active' : 'ADMIN.docs.templates.inactive'),
    ]);
    return visible.map(t => ({
      paysId:    t.paysId,
      name:      t.name,
      category:  t.category,
      variables: t.variables?.length ?? 0,
      isActive:  t.isActive,
      _source:   t,
    }));
  });

  readonly tableConfig = computed<TableConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return {
      showHeader: false,
      hoverable: true,
      // Stable row identity: row heights and sorting are keyed by it, not by render index.
      rowId: (row: TableRow) => (row['_source'] as DocumentTemplate).id,
      resizableColumns:  true,
      resizableRows:     true,
      columnPicker:      true,
      columnPickerLabel: t('REQUESTS.TABLE.COLUMN_PICKER'),
      showReset:         true,
      resetLabel:        t('REQUESTS.TABLE.RESET'),
      sortLabel:         t('REQUESTS.TABLE.SORT_BY'),
    };
  });

  /** Actions de ligne, regroupées dans le menu ⋮ de la colonne `_actions`. */
  readonly rowActions = computed<TableAction[]>(() => {
    this.translate.currentLang();
    return [
      {
        id: 'edit', icon: 'edit',
        tooltip: this.translate.instant('ADMIN.docs.templates.edit'),
        onClick: (row: TableRow) => this.openEdit(row['_source'] as DocumentTemplate),
      },
      {
        id: 'deactivate', icon: 'toggle_on',
        tooltip: this.translate.instant('ADMIN.docs.templates.deactivate'),
        hidden: (row: TableRow) => !(row['_source'] as DocumentTemplate).isActive,
        onClick: (row: TableRow) => this.toggleActive(row['_source'] as DocumentTemplate),
      },
      {
        id: 'activate', icon: 'toggle_off',
        tooltip: this.translate.instant('ADMIN.docs.templates.activate'),
        hidden: (row: TableRow) => (row['_source'] as DocumentTemplate).isActive,
        onClick: (row: TableRow) => this.toggleActive(row['_source'] as DocumentTemplate),
      },
    ];
  });

  /**
   * The variable catalog comes from the backend in French only (DocumentVariableCatalog.java),
   * so labels are translated here by variable key; a variable with no i18n entry keeps the
   * backend's French label.
   */
  variableLabel(v: VariableDef): string {
    const key = 'ADMIN.docs.templates.vars.' + v.key.replace(/\./g, '_');
    const label = this.translate.instant(key);
    return label !== key ? label : v.labelFr;
  }

  /** Same for the group name ("Employé", "Entreprise"…), keyed on its unaccented upper case. */
  groupLabel(name: string): string {
    const code = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    const key = 'ADMIN.docs.templates.varGroups.' + code;
    const label = this.translate.instant(key);
    return label !== key ? label : name;
  }

  readonly variableGroups = computed(() => {
    const map = new Map<string, VariableDef[]>();
    for (const v of this.variables()) {
      const list = map.get(v.group) ?? [];
      list.push(v);
      map.set(v.group, list);
    }
    return Array.from(map.entries()).map(([name, vars]) => ({ name, vars }));
  });

  ngOnInit() {
    // Not paysId-dependent — the variable catalog is global, fetched once.
    this.svc.getTemplateVariables()
      .pipe(catchError(() => of([])))
      .subscribe(v => this.variables.set(v));
  }

  /** Jeton du dernier chargement : une réponse d'une ancienne sélection de pays est ignorée. */
  private loadSeq = 0;

  /**
   * Un appel par pays affiché, fusionnés et rangés par pays (ordre des drapeaux), ordre du
   * back gardé dans chaque pays. Un pays en échec ne bloque pas les autres ; il est nommé
   * dans le bandeau.
   */
  load() {
    const ids = this.view.ids();
    const seq = ++this.loadSeq;
    const failed: number[] = [];
    this.loading.set(true);
    loadPerPays(ids, p => this.svc.listTemplates(p, this.singleCategory() || undefined, this.showInactive()).pipe(
      tap({ error: () => failed.push(p) }),
    )).subscribe(({ items }) => {
      if (seq !== this.loadSeq) return;
      const rank = (t: DocumentTemplate) => this.view.rank(t.paysId);
      this.rows.set([...items].sort((a, b) => rank(a) - rank(b)));
      this.loadError.set(failed.length
        ? this.translate.instant('ADMIN.multiPays.loadErrorPays', { pays: failed.map(p => this.paysLabel(p)).join(', ') })
        : null);
      this.loading.set(false);
    });
  }

  /** Autre pays choisi à la création. */
  onFormPaysChange(value: string | undefined): void {
    const id = Number(value);
    if (Number.isInteger(id) && id > 0) this.form.paysId = id;
  }

  openAdd() {
    this.editingId.set(null);
    this.form = {
      paysId:             this.view.main() ?? 0,
      category:           this.singleCategory(),
      name:               '',
      description:        '',
      htmlContent:        '',
      sharepointLocation: '',
    };
    this.previewProfileId = null;
    this.formError.set(null);
    this.modalRef = this.modal.open({
      minWidth:    '360px',
      minHeight:   '260px',
      resizable:   true,
      maximizable: true,
      title: this.translate.instant('ADMIN.docs.templates.newTemplate'),
      body: this.bodyTpl(),
      size: 'xl',
      closeOnBackdrop: false,
    });
  }

  openEdit(t: DocumentTemplate) {
    this.editingId.set(t.id);
    this.form = {
      paysId:             t.paysId,
      category:           t.category,
      name:               t.name,
      description:        t.description ?? '',
      htmlContent:        t.htmlContent,
      sharepointLocation: t.sharepointLocation ?? '',
    };
    this.previewProfileId = null;
    this.formError.set(null);
    this.modalRef = this.modal.open({
      minWidth:    '360px',
      minHeight:   '260px',
      resizable:   true,
      maximizable: true,
      title: this.translate.instant('ADMIN.docs.templates.editTitle'),
      body: this.bodyTpl(),
      size: 'xl',
      closeOnBackdrop: false,
    });
  }

  closeForm() { this.modalRef?.close(); }

  isFormValid(): boolean {
    return !!(this.form.paysId && this.form.category && this.form.name.trim() && this.form.htmlContent.trim());
  }

  insertDefaultTemplate() {
    this.form.htmlContent = DEFAULT_HTML;
    if (!this.form.category) this.form.category = 'ATTESTATION';
  }

  insertVariable(key: string) {
    const ta = this.htmlEditorRef?.nativeElement;
    if (!ta) {
      this.form.htmlContent += `{{${key}}}`;
      return;
    }
    const start   = ta.selectionStart ?? this.form.htmlContent.length;
    const end     = ta.selectionEnd   ?? start;
    const token   = `{{${key}}}`;
    this.form.htmlContent =
      this.form.htmlContent.substring(0, start) + token + this.form.htmlContent.substring(end);
    setTimeout(() => {
      ta.selectionStart = ta.selectionEnd = start + token.length;
      ta.focus();
    });
  }

  save() {
    if (!this.isFormValid()) return;
    const id      = this.editingId();
    const payload = {
      ...this.form,
      description:        this.form.description || undefined,
      sharepointLocation: this.form.sharepointLocation || undefined,
    };
    this.saving.set(true);
    this.formError.set(null);

    const req$ = id
      ? this.svc.updateTemplate(id, payload)
      : this.svc.createTemplate(payload);

    req$.pipe(
      catchError(err => {
        this.formError.set(err?.error?.message ?? err?.error?.detail ?? this.translate.instant('ADMIN.docs.templates.saveError'));
        this.saving.set(false);
        return of(null);
      }),
    ).subscribe(result => {
      this.saving.set(false);
      if (result) { this.modalRef?.close(); this.load(); }
    });
  }

  preview() {
    if (!this.form.htmlContent.trim()) return;
    this.previewing.set(true);
    this.svc.previewRawTemplate(
      this.form.htmlContent,
      // Le pays de la maquette (ligne modifiée ou pays choisi), pas seulement l'entité.
      this.form.paysId,
      this.previewProfileId ?? undefined,
    ).pipe(
      catchError(() => { this.previewing.set(false); return of(null); }),
    ).subscribe(blob => {
      this.previewing.set(false);
      if (blob) {
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank');
        setTimeout(() => URL.revokeObjectURL(url), 30_000);
      }
    });
  }

  toggleActive(t: DocumentTemplate) {
    this.svc.toggleTemplateActive(t.id)
      .pipe(catchError(() => of(null)))
      .subscribe(updated => {
        if (updated) this.rows.update(list => list.map(r => r.id === updated.id ? updated : r));
      });
  }

  categoryLabel(cat: string): string {
    const key = `ADMIN.docs.templates.category.${cat}`;
    const val = this.translate.instant(key);
    return val === key ? cat : val;
  }
}
