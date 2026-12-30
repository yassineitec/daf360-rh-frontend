import {
  Component, TemplateRef, computed, effect, inject, input, signal, untracked, viewChild,
} from '@angular/core';
import { catchError, forkJoin, map, Observable, of, tap } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

import { AdminService } from './admin.service';
import { injectAdminViewPays, loadPerPays } from './admin-view-pays';
import type { HistoryEntry } from '../../shared/history/history-table.component';
import { BodyPortalDirective } from '../../shared/body-portal.directive';
import { ActivityFeedComponent } from '../../shared/history/activity-feed.component';
import { DrawerComponent, type DrawerConfig } from '@khalilrebhiitec/daf360';
import {
  OffboardingCatalogTask, SaveCatalogTaskRequest,
} from './models/admin.model';
import { ConfigurableListService } from '../../core/lists/configurable-list.service';
import { ListValue } from '../../core/lists/configurable-list.model';
import { RoleOption } from './roles/role.model';

/**
 * Un onglet du catalogue : un code de type de contrat, avec sa valeur CONTRACT_TYPE quand
 * elle existe (libellés FR/EN). `value` est absent pour un code présent dans le catalogue
 * mais plus (ou pas) dans la liste — gardé pour que ses tâches restent visibles.
 */
interface CatalogContractType {
  code:   string;
  value?: ListValue;
}
import {
  ButtonComponent, StatusBadgeComponent, FormFieldComponent, SelectComponent, SelectOption,
  ToggleComponent, ModalService, ModalRef,
  DataTableComponent, DafCellDirective, TableAction, TableColumn, TableConfig, TableRow,
  SearchToolbarComponent, FilterField, FilterResult, SearchToolbarFilterConfig,
} from '@khalilrebhiitec/daf360';
import { searchRows } from '../../shared/table-sort.utils';
import { RowActionsMenuComponent, rowMenuColumn } from '../../shared/row-actions-menu.component';
import { activeOptions, adminFilterConfig, filterValue, filterValues, matchesBool, seedSelect } from './admin-filters';
import { roleLabel } from '../../shared/utils/admin-label.utils';
import { rememberAdminState } from './admin-section-state';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';

/** Guide of the « Tâches offboarding » card, started from « Aide & guides ». */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'logout', titleKey: 'ADMIN_OFFBOARDING_CATALOG_GUIDE.WELCOME.TITLE', textKey: 'ADMIN_OFFBOARDING_CATALOG_GUIDE.WELCOME.TEXT' },
  { icon: 'verified_user', titleKey: 'ADMIN_OFFBOARDING_CATALOG_GUIDE.VALIDATOR.TITLE', textKey: 'ADMIN_OFFBOARDING_CATALOG_GUIDE.VALIDATOR.TEXT', target: 'offboarding-catalog-validator' },
  { icon: 'tab', titleKey: 'ADMIN_OFFBOARDING_CATALOG_GUIDE.TYPES.TITLE', textKey: 'ADMIN_OFFBOARDING_CATALOG_GUIDE.TYPES.TEXT', target: 'offboarding-catalog-types' },
  { icon: 'add', titleKey: 'ADMIN_OFFBOARDING_CATALOG_GUIDE.ADD.TITLE', textKey: 'ADMIN_OFFBOARDING_CATALOG_GUIDE.ADD.TEXT', target: 'offboarding-catalog-toolbar' },
  { icon: 'table_rows', titleKey: 'ADMIN_OFFBOARDING_CATALOG_GUIDE.TABLE.TITLE', textKey: 'ADMIN_OFFBOARDING_CATALOG_GUIDE.TABLE.TEXT', target: 'offboarding-catalog-table' },
  { icon: 'block', titleKey: 'ADMIN_OFFBOARDING_CATALOG_GUIDE.FLAGS.TITLE', textKey: 'ADMIN_OFFBOARDING_CATALOG_GUIDE.FLAGS.TEXT', target: 'offboarding-catalog-table' },
  { icon: 'help', titleKey: 'ADMIN_OFFBOARDING_CATALOG_GUIDE.END.TITLE', textKey: 'ADMIN_OFFBOARDING_CATALOG_GUIDE.END.TEXT' },
];

