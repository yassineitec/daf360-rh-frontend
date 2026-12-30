import {
  Component, TemplateRef, effect, inject, input, signal, computed, untracked, viewChild,
} from '@angular/core';
import { injectAdminViewPays } from '../admin-view-pays';
import { DecimalPipe } from '@angular/common';
import {
  ButtonComponent, FormFieldComponent, SelectComponent, SelectOption, CardComponent,
  StatusBadgeComponent, BadgeOptions, DataTableComponent, DafCellDirective,
  TableAction, TableColumn, TableConfig, TableRow, ModalService, ModalRef,
  SearchToolbarComponent,
} from '@khalilrebhiitec/daf360';
import { RowActionsMenuComponent, rowMenuColumn } from '../../../shared/row-actions-menu.component';
import { flagDataUri } from '../flag-svgs';
import { OvertimeService } from './overtime.service';
import { rankIn, searchRows } from '../../../shared/table-sort.utils';
import { rememberAdminState } from '../admin-section-state';
import {
  ParametrageHSDto, CreateParametrageHSRequest,
  TYPE_CALCUL_OPTIONS, DAYS_OPTIONS, OvertimeCalculationRequest, OvertimeCalculationResult,
} from './overtime.model';
import { UserStore } from '../../../core/user.store';
import { ADMIN_WRITE } from '../admin-access';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { PageGuideComponent } from '../../../shared/guide/page-guide.component';
import { GuideStep } from '../../../shared/guide/page-guide.types';

/** Guide of the « Heures supplémentaires » card, started from « Aide & guides ». */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'more_time',  titleKey: 'ADMIN_OVERTIME_GUIDE.WELCOME.TITLE',   textKey: 'ADMIN_OVERTIME_GUIDE.WELCOME.TEXT' },
  { icon: 'calculate',  titleKey: 'ADMIN_OVERTIME_GUIDE.SIMULATOR.TITLE', textKey: 'ADMIN_OVERTIME_GUIDE.SIMULATOR.TEXT', target: 'overtime-simulator' },
  { icon: 'add',        titleKey: 'ADMIN_OVERTIME_GUIDE.NEW.TITLE',       textKey: 'ADMIN_OVERTIME_GUIDE.NEW.TEXT',       target: 'overtime-toolbar' },
  { icon: 'tune',       titleKey: 'ADMIN_OVERTIME_GUIDE.TYPES.TITLE',     textKey: 'ADMIN_OVERTIME_GUIDE.TYPES.TEXT',     target: 'overtime-toolbar' },
  { icon: 'table_rows', titleKey: 'ADMIN_OVERTIME_GUIDE.TABLE.TITLE',     textKey: 'ADMIN_OVERTIME_GUIDE.TABLE.TEXT',     target: 'overtime-table' },
  { icon: 'help',       titleKey: 'ADMIN_OVERTIME_GUIDE.END.TITLE',       textKey: 'ADMIN_OVERTIME_GUIDE.END.TEXT' },
];

