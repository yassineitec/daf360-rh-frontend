import { Component, input } from '@angular/core';
import { CheckboxComponent, FormFieldComponent } from '@khalilrebhiitec/daf360';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ContractRules, ContractTypeConfig, LeadTimes } from './contract-alerts.service';

/** Same bounds as the backend (LifecycleAlertJob.MAX_LEAD_DAYS). */
export const MAX_LEAD_DAYS = 365;

/** Shown for a missing row — the job's own fallbacks, so the screen tells the truth. */
export const DEFAULT_LEAD: LeadTimes = { alertDaysBeforeExpiry: 30, alertDaysBeforeTrialEnd: 15 };

/** The decisions the engine knows, per moment (backend ContractDecisionAction). */
export const TRIAL_ACTIONS = ['CONFIRM_TRIAL', 'RENEW_TRIAL', 'BREAK_TRIAL'];
export const END_ACTIONS   = ['RENEW_CDD', 'EXTEND', 'END_CONTRACT'];

/** A nature with no row offers the backend's defaults (ContractDecisionAction.defaults). */
export function defaultDecisions(code: string): { trial: string[]; end: string[] } {
  return {
    trial: code === 'CDI' ? [...TRIAL_ACTIONS] : ['CONFIRM_TRIAL', 'BREAK_TRIAL'],
    end:   code === 'CDI' ? [] : code === 'CDD' ? ['RENEW_CDD', 'END_CONTRACT'] : ['EXTEND', 'END_CONTRACT'],
  };
}

/**
 * The rules one nature has in one entity — its contract_type_config row, or the backend's
 * defaults when the entity has none. Only the fields the nature uses are filled.
 */
export function configRulesOf(code: string, config: ContractTypeConfig | null): ContractRules {
  const d = defaultDecisions(code);
  return {
    alertDaysBeforeExpiry:   config?.alertDaysBeforeExpiry   ?? DEFAULT_LEAD.alertDaysBeforeExpiry,
    alertDaysBeforeTrialEnd: config?.alertDaysBeforeTrialEnd ?? DEFAULT_LEAD.alertDaysBeforeTrialEnd,
    trialPeriodRenewable:    config?.trialPeriodRenewable ?? false,
    trialMaxRenewals:        config?.trialMaxRenewals ?? 1,
    trialDecisions:          [...(config?.trialDecisions ?? d.trial)],
    endDecisions:            [...(config?.endDecisions ?? d.end)],
    // Indemnité de sortie — every nature.
    indemnityApplicable: config?.indemnityApplicable ?? false,
    indemnityRatePct:    config?.indemnityRatePct ?? null,
    ...(code === 'CDI' ? {
      trialPeriodDaysStandard: config?.trialPeriodDaysStandard ?? 90,
      trialPeriodDaysManager:  config?.trialPeriodDaysManager  ?? 180,
    } : {}),
    ...(code === 'CIVP' ? {
      civpMaxAge:            config?.civpMaxAge            ?? 30,
      civpMaxDurationMonths: config?.civpMaxDurationMonths ?? 12,
      civpAnetiRequired:     config?.civpAnetiRequired     ?? false,
    } : {}),
    ...(code === 'STAGE' ? {
      stageMaxDurationMonths:      config?.stageMaxDurationMonths      ?? 6,
      stageMinGratificationMonths: config?.stageMinGratificationMonths ?? 2,
    } : {}),
    // CDD — the spec defaults when the row has none (V169 column defaults).
    ...(code === 'CDD' ? {
      cddMaxRenewals:       config?.cddMaxRenewals       ?? 1,
      cddTrialDaysPerWeek:  config?.cddTrialDaysPerWeek  ?? 1,
      cddTrialShortMonths:  config?.cddTrialShortMonths  ?? 6,
      cddTrialCapShortDays: config?.cddTrialCapShortDays ?? 14,
      cddTrialCapLongDays:  config?.cddTrialCapLongDays  ?? 30,
    } : {}),
  };
}