@Component({
  selector: 'app-offboarding-catalog-admin',
  standalone: true,
  imports: [
    ButtonComponent, StatusBadgeComponent,
    FormFieldComponent, SelectComponent, ToggleComponent,
    DataTableComponent, DafCellDirective, SearchToolbarComponent, TranslatePipe, PageGuideComponent,
    DrawerComponent, ActivityFeedComponent, BodyPortalDirective, RowActionsMenuComponent,
  ],
  template: `
    <rh-page-guide storageKey="admin-offboarding-catalog" [steps]="guideSteps" />

    <!-- Panneau « Activité » du catalogue (pays + type de contrat affichés) ; rechargé à chaque ouverture. -->
    <daf-drawer rhBodyPortal [(open)]="activityLogOpen" [config]="activityLogConfig()">
      @if (activityLogOpen()) {
        <rh-activity-feed [load]="loadActivity" [i18n]="'ADMIN.docs.offboarding.ACTIVITY'"
          [categoryBadges]="activityBadges" [categoryOrder]="activityOrder" [codeFields]="['ownerRole']" />
      }
    </daf-drawer>

    <div class="cat-header">
      <h3 class="section-title">{{ 'ADMIN.docs.offboarding.title' | translate }}</h3>
      <p class="section-sub">{{ 'ADMIN.docs.offboarding.subtitle' | translate }}</p>
      @if (multiPays()) {
        <p class="section-sub">{{ 'ADMIN.multiPays.subtitle' | translate:{ pays: paysNames() } }}</p>
      }
    </div>

    <!-- Validator role for this country (V66) — kept in this tab rather than in one of its
         own: it is offboarding configuration for the same pays the catalog below is scoped to,
         and a whole tab for a single select would be harder to find, not easier.
         Plusieurs pays affichés : un réglage par pays, chacun avec son bouton. -->
    <div class="validator-card" data-guide="offboarding-catalog-validator">
      <div class="validator-head">
        <span class="material-symbols-outlined">verified_user</span>
        <div>
          <p class="validator-title">{{ 'ADMIN.docs.offboarding.validatorTitle' | translate }}</p>
          <p class="validator-sub">{{ 'ADMIN.docs.offboarding.validatorSubtitle' | translate }}</p>
        </div>
      </div>
      @for (p of paysIds(); track p) {
        <div class="validator-block">
          <div class="validator-row">
            @if (multiPays()) {
              <span class="validator-pays">
                @if (paysFlag(p); as flag) { <span [class]="flag"></span> }
                {{ paysLabel(p) }}
              </span>
            }
            <div class="validator-select">
              <daf-select
                [selected]="validatorSelected(p)"
                [options]="validatorOptions()"
                [config]="{ disabled: savingValidator() === p }"
                (selectedChange)="onValidatorChange(p, $event)" />
            </div>
            <daf-button
              [label]="'ADMIN.docs.offboarding.validatorSave' | translate"
              variant="teal"
              [options]="{ size: 'sm', loading: savingValidator() === p }"
              (onClick)="saveValidator(p)" />
          </div>
          @if (validatorOf(p) === null) {
            <p class="validator-hint">{{ 'ADMIN.docs.offboarding.validatorFallback' | translate }}</p>
          }
          @if (validatorErrors()[p]; as err) {
            <div class="error-banner">{{ err }}</div>
          }
        </div>
      }
    </div>

    @if (loadError()) { <div class="error-banner load-error">{{ loadError() }}</div> }

    <!-- Contract-type tabs, same convention as "Listes configurables": one window per
         type, shown one after another, instead of a dropdown filter + grouped view. -->
    <nav class="cat-tab-bar" role="tablist" data-guide="offboarding-catalog-types">
      @for (ct of contractTypes(); track ct.code) {
        <button
          class="cat-tab-btn"
          [class.active]="filterContractType === ct.code"
          (click)="selectContractType(ct.code)"
          role="tab"
          type="button"
        >{{ contractTypeLabel(ct.code) }}</button>
      }
    </nav>

    <!-- Same bar as the other lists: search (within the selected contract type),
         "Ajouter une tâche", and [table] puts the table's reset + column picker on the right. -->
    <daf-search-toolbar class="mb-4 block" data-guide="offboarding-catalog-toolbar"
      [placeholder]="'REQUESTS.TABLE.SEARCH' | translate"
      [value]="searchQuery()"
      [debounce]="200"
      (valueChange)="onSearch($event)"
      [filterFields]="filterFields()"
      [filterConfig]="filterConfig()"
      (filterApply)="applyFilters($event)"
      [table]="catTable() ?? null">
      <daf-button data-guide="offboarding-catalog-activity"
        [label]="'ADMIN.docs.offboarding.ACTIVITY.BUTTON' | translate"
        variant="secondary"
        [options]="{ iconStart: 'history' }"
        (onClick)="activityLogOpen.set(true)" />
      <daf-button
        [label]="'ADMIN.docs.offboarding.addTask' | translate"
        variant="teal"
        [options]="{ iconStart: 'add' }"
        (onClick)="openAdd()" />
    </daf-search-toolbar>

    <!-- Loading / empty state -->
    @if (loading()) {
      <div class="skeleton-wrap" data-guide="offboarding-catalog-table">
        @for (_ of [1,2,3,4,5]; track $index) { <div class="skeleton-row"></div> }
      </div>
    } @else if (tableRows().length === 0) {
      <div class="empty-state" data-guide="offboarding-catalog-table">
        <span class="material-symbols-outlined">list_alt</span>
        <p>{{ 'ADMIN.docs.offboarding.empty' | translate }} {{ 'ADMIN.docs.offboarding.emptyForContract' | translate }}.</p>
      </div>
    } @else {
      <!-- Real daf-data-table, same convention as the other admin catalog pages. -->
      <div class="table-scroll" data-guide="offboarding-catalog-table">
      <daf-data-table #catTable [columns]="columns()" [rows]="tableRows()" [config]="tableConfig()">
        <ng-template dafCell="paysId" let-row>
          <span class="cat-pays">
            @if (paysFlag(row['paysId']); as flag) { <span [class]="flag"></span> }
            {{ paysLabel(row['paysId']) }}
          </span>
        </ng-template>

        <ng-template dafCell="taskCode" let-row>
          <code class="code-chip">{{ row['_source'].taskCode }}</code>
        </ng-template>

        <ng-template dafCell="flags" let-row>
          <div class="flags-cell">
            @if (row['_source'].isMandatory) {
              <daf-badge [label]="'ADMIN.docs.offboarding.mandatory' | translate" [options]="{ variant: 'warning', size: 'sm' }" />
            }
            @if (row['_source'].isBlocking) {
              <daf-badge [label]="'ADMIN.docs.offboarding.blocking' | translate" [options]="{ variant: 'danger', size: 'sm' }" />
            }
          </div>
        </ng-template>

        <ng-template dafCell="isActive" let-row>
          <daf-badge
            [label]="(row['_source'].isActive ? 'ADMIN.docs.offboarding.active' : 'ADMIN.docs.offboarding.inactive') | translate"
            [options]="{ variant: row['_source'].isActive ? 'success' : 'neutral', size: 'sm' }"
          />
        </ng-template>

        <ng-template dafCell="_actions" let-row>
          <rh-row-actions [actions]="rowActions()" [row]="row" />
        </ng-template>

      </daf-data-table>
      </div>
    }

    <!-- Add / Edit modal body — projected into the real daf-modal-host via ModalService,
         same convention as the other admin catalog pages, instead of a hand-rolled overlay. -->
    <ng-template #bodyTpl>
      <div class="form-grid">
        <!-- Plusieurs pays affichés : on choisit le pays de la nouvelle tâche. -->
        @if (multiPays() && !editingId()) {
          <div class="field-full">
            <daf-select
              [options]="paysOptions()"
              [selected]="formPaysId() != null ? [formPaysId() + ''] : []"
              [config]="{ label: ('ADMIN.multiPays.paysLabel' | translate), hint: ('ADMIN.multiPays.paysHint' | translate), searchable: true, fullWidth: true }"
              (selectedChange)="onFormPaysChange($event[0])" />
          </div>
        }

        <daf-select
          [selected]="formContractTypeSelected()"
          [options]="formContractTypeOptions()"
          [config]="{ label: ('ADMIN.docs.offboarding.contractTypeLabel' | translate), placeholder: ('ADMIN.docs.offboarding.selectPlaceholder' | translate), disabled: !!editingId(), fullWidth: true }"
          (selectedChange)="onFormContractTypeChange($event)" />

        <daf-form-field
          [options]="{ label: ('ADMIN.docs.offboarding.taskCodeLabel' | translate), placeholder: ('ADMIN.docs.offboarding.taskCodePlaceholder' | translate), disabled: !!editingId(), fullWidth: true }"
          [value]="form.taskCode"
          (valueChange)="form.taskCode = ($any($event) ?? '').toUpperCase()" />

        <div class="field-full">
          <daf-form-field
            [options]="{ label: ('ADMIN.docs.offboarding.taskLabelLabel' | translate), placeholder: ('ADMIN.docs.offboarding.taskLabelPlaceholder' | translate), fullWidth: true }"
            [value]="form.taskLabel"
            (valueChange)="form.taskLabel = $any($event) ?? ''" />
        </div>

        <daf-form-field
          [options]="{ label: ('ADMIN.docs.offboarding.ownerRoleLabel' | translate), placeholder: ('ADMIN.docs.offboarding.ownerRolePlaceholder' | translate), fullWidth: true }"
          [value]="form.ownerRole"
          (valueChange)="form.ownerRole = $any($event) ?? ''" />

        <daf-form-field
          [options]="{ label: ('ADMIN.docs.offboarding.slaLabel' | translate), type: 'number', fullWidth: true }"
          [value]="form.slaWorkingDays"
          (valueChange)="form.slaWorkingDays = $any($event) ?? 0" />

        <daf-form-field
          [options]="{ label: ('ADMIN.docs.offboarding.orderLabel' | translate), type: 'number', fullWidth: true }"
          [value]="form.orderIndex"
          (valueChange)="form.orderIndex = $any($event) ?? 0" />

        <div class="field-full toggles-row">
          <daf-toggle
            [options]="{ label: ('ADMIN.docs.offboarding.mandatory' | translate) }"
            [checked]="form.isMandatory"
            (checkedChange)="form.isMandatory = $event" />
          <daf-toggle
            [options]="{ label: ('ADMIN.docs.offboarding.blockingToggle' | translate) }"
            [checked]="form.isBlocking"
            (checkedChange)="form.isBlocking = $event" />
        </div>
      </div>

      @if (formError()) {
        <div class="error-banner">{{ formError() }}</div>
      }

      <div class="offboarding-modal-footer">
        <daf-button [label]="'ADMIN.docs.offboarding.cancel' | translate" variant="secondary" [options]="{ disabled: saving() }" (onClick)="cancel()" />
        <daf-button
          [label]="(editingId() ? 'ADMIN.docs.offboarding.save' : 'ADMIN.docs.offboarding.add') | translate"
          variant="teal"
          [options]="{ loading: saving(), disabled: !isFormValid() || saving() }"
          (onClick)="save()"
        />
      </div>
    </ng-template>
  `,
  styles: [`
    .cat-header    { margin-bottom:16px }
    .section-title { font-size:15px;font-weight:700;color:var(--color-text);margin:0 0 4px }
    .section-sub   { font-size:13px;color:var(--color-text-muted);margin:0 }
    .validator-card { border:1px solid var(--color-border);border-radius:10px;padding:14px;margin-bottom:18px;display:flex;flex-direction:column;gap:10px }
    .validator-head { display:flex;align-items:flex-start;gap:10px }
    .validator-head .material-symbols-outlined { font-size:20px;color:var(--color-primary) }
    .validator-title { font-size:13px;font-weight:700;color:var(--color-text);margin:0 }
    .validator-sub   { font-size:12px;color:var(--color-text-muted);margin:2px 0 0 }
    .validator-row   { display:flex;align-items:center;gap:10px;flex-wrap:wrap }
    .validator-select { min-width:240px;flex:0 1 320px }
    .validator-hint  { font-size:11px;font-style:italic;color:var(--color-text-muted);margin:0 }
    .validator-block { display:flex;flex-direction:column;gap:6px }
    .validator-pays  { display:inline-flex;align-items:center;gap:6px;min-width:140px;font-size:13px;font-weight:600;color:var(--color-text) }
    .validator-block .error-banner { margin-top:0 }
    .load-error      { margin:0 0 12px }
    .cat-pays        { display:inline-flex;align-items:center;gap:6px;font-size:13px;white-space:nowrap }
    .skeleton-wrap { display:flex;flex-direction:column;gap:8px }
    .skeleton-row  { height:44px;background:var(--color-bg-secondary,#F5F7F9);border-radius:6px;animation:pulse 1.4s ease-in-out infinite }
    @keyframes pulse { 0%,100%{opacity:1}50%{opacity:.5} }
    .empty-state   { display:flex;flex-direction:column;align-items:center;gap:8px;padding:48px;color:var(--color-text-muted);text-align:center }
    .empty-state .material-symbols-outlined { font-size:40px;opacity:.4 }
    .empty-state p { font-size:13px;margin:0 }
    .cat-tab-bar   { display:flex;gap:4px;flex-wrap:wrap;margin-bottom:16px;border-bottom:1px solid var(--color-outline-variant);overflow-x:auto }
    .cat-tab-btn   { padding:10px 16px;border:none;border-bottom:2px solid transparent;background:none;font-family:var(--font-sans);font-size:var(--text-label-md);font-weight:500;color:var(--color-on-surface-variant);cursor:pointer;white-space:nowrap;margin-bottom:-1px;transition:color var(--duration-normal) var(--ease-smooth),border-color var(--duration-normal) var(--ease-smooth) }
    .cat-tab-btn:hover { color:var(--color-on-surface) }
    .cat-tab-btn.active { color:var(--color-primary);border-bottom-color:var(--color-primary);font-weight:600 }
    .table-scroll  { overflow-x:auto }
    .code-chip     { font-family:monospace;font-size:11px;background:var(--color-bg-secondary);padding:2px 6px;border-radius:4px;color:var(--color-primary) }
    .flags-cell    { display:flex;flex-wrap:wrap;gap:4px }
    .col-actions   { display:flex;gap:2px }

    /* Add/Edit modal body */
    .form-grid       { display:grid;grid-template-columns:1fr 1fr;gap:14px }
    .field-full      { grid-column:1/-1 }
    .toggles-row     { display:flex;gap:20px;align-items:center }
    .error-banner    { margin-top:12px;padding:10px 14px;border-radius:8px;background:#fee2e2;color:#991b1b;font-size:13px }
    .offboarding-modal-footer { display:flex;justify-content:flex-end;gap:12px;margin-top:16px;padding-top:16px;border-top:1px solid var(--color-outline-variant) }
    @media(max-width:500px) { .form-grid { grid-template-columns:1fr } }
  `],
})
export class OffboardingCatalogAdminComponent {
  private svc = inject(AdminService);
  private lists = inject(ConfigurableListService);
  private translate = inject(TranslateService);
  private modal = inject(ModalService);
  private modalRef?: ModalRef;
  bodyTpl = viewChild.required<TemplateRef<unknown>>('bodyTpl');