@Component({
  selector: 'app-overtime-admin',
  standalone: true,
  imports: [
    DecimalPipe, ButtonComponent, FormFieldComponent, SelectComponent, CardComponent,
    StatusBadgeComponent, DataTableComponent, DafCellDirective, SearchToolbarComponent, TranslatePipe,
    PageGuideComponent, RowActionsMenuComponent,
  ],
  template: `
<rh-page-guide storageKey="admin-overtime" [steps]="guideSteps" />

<div>

  <!-- Header -->
  <div class="ova-header">
    <h2 style="font-size:var(--text-headline-md);font-weight:700;color:var(--color-primary);margin:0;">{{ 'ADMIN.regimes.overtime.title' | translate }}</h2>
    <p style="font-size:var(--text-body-sm);color:var(--color-on-surface-variant);margin:3px 0 0;">{{ 'ADMIN.regimes.overtime.subtitle' | translate }}</p>
  </div>

  <!-- Simulator -->
  <daf-card data-guide="overtime-simulator" style="display:block;margin-bottom:20px;" [options]="{ variant: 'glass', padding: 'lg', radius: 'lg' }">
    <h3 style="font-size:var(--text-body-lg);font-weight:700;color:var(--color-primary);margin:0 0 16px;display:flex;align-items:center;gap:8px;">
      <span class="material-symbols-outlined" style="font-size:18px;color:var(--color-secondary);">calculate</span>
      {{ 'ADMIN.regimes.overtime.simulatorTitle' | translate }}
    </h3>
    <div class="ova-sim-grid">
      <daf-select
        [selected]="simPaysId ? [String(simPaysId)] : []"
        [options]="paysOptions()"
        [config]="{ label: ('ADMIN.regimes.overtime.country' | translate), placeholder: ('ADMIN.regimes.overtime.selectPlaceholder' | translate), fullWidth: true, searchable: true }"
        (selectedChange)="simPaysId = $event[0] ? Number($event[0]) : 0" />
      <daf-form-field
        [options]="{ label: ('ADMIN.regimes.overtime.date' | translate), type: 'date', fullWidth: true }"
        [value]="simDate"
        (valueChange)="simDate = $any($event)" />
      <daf-form-field
        [options]="{ label: ('ADMIN.regimes.overtime.grossHours' | translate), type: 'number', fullWidth: true }"
        [value]="simGrossHours"
        (valueChange)="simGrossHours = Number($event) || 0" />
      <daf-form-field
        [options]="{ label: ('ADMIN.regimes.overtime.startTime' | translate), type: 'time', fullWidth: true }"
        [value]="simStart"
        (valueChange)="simStart = $any($event)" />
      <daf-form-field
        [options]="{ label: ('ADMIN.regimes.overtime.endTime' | translate), type: 'time', fullWidth: true }"
        [value]="simEnd"
        (valueChange)="simEnd = $any($event)" />
      <div style="display:flex;align-items:flex-end;">
        <daf-button
          [label]="(isSimulating() ? 'ADMIN.regimes.overtime.calculating' : 'ADMIN.regimes.overtime.simulate') | translate" variant="teal"
          [options]="{ disabled: isSimulating(), loading: isSimulating(), fullWidth: true }"
          (onClick)="simulate()" />
      </div>
    </div>
    @if (simResult()) {
      <div style="background:var(--color-surface-container-low);border-radius:10px;padding:14px 16px;border:1px solid var(--color-outline-variant);">
        <div style="display:flex;gap:24px;flex-wrap:wrap;margin-bottom:8px;">
          <div><span style="font-size:var(--text-label-sm);color:var(--color-on-surface-variant);text-transform:uppercase;letter-spacing:.4px;">{{ 'ADMIN.regimes.overtime.normalHours' | translate }}</span><br/>
            <span style="font-size:20px;font-weight:800;color:var(--color-primary);">{{ simResult()!.normalHours | number:'1.2-2' }}h</span></div>
          <div><span style="font-size:var(--text-label-sm);color:var(--color-danger);text-transform:uppercase;letter-spacing:.4px;">{{ 'ADMIN.regimes.overtime.overtimeHours' | translate }}</span><br/>
            <span style="font-size:20px;font-weight:800;color:var(--color-danger);">{{ simResult()!.overtimeHours | number:'1.2-2' }}h</span></div>
          <div><span style="font-size:var(--text-label-sm);color:var(--color-on-surface-variant);text-transform:uppercase;letter-spacing:.4px;">{{ 'ADMIN.regimes.overtime.ruleApplied' | translate }}</span><br/>
            <span style="font-size:var(--text-body-md);font-weight:700;color:var(--color-secondary);">{{ simResult()!.ruleApplied }}</span></div>
          <div><span style="font-size:var(--text-label-sm);color:var(--color-on-surface-variant);text-transform:uppercase;letter-spacing:.4px;">{{ 'ADMIN.regimes.overtime.restDay' | translate }}</span><br/>
            <span style="font-size:var(--text-body-md);font-weight:700;" [style.color]="simResult()!.isWeekendDay ? 'var(--color-danger)' : 'var(--color-success)'">
              {{ (simResult()!.isWeekendDay ? 'ADMIN.regimes.common.yes' : 'ADMIN.regimes.common.no') | translate }}
            </span></div>
        </div>
        <p style="font-size:var(--text-body-sm);color:var(--color-on-surface-variant);margin:0;font-style:italic;">{{ simResult()!.explanation }}</p>
      </div>
    }
  </daf-card>

  <!-- Same bar as the other lists: search, "Nouvelle règle", and [table] puts the rules
       table's reset + column picker on the right. -->
  <daf-search-toolbar class="mb-4 block" data-guide="overtime-toolbar"
    [placeholder]="'REQUESTS.TABLE.SEARCH' | translate"
    [value]="searchQuery()"
    [debounce]="200"
    (valueChange)="onSearch($event)"
    [table]="ovaTable() ?? null">
    @if (canEdit()) {
      <daf-button
        [label]="'ADMIN.regimes.overtime.newRule' | translate"
        variant="teal"
        [options]="{ iconStart: 'add' }"
        (onClick)="openNewForm()" />
    }
  </daf-search-toolbar>

  <!-- Rules table -->
  @if (isLoading()) {
    <div style="height:120px;border-radius:12px;background:linear-gradient(90deg,var(--color-outline-variant) 25%,var(--color-surface-container-low) 50%,var(--color-outline-variant) 75%);background-size:200% 100%;animation:shimmer 1.5s infinite;"></div>
  }

  @if (!isLoading() && rules().length > 0) {
    <div class="table-scroll" data-guide="overtime-table">
    <daf-data-table #ovaTable [columns]="columns()" [rows]="rows()" [config]="tableConfig()">
      <ng-template dafCell="paysIsoCode" let-row>
        @if (paysFlag(row['_source'].paysId); as flag) {
          <span style="display:inline-flex;align-items:center;gap:6px;white-space:nowrap;">
            <span [class]="flag"></span> {{ paysName(row['_source']) }}
          </span>
        } @else {
          <daf-badge [label]="row['paysIsoCode']" [options]="{ variant: 'teal' }" />
        }
      </ng-template>
      <ng-template dafCell="typeCalculHs" let-row>
        <daf-badge [label]="getTypeLabel(row['_source'].typeCalculHs)" [options]="typeBadgeOptions(row['_source'].typeCalculHs)" />
      </ng-template>
      <ng-template dafCell="actif" let-row>
        <daf-badge [label]="(row['_source'].actif ? 'ADMIN.regimes.overtime.active' : 'ADMIN.regimes.overtime.inactive') | translate" [options]="{ variant: row['_source'].actif ? 'success' : 'neutral' }" />
      </ng-template>
      <ng-template dafCell="_actions" let-row>
        <rh-row-actions [actions]="rowActions()" [row]="row" />
      </ng-template>
    </daf-data-table>
    </div>
  }

</div>

<!-- Create / Edit modal body — projected into the real daf-modal-host via ModalService. -->
<ng-template #bodyTpl>
  @if (formError()) {
    <div style="background:var(--color-error-container);border-radius:8px;padding:10px;font-size:var(--text-body-sm);color:var(--color-on-error-container);margin-bottom:12px;">{{ formError() }}</div>
  }
  <div class="ova-form-grid">
    <daf-select
      [selected]="formPaysId ? [String(formPaysId)] : []"
      [options]="paysOptions()"
      [config]="{ label: ('ADMIN.regimes.overtime.countryRequired' | translate), placeholder: ('ADMIN.regimes.overtime.selectCountryPlaceholder' | translate), disabled: !!editingId(), fullWidth: true, searchable: true }"
      (selectedChange)="formPaysId = $event[0] ? Number($event[0]) : 0" />
    <div>
      <daf-select
        [selected]="[formType]"
        [options]="typeOptions()"
        [config]="{ label: ('ADMIN.regimes.overtime.calcType' | translate), fullWidth: true }"
        (selectedChange)="formType = $event[0]" />
      @if (formType) {
        <small style="font-size:var(--text-label-sm);color:var(--color-outline);">{{ getTypeDesc(formType) }}</small>
      }
    </div>

    @if (formType === 'AFTER_WORK_HOURS' || formType === 'MIXTE') {
      <daf-form-field
        [options]="{ label: ('ADMIN.regimes.overtime.workStart' | translate), type: 'time', fullWidth: true }"
        [value]="formHeureDebut"
        (valueChange)="formHeureDebut = $any($event)" />
      <daf-form-field
        [options]="{ label: ('ADMIN.regimes.overtime.workEnd' | translate), type: 'time', fullWidth: true }"
        [value]="formHeureFin"
        (valueChange)="formHeureFin = $any($event)" />
    }

    <daf-select
      [selected]="formJourDebut ? [formJourDebut] : []"
      [options]="daysOptions()"
      [config]="{ label: ('ADMIN.regimes.overtime.firstWorkDay' | translate), placeholder: ('ADMIN.regimes.overtime.optional' | translate), fullWidth: true }"
      (selectedChange)="formJourDebut = $event[0]" />
    <daf-select
      [selected]="formJourFin ? [formJourFin] : []"
      [options]="daysOptions()"
      [config]="{ label: ('ADMIN.regimes.overtime.lastWorkDay' | translate), placeholder: ('ADMIN.regimes.overtime.optional' | translate), fullWidth: true }"
      (selectedChange)="formJourFin = $event[0]" />
  </div>
  <div class="ova-modal-footer">
    <daf-button [label]="'ADMIN.regimes.common.cancel' | translate" variant="secondary" [options]="{ disabled: isSaving() }" (onClick)="cancel()" />
    <daf-button
      [label]="(isSaving() ? 'ADMIN.regimes.common.saving' : (editingId() ? 'ADMIN.regimes.common.update' : 'ADMIN.regimes.common.save')) | translate" variant="teal"
      [options]="{ disabled: isSaving(), loading: isSaving() }"
      (onClick)="saveRule()" />
  </div>
</ng-template>
  `,
  styles: [`
    @keyframes shimmer { 0%{background-position:-200% 0} 100%{background-position:200% 0} }
    .ova-header { margin-bottom:20px }
    .ova-sim-grid { display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:12px }
    .ova-form-grid { display:grid;grid-template-columns:1fr 1fr;gap:12px }
    .ova-modal-footer { display:flex;justify-content:flex-end;gap:12px;margin-top:16px;padding-top:16px;border-top:1px solid var(--color-outline-variant) }
    .table-scroll { overflow-x:auto }

    @media (max-width: 700px) {
      .ova-sim-grid { grid-template-columns:1fr 1fr }
    }
    @media (max-width: 480px) {
      .ova-sim-grid { grid-template-columns:1fr }
      .ova-form-grid { grid-template-columns:1fr }
    }
  `],
})
export class OvertimeAdminComponent {
  private svc = inject(OvertimeService);
  private userStore = inject(UserStore);
  private modal = inject(ModalService);
  private translate = inject(TranslateService);
  private modalRef?: ModalRef;
  bodyTpl = viewChild.required<TemplateRef<unknown>>('bodyTpl');

