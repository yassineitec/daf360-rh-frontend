import {
  Component, computed, effect, inject, input, signal, untracked,
} from '@angular/core';
import { injectAdminViewPays, loadPerPays } from '../admin-view-pays';
import {
  ButtonComponent, FormFieldComponent, SelectComponent, SelectOption,
  StatusBadgeComponent, DataTableComponent, DafCellDirective, TableAction, TableColumn, TableConfig, TableRow,
  ModalService, PermissionService, SearchToolbarComponent,
} from '@khalilrebhiitec/daf360';
import { BreakService } from './break.service';
import { BreakLegalRuleDto, CreateBreakLegalRuleRequest } from './break.model';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { rankIn, searchRows } from '../../../shared/table-sort.utils';
import { RowActionsMenuComponent, rowMenuColumn } from '../../../shared/row-actions-menu.component';
import { adminLabel } from '../../../shared/utils/admin-label.utils';
import { rememberAdminState } from '../admin-section-state';

@Component({
  selector: 'app-legal-rules-admin',
  standalone: true,
  imports: [
    ButtonComponent, FormFieldComponent, SelectComponent, SearchToolbarComponent,
    StatusBadgeComponent, DataTableComponent, DafCellDirective, TranslatePipe,
    RowActionsMenuComponent,
  ],
  template: `
<div>
  <!-- Header -->
  <div style="margin-bottom:20px;">
    <h2 style="font-size:var(--text-headline-md);font-weight:700;color:var(--color-primary);margin:0;">{{ 'ADMIN.regimes.legal.title' | translate }}</h2>
    <p style="font-size:var(--text-body-sm);color:var(--color-on-surface-variant);margin:3px 0 0;">{{ 'ADMIN.regimes.legal.subtitle' | translate }}</p>
  </div>

  <!-- Same bar as the other lists: search, "Nouvelle règle" (ADMIN_BREAKS only), and
       [table] puts the table's reset + column picker on the right. -->
  <daf-search-toolbar class="mb-4 block" data-guide="breaks-legal-toolbar"
    [placeholder]="'REQUESTS.TABLE.SEARCH' | translate"
    [value]="searchQuery()"
    [debounce]="200"
    (valueChange)="onSearch($event)"
    [table]="lrTable">
    @if (perms.has('ADMIN_BREAKS')) {
      <daf-button
        [label]="(showForm() ? 'ADMIN.regimes.common.cancel' : 'ADMIN.regimes.legal.newRule') | translate"
        [variant]="showForm() ? 'secondary' : 'teal'"
        [options]="{ iconStart: showForm() ? 'close' : 'add' }"
        (onClick)="toggleForm()" />
    }
  </daf-search-toolbar>

  <!-- Create form -->
  @if (showForm()) {
    <div style="background:var(--color-surface-container-low);border:1px solid var(--color-outline-variant);border-radius:14px;padding:20px;margin-bottom:20px;">
      <h3 style="font-size:var(--text-body-md);font-weight:700;color:var(--color-primary);margin:0 0 14px;text-transform:uppercase;letter-spacing:.4px;">{{ 'ADMIN.regimes.legal.formTitle' | translate }}</h3>
      @if (formError()) { <div style="background:var(--color-error-container);border-radius:8px;padding:10px;font-size:var(--text-body-sm);color:var(--color-on-error-container);margin-bottom:12px;">{{ formError() }}</div> }
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
        <!-- Plusieurs pays affichés : la règle s'applique au pays choisi ici. -->
        @if (multiPays()) {
          <div style="grid-column:span 2">
            <daf-select
              [options]="paysOptions()"
              [selected]="formPaysId() ? [formPaysId()] : []"
              [config]="{ label: ('ADMIN.multiPays.paysLabel' | translate), hint: ('ADMIN.multiPays.paysHint' | translate), searchable: true, fullWidth: true }"
              (selectedChange)="formPaysId.set($event[0])" />
          </div>
        }
        <div style="grid-column:span 2">
          <daf-form-field
            [options]="{ label: ('ADMIN.regimes.legal.label' | translate), type: 'text', fullWidth: true }"
            [value]="formLabel"
            (valueChange)="formLabel = $any($event) " />
        </div>
        <daf-form-field
          [options]="{ label: ('ADMIN.regimes.legal.minHours' | translate), type: 'number', fullWidth: true }"
          [value]="formMinHours"
          (valueChange)="formMinHours = Number($event) || 0" />
        <daf-form-field
          [options]="{ label: ('ADMIN.regimes.legal.maxHours' | translate), type: 'number', fullWidth: true }"
          [value]="formMaxHours"
          (valueChange)="formMaxHours = $event === '' || $event === null ? null : Number($event)" />
        <daf-form-field
          [options]="{ label: ('ADMIN.regimes.legal.deduction' | translate), type: 'number', fullWidth: true }"
          [value]="formDeductionMin"
          (valueChange)="formDeductionMin = Number($event) || 0" />
        <daf-select
          [selected]="[formDays]"
          [options]="daysOptions()"
          [config]="{ label: ('ADMIN.regimes.legal.applicableDays' | translate), fullWidth: true }"
          (selectedChange)="formDays = $event[0]" />
        <daf-form-field
          [options]="{ label: ('ADMIN.regimes.legal.effFrom' | translate), type: 'date', fullWidth: true }"
          [value]="formEffFrom"
          (valueChange)="formEffFrom = $any($event)" />
        <daf-form-field
          [options]="{ label: ('ADMIN.regimes.legal.effTo' | translate), type: 'date', fullWidth: true }"
          [value]="formEffTo"
          (valueChange)="formEffTo = $any($event) " />
      </div>
      <div style="display:flex;justify-content:flex-end;margin-top:14px;">
        <daf-button
          [label]="(isSaving() ? 'ADMIN.regimes.common.saving' : 'ADMIN.regimes.common.save') | translate" variant="teal"
          [options]="{ disabled: isSaving(), loading: isSaving() }"
          (onClick)="saveRule()" />
      </div>
    </div>
  }

  <!-- Rules table -->
  <div data-guide="breaks-legal-table">
  <daf-data-table #lrTable [columns]="columns()" [rows]="rows()" [config]="tableConfig()">
    <ng-template dafCell="pays" let-row>
      <span style="display:inline-flex;align-items:center;gap:6px;white-space:nowrap;">
        @if (paysFlag(row['_source'].paysId); as flag) { <span [class]="flag"></span> }
        {{ row['pays'] }}
      </span>
    </ng-template>
    <ng-template dafCell="deductionMin" let-row>
      <daf-badge [label]="row['deductionMin'] + ' ' + ('ADMIN.regimes.common.minUnit' | translate)" [options]="{ variant: 'teal' }" />
    </ng-template>
    <ng-template dafCell="_actions" let-row>
      <rh-row-actions [actions]="rowActions()" [row]="row" />
    </ng-template>
  </daf-data-table>
  </div>
</div>
  `,
})
export class LegalRulesAdminComponent {
  private svc   = inject(BreakService);
  private modal = inject(ModalService);
  private translate = inject(TranslateService);
  protected perms = inject(PermissionService);

