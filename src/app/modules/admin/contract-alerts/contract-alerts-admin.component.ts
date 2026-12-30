import { Component, TemplateRef, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { map, tap } from 'rxjs';
import { injectAdminViewPays, loadPerPays } from '../admin-view-pays';
import {
  ButtonComponent, FormFieldComponent, StatusBadgeComponent, CheckboxComponent,
  DataTableComponent, DafCellDirective, TableAction, TableColumn, TableConfig, TableRow,
  ModalService, ModalRef, SearchToolbarComponent,
  FilterField, FilterResult, SearchToolbarFilterConfig,
} from '@khalilrebhiitec/daf360';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { UserStore } from '../../../core/user.store';
import {
  AlertRunSummary, ContractAlertsService, ContractRules, ContractTypeConfig, LeadTimes,
} from './contract-alerts.service';
import { PageGuideComponent } from '../../../shared/guide/page-guide.component';
import { searchRows } from '../../../shared/table-sort.utils';
import { RowActionsMenuComponent, rowMenuColumn } from '../../../shared/row-actions-menu.component';
import { rememberAdminState } from '../admin-section-state';
import { adminFilterConfig, filterValue, filterValues, seedSelect } from '../admin-filters';
import { GuideStep } from '../../../shared/guide/page-guide.types';

/** Guide of the « Échéances de contrat » card, started from « Aide & guides ». */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'event_upcoming', titleKey: 'ADMIN_CONTRACT_ALERTS_GUIDE.WELCOME.TITLE', textKey: 'ADMIN_CONTRACT_ALERTS_GUIDE.WELCOME.TEXT' },
  { icon: 'table_rows', titleKey: 'ADMIN_CONTRACT_ALERTS_GUIDE.TABLE.TITLE', textKey: 'ADMIN_CONTRACT_ALERTS_GUIDE.TABLE.TEXT', target: 'contract-alerts-table' },
  { icon: 'edit', titleKey: 'ADMIN_CONTRACT_ALERTS_GUIDE.EDIT.TITLE', textKey: 'ADMIN_CONTRACT_ALERTS_GUIDE.EDIT.TEXT', target: 'contract-alerts-table' },
  { icon: 'info', titleKey: 'ADMIN_CONTRACT_ALERTS_GUIDE.STATUS.TITLE', textKey: 'ADMIN_CONTRACT_ALERTS_GUIDE.STATUS.TEXT', target: 'contract-alerts-note' },
  { icon: 'play_arrow', titleKey: 'ADMIN_CONTRACT_ALERTS_GUIDE.RUN.TITLE', textKey: 'ADMIN_CONTRACT_ALERTS_GUIDE.RUN.TEXT', target: 'contract-alerts-run' },
  { icon: 'help', titleKey: 'ADMIN_CONTRACT_ALERTS_GUIDE.END.TITLE', textKey: 'ADMIN_CONTRACT_ALERTS_GUIDE.END.TEXT' },
];

/**
 * The lifecycle contract types (employee_contracts.contract_type_code). A type with no row
 * for the entity is still listed, so the admin can see it is unconfigured and create it:
 * only pays_id = 1 was ever seeded, and the alert job falls back to defaults without one.
 */
const LIFECYCLE_TYPES = ['CDI', 'CDD', 'CIVP', 'STAGE', 'FREELANCE', 'DETACHEMENT'];

/** Same bounds as the backend (LifecycleAlertJob.MAX_LEAD_DAYS). */
const MAX_LEAD_DAYS = 365;

/** Shown for a missing row — the job's own fallbacks, so the screen tells the truth. */
const DEFAULT_LEAD: LeadTimes = { alertDaysBeforeExpiry: 30, alertDaysBeforeTrialEnd: 15 };

/** The decisions the engine knows, per moment (backend ContractDecisionAction). */
const TRIAL_ACTIONS = ['CONFIRM_TRIAL', 'RENEW_TRIAL', 'BREAK_TRIAL'];
const END_ACTIONS   = ['RENEW_CDD', 'EXTEND', 'END_CONTRACT'];

