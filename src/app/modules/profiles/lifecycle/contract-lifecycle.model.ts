// ─────────────────────────────────────────────────────────────────────────────
// Contract Lifecycle Engine — TypeScript types (mirrors D3-95 backend DTOs)
// ─────────────────────────────────────────────────────────────────────────────

import type { BadgeOptions } from '@khalilrebhiitec/daf360';

/**
 * Statuses of a contract — the backend's LifecycleStateMachine (engine codes), plus the
 * legacy display codes kept for old rows (DRAFT, ACTIF_CONFIRME, EXPIRE…).
 */
export type ContractStatus =
  | 'DRAFT'
  | 'ACTIF'
  | 'PERIODE_ESSAI'
  | 'ACTIF_CONFIRME'
  | 'EXPIRE'
  | 'RESILIE'
  | 'CONVERTI'
  | 'RENOUVELE'
  | 'INACTIF'
  // ── Engine statuses (spec « Cycle de vie », 2026-11-30) ──
  | 'RECRUTEMENT'
  | 'SUSPENDU'
  | 'FIN_CONTRAT'
  | 'RUPTURE_PE'
  | 'RETRAITE'
  | 'RENOUVELLEMENT_CDD'
  | 'CONVERSION_CDI'
  | 'CONVENTION_SIGNEE'
  | 'STAGE_ACTIF'
  | 'FIN_STAGE'
  | 'SOURCING_PRESTATAIRE'
  | 'CONTRAT_PRESTATION'
  | 'MISSION_ACTIVE'
  | 'FIN_MISSION'
  | 'RESILIATION'
  | 'ACCORD_DETACHEMENT'
  | 'DETACHEMENT_ACTIF'
  | 'RETOUR_ENTITE_A'
  | 'INTEGRATION_DEFINITIVE'
  | 'RUPTURE_ACCORD'
  /** Never signed, never started (CANCEL_CONTRACT). */
  | 'ANNULE';

/** Statuses of a running contract — mirrors LifecycleStateMachine.RUNNING_STATUSES. */
export const RUNNING_STATUSES: readonly string[] = [
  'ACTIF', 'SUSPENDU', 'RENOUVELLEMENT_CDD', 'STAGE_ACTIF', 'MISSION_ACTIVE', 'DETACHEMENT_ACTIF',
];

/**
 * A process step (backend ContractProcessAction) — what is not a deadline decision:
 * start, signatures, détachement and mission steps.
 */
export type ContractProcessActionCode =
  | 'SIGN_CONTRACT' | 'START_CONTRACT' | 'CANCEL_CONTRACT' | 'SIGN_CONVENTION' | 'START_STAGE'
  | 'SIGN_PRESTATION' | 'START_MISSION' | 'TERMINATE_MISSION' | 'NEW_MISSION'
  | 'SIGN_DETACHMENT_AGREEMENT' | 'START_DETACHMENT' | 'RETURN_TO_ORIGIN' | 'INTEGRATE' | 'BREAK_AGREEMENT';

export interface ContractProcessOption {
  action:          ContractProcessActionCode;
  /** Status the contract enters. */
  targetStatus:    string | null;
  requiresDate:    boolean;
  requiresComment: boolean;
  /** Intégration définitive: employee consent + signed CDI avenant. */
  requiresConsent: boolean;
  /** The signed contract must be attached (CDI / CDD / CIVP not signed yet, V171). */
  requiresFile?:   boolean;
}

export interface ContractProcessRequest {
  action:           ContractProcessActionCode;
  date?:            string | null;
  commentaire?:     string | null;
  employeeConsent?: boolean;
  avenantSigned?:   boolean;
}

/**
 * The main path of each nature, as drawn by the « Parcours » rail of a contract card.
 * The last step shows the contract's actual exit once it has one (RUPTURE_PE, CONVERSION_CDI,
 * RETOUR_ENTITE_A…); `exits` lists the statuses that end the path.
 */
export const PROCESS_PATHS: Record<'EMPLOYEE' | 'STAGE' | 'FREELANCE' | 'DETACHEMENT', { steps: string[]; exits: string[] }> = {
  EMPLOYEE:    { steps: ['RECRUTEMENT', 'PERIODE_ESSAI', 'ACTIF', 'FIN_CONTRAT'],
                 exits: ['FIN_CONTRAT', 'RUPTURE_PE', 'CONVERSION_CDI', 'RETRAITE', 'INACTIF', 'ANNULE'] },
  STAGE:       { steps: ['RECRUTEMENT', 'CONVENTION_SIGNEE', 'STAGE_ACTIF', 'FIN_STAGE'],
                 exits: ['FIN_STAGE', 'FIN_CONTRAT', 'INACTIF'] },
  FREELANCE:   { steps: ['SOURCING_PRESTATAIRE', 'CONTRAT_PRESTATION', 'MISSION_ACTIVE', 'FIN_MISSION'],
                 exits: ['FIN_MISSION', 'RESILIATION', 'INACTIF'] },
  DETACHEMENT: { steps: ['ACCORD_DETACHEMENT', 'DETACHEMENT_ACTIF', 'RETOUR_ENTITE_A'],
                 exits: ['RETOUR_ENTITE_A', 'INTEGRATION_DEFINITIVE', 'RUPTURE_ACCORD', 'INACTIF'] },
};