/** Same bounds as the backend (UpdateContractTypeConfigRequest). */
export function configRulesValid(f: ContractRules): boolean {
  const ok = (n: number) => Number.isInteger(n) && n >= 0 && n <= MAX_LEAD_DAYS;
  const within = (n: number | undefined, min: number, max: number) =>
    n === undefined || (Number.isInteger(n) && n >= min && n <= max);
  const rate = f.indemnityRatePct;
  return ok(f.alertDaysBeforeExpiry) && ok(f.alertDaysBeforeTrialEnd)
    && Number.isInteger(f.trialMaxRenewals) && f.trialMaxRenewals >= 0 && f.trialMaxRenewals <= 10
    && within(f.cddMaxRenewals, 0, 10) && within(f.cddTrialDaysPerWeek, 0, 7)
    && within(f.cddTrialShortMonths, 1, 36)
    && within(f.cddTrialCapShortDays, 0, MAX_LEAD_DAYS) && within(f.cddTrialCapLongDays, 0, MAX_LEAD_DAYS)
    && within(f.trialPeriodDaysStandard, 0, MAX_LEAD_DAYS) && within(f.trialPeriodDaysManager, 0, MAX_LEAD_DAYS)
    && within(f.civpMaxAge, 16, 40) && within(f.civpMaxDurationMonths, 1, 36)
    && within(f.stageMaxDurationMonths, 1, 24) && within(f.stageMinGratificationMonths, 0, 24)
    && (rate === null || rate === undefined || (Number.isFinite(rate) && rate >= 0 && rate <= 100));
}

/**
 * One line summing up a nature's rules (everything but the « Décider » choices): alert lead
 * times, trial lengths, CDD / CIVP / stage limits, indemnity.
 */
export function configRulesSummary(code: string, r: ContractRules, translate: TranslateService): string {
  const t = (k: string, p?: object) => translate.instant('ADMIN.contractAlerts.' + k, p);
  const lead = t('leadSummary', { expiry: r.alertDaysBeforeExpiry, trial: r.alertDaysBeforeTrialEnd });
  const own = code === 'CDD'
    ? t('cddSummary', { max: r.cddMaxRenewals ?? 1, perWeek: r.cddTrialDaysPerWeek ?? 1, cap: r.cddTrialCapShortDays ?? 14 })
    : code === 'CDI'
      ? t('legal.sumCdi', { std: r.trialPeriodDaysStandard, mgr: r.trialPeriodDaysManager })
    : code === 'CIVP'
      ? t('legal.sumCivp', { age: r.civpMaxAge, months: r.civpMaxDurationMonths })
        + (r.civpAnetiRequired ? ' · ' + t('legal.sumAneti') : '')
    : code === 'STAGE'
      ? t('legal.sumStage', { months: r.stageMaxDurationMonths })
    : '';
  const indemnity = r.indemnityApplicable && r.indemnityRatePct != null
    ? t('legal.sumIndemnity', { rate: r.indemnityRatePct }) : '';
  return [lead, own, indemnity].filter(Boolean).join(' · ');
}

/**
 * The form of one nature's rules in one entity (contract_type_config), shared by
 * Administration › Échéances de contrat and Listes configurables › Type de contrat
 * (« Échéances & règles » tab of the type's edit modal).
 *
 * Edits the `form` object in place, like the rest of these admin modals; the host saves it.
 * `showDecisions` = the nature's « Décider » section — hidden in Type de contrat, whose own
 * « Décisions » tab already covers it (own rules, or these inherited ones).
 */