  /** L'entité que passe /rh/admin (repli quand aucun pays n'est connu). */
  readonly paysId = input<number | null>(179);

  /** Pays affichés : drapeaux cochés, sinon tous ceux du sélecteur (voir `injectAdminViewPays`). */
  private readonly view = injectAdminViewPays(() => this.paysId());
  readonly multiPays = this.view.multi;
  readonly paysFlag  = this.view.flag;

  /** Nom du pays d'une règle : celui du sélecteur, sinon la liste HS, sinon le code ISO. */
  paysName(rule: ParametrageHSDto): string {
    const known = this.view.label(rule.paysId);
    if (known && !known.startsWith('#')) return known;
    return this.availablePays().find(p => p.id === rule.paysId)?.frenchLabel || rule.paysIsoCode;
  }

  /**
   * Recharge à chaque VRAI changement de pays affichés (drapeaux ou entité). Le simulateur
   * garde son pays s'il est encore affiché, sinon prend le pays par défaut.
   */
  private loadedKey: string | null = null;
  private readonly followPays = effect(() => {
    const key = this.view.key();
    untracked(() => {
      if (key === this.loadedKey) return;
      this.loadedKey = key;
      if (!this.view.ids().includes(this.simPaysId)) this.simPaysId = this.view.main() ?? 0;
      this.loadAll();
    });
  });

