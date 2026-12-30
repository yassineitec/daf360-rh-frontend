// FILE: candidate.model.ts
export type CandidateStatus =
  | 'PENDING'
  | 'ACCEPTED'
  | 'OFFER_SENT'
  | 'REJECTED'
  | 'IT_IN_PROGRESS'
  | 'EMAIL_RECEIVED'
  | 'HR_IN_PROGRESS'
  | 'HIRED'
  | 'ARCHIVED';

export type ItProvisioningStatus = 'PENDING' | 'IN_PROGRESS' | 'EMAIL_CREATED' | 'COMPLETED';

export interface CandidateListItem {
  id: number;
  firstName: string;
  lastName: string;
  emailPersonal: string;
  /** Canonical GENDER code (MALE/FEMALE/…) — drives the avatar shown on cards/rows. */
  gender: string | null;
  appliedPosition: string | null;
  appliedGrade: string | null;
  contractType: string | null;
  expectedStartDate: string | null;
  status: CandidateStatus;
  createdAt: string;
  // --- enriched card fields (backend V39) ---
  experienceYears: number | null;
  location: string | null;
  fitScore: number | null;
  applicationDate: string | null;
  // --- next planned interview (kanban card footer) ---
  nextInterviewAt: string | null;
  nextInterviewLocation: string | null;
}

export interface ItProvisioningSummary {
  id: number;
  status: ItProvisioningStatus;
  ms365Email: string | null;
  assetsProvided: number; // count of provided assets (V23 — replaces individual booleans)
  hardwareNotes: string | null;
  licenseOffice365: boolean;
  licenseAutocad: boolean;
  licenseRevit: boolean;
  licenseAutodesk: boolean;
  licenseKaspersky: boolean;
  licenseOther: string | null;
  adAccountCreated: boolean;
  adProfileType: string | null;
  completedBy: number | null;
  completedAt: string | null;
}

export interface CandidateDetail {
  id: number;
  paysId: number;
  firstName: string;
  lastName: string;
  emailPersonal: string;
  phone: string | null;
  dateOfBirth: string | null;
  gender: string | null;
  nationality: string | null;
  nationalityId: number | null;
  appliedPosition: string | null;
  appliedGrade: string | null;
  appliedGradeId: number | null;
  appliedDiscipline: string | null;
  appliedDisciplineId: number | null;
  department: string | null;
  departmentId: number | null;
  /**
   * Contract type. The backend exposes it as an CONTRACT_TYPE list value
   * (employmentTypeId + resolved employmentTypeLabel), NOT a `contractType`
   * enum. `employmentTypeLabel` is the human label to display.
   */
  employmentTypeId: number | null;
  employmentTypeLabel: string | null;
  expectedStartDate: string | null;
  status: CandidateStatus;
  rejectionReason: string | null;
  createdBy: number;
  acceptedBy: number | null;
  acceptedAt: string | null;
  createdAt: string;
  updatedAt: string | null;
  notes: string | null;
  cvPath: string | null;
  cvOriginalName: string | null;
  cvUploadedAt: string | null;
  itProvisioning: ItProvisioningSummary | null;
  /** The vacancy this candidature answers; null for a spontaneous application. */
  recruitmentDemandId: number | null;
  /** Populated server-side from the demand — `jobExactTitle` when set, else `jobTitle`. */
  recruitmentDemandJobTitle: string | null;
  experienceYears: number | null;
  location: string | null;
  salaireNetCandidat: number | null;
  salaireNetRh: number | null;
  /** V132 — the caller reads this record only as a member of an interview panel. */
  interviewerView?: boolean;
  // ── Archiving (V137) ──
  archivedAt?: string | null;
  /** POSITION_FILLED | DEMAND_CLOSED | MANUAL, null before V137. */
  archiveReason?: string | null;
  archiveNote?: string | null;
  archivedFromStatus?: string | null;
}

/** GET /candidates/{id}/access (V132). */
export interface CandidateAccess {
  fullAccess: boolean;
  interviewer: boolean;
}

