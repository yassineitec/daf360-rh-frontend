// ─────────────────────────────────────────────────────────────────────────────
// Enums & literals
// ─────────────────────────────────────────────────────────────────────────────
export type RequestStatus   = 'SUBMITTED' | 'IN_REVIEW' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'PENDING_L2';
export type RequestCategory = 'DOCUMENT' | 'PERSONAL_DATA_CHANGE' | 'BANK_DETAILS' | 'CAREER' | 'OTHER';

export const CATEGORY_LABELS: Record<RequestCategory, string> = {
  DOCUMENT:             'Document officiel',
  PERSONAL_DATA_CHANGE: 'Données personnelles',
  BANK_DETAILS:         'Coordonnées bancaires',
  CAREER:               'Carrière',
  OTHER:                'Autre',
};

export const STATUS_STEPS: RequestStatus[] = [
  'SUBMITTED', 'IN_REVIEW', 'PENDING_L2', 'APPROVED',
];

// ─────────────────────────────────────────────────────────────────────────────
// API DTOs
// ─────────────────────────────────────────────────────────────────────────────
/** What accepting a request does (V167) — set per type in /rh/admin › Types de demandes. */
export type RequestAction = 'UPDATE_PROFILE' | 'PROVIDE_DOCUMENT' | 'REPLY';

/** One profile field of a request: what the employee has, asked for, and what HR kept. */
export interface RequestFieldValue {
  field:        string;
  current:      string | null;
  requested:    string | null;
  /** Id behind `requested` when it comes from a list (bank). */
  requestedRef: string | null;
  applied:      string | null;
  appliedRef:   string | null;
  maxLength:    number;
  sensitive:    boolean;
  /** The caller may not read it: the values are hidden. */
  masked:       boolean;
}

export interface RequestType {
  id:                  number;
  paysId:              number;
  typeCode:            string;
  displayNameFr:       string;
  displayNameEn:       string;
  description:         string | null;
  category:            RequestCategory;
  approvalLevel:       'L1' | 'L2';
  defaultSlaDays:      number;
  documentTemplateUrl: string | null;
  isActive:            boolean;
  acceptanceAction?:   RequestAction;
  targetFields?:       string[];
}

export interface EmployeeRequest {
  id:                  number;
  employeeProfileId:   number;
  requestTypeId:       number;
  paysId:              number;
  submissionDate:      string;
  submissionChannel:   string;
  status:              RequestStatus;
  assignedOfficerId:   number | null;
  resolutionDate:      string | null;
  closureComment:      string | null;
  attachmentUrl:       string | null;
  createdAt:           string;
  updatedAt:           string | null;
  // Populated by backend enrichment
  typeCode?:           string;
  typeDisplayNameFr?:  string;
  /** English name from the admin catalog (/rh/admin → types de demande); may be blank. */
  typeDisplayNameEn?:  string | null;
  employeeName?:       string | null;
  paysName?:           string | null;
  /** `pays.english_label` — null when absent (the UI then shows `paysName`). */
  paysNameEn?:         string | null;
  approvals?:          ApprovalSummary[];
  // ── V167: a request is completed when it is accepted ──
  takenInChargeAt?:     string | null;
  assignedOfficerName?: string | null;
  /** What the employee wrote. */
  employeeMessage?:     string | null;
  /** Refusal reason or acceptance answer. */
  decisionComment?:     string | null;
  acceptanceAction?:    RequestAction;
  approvalLevel?:       'L1' | 'L2';
  canGenerateDocument?: boolean;
  /** Languages the application can really write it in; request page only. */
  documentLanguages?:   ('fr' | 'en')[] | null;
  /** Request page only, null in lists. */
  fields?:              RequestFieldValue[] | null;
}

/** Body of POST /requests/{id}/process. */
export interface RequestDecision {
  decision: 'APPROVED' | 'REJECTED';
  comment?: string;
  /** Values to write, by field code (the bank by its id). */
  changes?: Record<string, string>;
  lang?:    'fr' | 'en';
}

/**
 * What the employee wrote. The fallback covers an rh-service older than V167, which kept the
 * message and the refusal reason in the same column.
 */
export function employeeMessageOf(r: EmployeeRequest): string | null {
  if (r.employeeMessage) return r.employeeMessage;
  return r.decisionComment || r.status === 'REJECTED' ? null : r.closureComment;
}

export interface ApprovalSummary {
  id:           number;
  level:        'L1' | 'L2';
  approverId:   number;
  decision:     'APPROVED' | 'REJECTED';
  comment:      string | null;
  decisionDate: string;
}

export interface GeneratedDocument {
  id:               number;
  employeeRequestId: number;
  documentType:     string;
  fileUrl:          string;
  verificationCode: string | null;
  generatedAt:      string;
  generatedBy:      number | null;
}

export interface RequestFilter {
  profileId?: number;
  status?:    RequestStatus;
  typeId?:    number;
  /** Plusieurs types (panneau Filtres) : envoyés en `typeId` répété, avec `typeId` s'il est donné. */
  typeIds?:   number[];
  /** Un `pays_id`, ou les drapeaux de la navbar (`179,64`) ; absent = tout le périmètre du rôle. */
  paysId?:    number | string;
  /** Spring `sort` param, e.g. `submissionDate,desc` — entity fields only. */
  sort?:      string;
  page?:      number;
  size?:      number;
  /** Undecided requests only. */
  open?:      boolean;
  /** Décidées seulement (APPROVED / REJECTED / CANCELLED) — l'historique. */
  decided?:   boolean;
  /** Plusieurs statuts (panneau Filtres). */
  statuses?:  RequestStatus[];
  /** Nom du collaborateur — appliqué par le serveur sur toutes les demandes. */
  search?:    string | null;
  /** Urgence SLA des demandes en cours. */
  urgency?:   'critical' | 'warning' | 'ok' | null;
  /** Bornes en instants ISO (minuit local) : début inclus, fin exclue. */
  submittedFrom?:   string | null;
  submittedBefore?: string | null;
  decidedFrom?:     string | null;
  decidedBefore?:   string | null;
}