/** A type with no row offers the backend's defaults (ContractDecisionAction.defaults). */
function defaultDecisions(code: string): { trial: string[]; end: string[] } {
  return {
    trial: code === 'CDI' ? [...TRIAL_ACTIONS] : ['CONFIRM_TRIAL', 'BREAK_TRIAL'],
    end:   code === 'CDI' ? [] : code === 'CDD' ? ['RENEW_CDD', 'END_CONTRACT'] : ['EXTEND', 'END_CONTRACT'],
  };
}

interface Line {
  /** Pays de la ligne : chaque pays affiché a sa propre grille de types. */
  paysId: number;
  code: string;
  config: ContractTypeConfig | null;
}

/**
 * Administration › Échéances de contrat — how many days before a contract end and before a
 * trial-period end HR is notified, per entity and contract type.
 *
 * Who is notified, and with what wording, is the CONTRACT_EXPIRY / TRIAL_PERIOD_END rules'
 * business in Administration › Notifications; this screen only owns the WHEN.
 */
@Component({
  selector: 'app-contract-alerts-admin',
  standalone: true,
  imports: [
    ButtonComponent, FormFieldComponent, StatusBadgeComponent, CheckboxComponent,
    DataTableComponent, DafCellDirective, TranslatePipe, PageGuideComponent, SearchToolbarComponent,
    RowActionsMenuComponent,
  ],
  template: `
    <rh-page-guide storageKey="admin-contract-alerts" [steps]="guideSteps" />

    <div class="caa-wrap">
      <div class="caa-header">
        <div>
          <h2 class="caa-title">{{ 'ADMIN.contractAlerts.title' | translate }}</h2>
          <p class="caa-sub">{{ 'ADMIN.contractAlerts.subtitle' | translate }}</p>
          @if (multiPays()) {
            <p class="caa-sub">{{ 'ADMIN.multiPays.subtitle' | translate:{ pays: paysNames() } }}</p>
          }
        </div>
        @if (canRunNow()) {
          <daf-button data-guide="contract-alerts-run"
            [label]="'ADMIN.contractAlerts.runNow' | translate"
            variant="secondary"
            [options]="{ iconStart: 'play_arrow', loading: running(), disabled: running() }"
            (onClick)="runNow()" />
        }
      </div>

      @if (error()) {
        <div class="caa-error">{{ error() }}</div>
      }
      @if (runResult(); as r) {
        <div class="caa-info">
          @if (r.ran) {
            {{ 'ADMIN.contractAlerts.runResult' | translate:{ due: r.due, sent: r.sent, pending: r.pending } }}
          } @else {
            {{ 'ADMIN.contractAlerts.runBusy' | translate }}
          }
        </div>
      }

      <ng-template #bodyTpl>
        <p class="caa-modal-type">
          {{ editing()?.code }}
          <!-- Plusieurs pays affichés : on dit lequel on règle. -->
          @if (multiPays() && editing(); as e) {
            <span class="caa-pays caa-modal-pays">
              @if (paysFlag(e.paysId); as flag) { <span [class]="flag"></span> }
              {{ paysLabel(e.paysId) }}
            </span>
          }
        </p>
        <div class="caa-form-grid">
          <daf-form-field
            [options]="{ label: ('ADMIN.contractAlerts.expiryLabel' | translate), type: 'number', fullWidth: true, hint: ('ADMIN.contractAlerts.expiryHint' | translate) }"
            [value]="form.alertDaysBeforeExpiry"
            (valueChange)="form.alertDaysBeforeExpiry = toDays($event)" />
          <daf-form-field
            [options]="{ label: ('ADMIN.contractAlerts.trialLabel' | translate), type: 'number', fullWidth: true, hint: ('ADMIN.contractAlerts.trialHint' | translate) }"
            [value]="form.alertDaysBeforeTrialEnd"
            (valueChange)="form.alertDaysBeforeTrialEnd = toDays($event)" />
        </div>

        <!-- Decision rules: which choices « Décider » offers on this type's contracts. The
             choices' names live in Listes configurables › Décision de contrat. -->
        <h4 class="caa-section">{{ 'ADMIN.contractAlerts.decisionsTitle' | translate }}</h4>
        <div class="caa-form-grid">
          <daf-checkbox
            [options]="{ label: ('ADMIN.contractAlerts.renewable' | translate) }"
            [checked]="form.trialPeriodRenewable"
            (checkedChange)="form.trialPeriodRenewable = $event" />
          <daf-form-field
            [options]="{ label: ('ADMIN.contractAlerts.maxRenewals' | translate), type: 'number', fullWidth: true,
                         disabled: !form.trialPeriodRenewable }"
            [value]="form.trialMaxRenewals"
            (valueChange)="form.trialMaxRenewals = toDays($event)" />
        </div>
        <div class="caa-form-grid caa-checks">
          <div>
            <p class="caa-group">{{ 'ADMIN.contractAlerts.trialDecisions' | translate }}</p>
            @for (a of trialActions; track a) {
              <daf-checkbox
                [options]="{ label: ('ADMIN.contractAlerts.action.' + a | translate) }"
                [checked]="form.trialDecisions.includes(a)"
                (checkedChange)="toggle(form.trialDecisions, a, $event)" />
            }
          </div>
          <div>
            <p class="caa-group">{{ 'ADMIN.contractAlerts.endDecisions' | translate }}</p>
            @for (a of endActions; track a) {
              <daf-checkbox
                [options]="{ label: ('ADMIN.contractAlerts.action.' + a | translate) }"
                [checked]="form.endDecisions.includes(a)"
                (checkedChange)="toggle(form.endDecisions, a, $event)" />
            }
          </div>
        </div>
        <p class="caa-hint">{{ 'ADMIN.contractAlerts.decisionsHint' | translate }}</p>
        @if (modalError()) {
          <p class="caa-field-error">{{ modalError() }}</p>
        }
        <div class="caa-modal-footer">
          <daf-button [label]="'ADMIN.contractAlerts.cancel' | translate" variant="secondary" (onClick)="modalRef?.close()" />
          <daf-button
            [label]="(saving() ? 'ADMIN.contractAlerts.saving' : 'ADMIN.contractAlerts.save') | translate"
            variant="teal"
            [options]="{ disabled: saving() || !formValid(), loading: saving() }"
            (onClick)="save()" />
        </div>
      </ng-template>

      <!-- Same bar as the other Administration lists: search over the type and its
           decisions, and the « Filtrer » panel (status, offered decision). -->
      <daf-search-toolbar class="mb-4 block"
        [placeholder]="'REQUESTS.TABLE.SEARCH' | translate"
        [value]="searchQuery()"
        [debounce]="200"
        (valueChange)="onSearch($event)"
        [filterFields]="filterFields()"
        [filterConfig]="filterConfig()"
        (filterApply)="applyFilters($event)" />

      <div class="table-scroll" data-guide="contract-alerts-table">
        <daf-data-table [columns]="columns()" [rows]="rows()" [config]="tableConfig()">
          <ng-template dafCell="paysId" let-row>
            <span class="caa-pays">
              @if (paysFlag(row['paysId']); as flag) { <span [class]="flag"></span> }
              {{ paysLabel(row['paysId']) }}
            </span>
          </ng-template>
          <ng-template dafCell="code" let-row>
            <span class="caa-code">{{ row['code'] }}</span>
          </ng-template>
          <ng-template dafCell="expiry" let-row>
            {{ 'ADMIN.contractAlerts.days' | translate:{ n: row['expiry'] } }}
          </ng-template>
          <ng-template dafCell="trial" let-row>
            {{ 'ADMIN.contractAlerts.days' | translate:{ n: row['trial'] } }}
          </ng-template>
          <ng-template dafCell="decisions" let-row>
            <span class="caa-decisions">{{ decisionsSummary(row['_source']) }}</span>
          </ng-template>
          <ng-template dafCell="status" let-row>
            <daf-badge
              [label]="(row['configured'] ? 'ADMIN.contractAlerts.configured' : 'ADMIN.contractAlerts.defaults') | translate"
              [options]="{ variant: row['configured'] ? 'success' : 'warning', size: 'sm' }" />
          </ng-template>
          <ng-template dafCell="_actions" let-row>
            <rh-row-actions [actions]="rowActions()" [row]="row" />
          </ng-template>
        </daf-data-table>
      </div>
      <p class="caa-note" data-guide="contract-alerts-note">{{ 'ADMIN.contractAlerts.note' | translate }}</p>
    </div>
  `,
  styles: [`
    .caa-wrap   { width:100% }
    .caa-header { display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:20px }
    .caa-title  { font-size:var(--text-headline-md);font-weight:600;color:var(--color-on-surface);margin:0 }
    .caa-sub    { font-size:var(--text-body-sm);color:var(--color-on-surface-variant);margin:3px 0 0;max-width:70ch }
    .caa-error  { background:var(--color-error-container);border-radius:8px;padding:10px 14px;font-size:var(--text-body-sm);color:var(--color-on-error-container);margin-bottom:14px }
    .caa-info   { background:var(--color-surface-container);border-radius:8px;padding:10px 14px;font-size:var(--text-body-sm);color:var(--color-on-surface);margin-bottom:14px }
    .caa-code   { font-weight:600;color:var(--color-on-surface) }
    .caa-pays   { display:inline-flex;align-items:center;gap:6px;font-size:var(--text-body-sm);color:var(--color-on-surface);white-space:nowrap }
    .caa-modal-pays { margin-left:10px;font-weight:400;color:var(--color-on-surface-variant) }
    .caa-note   { font-size:var(--text-body-sm);color:var(--color-on-surface-variant);margin:12px 0 0 }
    .caa-modal-type { font-weight:600;margin:0 0 12px }
    .caa-section { font-size:var(--text-body-md);font-weight:600;color:var(--color-on-surface);margin:20px 0 10px;padding-top:14px;border-top:1px solid var(--color-outline-variant) }
    .caa-group  { font-size:var(--text-body-sm);font-weight:600;color:var(--color-on-surface-variant);margin:0 0 6px }
    .caa-checks { margin-top:12px }
    .caa-checks daf-checkbox { display:block;margin-bottom:6px }
    .caa-hint   { font-size:var(--text-body-sm);color:var(--color-on-surface-variant);margin:10px 0 0 }
    .caa-decisions { font-size:var(--text-body-sm);color:var(--color-on-surface-variant) }
    .caa-form-grid  { display:grid;grid-template-columns:1fr 1fr;gap:12px }
    .caa-field-error { font-size:var(--text-body-sm);color:var(--color-danger);margin:8px 0 0 }
    .caa-modal-footer { display:flex;justify-content:flex-end;gap:12px;margin-top:16px;padding-top:16px;border-top:1px solid var(--color-outline-variant) }
    .table-scroll { overflow-x:auto }
    @media (max-width: 480px) { .caa-form-grid { grid-template-columns:1fr } }
  `],
})
export class ContractAlertsAdminComponent {
  /** L'entité que passe /rh/admin (repli quand aucun pays n'est connu). */
  readonly paysId = input<number | null>(null);