export interface CreateCandidateRequest {
  paysId: number;
  firstName: string;
  lastName: string;
  emailPersonal: string;
  phone?: string | null;
  dateOfBirth?: string | null;
  gender?: string | null;
  nationalityId?: number | null;
  appliedPosition?: string | null;
  appliedGradeId?: number | null;
  appliedDisciplineId?: number | null;
  departmentId?: number | null;
  contractType?: string | null;
  expectedStartDate?: string | null;
  notes?: string | null;
  recruitmentDemandId?: number | null;
  employmentTypeId?: number | null;
  experienceYears?: number | null;
  location?: string | null;
  salaireNetCandidat?: number | null;
  salaireNetRh?: number | null;
  /**
   * The archived candidature this one is copied from (creation wizard). The server copies its
   * CV file; the archived record itself is left as it is.
   */
  copiedFromCandidateId?: number | null;
}

/**
 * What `PUT /api/hr/candidates/{id}` accepts — mirrors the backend
 * `UpdateCandidateRequest` field for field.
 *
 * `status` and `rejectionReason` are deliberately absent: those move through
 * accept / reject / hire, not through a dossier edit.
 *
 * Absent (or null) means "leave unchanged", never "clear": the service maps with
 * `NullValuePropertyMappingStrategy.IGNORE`, and `applyDimensionFks` /
 * `applyEmploymentType` only write when an id is present. So a dimension already
 * set cannot be emptied here.
 *
 * `recruitmentDemandId` is the one exception — see its own note below.
 */
export interface UpdateCandidateRequest {
  firstName?: string;
  lastName?: string;
  emailPersonal?: string;
  phone?: string | null;
  dateOfBirth?: string | null;
  gender?: string | null;
  appliedPosition?: string | null;
  appliedGradeId?: number | null;
  appliedDisciplineId?: number | null;
  departmentId?: number | null;
  nationalityId?: number | null;
  /**
   * Contract type — an CONTRACT_TYPE list-value id. Validated server-side against
   * the active values of the candidate's own entity, and refused once the candidate
   * is HIRED (a contract has been written from it by then).
   */
  employmentTypeId?: number | null;
  /**
   * The vacancy this candidature answers — the ONE field where `null` is an
   * instruction rather than a no-op: the backend tracks whether the key was present
   * at all, so sending `null` DETACHES the candidature from its vacancy while
   * omitting the key leaves the link alone. Always send it explicitly.
   */
  recruitmentDemandId?: number | null;
  expectedStartDate?: string | null;
  notes?: string | null;
  experienceYears?: number | null;
  location?: string | null;
  salaireNetCandidat?: number | null;
  salaireNetRh?: number | null;
}

export interface CandidateFilter {
  paysId?: number | null;
  status?: CandidateStatus | '';
  search?: string;
  page?: number;
  size?: number;
}

/** Query of the paged `GET /api/hr/candidates` (the recruitment board / list). */
export interface CandidateListQuery {
  /** Un `pays_id`, ou les drapeaux de la navbar (`179,64`). */
  paysId?: number | string;
  status?: string;
  /**
   * A set of statuses (server side). `CANDIDATE_WORKFLOW` = the candidates home page: only
   * files not yet past the agreed offer — after it the candidate lives in onboarding.
   * Ignored by the server when `status` is set (the narrower filter).
   */
  stage?: string;
  search?: string;
  /** Statuts cochés dans le panneau (multi-sélection), en plus de `status`. */
  statuses?: string[];
  departmentId?: number;
  /** Départements cochés (multi-sélection), en plus de `departmentId`. */
  departmentIds?: number[];
  demandId?: number;
  /** Demandes cochées (multi-sélection), en plus de `demandId`. */
  demandIds?: number[];
  /**
   * Candidatures sans demande de recrutement : seules si aucune demande n'est cochée,
   * sinon ajoutées à celles des demandes cochées.
   */
  spontaneous?: boolean;
  /** `yyyy-MM-dd`, inclusive. */
  createdFrom?: string;
  /** `yyyy-MM-dd`, inclusive. */
  createdTo?: string;
  /** Spring `sort`, e.g. `expectedStartDate,asc` — Candidate entity fields only. */
  sort?: string;
  page?: number;
  size?: number;
}

export const CANDIDATE_STATUS_LABELS: Record<CandidateStatus, string> = {
  PENDING: 'En attente',
  ACCEPTED: 'Accepté',
  OFFER_SENT: 'Offre envoyée',
  REJECTED: 'Rejeté',
  IT_IN_PROGRESS: 'IT en cours',
  EMAIL_RECEIVED: 'Email reçu',
  HR_IN_PROGRESS: 'RH en cours',
  HIRED: 'Embauché',
  ARCHIVED: 'Archivé',
};

