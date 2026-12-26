import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../../environments/environment';

/** One row of contract_type_config — only the fields this screen edits are typed. */
export interface ContractTypeConfig {
  /** Null on a type that has no row of its own yet (`inherited`). */
  id: number | null;
  paysId: number;
  /** The « catégorie légale » (nature): CDI, CDD, CIVP, STAGE, FREELANCE, DETACHEMENT. */
  contractTypeCode: string;
  /** V170 — the contract type (CONTRACT_TYPE list value id) these rules belong to. */
  contractTypeValueId?: number | null;
  /** True when the type has no row of its own yet and shows what it follows today. */
  inherited?: boolean;
  alertDaysBeforeExpiry: number;
  alertDaysBeforeTrialEnd: number;
  trialPeriodDaysStandard: number | null;
  trialPeriodDaysManager: number | null;
  trialPeriodRenewable: boolean | null;
  trialMaxRenewals: number | null;
  /** Effective choices (the type's defaults when not configured) — ContractDecisionAction codes. */
  trialDecisions: string[];
  endDecisions: string[];
  /** Legal parameters per country (spec « Compatibilité réglementaire »). */
  indemnityApplicable?: boolean | null;
  indemnityRatePct?: number | null;
  civpMaxAge?: number | null;
  civpMaxDurationMonths?: number | null;
  civpAnetiRequired?: boolean | null;
  stageMaxDurationMonths?: number | null;
  stageMinGratificationMonths?: number | null;
  /** CDD (V169): renewals allowed, and the proportional trial rule. */
  cddMaxRenewals?: number | null;
  cddTrialDaysPerWeek?: number | null;
  cddTrialShortMonths?: number | null;
  cddTrialCapShortDays?: number | null;
  cddTrialCapLongDays?: number | null;
}

/** CDD rules — spec: 1 renewal, 1 trial day per week, 14 days max up to 6 months. */
export interface CddRules {
  cddMaxRenewals: number;
  cddTrialDaysPerWeek: number;
  cddTrialShortMonths: number;
  cddTrialCapShortDays: number;
  cddTrialCapLongDays: number;
}

export interface LeadTimes {
  alertDaysBeforeExpiry: number;
  alertDaysBeforeTrialEnd: number;
}

/** Everything this screen edits on a contract type: lead times + decision rules. */
/**
 * The legal parameters of one contract type in one country — only the ones that type uses
 * are sent (CDI: trial days; CIVP: age, duration, ANETI; STAGE: duration, gratification;
 * CDD: indemnité de précarité).
 */
export interface LegalRules {
  trialPeriodDaysStandard: number;
  trialPeriodDaysManager: number;
  indemnityApplicable: boolean;
  indemnityRatePct: number | null;
  civpMaxAge: number;
  civpMaxDurationMonths: number;
  civpAnetiRequired: boolean;
  stageMaxDurationMonths: number;
  stageMinGratificationMonths: number;
}

export interface ContractRules extends LeadTimes, Partial<CddRules>, Partial<LegalRules> {
  trialPeriodRenewable: boolean;
  trialMaxRenewals: number;
  trialDecisions: string[];
  endDecisions: string[];
}

/**
 * What one run did. `ran` is false when a run was already in progress. `started`: contracts
 * whose start date had come and that were started first (« Recrutement » → essai / actif…).
 */
export interface AlertRunSummary {
  ran: boolean;
  due: number;
  sent: number;
  pending: number;
  started?: number;
}

@Injectable({ providedIn: 'root' })
export class ContractAlertsService {
  private http = inject(HttpClient);
  private base = `${environment.hrApiUrl}/api/hr/lifecycle`;

  list(paysId: number): Observable<ContractTypeConfig[]> {
    return this.http.get<ContractTypeConfig[]>(`${this.base}/configs`, {
      params: new HttpParams().set('paysId', paysId),
    });
  }

  create(paysId: number, contractTypeCode: string, lead: LeadTimes | ContractRules): Observable<ContractTypeConfig> {
    return this.http.post<ContractTypeConfig>(`${this.base}/configs`, lead, {
      params: new HttpParams().set('paysId', paysId).set('contractTypeCode', contractTypeCode),
    });
  }

  update(id: number, lead: LeadTimes | ContractRules): Observable<ContractTypeConfig> {
    return this.http.patch<ContractTypeConfig>(`${this.base}/config/${id}`, lead);
  }

  /** V170 — the rules of every contract type of an entity (own row, or what it inherits). */
  listTypeConfigs(paysId: number): Observable<ContractTypeConfig[]> {
    return this.http.get<ContractTypeConfig[]>(`${this.base}/type-configs`, {
      params: new HttpParams().set('paysId', paysId),
    });
  }

  /** Saves ONE contract type's rules in an entity (the first save creates its row). */
  saveTypeConfig(paysId: number, typeId: number, rules: Partial<ContractRules>): Observable<ContractTypeConfig> {
    return this.http.put<ContractTypeConfig>(`${this.base}/type-configs/${typeId}`, rules, {
      params: new HttpParams().set('paysId', paysId),
    });
  }

  runNow(): Observable<AlertRunSummary> {
    return this.http.post<AlertRunSummary>(`${this.base}/alerts/process`, {});
  }
}