  /** Pays affichés : drapeaux cochés, sinon tous ceux du sélecteur (voir `injectAdminViewPays`). */
  private readonly view = injectAdminViewPays(() => this.paysId());
  /** Plusieurs pays affichés → colonne Pays (une grille de types par pays, à la suite). */
  readonly multiPays = this.view.multi;
  readonly paysLabel = this.view.label;
  readonly paysFlag  = this.view.flag;
  readonly paysNames = computed(() => this.view.ids().map(id => this.view.label(id)).join(', '));

  /** Pays dont les réglages ont bien été lus : un pays en échec n'affiche pas de faux « défauts ». */
  private readonly loadedPays = signal<number[]>([]);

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

  readonly guideSteps = GUIDE_STEPS;

  private svc       = inject(ContractAlertsService);
  private translate = inject(TranslateService);
  private modal     = inject(ModalService);
  private userStore = inject(UserStore);
  modalRef?: ModalRef;
  bodyTpl = viewChild.required<TemplateRef<unknown>>('bodyTpl');

  configs    = signal<ContractTypeConfig[]>([]);
  loading    = signal(false);
  error      = signal<string | null>(null);
  editing    = signal<Line | null>(null);
  saving     = signal(false);
  modalError = signal<string | null>(null);
  running    = signal(false);
  runResult  = signal<AlertRunSummary | null>(null);