/**
 * Lifecycle nature of a contract — the backend's ContractTypeRefs.NATURES (FREELANCE), plus
 * the legacy PORTAGE. A CONTRACT_TYPE list value (« contrat »…) maps to one through its
 * `lifecycleNature`; the contract itself stores the list value's id.
 */
export type ContractTypeCode = 'CDI' | 'CDD' | 'CIVP' | 'STAGE' | 'DETACHEMENT' | 'FREELANCE' | 'PORTAGE';

// ── Response DTOs ─────────────────────────────────────────────────────────────

export interface ContractListDto {
  id:                   number;
  employeeProfileId:    number;
  contractTypeCode:     ContractTypeCode;
  /** configurable_list_values.id of the CONTRACT_TYPE value the contract stores. */
  contractTypeId?:      number | null;
  /** That value's label (« contrat », « CDI — Durée indéterminée »…). */
  contractTypeLabel?:   string | null;
  currentStatusCode:    ContractStatus;
  dateDebut:            string;
  dateFinPrevue:        string | null;
  dateFinPeriodeEssai:  string | null;
  /** Trial renewed (decision RENEW_TRIAL) — it then ends on `dateFinPeRenouvellement`. */
  periodeEssaiRenouvelee?:  boolean | null;
  dateFinPeRenouvellement?: string | null;
  /** Times the trial was renewed. */
  trialRenewalCount?:       number | null;
  /** Resolved « Décider » rules: the type's own, else its nature's (backend ContractRules). */
  trialRenewable?:          boolean | null;
  trialMaxRenewals?:        number | null;
  /** No préavis frozen on the contract: the grade's default, shown as a hint. */
  defaultNoticeDays?:       number | null;
  dateFinReelle?:           string | null;
  /** Préavis frozen on this contract; null on contracts created before V69. */
  noticePeriodDays:     number | null;
  /** GRADE_DEFAULT | NEGOTIATED | MANUAL — explains the figure rather than just showing it. */
  noticePeriodSource:   string | null;
  isActive:             boolean;
  dossierLocked:        boolean;
  referenceContrat:     string | null;
  createdAt:            string;
  // ── Process (2026-11-30) ──
  paysId?:                      number | null;
  /** The process steps available now (start, signature, détachement…). */
  processActions?:              ContractProcessOption[];
  /** CDI / CDD / CIVP not started and without its signed contract: nothing starts it (V171). */
  awaitingSignature?:           boolean;
  /** CDD: renewals done / allowed (country setting, spec default 1). */
  cddRenouvellementCount?:      number | null;
  cddMaxRenewals?:              number | null;
  detachementEntiteOrigineId?:  number | null;
  detachementEntiteAccueilId?:  number | null;
  detachementOrigineContractId?: number | null;
  endReasonCode?:               string | null;
}

export interface ContractDetailDto {
  id:                         number;
  employeeProfileId:          number;
  paysId:                     number;
  contractTypeCode:           ContractTypeCode;
  contractTypeId?:            number | null;
  contractTypeLabel?:         string | null;
  currentStatusCode:          ContractStatus;
  dateDebut:                  string;
  dateFinPrevue:              string | null;
  dateFinReelle:              string | null;
  dateFinPeriodeEssai:        string | null;
  periodeEssaiRenouvelee:     boolean | null;
  dateFinPeRenouvellement:    string | null;
  /** Préavis frozen on this contract (V69); null on contracts created before it existed. */
  noticePeriodDays:           number | null;
  /** GRADE_DEFAULT | NEGOTIATED | MANUAL */
  noticePeriodSource:         string | null;
  endReasonCode:              string | null;
  endNotes:                   string | null;
  referenceContrat:           string | null;
  // CIVP
  civpAnetiReference:         string | null;
  civpConventionDate:         string | null;
  // STAGE
  stageEcole:                 string | null;
  stageTuteurId:              number | null;
  stageConventionSignee:      boolean | null;
  // FREELANCE / PORTAGE
  freelanceTjm:               number | null;
  freelanceDevise:            string | null;
  freelanceSociete:           string | null;
  // DETACHEMENT
  detachementEntiteOrigineId: number | null;
  detachementEntiteAccueilId: number | null;
  detachementRetourPrevu:     string | null;
  // CDD
  cddRenouvellementCount:     number | null;
  cddContratParentId:         number | null;
  avenantParentId:            number | null;
  isActive:                   boolean;
  isArchived:                 boolean;
  dossierLocked:              boolean;
  createdBy:                  number | null;
  createdAt:                  string;
  updatedAt:                  string | null;
  /**
   * Answer to a CIVP → CDI conversion only: what became of the validated salary in payroll.
   * SUBMITTED: waiting for approval; PENDING_EXISTS: another change was already waiting;
   * NO_SALARY: no salary recorded yet; FAILED: payroll did not take it.
   */
  payrollSalaryStatus?: 'SUBMITTED' | 'PENDING_EXISTS' | 'NO_SALARY' | 'FAILED' | null;
}