/** Compteurs des cartes KPI : total, par statut, et critical / warning / ok. */
export type RequestCounts = Record<string, number>;

export interface PageResponse<T> {
  content:       T[];
  page:          number;
  size:          number;
  totalElements: number;
  totalPages:    number;
  last:          boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// Dynamic form builder
// ─────────────────────────────────────────────────────────────────────────────
export type FieldType = 'text' | 'email' | 'tel' | 'textarea' | 'file' | 'date' | 'iban';

export interface FieldDef {
  key:         string;
  type:        FieldType;
  label:       string;
  placeholder?: string;
  required:    boolean;
  pattern?:    string;
  hint?:       string;
  /** Spans full width in the 2-col grid. */
  wide?:       boolean;
}

/** Fields specific to each type code (beyond the universal comment field). */
export const TYPE_FIELDS: Record<string, FieldDef[]> = {
  // ── PERSONAL_DATA_CHANGE ────────────────────────────────────────────────
  CHANGEMENT_ADRESSE: [
    { key: 'newValue', type: 'textarea', label: 'Nouvelle adresse complète', required: true, wide: true,
      placeholder: 'N° et rue, code postal, ville, pays' },
  ],
  CHANGEMENT_EMAIL: [
    { key: 'newValue', type: 'email', label: 'Nouvelle adresse email personnelle', required: true },
  ],
  CHANGEMENT_TELEPHONE: [
    { key: 'newValue', type: 'tel', label: 'Nouveau numéro de téléphone', required: true,
      placeholder: '+216 XX XXX XXX' },
  ],
  CHANGEMENT_URGENCE: [
    { key: 'contactName',     type: 'text', label: 'Nom et prénom',   required: true },
    { key: 'contactRelation', type: 'text', label: 'Lien de parenté', required: false },
    { key: 'contactPhone',    type: 'tel',  label: 'Téléphone',        required: true },
  ],
  CHANGEMENT_PHOTO: [
    { key: 'attachment', type: 'file', label: 'Nouvelle photo (JPG/PNG, max 2 Mo)',
      required: true, hint: 'Format portrait, fond neutre' },
  ],

  // ── BANK_DETAILS (L2) ────────────────────────────────────────────────────
  MISE_A_JOUR_BANCAIRE: [
    { key: 'bankName',   type: 'text', label: 'Banque',    required: true },
    { key: 'iban',       type: 'iban', label: 'IBAN',      required: true,
      placeholder: 'TN59…', pattern: '[A-Z]{2}[0-9]{2}[A-Z0-9]{1,30}' },
    { key: 'rib',        type: 'text', label: 'RIB',       required: false },
    { key: 'attachment', type: 'file', label: 'Relevé bancaire (PDF/JPG, max 5 Mo)',
      required: true, wide: true },
  ],

  // ── CAREER ───────────────────────────────────────────────────────────────
  DEMANDE_FORMATION: [
    { key: 'formationTitle', type: 'text',     label: 'Intitulé de la formation', required: true },
    { key: 'provider',       type: 'text',     label: 'Organisme de formation',   required: false },
    { key: 'startDate',      type: 'date',     label: 'Date de début prévue',     required: false },
    { key: 'motivation',     type: 'textarea', label: 'Justification',            required: true, wide: true },
  ],
  MUTATION_INTERNE: [
    { key: 'targetDept',  type: 'text',     label: 'Département / poste cible', required: true },
    { key: 'motivation',  type: 'textarea', label: 'Motivation',                required: true, wide: true },
  ],
  TELETRAVAIL_PONCTUEL: [
    { key: 'startDate', type: 'date',     label: 'Date souhaitée',  required: true },
    { key: 'reason',    type: 'textarea', label: 'Raison',           required: false },
  ],
};

/** Universal comment field appended to every form. */
export const COMMENT_FIELD: FieldDef = {
  key: 'comment', type: 'textarea', label: 'Commentaire (optionnel)',
  required: false, wide: true, placeholder: 'Informations complémentaires…',
};

/** Returns the ordered field definitions for a given type code. */
export function getFieldsForType(typeCode: string): FieldDef[] {
  const specific = TYPE_FIELDS[typeCode] ?? [];
  return [...specific, COMMENT_FIELD];
}

/** True when the field definition represents a file input. */
export function isFileField(f: FieldDef): boolean {
  return f.type === 'file';
}

/**
 * Request-type name in the UI language — both names are edited in rh/admin (types de
 * demande); a blank English name falls back to the French one. `undefined` while the
 * backend has not enriched the row, so callers keep their "Demande #N" fallback.
 */
export function requestTypeName(
  r: { typeDisplayNameFr?: string; typeDisplayNameEn?: string | null },
  lang: string | undefined | null,
): string | undefined {
  return (lang === 'en' && r.typeDisplayNameEn) || r.typeDisplayNameFr || undefined;
}