  /**
   * Nouvelle règle / Modifier / Désactiver = UPDATE_PAYS, what ParametrageHSController writes
   * with since review RH-050 (it accepted GET_PAYS — a read code). The simulator stays open.
   */
  readonly canEdit = computed(() => ADMIN_WRITE.OVERTIME.some(p => this.userStore.hasPermission(p)));

  /** Steps of this card's guide (see `GUIDE_STEPS`). */
  readonly guideSteps = GUIDE_STEPS;

  /** Toutes les règles renvoyées par l'API (tous pays, un seul appel). */
  private allRules = signal<ParametrageHSDto[]>([]);
  /** Règles des pays affichés, rangées par pays (ordre des drapeaux) puis ordre de l'API. */
  readonly rules = computed(() => {
    const ids = this.view.ids();
    return this.allRules().filter(r => ids.includes(r.paysId))
      .sort((a, b) => this.view.rank(a.paysId) - this.view.rank(b.paysId));
  });
  isLoading    = signal(true);
  isSaving     = signal(false);
  formError    = signal<string | null>(null);

  readonly typeOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    return TYPE_CALCUL_OPTIONS.map(o => ({ value: o.value, label: this.getTypeLabel(o.value) }));
  });
  readonly daysOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    return DAYS_OPTIONS.map(o => ({ value: o.value, label: this.getDayLabel(o.value) }));
  });

  readonly Number = Number;
  readonly String = String;

  // Form fields
  formPaysId   = 0;
  formType     = 'WEEKEND_ONLY';
  formHeureDebut = '';
  formHeureFin   = '';
  formJourDebut  = '';
  formJourFin    = '';

  // Simulator
  simPaysId    = 0;
  simDate      = new Date().toISOString().split('T')[0];
  simGrossHours = 8;
  simStart     = '';
  simEnd       = '';
  simResult    = signal<OvertimeCalculationResult | null>(null);
  isSimulating = signal(false);

  availablePays = signal<{ id: number; isoCode: string; frenchLabel: string }[]>([]);
  editingId     = signal<number | null>(null);

  /** Pays proposés (création, simulateur) : ceux affichés, avec leur drapeau. */
  paysOptions = computed<SelectOption[]>(() =>
    this.view.ids().map(id => {
      const p = this.availablePays().find(x => x.id === id);
      const label = this.view.label(id);
      return {
        value: String(id),
        label: label && !label.startsWith('#') ? label : (p?.frenchLabel ?? label),
        imageUrl: flagDataUri(p?.isoCode ?? ''),
      };
    })
  );

  /**
   * Library table tools are on, same as the other RH tables. **No `manualSort`**: the overtime rule
   * list is not paginated — every row is already rendered — so the library's own client-side
   * sort orders the whole set, through `sortAccessor`s on the raw values.
   */
  readonly columns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    const r = (row: TableRow) => row['_source'] as ParametrageHSDto;
    const DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
    return [
      { key: 'paysIsoCode', label: this.translate.instant('ADMIN.regimes.overtime.columns.country'), sortable: true,
        sortAccessor: (row) => this.paysName(r(row)) || null },
      { key: 'typeCalculHs', label: this.translate.instant('ADMIN.regimes.overtime.columns.calcType'), sortable: true,
        sortAccessor: (row) => r(row).typeCalculHs || null },
      // Start of the working day ("08:00:00" — HH:mm:ss sorts correctly as text).
      { key: 'schedule', label: this.translate.instant('ADMIN.regimes.overtime.columns.schedule'), sortable: true,
        sortAccessor: (row) => r(row).heureDebutTravail || null },
      // First day of the working week, in calendar order (Monday first), not alphabetical.
      { key: 'week', label: this.translate.instant('ADMIN.regimes.overtime.columns.week'), sortable: true,
        sortAccessor: (row) => (r(row).jourDebutSemaine ? rankIn(DAYS, r(row).jourDebutSemaine) : null) },
      { key: 'actif', label: this.translate.instant('ADMIN.regimes.overtime.columns.status'), sortable: true,
        sortAccessor: (row) => (r(row).actif ? 1 : 0) },
      rowMenuColumn(),
    ];
  });

  readonly tableConfig = computed<TableConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return {
      showHeader: false,
      hoverable: true,
      // Stable row identity: row heights and sorting are keyed by it, not by render index.
      rowId: (row: TableRow) => (row['_source'] as ParametrageHSDto).idParametrage,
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
          tooltip: this.translate.instant('ADMIN.regimes.common.edit'),
          hidden: (row: TableRow) => !this.canEdit() || !(row['_source'] as ParametrageHSDto).actif,
          onClick: (row: TableRow) => this.openEditForm(row['_source'] as ParametrageHSDto),
        },
        {
          id: 'deactivate', icon: 'toggle_on', variant: 'danger',
          tooltip: this.translate.instant('ADMIN.regimes.overtime.deactivate'),
          hidden: (row: TableRow) => !this.canEdit() || !(row['_source'] as ParametrageHSDto).actif,
          onClick: (row: TableRow) => this.deactivate((row['_source'] as ParametrageHSDto).idParametrage),
        },
    ];
  });

  /** Toolbar search text — narrows the rules on what each row shows. */
  readonly searchQuery = signal('');

  // ── Mémoire de la section ──────────────────────────────────────────────────
  /** Recherche gardée tant qu'on reste dans /rh/admin (voir `rememberAdminState`). */
  private readonly memory = rememberAdminState('overtime', { searchQuery: this.searchQuery });

  /** The rules table (absent while loading / with no rule) — handed to the toolbar's `[table]`. */
  readonly ovaTable = viewChild<DataTableComponent>('ovaTable');

  onSearch(value: string): void {
    if (value !== this.searchQuery()) this.searchQuery.set(value);
  }

  /** Not paginated: the search simply narrows the whole rule list. */
  rows = computed<TableRow[]>(() => {
    this.translate.currentLang();
    const visible = searchRows(this.rules(), this.searchQuery(), rule => [
      rule.paysIsoCode, this.paysName(rule), this.getTypeLabel(rule.typeCalculHs),
      rule.heureDebutTravail?.slice(0, 5), rule.heureFinTravail?.slice(0, 5),
      rule.jourDebutSemaine ? this.getDayLabel(rule.jourDebutSemaine) : null,
      rule.jourFinSemaine ? this.getDayLabel(rule.jourFinSemaine) : null,
      this.translate.instant(rule.actif ? 'ADMIN.regimes.overtime.active' : 'ADMIN.regimes.overtime.inactive'),
    ]);
    return visible.map(rule => ({
      paysIsoCode: rule.paysIsoCode,
      typeCalculHs: rule.typeCalculHs,
      schedule: rule.heureDebutTravail && rule.heureFinTravail
        ? `${rule.heureDebutTravail.slice(0, 5)} → ${rule.heureFinTravail.slice(0, 5)}`
        : '—',
      week: rule.jourDebutSemaine && rule.jourFinSemaine
        ? `${this.getDayLabel(rule.jourDebutSemaine)} → ${this.getDayLabel(rule.jourFinSemaine)}`
        : '—',
      actif: rule.actif,
      _source: rule,
    }));
  });

  typeBadgeOptions(type: string): BadgeOptions {
    if (type === 'WEEKEND_ONLY') return { variant: 'info' };
    if (type === 'AFTER_WORK_HOURS') return { variant: 'warning' };
    return { variant: 'secondary' };
  }

  /** Jeton du dernier chargement : une réponse d'une ancienne sélection de pays est ignorée. */
  private loadSeq = 0;

  /** L'API renvoie déjà tous les pays en un appel : on garde ceux affichés (`rules`). */
  private loadAll(): void {
    const seq = ++this.loadSeq;
    this.isLoading.set(true);
    this.svc.getAll().subscribe({
      next: r => { if (seq !== this.loadSeq) return; this.allRules.set(r); this.isLoading.set(false); },
      error: () => this.isLoading.set(false),
    });
    this.loadPays();
  }

  private loadPays(): void {
    this.svc.getAllPays().subscribe(list => {
      this.availablePays.set(list.map(p => ({
        id: p.id as number,
        isoCode: p.iso_code as string,
        frenchLabel: (p.french_label as string) || (p.iso_code as string),
      })));
    });
  }

  openNewForm(): void {
    this.editingId.set(null);
    this.resetForm();
    // Pays proposé : l'entité si affichée, sinon le premier affiché (un seul → celui-ci).
    this.formPaysId = this.view.main() ?? 0;
    this.formError.set(null);
    this.openModal(this.translate.instant('ADMIN.regimes.overtime.newRuleTitle'));
  }

  openEditForm(rule: ParametrageHSDto): void {
    this.editingId.set(rule.idParametrage);
    this.formPaysId     = rule.paysId;
    this.formType       = rule.typeCalculHs;
    this.formHeureDebut = rule.heureDebutTravail ? rule.heureDebutTravail.slice(0, 5) : '';
    this.formHeureFin   = rule.heureFinTravail   ? rule.heureFinTravail.slice(0, 5)   : '';
    this.formJourDebut  = rule.jourDebutSemaine  ?? '';
    this.formJourFin    = rule.jourFinSemaine    ?? '';
    this.formError.set(null);
    this.openModal(this.translate.instant('ADMIN.regimes.overtime.editRuleTitle'));
  }

  private openModal(title: string): void {
    this.modalRef = this.modal.open({ title, body: this.bodyTpl(), closeOnBackdrop: false, minWidth: '360px', minHeight: '260px', resizable: true, maximizable: true });
  }

  cancel(): void {
    this.modalRef?.close();
  }

  saveRule(): void {
    if (!this.formPaysId || !this.formType) {
      this.formError.set(this.translate.instant('ADMIN.regimes.overtime.errorRequired'));
      return;
    }
    this.isSaving.set(true);
    this.formError.set(null);
    const req: CreateParametrageHSRequest = {
      paysId: this.formPaysId,
      typeCalculHs: this.formType as CreateParametrageHSRequest['typeCalculHs'],
      heureDebutTravail: this.formHeureDebut || undefined,
      heureFinTravail:   this.formHeureFin   || undefined,
      jourDebutSemaine:  this.formJourDebut  || undefined,
      jourFinSemaine:    this.formJourFin    || undefined,
    };
    const id = this.editingId();
    const op$ = id ? this.svc.update(id, req) : this.svc.create(req);
    op$.subscribe({
      next: r => {
        this.allRules.update(rs => {
          const filtered = id
            ? rs.filter(x => x.idParametrage !== id)
            : rs.filter(x => x.paysId !== r.paysId || !x.actif);
          return [r, ...filtered];
        });
        this.modalRef?.close();
        this.isSaving.set(false);
        this.editingId.set(null);
        this.resetForm();
      },
      error: (err: { error?: { message?: string } }) => {
        this.isSaving.set(false);
        this.formError.set(err?.error?.message ?? this.translate.instant(id ? 'ADMIN.regimes.common.errorUpdate' : 'ADMIN.regimes.common.errorCreate'));
      },
    });
  }

  deactivate(id: number): void {
    this.modal.open({
      title: this.translate.instant('ADMIN.regimes.overtime.deactivateTitle'),
      body:  this.translate.instant('ADMIN.regimes.overtime.deactivateBody'),
      buttons: [
        { label: this.translate.instant('ADMIN.regimes.common.cancel'),    variant: 'secondary', action: r => r.close() },
        { label: this.translate.instant('ADMIN.regimes.overtime.deactivate'), variant: 'primary',   action: r => { this.doDeactivate(id); r.close(); } },
      ],
    });
  }

  private doDeactivate(id: number): void {
    this.svc.deactivate(id).subscribe({
      next: () => this.allRules.update(rs => rs.map(r => r.idParametrage === id ? { ...r, actif: false } : r)),
      error: () => {},
    });
  }

  simulate(): void {
    if (!this.simPaysId || !this.simDate) return;
    this.isSimulating.set(true);
    const req: OvertimeCalculationRequest = {
      paysId: this.simPaysId,
      workDate: this.simDate,
      grossHours: this.simGrossHours,
      workStartTime: this.simStart || undefined,
      workEndTime:   this.simEnd   || undefined,
    };
    this.svc.calculate(req).subscribe({
      next: r => { this.simResult.set(r); this.isSimulating.set(false); },
      error: () => this.isSimulating.set(false),
    });
  }

  getTypeLabel(t: string): string {
    if (!TYPE_CALCUL_OPTIONS.some(o => o.value === t)) return t;
    return this.translate.instant('ADMIN.regimes.overtime.types.' + t);
  }
  getTypeDesc(t: string): string {
    if (!TYPE_CALCUL_OPTIONS.some(o => o.value === t)) return '';
    return this.translate.instant('ADMIN.regimes.overtime.typeDesc.' + t);
  }
  getDayLabel(d: string): string {
    if (!DAYS_OPTIONS.some(o => o.value === d)) return d;
    return this.translate.instant('ADMIN.regimes.overtime.days.' + d);
  }

  private resetForm(): void {
    this.formPaysId = 0; this.formType = 'WEEKEND_ONLY';
    this.formHeureDebut = ''; this.formHeureFin = '';
    this.formJourDebut = ''; this.formJourFin = '';
  }
}