export interface ContractTransitionHistoryDto {
  id:                 number;
  contractId:         number;
  employeeProfileId:  number;
  statutAvant:        string;
  statutApres:        string;
  actionCode:         string;
  triggeredByUserId:  number | null;
  triggeredAt:        string;
  commentaire:        string | null;
  documentReference:  string | null;
  /** Users.fullName of who triggered it. */
  triggeredByName?:   string | null;
  /** Date moves (renewal, extension): end date before → after. */
  previousDate?:      string | null;
  newDate?:           string | null;
}

export interface LifecycleAlertDto {
  id:               number;
  contractId:       number;
  employeeProfileId: number;
  alertType:        string;
  alertDate:        string;
  targetDate:       string;
  recipients:       string;
  isSent:           boolean;
  sentAt:           string | null;
  isAcknowledged:   boolean;
  acknowledgedBy:   number | null;
  acknowledgedAt:   string | null;
}

// ── Request DTOs ──────────────────────────────────────────────────────────────

export interface CreateContractRequest {
  employeeProfileId:          number;
  paysId:                     number;
  /** A CONTRACT_TYPE list value id (as text) or a code (CDI…) — the backend stores the id. */
  contractTypeCode:           string;
  dateDebut:                  string;
  dateFinPrevue?:             string | null;
  referenceContrat?:          string | null;
  managerProfile?:            boolean;
  civpAnetiReference?:        string | null;
  civpConventionDate?:        string | null;
  stageEcole?:                string | null;
  stageTuteurId?:             number | null;
  stageConventionSignee?:     boolean | null;
  freelanceTjm?:              number | null;
  freelanceDevise?:           string | null;
  freelanceSociete?:          string | null;
  detachementEntiteOrigineId?: number | null;
  detachementEntiteAccueilId?: number | null;
  detachementRetourPrevu?:    string | null;
  cddContratParentId?:        number | null;
  /**
   * Préavis in calendar days, frozen onto the contract (V69). Omit/null to let the backend
   * resolve it from the candidate's accepted offer, then the employee's grade default.
   * 0 is a real value — "aucun préavis dû" — and is sent as such.
   */
  noticePeriodDays?:          number | null;
}

export interface TransitionRequest {
  newStatus:         ContractStatus;
  actionCode:        string;
  commentaire?:      string | null;
  documentReference?: string | null;
  endReasonCode?:    string | null;
}

export interface ValidateTrialRequest {
  approved:     boolean;
  commentaire?: string | null;
}

/**
 * What a decision does — fixed by the backend (ContractDecisionAction). The admin names the
 * choices (list CONTRACT_DECISION) and picks which ones each contract type offers.
 */
export type ContractDecisionAction =
  | 'CONFIRM_TRIAL' | 'RENEW_TRIAL' | 'BREAK_TRIAL'
  | 'RENEW_CDD' | 'EXTEND' | 'END_CONTRACT';

export const TRIAL_DECISION_ACTIONS: ContractDecisionAction[] = ['CONFIRM_TRIAL', 'RENEW_TRIAL', 'BREAK_TRIAL'];
export const END_DECISION_ACTIONS:   ContractDecisionAction[] = ['RENEW_CDD', 'EXTEND', 'END_CONTRACT'];

export interface ContractDecisionOption {
  /** CONTRACT_DECISION list value id — what /decide takes. */
  id:            number;
  action:        ContractDecisionAction;
  labelFr:       string;
  labelEn:       string;
  requiresDate:  boolean;
  /** Why it cannot be taken now; null = available. */
  blockedReason: string | null;
}

/** GET /api/hr/contracts/{id}/decisions. `moment` null = nothing to decide. */
export interface ContractDecisionOptions {
  moment:   'TRIAL_END' | 'CONTRACT_END' | null;
  deadline: string | null;
  options:  ContractDecisionOption[];
}

export interface ContractDecisionRequest {
  decisionId:   number;
  newDate?:     string | null;
  commentaire?: string | null;
}

export interface RenewCDDRequest {
  newDateFin:   string;
  commentaire?: string | null;
}

