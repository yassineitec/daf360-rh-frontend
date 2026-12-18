/**
 * Mirror of rh-service `dto/internship/*` (InternshipController, `/api/hr/internships`).
 * Dates are ISO `yyyy-mm-dd` (LocalDate), instants ISO date-times (OffsetDateTime).
 */

/** Computed status (InternshipStatusCalculator) — never stored as such. */
export type InternshipStatus = 'PREPARATION' | 'IN_PROGRESS' | 'COMPLETED' | 'SUSPENDED' | 'CANCELLED';
export const INTERNSHIP_STATUSES: InternshipStatus[] = ['PREPARATION', 'IN_PROGRESS', 'COMPLETED', 'SUSPENDED', 'CANCELLED'];
export type InternshipManualStatus = 'SUSPENDED' | 'CANCELLED';
export type InternshipEvent =
  | 'CREATED' | 'INTERN_UPDATED' | 'INTERNSHIP_CREATED' | 'UPDATED' | 'STATUS_MANUAL' | 'STATUS_MANUAL_REMOVED'
  | 'CLOSED' | 'REOPENED' | 'END_DATE_SET' | 'HR_APPRAISAL' | 'SUPERVISOR_APPRAISAL' | 'ARCHIVED' | 'UNARCHIVED'
  | 'DOCUMENT_ADDED' | 'DOCUMENT_DELETED';
export const INTERNSHIP_EVENTS: InternshipEvent[] = [
  'CREATED', 'INTERN_UPDATED', 'INTERNSHIP_CREATED', 'UPDATED', 'STATUS_MANUAL', 'STATUS_MANUAL_REMOVED',
  'CLOSED', 'REOPENED', 'END_DATE_SET', 'HR_APPRAISAL', 'SUPERVISOR_APPRAISAL', 'ARCHIVED', 'UNARCHIVED',
  'DOCUMENT_ADDED', 'DOCUMENT_DELETED',
];

/** `InternIdentityRequest` — blocks A + B. `paysId` is read at creation only (immutable afterwards). */
export interface InternIdentityPayload {
  paysId: number | null; lastName: string; firstName: string; phone: string; email: string;
  idNumber: string | null; birthDate: string | null; address: string | null;
  schoolValueId: number | null; schoolLabel: string | null; specialty: string;
  studyLevelId: number | null; academicYear: string;
}

/** `InternshipRequest` — block C. The stipend currency is the intern's country's. */
export interface InternshipPayload {
  typeId: number | null; subject: string; departmentId: number | null; supervisorUserId: number | null;
  startDate: string | null; endDate: string | null; stipendAmount: number | null; comment: string | null;
}

/** `CreateInternRequest` — blocks A + B + C. */
export interface CreateInternPayload { intern: InternIdentityPayload; internship: InternshipPayload; }

/** `InternshipDto`. `effectiveEndDate` = `actualEndDate` when set, else `endDate`. */
export interface Internship {
  id: number; internId: number; reference: string; typeId: number; typeLabel: string | null; subject: string;
  departmentId: number; departmentLabel: string | null; supervisorUserId: number; supervisorName: string | null;
  startDate: string; endDate: string; actualEndDate: string | null; effectiveEndDate: string;
  stipendAmount: number | null; stipendCurrency: string | null; comment: string | null;
  status: InternshipStatus; manualStatus: InternshipManualStatus | null; manualStatusReason: string | null;
  manualStatusByName: string | null; manualStatusAt: string | null;
  closed: boolean; closedByName: string | null; closedAt: string | null;
  hrAppraisal: string | null; hrAppraisalByName: string | null; hrAppraisalAt: string | null;
  supervisorAppraisal: string | null; supervisorAppraisalByName: string | null; supervisorAppraisalAt: string | null;
  createdByName: string | null; createdAt: string | null;
}

/** `InternDocumentDto`. */
export interface InternDocument {
  id: number; internId: number; internMatricule: string; internName: string; internshipId: number | null;
  internshipReference: string | null; typeId: number; typeLabel: string | null; fileName: string;
  contentType: string; sizeBytes: number; uploadedByName: string | null; uploadedAt: string | null;
}

/** `InternHistoryEntryDto`. `internshipId` null = a dossier event (archiving, A+B update…). */
export interface InternHistoryEntry {
  id: number; internshipId: number | null; internshipReference: string | null; event: InternshipEvent;
  details: string | null; actorUserId: number | null; actorName: string | null; createdAt: string;
}

/** `InternDossierDto` — `internships` newest first; every write action answers with it. */
export interface InternDossier {
  id: number; matricule: string; paysId: number; paysName: string | null; paysCurrency: string | null;
  lastName: string; firstName: string; phone: string; email: string; idNumber: string | null; birthDate: string | null;
  address: string | null; schoolValueId: number | null; schoolLabel: string | null; schoolName: string | null;
  specialty: string; studyLevelId: number | null; studyLevelLabel: string | null; academicYear: string;
  archived: boolean; archivedAt: string | null; archivedByName: string | null;
  createdByName: string | null; createdAt: string | null; updatedByName: string | null; updatedAt: string | null;
  internships: Internship[]; documents: InternDocument[]; history: InternHistoryEntry[];
}

/** `InternListRowDto` — one row per intern, with their most recent internship. */
export interface InternListRow {
  internId: number; matricule: string; lastName: string; firstName: string; paysId: number; paysName: string | null;
  schoolName: string | null; archived: boolean; internshipCount: number; internshipId: number | null; reference: string | null;
  typeId: number | null; typeLabel: string | null; departmentId: number | null; departmentLabel: string | null;
  supervisorUserId: number | null; supervisorName: string | null; startDate: string | null; endDate: string | null;
  actualEndDate: string | null; status: InternshipStatus | null;
}

/** Query of `GET /interns`. `paysId` = navbar flags (`179,64`); `archived: true` = archived ones included. */
export interface InternFilter {
  q?: string; typeId?: number | null; departmentId?: number | null; supervisorId?: number | null;
  status?: InternshipStatus[]; from?: string | null; to?: string | null; archived?: boolean; paysId?: string;
}

/** `PlanningItemDto`. */
export interface PlanningItem {
  internshipId: number; reference: string; internId: number; matricule: string; internName: string;
  typeLabel: string | null; departmentLabel: string | null; supervisorName: string | null;
  startDate: string; endDate: string; actualEndDate: string | null; effectiveEndDate: string;
  status: InternshipStatus; archived: boolean;
}

/** Query of `GET /planning` (no window = every internship). */
export type PlanningFilter = Omit<InternFilter, 'q'>;

/** `CountDto`. */
export interface CountItem { id: number | null; label: string | null; count: number; }

/** `DashboardDto`. */
export interface InternshipDashboard {
  total: number; byStatus: Partial<Record<InternshipStatus, number>>; inProgress: number; upcoming: number; completed: number;
  byDepartment: CountItem[]; byType: CountItem[]; startingSoon: PlanningItem[]; endingSoon: PlanningItem[];
  upcomingDays: number;
}

/** Query of `GET /documents`. `q` = name, first name, matricule or file name. */
export interface DocumentFilter {
  typeId?: number | null; internId?: number | null; internshipId?: number | null; q?: string; paysId?: string;
}

/** `SupervisorOptionDto` — active employees of the caller's scope. */
export interface SupervisorOption { id: number; fullName: string; email: string | null; paysId: number | null; }

/** `PaysOptionDto` — countries proposable at creation, with the stipend currency (null = none). */
export interface PaysOption { id: number; label: string; currency: string | null; }

/** `InternshipSettingsDto`. */
export interface InternshipSettings { upcomingDays: number; }