  form: ContractRules = this.rulesOf({ paysId: 0, code: 'CDI', config: null });

  readonly trialActions = TRIAL_ACTIONS;
  readonly endActions   = END_ACTIONS;

  /**
   * The manual trigger needs the same permission as the backend endpoint — RH_MANAGE_ALERTS alone
   * (review RH-050: the isAdmin() shortcut showed it to CREATE/UPDATE/DELETE_ROLE, HR_ADMIN_ROLES → 403).
   */
  canRunNow = computed(() => this.userStore.hasPermission('RH_MANAGE_ALERTS'));

  /**
   * Pour chaque pays affiché (ordre des drapeaux) : every lifecycle type, plus any extra code
   * configured for that entity. Un (pays, type) = une ligne, sans ambiguïté.
   */
  readonly lines = computed<Line[]>(() => {
    const configs = this.configs();
    return this.loadedPays().flatMap(paysId => {
      const byCode = new Map(configs.filter(c => c.paysId === paysId).map(c => [c.contractTypeCode, c]));
      const codes = [...new Set([...LIFECYCLE_TYPES, ...byCode.keys()])];
      return codes.map(code => ({ paysId, code, config: byCode.get(code) ?? null }));
    });
  });

  // ── Recherche et filtres ───────────────────────────────────────────────────
  readonly searchQuery    = signal('');
  /** 'configured' / 'defaults' / '' (no filter). */
  readonly statusFilter   = signal('');
  /** Decision codes: a line matches when it offers at least one of them. */
  readonly decisionFilter = signal<string[]>([]);