export interface ConvertToCDIRequest {
  cdiStartDate: string;
  commentaire?: string | null;
}

// ── UI Config ─────────────────────────────────────────────────────────────────

export interface StatusConfig {
  label:   string;
  variant: BadgeOptions['variant'];
}

export const STATUS_CONFIG: Record<ContractStatus, StatusConfig> = {
  DRAFT:          { label: 'Brouillon',        variant: 'neutral' },
  ACTIF:          { label: 'Actif',            variant: 'success' },
  PERIODE_ESSAI:  { label: "Période d'essai",  variant: 'warning' },
  ACTIF_CONFIRME: { label: 'Confirmé',         variant: 'success' },
  EXPIRE:         { label: 'Expiré',           variant: 'danger'  },
  RESILIE:        { label: 'Résilié',          variant: 'danger'  },
  CONVERTI:       { label: 'Converti en CDI',  variant: 'info'    },
  RENOUVELE:      { label: 'Renouvelé',        variant: 'info'    },
  INACTIF:        { label: 'Inactif',          variant: 'neutral' },
  // Engine statuses — labels come from PROFILES.CONTRACT_STATUS.* (i18n); these are fallbacks.
  RECRUTEMENT:            { label: 'Recrutement',              variant: 'neutral' },
  SUSPENDU:               { label: 'Suspendu',                 variant: 'warning' },
  FIN_CONTRAT:            { label: 'Fin de contrat',           variant: 'neutral' },
  RUPTURE_PE:             { label: "Rupture de la période d'essai", variant: 'danger' },
  RETRAITE:               { label: 'Retraite',                 variant: 'neutral' },
  RENOUVELLEMENT_CDD:     { label: 'CDD renouvelé',            variant: 'info'    },
  CONVERSION_CDI:         { label: 'Converti en CDI',          variant: 'info'    },
  CONVENTION_SIGNEE:      { label: 'Convention signée',        variant: 'info'    },
  STAGE_ACTIF:            { label: 'Stage actif',              variant: 'success' },
  FIN_STAGE:              { label: 'Fin de stage',             variant: 'neutral' },
  SOURCING_PRESTATAIRE:   { label: 'Sourcing prestataire',     variant: 'neutral' },
  CONTRAT_PRESTATION:     { label: 'Contrat de prestation',    variant: 'info'    },
  MISSION_ACTIVE:         { label: 'Mission active',           variant: 'success' },
  FIN_MISSION:            { label: 'Fin de mission',           variant: 'neutral' },
  RESILIATION:            { label: 'Résiliation',              variant: 'danger'  },
  ACCORD_DETACHEMENT:     { label: 'Accord de détachement',    variant: 'info'    },
  DETACHEMENT_ACTIF:      { label: 'Détachement actif',        variant: 'success' },
  RETOUR_ENTITE_A:        { label: "Retour à l'entité d'origine", variant: 'neutral' },
  INTEGRATION_DEFINITIVE: { label: 'Intégration définitive',   variant: 'info'    },
  RUPTURE_ACCORD:         { label: "Rupture de l'accord",      variant: 'danger'  },
  ANNULE:                 { label: 'Annulé',                   variant: 'neutral' },
};

export interface ContractTypeConfig {
  label:        string;
  needsEndDate: boolean;
  hasTrial:     boolean;
}

export const CONTRACT_TYPE_CONFIG: Record<ContractTypeCode, ContractTypeConfig> = {
  CDI:         { label: 'CDI',          needsEndDate: false, hasTrial: true  },
  CDD:         { label: 'CDD',          needsEndDate: true,  hasTrial: true  },
  CIVP:        { label: 'CIVP',         needsEndDate: true,  hasTrial: false },
  STAGE:       { label: 'Stage',        needsEndDate: true,  hasTrial: false },
  DETACHEMENT: { label: 'Détachement',  needsEndDate: true,  hasTrial: false },
  FREELANCE:   { label: 'Freelance',    needsEndDate: false, hasTrial: false },
  PORTAGE:     { label: 'Portage',      needsEndDate: false, hasTrial: false },
};

/** The nature of a CONTRACT_TYPE list value — mirrors ContractTypeRefs.natureOf (backend). */
export function contractNatureOf(v: { lifecycleNature?: string | null; valueCode: string } | null | undefined): ContractTypeCode {
  const known = (c: string | null | undefined) => {
    const u = (c ?? '').trim().toUpperCase();
    return u && u !== 'PORTAGE' && u in CONTRACT_TYPE_CONFIG ? u as ContractTypeCode : null;
  };
  return known(v?.lifecycleNature) ?? known(v?.valueCode)
    ?? ((v?.valueCode ?? '').trim().toUpperCase() === 'PORTAGE' ? 'FREELANCE' : 'CDI');
}