export const STAFF_TYPE_OPTIONS: { value: string; label: string }[] = [];

export const CONTRACT_TYPE_OPTIONS = [
  { value: '', label: 'Tous les contrats' },
  { value: 'PERMANENT', label: 'CDI' },
  { value: 'FIXED_TERM', label: 'CDD' },
  { value: 'INTERN', label: 'Stage' },
  { value: 'CONSULTANT', label: 'Consultant' },
];

export const CANDIDATE_STATUS_OPTIONS = [
  { value: '', label: 'Tous les statuts' },
  { value: 'PENDING', label: 'En attente' },
  { value: 'ACCEPTED', label: 'Accepté' },
  { value: 'OFFER_SENT', label: 'Offre envoyée' },
  { value: 'REJECTED', label: 'Rejeté' },
  { value: 'IT_IN_PROGRESS', label: 'IT en cours' },
  { value: 'EMAIL_RECEIVED', label: 'Email reçu' },
  { value: 'HR_IN_PROGRESS', label: 'RH en cours' },
  { value: 'HIRED', label: 'Embauché' },
  { value: 'ARCHIVED', label: 'Archivé' },
];

export interface CandidateStats {
  total: number;
  pending: number;
  accepted: number;
  hired: number;
}

/** KPI-row metrics for the /candidates dashboard (mirrors the design's 3 tiles). */
export interface CandidateDashboardStats {
  totalCandidates: number;
  /** 30-day growth vs previous 30 days, in %. null when no prior-period baseline. */
  monthGrowthPct: number | null;
  /** All-time average days from creation to acceptance. null when no accepted candidates. */
  avgRecruitmentDays: number | null;
  /** 90-day trend of the avg delay (negative = faster). null when insufficient history. */
  avgRecruitmentDaysDelta: number | null;
  /** Open positions needing HR action (pending recruitment demands). */
  urgentPositions: number;
  // ── Funnel-health KPIs (Pipeline RH page) ──
  /** Candidates still active in the pipeline (not hired/rejected/archived). */
  activeCandidates: number;
  /** Total recruited (HIRED). */
  hiredTotal: number;
  /** Offer acceptance rate (%) among decided offers; null when none decided. */
  offerAcceptanceRate: number | null;
}

/** Where a history line comes from — the « Type » column of the Historique tab. */
export type CandidateHistoryCategory = 'CANDIDATE' | 'INTERVIEW' | 'OFFER' | 'FINANCE' | 'ONBOARDING';

/**
 * One action on a candidature (GET /candidates/{id}/history, newest first) — merged by
 * rh-service from the action log, the interviews and PVs, and the finance decisions.
 */
export interface CandidateHistoryItem {
  /** Unique across sources (`log-12`, `itv-4-planned`, `pv-7`, `fin-3-decided`). */
  id: string;
  /** ISO instant, UTC. */
  timestamp: string;
  category: CandidateHistoryCategory;
  /** Code, translated through CANDIDATES.HISTORY.ACTION.* — `actionLabel` is the fallback. */
  action: string;
  actionLabel: string;
  performedByUserId: number | null;
  performedByName: string | null;
  comment: string | null;
  /** The candidate's status after the action — candidature-level actions only (the rail reads it). */
  resultingStatus: string | null;
  /** Outcome of the action, one namespace across sources — the « Statut » column and filter. */
  status: string | null;
  /** Facts of the action: round, proposedSalary, counterSalary, interviewType(En), opinion, scheduledAt, email, cv… */
  details: Record<string, string> | null;
  // ── Global history only (null on one candidate's history) ──
  candidateId: number | null;
  candidateName: string | null;
  candidatePosition: string | null;
  candidateGender: string | null;
}

export interface PageResponse<T> {
  content: T[];
  totalElements: number;
  totalPages: number;
  number: number;
  size: number;
}

export interface HireCandidateRequest {
  hireDate: string; // ISO date (YYYY-MM-DD)
  contractTypeCode?: string; // optional override; derived from employmentTypeId if omitted
  dateFinPrevue?: string; // required for CDD, CIVP, STAGE, DETACHEMENT
  managerProfile: boolean;
  notes?: string | null;
}

export interface HireCandidateResponse {
  candidateId: number;
  employeeProfileId: number;
  contractId: number;
  contractTypeCode: string;
  userId: number;
  message: string;
}