  /** Gardés tant qu'on reste dans /rh/admin, comme les autres cartes. */
  private readonly memory = rememberAdminState('contract-alerts', {
    searchQuery: this.searchQuery, statusFilter: this.statusFilter, decisionFilter: this.decisionFilter,
  });

  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return [
      {
        name: 'status', label: t('ADMIN.contractAlerts.colStatus'), type: 'select',
        placeholder: t('ADMIN.filters.all'),
        options: [
          { value: 'configured', label: t('ADMIN.contractAlerts.configured') },
          { value: 'defaults',   label: t('ADMIN.contractAlerts.defaults') },
        ],
      },
      {
        name: 'decision', label: t('ADMIN.contractAlerts.colDecisions'), type: 'multiselect',
        placeholder: t('ADMIN.filters.allFem'),
        options: [...TRIAL_ACTIONS, ...END_ACTIONS].map(a => ({ value: a, label: t('ADMIN.contractAlerts.action.' + a) })),
      },
    ];
  });

  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.translate.currentLang();
    return adminFilterConfig(this.translate, {
      status: seedSelect(this.statusFilter()),
      decision: this.decisionFilter(),
    });
  });

  onSearch(value: string): void {
    if (value !== this.searchQuery()) this.searchQuery.set(value);
  }

  applyFilters(r: FilterResult): void {
    this.statusFilter.set(filterValue(r['status']));
    this.decisionFilter.set(filterValues(r['decision']));
  }

  /** The lines left once the filters and the search are applied (not paginated). */
  readonly visibleLines = computed<Line[]>(() => {
    this.translate.currentLang();
    const status = this.statusFilter();
    const decisions = this.decisionFilter();
    const list = this.lines().filter(l => {
      if (status === 'configured' && l.config === null) return false;
      if (status === 'defaults' && l.config !== null) return false;
      if (decisions.length) {
        const r = this.rulesOf(l);
        const offered = [...r.trialDecisions, ...r.endDecisions];
        if (!decisions.some(d => offered.includes(d))) return false;
      }
      return true;
    });
    const multi = this.multiPays();
    return searchRows(list, this.searchQuery(), l => [
      l.code, this.decisionsSummary(l),
      multi ? this.paysLabel(l.paysId) : null,
      this.translate.instant(l.config ? 'ADMIN.contractAlerts.configured' : 'ADMIN.contractAlerts.defaults'),
    ]);
  });

  readonly columns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return [
      ...(this.multiPays()
        ? [{ key: 'paysId', label: t('ADMIN.multiPays.colPays'), width: '150px' } as TableColumn]
        : []),
      { key: 'code',   label: t('ADMIN.contractAlerts.colType'),   width: '140px' },
      { key: 'expiry', label: t('ADMIN.contractAlerts.colExpiry'), align: 'center' },
      { key: 'trial',  label: t('ADMIN.contractAlerts.colTrial'),  align: 'center' },
      { key: 'decisions', label: t('ADMIN.contractAlerts.colDecisions') },
      { key: 'status', label: t('ADMIN.contractAlerts.colStatus'), align: 'center', width: '150px' },
      rowMenuColumn(),
    ];
  });

  readonly tableConfig = computed<TableConfig>(() => {
    this.translate.currentLang();
    return {
      showHeader: false,
      hoverable: true,
      loading: this.loading(),
      emptyMessage: this.translate.instant('ADMIN.contractAlerts.empty'),
      rowId: (row: TableRow) => `${row['paysId']}|${row['code']}`,
    };
  });

  /** Actions de ligne, regroupées dans le menu ⋮ de la colonne `_actions`. */
  readonly rowActions = computed<TableAction[]>(() => {
    this.translate.currentLang();
    return [
      {
        id: 'edit', icon: 'edit',
        tooltip: this.translate.instant('ADMIN.contractAlerts.edit'),
        onClick: (row: TableRow) => this.openEdit(row['_source'] as Line),
      },
    ];
  });

  readonly rows = computed<TableRow[]>(() =>
    this.visibleLines().map(l => ({
      paysId:     l.paysId,
      code:       l.code,
      expiry:     l.config?.alertDaysBeforeExpiry   ?? DEFAULT_LEAD.alertDaysBeforeExpiry,
      trial:      l.config?.alertDaysBeforeTrialEnd ?? DEFAULT_LEAD.alertDaysBeforeTrialEnd,
      configured: l.config !== null,
      _source:    l,
    })),
  );

  /** Jeton du dernier chargement : une réponse d'une ancienne sélection de pays est ignorée. */
  private loadSeq = 0;

  /**
   * Un appel par pays affiché, fusionnés ; chaque réglage garde le pays de l'appel qui l'a lu.
   * Un pays refusé ne bloque pas les autres ; il est nommé dans le bandeau d'erreur.
   */
  private load(): void {
    const ids = this.view.ids();
    const seq = ++this.loadSeq;
    const failed: number[] = [];
    this.loading.set(true);
    this.error.set(null);
    loadPerPays(ids, p => this.svc.list(p).pipe(
      map(list => (list ?? []).map(c => ({ ...c, paysId: p }))),
      tap({ error: () => failed.push(p) }),
    )).subscribe(({ items, allFailed }) => {
      if (seq !== this.loadSeq) return;
      this.configs.set(items);
      this.loadedPays.set(ids.filter(p => !failed.includes(p)));
      if (allFailed && ids.length) {
        this.error.set(this.translate.instant('ADMIN.contractAlerts.loadError'));
      } else if (failed.length) {
        this.error.set(this.translate.instant('ADMIN.multiPays.loadErrorPays',
          { pays: failed.map(id => this.paysLabel(id)).join(', ') }));
      }
      this.loading.set(false);
    });
  }

  toDays(v: unknown): number {
    const n = Number(v);
    return Number.isFinite(n) ? Math.trunc(n) : NaN;
  }

  formValid(): boolean {
    const ok = (n: number) => Number.isInteger(n) && n >= 0 && n <= MAX_LEAD_DAYS;
    const renewals = this.form.trialMaxRenewals;
    return ok(this.form.alertDaysBeforeExpiry) && ok(this.form.alertDaysBeforeTrialEnd)
      && Number.isInteger(renewals) && renewals >= 0 && renewals <= 10;
  }

  /** The rules a line shows/edits — its row, or the backend's defaults for a missing row. */
  private rulesOf(line: Line): ContractRules {
    const d = defaultDecisions(line.code);
    return {
      alertDaysBeforeExpiry:   line.config?.alertDaysBeforeExpiry   ?? DEFAULT_LEAD.alertDaysBeforeExpiry,
      alertDaysBeforeTrialEnd: line.config?.alertDaysBeforeTrialEnd ?? DEFAULT_LEAD.alertDaysBeforeTrialEnd,
      trialPeriodRenewable:    line.config?.trialPeriodRenewable ?? false,
      trialMaxRenewals:        line.config?.trialMaxRenewals ?? 1,
      trialDecisions:          [...(line.config?.trialDecisions ?? d.trial)],
      endDecisions:            [...(line.config?.endDecisions ?? d.end)],
    };
  }

  /** « Confirmer, Renouveler, Rompre · Fin de contrat » — the table's summary of a type's choices. */
  decisionsSummary(line: Line): string {
    const r = this.rulesOf(line);
    const t = (a: string) => this.translate.instant('ADMIN.contractAlerts.short.' + a);
    const trial = r.trialDecisions.map(t).join(', ');
    const end   = r.endDecisions.map(t).join(', ');
    return [trial && `${this.translate.instant('ADMIN.contractAlerts.shortTrial')} : ${trial}`,
            end   && `${this.translate.instant('ADMIN.contractAlerts.shortEnd')} : ${end}`]
      .filter(Boolean).join(' · ') || '—';
  }

  /** Checkbox → keeps the list in the engine's order. */
  toggle(list: string[], action: string, on: boolean): void {
    const i = list.indexOf(action);
    if (on && i < 0) list.push(action);
    if (!on && i >= 0) list.splice(i, 1);
    const order = [...TRIAL_ACTIONS, ...END_ACTIONS];
    list.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  }

  openEdit(line: Line): void {
    this.editing.set(line);
    this.form = this.rulesOf(line);
    this.modalError.set(null);
    this.modalRef = this.modal.open({
      minWidth:    '560px',
      minHeight:   '480px',
      resizable:   true,
      maximizable: true,
      title: this.translate.instant('ADMIN.contractAlerts.editTitle'),
      body: this.bodyTpl(),
      closeOnBackdrop: false,
    });
  }

  save(): void {
    const line = this.editing();
    if (!line) return;
    if (!this.formValid()) {
      this.modalError.set(this.translate.instant('ADMIN.contractAlerts.invalid', { max: MAX_LEAD_DAYS }));
      return;
    }
    this.saving.set(true);
    this.modalError.set(null);
    const lead = { ...this.form };
    // Toujours le pays DE LA LIGNE (création comme modification), jamais l'entité seule.
    const call = line.config
      ? this.svc.update(line.config.id, lead)
      : this.svc.create(line.paysId, line.code, lead);
    call.subscribe({
      next: res => {
        const saved = { ...res, paysId: line.paysId };
        this.configs.update(list => [
          ...list.filter(c => !(c.paysId === line.paysId && c.contractTypeCode === saved.contractTypeCode)), saved,
        ]);
        this.saving.set(false);
        this.modalRef?.close();
      },
      error: err => {
        this.saving.set(false);
        this.modalError.set(err?.error?.detail ?? err?.error?.message
          ?? this.translate.instant('ADMIN.contractAlerts.saveError'));
      },
    });
  }

  runNow(): void {
    this.running.set(true);
    this.runResult.set(null);
    this.error.set(null);
    this.svc.runNow().subscribe({
      next:  r  => { this.runResult.set(r); this.running.set(false); },
      error: () => { this.error.set(this.translate.instant('ADMIN.contractAlerts.runError')); this.running.set(false); },
    });
  }
}