  /** L'entité que passe /rh/admin (repli quand aucun pays n'est connu). */
  readonly paysId = input<number | null>(179);

  /** Pays affichés : drapeaux cochés, sinon tous ceux du sélecteur (voir `injectAdminViewPays`). */
  private readonly view = injectAdminViewPays(() => this.paysId());
  readonly multiPays   = this.view.multi;
  readonly paysOptions = this.view.options;
  readonly paysFlag    = this.view.flag;

  /** Pays choisi dans le formulaire de création (id en chaîne, pour `daf-select`). */
  readonly formPaysId = signal<string>('');

  rules     = signal<BreakLegalRuleDto[]>([]);
  isLoading = signal(true);
  showForm  = signal(false);
  isSaving  = signal(false);
  formError = signal<string | null>(null);

  readonly daysOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    return [
      { value: 'ALL', label: this.translate.instant('ADMIN.regimes.legal.daysOptions.ALL') },
      { value: 'WEEKDAYS', label: this.translate.instant('ADMIN.regimes.legal.daysOptions.WEEKDAYS') },
      { value: 'WEEKEND', label: this.translate.instant('ADMIN.regimes.legal.daysOptions.WEEKEND') },
    ];
  });

  readonly Number = Number;

  /**
   * Library table tools are on, same as the other RH tables. **No `manualSort`**: the rule
   * list is not paginated, so the library's own client-side sort orders the whole set,
   * through `sortAccessor`s on the raw values (cells hold text like "6h – 9h").
   */
  readonly columns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    const r = (row: TableRow) => row['_source'] as BreakLegalRuleDto;
    return [
      ...(this.multiPays()
        ? [{ key: 'pays', label: this.translate.instant('ADMIN.multiPays.colPays'), sortable: true, width: '150px' } as TableColumn]
        : []),
      { key: 'labelFr', label: this.translate.instant('ADMIN.regimes.legal.columns.label'), sortable: true },
      // The threshold that triggers the rule (min hours), as a number.
      { key: 'hours', label: this.translate.instant('ADMIN.regimes.legal.columns.minHours'), sortable: true,
        sortAccessor: (row) => r(row).minWorkHours ?? null },
      { key: 'deductionMin', label: this.translate.instant('ADMIN.regimes.legal.columns.deduction'), sortable: true,
        sortAccessor: (row) => r(row).deductionMin ?? null },
      { key: 'appliesToDays', label: this.translate.instant('ADMIN.regimes.legal.columns.days'), sortable: true,
        sortAccessor: (row) => rankIn(['ALL', 'WEEKDAYS', 'WEEKEND'], r(row).appliesToDays) ?? r(row).appliesToDays },
      // The start date (ISO — string order is date order).
      { key: 'effective', label: this.translate.instant('ADMIN.regimes.legal.columns.effective'), sortable: true,
        sortAccessor: (row) => r(row).effectiveFrom?.slice(0, 10) || null },
      rowMenuColumn(),
    ];
  });

  /** Toolbar search text — filters the rows on what each one shows. */
  readonly searchQuery = signal('');

  // ── Mémoire de la section ──────────────────────────────────────────────────
  /** Recherche gardée tant qu'on reste dans /rh/admin (voir `rememberAdminState`). */
  private readonly memory = rememberAdminState('breaks.legal-rules', { searchQuery: this.searchQuery });

  toggleForm(): void {
    const opening = !this.showForm();
    if (opening) {
      const main = this.view.main();
      this.formPaysId.set(main != null ? String(main) : '');
    }
    this.showForm.set(opening);
  }

  onSearch(value: string): void {
    if (value !== this.searchQuery()) this.searchQuery.set(value);
  }

  /** Not paginated: the search simply narrows the whole rule list. */
  readonly rows = computed<TableRow[]>(() => {
    this.translate.currentLang();
    const min = this.translate.instant('ADMIN.regimes.common.minUnit');
    const all = this.rules().map(rule => ({
      pays: this.view.label(rule.paysId),
      labelFr: adminLabel(rule, this.translate),
      hours: `${rule.minWorkHours}h${rule.maxWorkHours ? ' – ' + rule.maxWorkHours + 'h' : '+'}`,
      deductionMin: rule.deductionMin,
      appliesToDays: this.formatDays(rule.appliesToDays),
      effective: rule.effectiveFrom + (rule.effectiveTo ? ' → ' + rule.effectiveTo : ''),
      _source: rule,
    }));
    return searchRows(all, this.searchQuery(), r =>
      [r.labelFr, r.hours, `${r.deductionMin} ${min}`, r.appliesToDays, r.effective,
        this.multiPays() ? r.pays : null]);
  });

  readonly tableConfig = computed<TableConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return {
      showHeader: false,
      hoverable: true,
      loading: this.isLoading(),
      emptyMessage: this.translate.instant('ADMIN.regimes.legal.empty'),
      // Stable row identity: row heights and sorting are keyed by it, not by render index.
      rowId: (row: TableRow) => (row['_source'] as BreakLegalRuleDto).id,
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
    return [{
      id: 'delete', icon: 'delete', variant: 'danger',
      tooltip: this.translate.instant('ADMIN.regimes.common.delete'),
      hidden: () => !this.perms.has('ADMIN_BREAKS'),
      onClick: (row: TableRow) => this.removeRule((row['_source'] as BreakLegalRuleDto).id),
    }];
  });

  // Form fields
  formLabel = '';
  formMinHours = 0;
  formMaxHours: number | null = null;
  formDeductionMin = 0;
  formDays = 'ALL';
  formEffFrom = new Date().toISOString().split('T')[0];
  formEffTo = '';

  /** Recharge à chaque VRAI changement de pays affichés (drapeaux ou entité). */
  private loadedKey: string | null = null;
  private readonly followPays = effect(() => {
    const key = this.view.key();
    untracked(() => {
      if (key === this.loadedKey) return;
      this.loadedKey = key;
      this.loadRules();
    });
  });

  /** Jeton du dernier chargement : une réponse d'une ancienne sélection de pays est ignorée. */
  private loadSeq = 0;

  /** Un appel par pays affiché, fusionnés et rangés par pays (ordre des drapeaux). */
  loadRules(): void {
    const ids = this.view.ids();
    const seq = ++this.loadSeq;
    this.isLoading.set(true);
    loadPerPays(ids, p => this.svc.getLegalRules(p)).subscribe(({ items }) => {
      if (seq !== this.loadSeq) return;
      this.rules.set([...items].sort((a, b) => this.view.rank(a.paysId) - this.view.rank(b.paysId)));
      this.isLoading.set(false);
    });
  }

  saveRule(): void {
    if (!this.formLabel || !this.formMinHours || !this.formDeductionMin || !this.formEffFrom) {
      this.formError.set(this.translate.instant('ADMIN.regimes.legal.errorRequired'));
      return;
    }
    const paysId = (this.multiPays() ? Number(this.formPaysId()) : 0) || this.view.main();
    if (paysId == null) {
      this.formError.set(this.translate.instant('ADMIN.regimes.legal.errorRequired'));
      return;
    }
    this.isSaving.set(true);
    this.formError.set(null);
    const req: CreateBreakLegalRuleRequest = {
      paysId,
      labelFr: this.formLabel,
      minWorkHours: this.formMinHours,
      maxWorkHours: this.formMaxHours ?? undefined,
      deductionMin: this.formDeductionMin,
      appliesToDays: this.formDays,
      effectiveFrom: this.formEffFrom,
      effectiveTo: this.formEffTo || undefined,
    };
    this.svc.createLegalRule(req).subscribe({
      next: r => {
        this.rules.update(rs => [...rs, r]);
        this.showForm.set(false);
        this.isSaving.set(false);
        this.formLabel = ''; this.formMinHours = 0; this.formDeductionMin = 0;
      },
      error: err => {
        this.isSaving.set(false);
        this.formError.set(err?.error?.message ?? this.translate.instant('ADMIN.regimes.common.errorCreate'));
      },
    });
  }

  removeRule(id: number): void {
    this.modal.open({
      title: this.translate.instant('ADMIN.regimes.legal.deleteTitle'),
      body:  this.translate.instant('ADMIN.regimes.legal.deleteBody'),
      buttons: [
        { label: this.translate.instant('ADMIN.regimes.common.cancel'),   variant: 'secondary', action: r => r.close() },
        { label: this.translate.instant('ADMIN.regimes.common.delete'), variant: 'primary',   action: r => { this.doRemoveRule(id); r.close(); } },
      ],
    });
  }

  private doRemoveRule(id: number): void {
    this.svc.deleteLegalRule(id).subscribe({
      next: () => this.rules.update(rs => rs.filter(r => r.id !== id)),
      error: () => {},
    });
  }

  formatDays(d: string): string {
    const m: Record<string, string> = {
      ALL: this.translate.instant('ADMIN.regimes.legal.daysShort.ALL'),
      WEEKDAYS: this.translate.instant('ADMIN.regimes.legal.daysShort.WEEKDAYS'),
      WEEKEND: this.translate.instant('ADMIN.regimes.legal.daysShort.WEEKEND'),
    };
    return m[d] ?? d;
  }
}