  /** L'entité que passe /rh/admin (repli quand aucun pays n'est connu) — le catalogue est par pays. */
  readonly paysId = input<number | null>(null);

  /** Pays affichés : drapeaux cochés, sinon tous ceux du sélecteur (voir `injectAdminViewPays`). */
  private readonly view = injectAdminViewPays(() => this.paysId());
  /** Plusieurs pays affichés → colonne Pays, un valideur par pays, choix du pays à la création. */
  readonly multiPays   = this.view.multi;
  readonly paysIds     = this.view.ids;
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
      this.loadContractTypes();
      this.loadValidators();
    });
  });

  /** Pays dont le chargement des tâches a échoué (les autres restent affichés). */
  readonly loadError = signal<string | null>(null);

  /** Panneau « Activité » du catalogue affiché (pays, type de contrat de l'onglet). */
  readonly activityLogOpen = signal(false);
  readonly activityLogConfig = computed<DrawerConfig>(() => {
    this.translate.currentLang();
    this.activityLogOpen();
    const ct = this.filterContractType;
    return {
      title:      ct ? this.translate.instant('ADMIN.docs.offboarding.ACTIVITY.TYPE_TITLE', { type: this.contractTypeLabel(ct) })
                     : this.translate.instant('ADMIN.docs.offboarding.ACTIVITY.TITLE'),
      icon:       'history',
      side:       'right',
      width:      '760px',
      closeLabel: this.translate.instant('ADMIN.docs.offboarding.ACTIVITY.BUTTON'),
      showToggle: false,
    };
  });
  readonly activityBadges = { AJOUT: 'success', MODIFICATION: 'info', STATUT: 'warning', SUPPRESSION: 'danger' } as const;
  readonly activityOrder  = ['AJOUT', 'MODIFICATION', 'STATUT', 'SUPPRESSION'];
  /**
   * Fil de chaque pays affiché, fusionné du plus récent au plus ancien. En multi-pays, la
   * référence de chaque ligne est préfixée du pays. Un pays en échec ne donne rien.
   */
  readonly loadActivity = (): Observable<HistoryEntry[]> => {
    const ct = this.filterContractType || undefined;
    const multi = this.multiPays();
    return loadPerPays(this.view.ids(), p => this.svc.catalogActivity(p, ct).pipe(
      map(list => multi
        ? (list ?? []).map(e => ({ ...e, reference: e.reference ? `${this.paysLabel(p)} · ${e.reference}` : this.paysLabel(p) }))
        : (list ?? [])),
    )).pipe(map(({ items }) => [...items].sort((a, b) => (b.performedAt ?? '').localeCompare(a.performedAt ?? ''))));
  };

  readonly guideSteps = GUIDE_STEPS;

  /** Onglets : réunion des types de contrat des pays affichés (ordre des pays, puis de la liste). */
  readonly contractTypes = signal<CatalogContractType[]>([]);
  /** Codes de type de contrat de chaque pays (liste du pays + codes déjà dans son catalogue). */
  private readonly contractCodesByPays = signal<Map<number, string[]>>(new Map());

  // Empty until the first ngOnChanges resolves contractTypes() for this pays — see
  // loadContractTypes(), which picks the first available code once the fetch lands.
  filterContractType: string = '';
  loading  = signal(false);
  rows     = signal<OffboardingCatalogTask[]>([]);

  // ── Validator role per pays (V66) ──────────────────────────────────────────
  roles           = signal<RoleOption[]>([]);
  /** Choix en cours par pays ; null = no row configured, i.e. the pays falls back to the RH permission. */
  readonly validators      = signal<Record<number, number | null>>({});
  /** Pays dont le valideur est en cours d'enregistrement. */
  readonly savingValidator = signal<number | null>(null);
  readonly validatorErrors = signal<Record<number, string>>({});

  editingId = signal<number | null>(null);
  saving    = signal(false);
  formError = signal<string | null>(null);
  /** Pays de la tâche du formulaire : choisi à la création (multi-pays), celui de la ligne en modification. */
  readonly formPaysId = signal<number | null>(null);

  /** Types de contrat proposés dans le formulaire : ceux du pays de la tâche. */
  readonly formContractTypeOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    const pays = this.formPaysId();
    const codes = (pays != null ? this.contractCodesByPays().get(pays) : undefined)
      ?? this.contractTypes().map(ct => ct.code);
    return codes.map(code => ({ value: code, label: this.contractTypeLabel(code) }));
  });

  readonly validatorOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    return [
      { value: '', label: this.translate.instant('ADMIN.docs.offboarding.validatorNone') },
      ...this.roles().map(r => ({ value: String(r.id), label: roleLabel(r, this.translate) })),
    ];
  });

  /**
   * Library table tools are on, same as the other RH tables. **No `manualSort`**: the task catalog
   * list is not paginated — every row is already rendered — so the library's own client-side
   * sort orders the whole set, through `sortAccessor`s on the raw values.
   */
  readonly columns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    const task = (row: TableRow) => row['_source'] as OffboardingCatalogTask;
    return [
      ...(this.multiPays()
        ? [{ key: 'paysId', label: this.translate.instant('ADMIN.multiPays.colPays'), width: '150px', sortable: true,
             sortAccessor: (row: TableRow) => this.paysLabel(task(row).paysId) || null } as TableColumn]
        : []),
      { key: 'orderIndex',     label: '#', width: '50px', sortable: true,
        sortAccessor: (row) => task(row).orderIndex ?? null },
      { key: 'taskLabel',      label: this.translate.instant('ADMIN.docs.offboarding.colLabel'), sortable: true },
      { key: 'taskCode',       label: this.translate.instant('ADMIN.docs.offboarding.colCode'), sortable: true,
        sortAccessor: (row) => task(row).taskCode || null },
      { key: 'ownerRole',      label: this.translate.instant('ADMIN.docs.offboarding.colRole'), sortable: true },
      { key: 'slaWorkingDays', label: this.translate.instant('ADMIN.docs.offboarding.colSla'), align: 'center', sortable: true,
        sortAccessor: (row) => task(row).slaWorkingDays ?? null },
      // Blocking outweighs mandatory: 2 = blocking, 1 = mandatory only, 0 = neither.
      { key: 'flags',          label: this.translate.instant('ADMIN.docs.offboarding.colOptions'), sortable: true,
        sortAccessor: (row) => (task(row).isBlocking ? 2 : task(row).isMandatory ? 1 : 0) },
      { key: 'isActive',       label: this.translate.instant('ADMIN.docs.offboarding.colStatus'), sortable: true,
        sortAccessor: (row) => (task(row).isActive ? 1 : 0) },
      rowMenuColumn(),
    ];
  });

  /** Toolbar search text — narrows the selected contract type's tasks on what each row shows. */
  readonly searchQuery = signal('');
  /** Panneau « Filtrer » : rôles responsables cochés (vide = tous) et statut ('true' / 'false' / '' = tous). */
  readonly roleFilter   = signal<string[]>([]);
  readonly activeFilter = signal('');

  // ── Mémoire de la section ──────────────────────────────────────────────────
  /** Recherche et filtres gardés tant qu'on reste dans /rh/admin (voir `rememberAdminState`). */
  private readonly memory = rememberAdminState('offboarding-catalog', {
    searchQuery: this.searchQuery, roleFilter: this.roleFilter, activeFilter: this.activeFilter,
  });

  /** Owner roles offered by the panel: the ones the loaded tasks use, as the table shows them. */
  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const roles = [...new Set(this.rows().map(r => r.ownerRole).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b));
    return [
      { name: 'role', label: t('ADMIN.docs.offboarding.colRole'), type: 'multiselect', searchable: true,
        placeholder: t('ADMIN.filters.all'), options: roles.map(r => ({ value: r, label: r })) },
      { name: 'active', label: t('ADMIN.filters.status'), type: 'select',
        placeholder: t('ADMIN.filters.all'), options: activeOptions(this.translate) },
    ];
  });

  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.translate.currentLang();
    return adminFilterConfig(this.translate, {
      role: filterValues(this.roleFilter()), active: seedSelect(this.activeFilter()),
    });
  });

  applyFilters(r: FilterResult): void {
    this.roleFilter.set(filterValues(r['role']));
    this.activeFilter.set(filterValue(r['active']));
  }

  /** The table (absent while loading / when empty) — handed to the toolbar's `[table]`. */
  readonly catTable = viewChild<DataTableComponent>('catTable');

  onSearch(value: string): void {
    if (value !== this.searchQuery()) this.searchQuery.set(value);
  }

  /** Not paginated: the search simply narrows the loaded list. */
  readonly tableRows = computed<TableRow[]>(() => {
    this.translate.currentLang();
    const tr = (k: string) => this.translate.instant(k);
    // filterValues : l'état mémorisé peut encore être une valeur unique.
    const roles  = filterValues(this.roleFilter());
    const active = this.activeFilter();
    const multi  = this.multiPays();
    const filtered = this.rows().filter(t => (!roles.length || roles.includes(t.ownerRole)) && matchesBool(t.isActive, active));
    const visible = searchRows(filtered, this.searchQuery(), task => [
      multi ? this.paysLabel(task.paysId) : null,
      task.orderIndex, task.taskLabel, task.taskCode, task.ownerRole, task.slaWorkingDays,
      task.isMandatory ? tr('ADMIN.docs.offboarding.mandatory') : null,
      task.isBlocking ? tr('ADMIN.docs.offboarding.blocking') : null,
      tr(task.isActive ? 'ADMIN.docs.offboarding.active' : 'ADMIN.docs.offboarding.inactive'),
    ]);
    return visible.map(t => ({
      paysId:         t.paysId,
      orderIndex:     t.orderIndex,
      taskLabel:      t.taskLabel,
      taskCode:       t.taskCode,
      ownerRole:      t.ownerRole,
      slaWorkingDays: t.slaWorkingDays,
      flags:          null,
      isActive:       t.isActive,
      _source:        t,
    }));
  });

  readonly tableConfig = computed<TableConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return {
      showHeader: false,
      hoverable: true,
      // Stable row identity: row heights and sorting are keyed by it, not by render index.
      rowId: (row: TableRow) => (row['_source'] as OffboardingCatalogTask).id,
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
          tooltip: this.translate.instant('ADMIN.docs.offboarding.edit'),
          onClick: (row: TableRow) => this.openEdit(row['_source'] as OffboardingCatalogTask),
        },
        {
          id: 'deactivate', icon: 'toggle_on',
          tooltip: this.translate.instant('ADMIN.docs.offboarding.deactivate'),
          hidden: (row: TableRow) => !(row['_source'] as OffboardingCatalogTask).isActive,
          onClick: (row: TableRow) => this.toggleActive(row['_source'] as OffboardingCatalogTask),
        },
        {
          id: 'activate', icon: 'toggle_off',
          tooltip: this.translate.instant('ADMIN.docs.offboarding.activate'),
          hidden: (row: TableRow) => (row['_source'] as OffboardingCatalogTask).isActive,
          onClick: (row: TableRow) => this.toggleActive(row['_source'] as OffboardingCatalogTask),
        },
    ];
  });

  selectContractType(ct: string): void {
    this.filterContractType = ct;
    this.load();
  }

  validatorOf(paysId: number): number | null { return this.validators()[paysId] ?? null; }
  validatorSelected(paysId: number): string[] {
    const id = this.validatorOf(paysId);
    return [id !== null ? String(id) : ''];
  }
  onValidatorChange(paysId: number, v: string[]): void {
    this.validators.update(m => ({ ...m, [paysId]: v[0] ? Number(v[0]) : null }));
  }

  formContractTypeSelected(): string[] { return [this.form.contractType]; }
  onFormContractTypeChange(v: string[]): void { this.form.contractType = v[0] ?? ''; }

  form: SaveCatalogTaskRequest & { contractType: string; taskCode: string } = {
    paysId:         0,
    contractType:   '',
    taskCode:       '',
    taskLabel:      '',
    ownerRole:      '',
    isMandatory:    true,
    isBlocking:     false,
    slaWorkingDays: 5,
    orderIndex:     0,
  };

  /** Jetons des derniers chargements : une réponse d'une ancienne sélection de pays est ignorée. */
  private typesSeq = 0;
  private loadSeq = 0;
  private validatorSeq = 0;

  /**
   * Les types de contrat viennent de la liste configurable CONTRACT_TYPE du pays
   * (Admin › Listes configurables : valeurs globales + valeurs propres au pays). Le
   * catalogue est indexé par `value_code` (CDI, CDD, CIVP, STAGE, FREELANCE…), le même code
   * que le workflow d'offboarding lit sur le contrat du collaborateur.
   *
   * Avant, ils venaient de `/api/hr/ref/contract-types`, un endpoint qui n'a jamais existé
   * côté backend : l'erreur était avalée en liste vide, si bien que ni les onglets ni le
   * select « Type de contrat » de la modale n'affichaient quoi que ce soit.
   *
   * On y ajoute les codes déjà présents dans le catalogue mais absents de la liste (valeur
   * désactivée, code historique) : sans eux, leurs tâches deviendraient inaccessibles.
   *
   * Rechargé à chaque changement de pays ; load() n'est lancé qu'une fois la liste connue,
   * parce qu'il dépend d'un filterContractType valide pour CE pays.
   *
   * Plusieurs pays affichés : la même chose pour chacun, et les onglets sont la réunion de
   * leurs codes (ordre des pays, puis de la liste) ; le libellé vient du premier pays qui l'a.
   */
  private loadContractTypes(): void {
    const ids = this.view.ids();
    const seq = ++this.typesSeq;
    const perPays = ids.map(paysId => forkJoin({
      values: this.lists.getListValues('CONTRACT_TYPE', paysId)
        .pipe(catchError(() => of([] as ListValue[]))),
      tasks:  this.svc.listCatalogTasks(paysId)
        .pipe(catchError(() => of([] as OffboardingCatalogTask[]))),
    }));
    (perPays.length ? forkJoin(perPays) : of([])).subscribe(results => {
      if (seq !== this.typesSeq) return;   // réponse d'une sélection de pays qui n'est plus affichée
      const types: CatalogContractType[] = [];
      const byPays = new Map<number, string[]>();
      results.forEach(({ values, tasks }, i) => {
        const codes = values.map(v => v.valueCode);
        for (const code of new Set(tasks.map(t => t.contractType))) {
          if (code && !codes.includes(code)) codes.push(code);
        }
        byPays.set(ids[i], codes);
        for (const v of values) {
          if (!types.some(t => t.code === v.valueCode)) types.push({ code: v.valueCode, value: v });
        }
      });
      for (const codes of byPays.values()) {
        for (const code of codes) {
          if (!types.some(t => t.code === code)) types.push({ code });
        }
      }
      this.contractCodesByPays.set(byPays);
      this.contractTypes.set(types);
      if (!types.some(t => t.code === this.filterContractType)) {
        this.filterContractType = types[0]?.code ?? '';
      }
      this.load();
    });
  }

  /**
   * The role list is the full `Roles` table on purpose: the validator is chosen freely rather
   * than picked from a hardcoded shortlist, because role naming is per-deployment.
   * Un valideur par pays affiché.
   */
  private loadValidators() {
    if (!this.roles().length) {
      this.svc.listRoles().pipe(catchError(() => of([] as RoleOption[])))
        .subscribe(list => this.roles.set(list));
    }

    const ids = this.view.ids();
    const seq = ++this.validatorSeq;
    this.validatorErrors.set({});
    if (!ids.length) { this.validators.set({}); return; }
    forkJoin(ids.map(p => this.svc.getOffboardingValidator(p).pipe(catchError(() => of(null)))))
      .subscribe(list => {
        if (seq !== this.validatorSeq) return;
        const m: Record<number, number | null> = {};
        ids.forEach((p, i) => { m[p] = list[i]?.roleId ?? null; });
        this.validators.set(m);
      });
  }

  saveValidator(paysId: number) {
    if (this.savingValidator() !== null) return;
    this.savingValidator.set(paysId);
    this.validatorErrors.update(m => { const rest = { ...m }; delete rest[paysId]; return rest; });
    const roleId = this.validatorOf(paysId);

    // Clearing the select is a real operation, not a no-op: it removes the row and puts the
    // pays back on the permission-only rule. Widened to `unknown` so the two branches share
    // one observable type — DELETE answers void, PUT answers the saved row, and neither
    // payload is used here.
    const req$: Observable<unknown> = roleId === null
      ? this.svc.clearOffboardingValidator(paysId)
      : this.svc.setOffboardingValidator(paysId, roleId);

    req$.pipe(catchError(err => {
      const msg = err?.error?.message ?? this.translate.instant('ADMIN.docs.offboarding.validatorError');
      this.validatorErrors.update(m => ({ ...m, [paysId]: msg }));
      this.savingValidator.set(null);
      return of(null);
    })).subscribe(() => this.savingValidator.set(null));
  }

  /**
   * Un appel par pays affiché pour le type de contrat de l'onglet, fusionnés et rangés par
   * pays (ordre des drapeaux), ordre du back gardé dans chaque pays.
   */
  load() {
    const ids = this.view.ids();
    const seq = ++this.loadSeq;
    const failed: number[] = [];
    const ct = this.filterContractType || undefined;
    this.loading.set(true);
    loadPerPays(ids, p => this.svc.listCatalogTasks(p, ct).pipe(
      tap({ error: () => failed.push(p) }),
    )).subscribe(({ items }) => {
      if (seq !== this.loadSeq) return;
      this.rows.set([...items].sort((a, b) => this.view.rank(a.paysId) - this.view.rank(b.paysId)));
      this.loadError.set(failed.length
        ? this.translate.instant('ADMIN.multiPays.loadErrorPays', { pays: failed.map(p => this.paysLabel(p)).join(', ') })
        : null);
      this.loading.set(false);
    });
  }

  /** Ordre proposé à une nouvelle tâche : à la fin de celles de son pays (onglet affiché). */
  private nextOrderIndex(paysId: number | null): number {
    return this.rows().filter(t => t.paysId === paysId).length;
  }

  openAdd() {
    this.editingId.set(null);
    const pays = this.view.main();
    this.formPaysId.set(pays);
    this.form = {
      paysId:         pays ?? 0,
      contractType:   this.filterContractType,
      taskCode:       '',
      taskLabel:      '',
      ownerRole:      '',
      isMandatory:    true,
      isBlocking:     false,
      slaWorkingDays: 5,
      orderIndex:     this.nextOrderIndex(pays),
    };
    // L'onglet affiché peut venir d'un autre pays : on reprend alors un type de CE pays.
    const codes = pays != null ? this.contractCodesByPays().get(pays) : undefined;
    if (codes && !codes.includes(this.form.contractType)) this.form.contractType = codes[0] ?? '';
    this.formError.set(null);
    this.openModal(this.translate.instant('ADMIN.docs.offboarding.addTask'));
  }

  /** Autre pays choisi à la création : type de contrat et ordre suivent ce pays. */
  onFormPaysChange(value: string | undefined): void {
    const id = Number(value);
    if (!Number.isInteger(id) || id <= 0) return;
    this.formPaysId.set(id);
    this.form.paysId = id;
    const codes = this.contractCodesByPays().get(id);
    if (codes && !codes.includes(this.form.contractType)) this.form.contractType = codes[0] ?? '';
    this.form.orderIndex = this.nextOrderIndex(id);
  }

  openEdit(task: OffboardingCatalogTask) {
    this.editingId.set(task.id);
    this.formPaysId.set(task.paysId);
    this.form = {
      paysId:         task.paysId,
      contractType:   task.contractType,
      taskCode:       task.taskCode,
      taskLabel:      task.taskLabel,
      ownerRole:      task.ownerRole,
      isMandatory:    task.isMandatory,
      isBlocking:     task.isBlocking,
      slaWorkingDays: task.slaWorkingDays,
      orderIndex:     task.orderIndex,
    };
    this.formError.set(null);
    this.openModal(this.translate.instant('ADMIN.docs.offboarding.editTitle'));
  }

  private openModal(title: string): void {
    this.modalRef = this.modal.open({ title, body: this.bodyTpl(), closeOnBackdrop: false, minWidth: '360px', minHeight: '260px', resizable: true, maximizable: true });
  }

  cancel(): void {
    this.modalRef?.close();
  }

  isFormValid(): boolean {
    return !!(this.form.paysId && this.form.contractType && this.form.taskCode.trim() &&
              this.form.taskLabel.trim() && this.form.ownerRole.trim() &&
              this.form.slaWorkingDays >= 1);
  }

  save() {
    if (!this.isFormValid()) return;
    const id = this.editingId();
    const payload: SaveCatalogTaskRequest = {
      ...this.form,
      taskCode: this.form.taskCode.toUpperCase().replace(/\s+/g, '_'),
    };
    this.saving.set(true);
    this.formError.set(null);

    const req$ = id
      ? this.svc.updateCatalogTask(id, payload)
      : this.svc.createCatalogTask(payload);

    req$.pipe(
      catchError(err => {
        this.formError.set(err?.error?.message ?? err?.error?.detail ?? this.translate.instant('ADMIN.docs.offboarding.saveError'));
        this.saving.set(false);
        return of(null);
      }),
    ).subscribe(result => {
      this.saving.set(false);
      if (result) {
        this.modalRef?.close();
        this.load();
      }
    });
  }

  toggleActive(task: OffboardingCatalogTask) {
    this.svc.toggleCatalogTaskActive(task.id)
      .pipe(catchError(() => of(null)))
      .subscribe(updated => {
        if (updated) {
          this.rows.update(list => list.map(t => t.id === updated.id ? updated : t));
        }
      });
  }

  /** Libellé de la liste CONTRACT_TYPE ; à défaut la traduction historique, puis le code. */
  contractTypeLabel(ct: string): string {
    const value = this.contractTypes().find(t => t.code === ct)?.value;
    if (value) {
      return (this.translate.currentLang() === 'en' && value.labelEn) ? value.labelEn : value.labelFr;
    }
    const key = `ADMIN.docs.offboarding.contractType.${ct}`;
    const val = this.translate.instant(key);
    return val === key ? ct : val;
  }
}