@Component({
  selector: 'rh-contract-type-config-form',
  standalone: true,
  imports: [FormFieldComponent, CheckboxComponent, TranslatePipe],
  template: `
    <div class="ctc-form-grid">
      <daf-form-field
        [options]="{ label: ('ADMIN.contractAlerts.expiryLabel' | translate), type: 'number', fullWidth: true, hint: ('ADMIN.contractAlerts.expiryHint' | translate) }"
        [value]="form().alertDaysBeforeExpiry"
        (valueChange)="form().alertDaysBeforeExpiry = toDays($event)" />
      <daf-form-field
        [options]="{ label: ('ADMIN.contractAlerts.trialLabel' | translate), type: 'number', fullWidth: true, hint: ('ADMIN.contractAlerts.trialHint' | translate) }"
        [value]="form().alertDaysBeforeTrialEnd"
        (valueChange)="form().alertDaysBeforeTrialEnd = toDays($event)" />
    </div>

    <!-- Legal parameters of this nature in this entity (spec « Compatibilité réglementaire »:
         durées de période d'essai et indemnités de sortie configurables par pays). Only the
         fields the nature uses; changes are audited (V126 trigger on contract_type_config). -->
    @if (code() === 'CDI') {
      <h4 class="ctc-section">{{ 'ADMIN.contractAlerts.legal.trialTitle' | translate }}</h4>
      <div class="ctc-form-grid">
        <daf-form-field
          [options]="{ label: ('ADMIN.contractAlerts.legal.trialStandard' | translate), type: 'number', fullWidth: true }"
          [value]="form().trialPeriodDaysStandard ?? 90"
          (valueChange)="form().trialPeriodDaysStandard = toDays($event)" />
        <daf-form-field
          [options]="{ label: ('ADMIN.contractAlerts.legal.trialManager' | translate), type: 'number', fullWidth: true }"
          [value]="form().trialPeriodDaysManager ?? 180"
          (valueChange)="form().trialPeriodDaysManager = toDays($event)" />
      </div>
      <p class="ctc-hint">{{ 'ADMIN.contractAlerts.legal.trialHint' | translate }}</p>
    }
    @if (code() === 'CDD') {
      <!-- CDD rules (spec « Cycle de vie »): renewals allowed, and the trial computed from the
           contract length — 1 day per week, capped (14 days up to 6 months). -->
      <h4 class="ctc-section">{{ 'ADMIN.contractAlerts.cddTitle' | translate }}</h4>
      <div class="ctc-form-grid">
        <daf-form-field
          [options]="{ label: ('ADMIN.contractAlerts.cddMaxRenewals' | translate), type: 'number', fullWidth: true,
                       hint: ('ADMIN.contractAlerts.cddMaxRenewalsHint' | translate) }"
          [value]="form().cddMaxRenewals ?? 1"
          (valueChange)="form().cddMaxRenewals = toDays($event)" />
        <daf-form-field
          [options]="{ label: ('ADMIN.contractAlerts.cddPerWeek' | translate), type: 'number', fullWidth: true }"
          [value]="form().cddTrialDaysPerWeek ?? 1"
          (valueChange)="form().cddTrialDaysPerWeek = toDays($event)" />
        <daf-form-field
          [options]="{ label: ('ADMIN.contractAlerts.cddShortMonths' | translate), type: 'number', fullWidth: true }"
          [value]="form().cddTrialShortMonths ?? 6"
          (valueChange)="form().cddTrialShortMonths = toDays($event)" />
        <daf-form-field
          [options]="{ label: ('ADMIN.contractAlerts.cddCapShort' | translate), type: 'number', fullWidth: true }"
          [value]="form().cddTrialCapShortDays ?? 14"
          (valueChange)="form().cddTrialCapShortDays = toDays($event)" />
        <daf-form-field
          [options]="{ label: ('ADMIN.contractAlerts.cddCapLong' | translate), type: 'number', fullWidth: true }"
          [value]="form().cddTrialCapLongDays ?? 30"
          (valueChange)="form().cddTrialCapLongDays = toDays($event)" />
      </div>
      <p class="ctc-hint">{{ 'ADMIN.contractAlerts.cddHint' | translate }}</p>
    }
    @if (code() === 'CIVP') {
      <h4 class="ctc-section">{{ 'ADMIN.contractAlerts.legal.civpTitle' | translate }}</h4>
      <div class="ctc-form-grid">
        <daf-form-field
          [options]="{ label: ('ADMIN.contractAlerts.legal.civpMaxAge' | translate), type: 'number', fullWidth: true }"
          [value]="form().civpMaxAge ?? 30"
          (valueChange)="form().civpMaxAge = toDays($event)" />
        <daf-form-field
          [options]="{ label: ('ADMIN.contractAlerts.legal.civpMaxMonths' | translate), type: 'number', fullWidth: true }"
          [value]="form().civpMaxDurationMonths ?? 12"
          (valueChange)="form().civpMaxDurationMonths = toDays($event)" />
        <daf-checkbox
          [options]="{ label: ('ADMIN.contractAlerts.legal.civpAneti' | translate) }"
          [checked]="!!form().civpAnetiRequired"
          (checkedChange)="form().civpAnetiRequired = $event" />
      </div>
      <p class="ctc-hint">{{ 'ADMIN.contractAlerts.legal.civpHint' | translate }}</p>
    }
    @if (code() === 'STAGE') {
      <h4 class="ctc-section">{{ 'ADMIN.contractAlerts.legal.stageTitle' | translate }}</h4>
      <div class="ctc-form-grid">
        <daf-form-field
          [options]="{ label: ('ADMIN.contractAlerts.legal.stageMaxMonths' | translate), type: 'number', fullWidth: true }"
          [value]="form().stageMaxDurationMonths ?? 6"
          (valueChange)="form().stageMaxDurationMonths = toDays($event)" />
        <daf-form-field
          [options]="{ label: ('ADMIN.contractAlerts.legal.stageGratification' | translate), type: 'number', fullWidth: true }"
          [value]="form().stageMinGratificationMonths ?? 2"
          (valueChange)="form().stageMinGratificationMonths = toDays($event)" />
      </div>
    }

    <!-- Indemnité de sortie — every nature (spec: « indemnités de sortie configurables par pays »). -->
    <h4 class="ctc-section">{{ 'ADMIN.contractAlerts.legal.indemnityTitle' | translate }}</h4>
    <div class="ctc-form-grid">
      <daf-checkbox
        [options]="{ label: ('ADMIN.contractAlerts.legal.indemnityApplicable' | translate) }"
        [checked]="!!form().indemnityApplicable"
        (checkedChange)="form().indemnityApplicable = $event" />
      <daf-form-field
        [options]="{ label: ('ADMIN.contractAlerts.legal.indemnityRate' | translate), type: 'number', fullWidth: true,
                     disabled: !form().indemnityApplicable }"
        [value]="form().indemnityRatePct ?? ''"
        (valueChange)="form().indemnityRatePct = toRate($event)" />
    </div>
    <p class="ctc-hint">{{ 'ADMIN.contractAlerts.legal.indemnityHint' | translate }}</p>

    @if (showDecisions()) {
      <!-- The nature's « Décider » rules: which choices are offered on its contracts. The
           choices' names live in Listes configurables › Décision de contrat. -->
      <h4 class="ctc-section">{{ 'ADMIN.contractAlerts.decisionsTitle' | translate }}</h4>
      <div class="ctc-form-grid">
        <daf-checkbox
          [options]="{ label: ('ADMIN.contractAlerts.renewable' | translate) }"
          [checked]="form().trialPeriodRenewable"
          (checkedChange)="form().trialPeriodRenewable = $event" />
        <daf-form-field
          [options]="{ label: ('ADMIN.contractAlerts.maxRenewals' | translate), type: 'number', fullWidth: true,
                       disabled: !form().trialPeriodRenewable }"
          [value]="form().trialMaxRenewals"
          (valueChange)="form().trialMaxRenewals = toDays($event)" />
      </div>
      <div class="ctc-form-grid ctc-checks">
        <div>
          <p class="ctc-group">{{ 'ADMIN.contractAlerts.trialDecisions' | translate }}</p>
          @for (a of trialActions; track a) {
            <daf-checkbox
              [options]="{ label: ('ADMIN.contractAlerts.action.' + a | translate) }"
              [checked]="form().trialDecisions.includes(a)"
              (checkedChange)="toggle(form().trialDecisions, a, $event)" />
          }
        </div>
        <div>
          <p class="ctc-group">{{ 'ADMIN.contractAlerts.endDecisions' | translate }}</p>
          @for (a of endActions; track a) {
            <daf-checkbox
              [options]="{ label: ('ADMIN.contractAlerts.action.' + a | translate) }"
              [checked]="form().endDecisions.includes(a)"
              (checkedChange)="toggle(form().endDecisions, a, $event)" />
          }
        </div>
      </div>
      <p class="ctc-hint">{{ 'ADMIN.contractAlerts.decisionsHint' | translate }}</p>
    }
  `,
  styles: [`
    :host { display:block }
    .ctc-section { font-size:var(--text-body-md);font-weight:600;color:var(--color-on-surface);margin:20px 0 10px;padding-top:14px;border-top:1px solid var(--color-outline-variant) }
    .ctc-group  { font-size:var(--text-body-sm);font-weight:600;color:var(--color-on-surface-variant);margin:0 0 6px }
    .ctc-checks { margin-top:12px }
    .ctc-checks daf-checkbox { display:block;margin-bottom:6px }
    .ctc-hint   { font-size:var(--text-body-sm);color:var(--color-on-surface-variant);margin:10px 0 0 }
    .ctc-form-grid { display:grid;grid-template-columns:1fr 1fr;gap:12px }
    @media (max-width: 480px) { .ctc-form-grid { grid-template-columns:1fr } }
  `],
})
export class ContractTypeConfigFormComponent {
  /** The nature (CDI, CDD…) — which sections apply. */
  readonly code = input.required<string>();
  /** Edited in place; the host saves it. */
  readonly form = input.required<ContractRules>();
  readonly showDecisions = input(true);

  readonly trialActions = TRIAL_ACTIONS;
  readonly endActions   = END_ACTIONS;

  toDays(v: unknown): number {
    const n = Number(v);
    return Number.isFinite(n) ? Math.trunc(n) : NaN;
  }

  /** A percentage with decimals; '' = not set. */
  toRate(v: unknown): number | null {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : NaN;
  }

  /** Checkbox → keeps the list in the engine's order. */
  toggle(list: string[], action: string, on: boolean): void {
    const i = list.indexOf(action);
    if (on && i < 0) list.push(action);
    if (!on && i >= 0) list.splice(i, 1);
    const order = [...TRIAL_ACTIONS, ...END_ACTIONS];
    list.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  }
}
