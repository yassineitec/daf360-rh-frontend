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
  | 'DOCUMENT_ADDED' | 'DOCUMENT_DELETED'
  | 'MEETINGS_PLANNED' | 'MEETING_ADDED' | 'MEETING_CANCELLED' | 'MEETING_POSTPONED' | 'MEETING_FEEDBACK' | 'HR_QUESTIONNAIRE';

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
/** `workEmail` (facultatif) : e-mail professionnel ; rempli, le profil collaborateur est créé avec le dossier. */
export interface CreateInternPayload { intern: InternIdentityPayload; internship: InternshipPayload; workEmail?: string | null; }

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
  /** V1.1 — zone of the intern's country (e.g. `Africa/Tunis`): meetings are planned in its wall clock. */
  timeZone: string | null;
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
  /** Account and employee record created by « Créer son profil » (V161); null without a profile. */
  userId: number | null; employeeProfileId: number | null;
}

/** `InternListRowDto` — one row per intern, with their most recent internship. */
export interface InternListRow {
  internId: number; matricule: string; lastName: string; firstName: string; paysId: number; paysName: string | null;
  schoolName: string | null; archived: boolean; internshipCount: number; internshipId: number | null; reference: string | null;
  typeId: number | null; typeLabel: string | null; departmentId: number | null; departmentLabel: string | null;
  supervisorUserId: number | null; supervisorName: string | null; startDate: string | null; endDate: string | null;
  actualEndDate: string | null; status: InternshipStatus | null;
}

/**
 * Query of `GET /interns`. `paysId` = navbar flags (`179,64`); `archived: true` = archived ones included.
 * Type, département, encadrant : une ou plusieurs valeurs (paramètres répétés), vide = aucun filtre.
 */
export interface InternFilter {
  q?: string; typeIds?: number[]; departmentIds?: number[]; supervisorIds?: number[];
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

/** `PlanningMeetingDto` — a follow-up meeting for the planning calendar (status as read: DONE once ended). */
export interface PlanningMeeting {
  id: number; internshipId: number; reference: string; internId: number; internName: string; seq: number;
  startAt: string; endAt: string; isFinal: boolean; status: MeetingStatus; joinUrl: string | null; timeZone: string;
}

/** `CountDto`. */
export interface CountItem { id: number | null; label: string | null; count: number; }

/** `DashboardDto`. */
export interface InternshipDashboard {
  total: number; byStatus: Partial<Record<InternshipStatus, number>>; inProgress: number; upcoming: number; completed: number;
  byDepartment: CountItem[]; byType: CountItem[]; startingSoon: PlanningItem[]; endingSoon: PlanningItem[];
  upcomingDays: number;
}

/**
 * Query of `GET /documents`. `q` = name, first name, matricule or file name.
 * Type, stagiaire, stage : une ou plusieurs valeurs (paramètres répétés), vide = aucun filtre.
 */
export interface DocumentFilter {
  typeIds?: number[]; internIds?: number[]; internshipIds?: number[]; q?: string; paysId?: string;
}

/** `SupervisorOptionDto` — active employees of the caller's scope. */
export interface SupervisorOption { id: number; fullName: string; email: string | null; paysId: number | null; }

/** `PaysOptionDto` — countries proposable at creation, with the stipend currency (null = none). */
export interface PaysOption { id: number; label: string; currency: string | null; }

/** `InternshipSettingsDto`. */
export interface InternshipSettings {
  upcomingDays: number;
  /** Réglage « Réunions Teams » (hr_settings.INTERNSHIP_TEAMS_ENABLED). */
  teamsEnabled: boolean;
  /** Lecture seule : identifiants Microsoft Graph présents sur le serveur. */
  teamsConfigured: boolean;
}

/** PUT /settings : un champ absent n'est pas modifié. */
export type InternshipSettingsUpdate = Partial<Pick<InternshipSettings, 'upcomingDays' | 'teamsEnabled'>>;

export type TeamsTestOutcome = 'OK' | 'NOT_CONFIGURED' | 'TOKEN_FAILED' | 'NO_EMAIL' | 'MAILBOX_NOT_FOUND' | 'FORBIDDEN' | 'FAILED';
export interface TeamsTestResult { result: TeamsTestOutcome; email: string | null; detail: string | null; }

// ── Réunions de suivi (V1.1) ────────────────────────────────────────────────
export type MeetingStatus = 'PLANNED' | 'POSTPONED' | 'DONE' | 'CANCELLED';
export type MeetingSyncStatus = 'PENDING' | 'OK' | 'FAILED' | 'DISABLED';
export type MeetingFrequency = 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY' | 'CUSTOM';
export const MEETING_FREQUENCIES: MeetingFrequency[] = ['WEEKLY', 'BIWEEKLY', 'MONTHLY', 'CUSTOM'];

/**
 * `MeetingDto` — instants ISO with offset; `postponeAfter` / `postponeLimit` = bounds (exclusive) of a
 * postponement (when `upcoming`); `questionnaireDue` = closing meeting whose supervisor questionnaire is
 * still missing. `syncStatus` PENDING = the Teams synchronisation runs asynchronously after the write.
 */
export interface InternshipMeeting {
  id: number; internshipId: number; seq: number; startAt: string; endAt: string; durationMinutes: number;
  isFinal: boolean; status: MeetingStatus; organizerUserId: number; organizerName: string | null; joinUrl: string | null;
  syncStatus: MeetingSyncStatus; syncError: string | null;
  postponedFrom: string | null; postponeReason: string | null; postponedByName: string | null; postponedAt: string | null;
  cancelReason: string | null; cancelledByName: string | null; cancelledAt: string | null;
  feedbackText: string | null; feedbackByName: string | null; feedbackAt: string | null;
  reminderCount: number; lastReminderAt: string | null;
  upcoming: boolean; feedbackDue: boolean; postponeLimit: string | null; timeZone: string;
  postponeAfter: string | null; questionnaireDue: boolean;
  /** Supervisor's answers to the « PV de réunion » questionnaire of THIS meeting (V160), empty without PV. */
  pvAnswers: Answer[];
}
/** `PlanMeetingsRequest` — `firstStartAt` for WEEKLY / BIWEEKLY / MONTHLY, `customStarts` for CUSTOM. */
export interface PlanMeetingsPayload {
  frequency: MeetingFrequency; firstStartAt: string | null; durationMinutes: number; customStarts: string[] | null;
}
/** `AddMeetingRequest`. */
export interface AddMeetingPayload { startAt: string; durationMinutes: number; }

// ── Questionnaires (V1.1) ───────────────────────────────────────────────────
/** MEETING = « PV de réunion », filled by the supervisor after every follow-up meeting (V160). */
export type QuestionAudience = 'MEETING' | 'SUPERVISOR' | 'HR';
export type QuestionKind = 'TEXT' | 'RATING_1_5' | 'YES_NO' | 'CHOICE';
export const QUESTION_KINDS: QuestionKind[] = ['TEXT', 'RATING_1_5', 'YES_NO', 'CHOICE'];
/** `QuestionDto`. */
export interface Question { id: number; order: number; label: string; kind: QuestionKind; choices: string[]; required: boolean; }
/** `QuestionnaireDto` — `setId` null = no applicable questionnaire (nothing to fill). */
export interface Questionnaire { setId: number | null; label: string | null; audience: QuestionAudience; questions: Question[]; }
/** `AnswerRequest` — TEXT / CHOICE → `text`; RATING_1_5 → `number` 1..5; YES_NO → `number` 1 / 0. */
export interface AnswerPayload { questionId: number; text: string | null; number: number | null; }
/** `AnswerDto` — label, kind and order copied at answer time (`questionId` null once the question is deleted). */
export interface Answer {
  questionId: number | null; questionLabel: string; kind: QuestionKind; order: number; text: string | null;
  number: number | null; meetingId: number | null; answeredByName: string | null; answeredAt: string;
}
/** `InternshipQuestionnairesDto`. */
export interface InternshipQuestionnaires { supervisor: Answer[]; hr: Answer[]; }
/** `QuestionRequest`. */
export interface QuestionPayload { label: string; kind: QuestionKind; choices: string[] | null; required: boolean; }
/** `QuestionSetRequest` — `typeId` / `departmentId` null = every type / department. */
export interface QuestionSetPayload {
  audience: QuestionAudience; typeId: number | null; departmentId: number | null; label: string; active: boolean;
  questions: QuestionPayload[];
}
/** `QuestionSetDto`. */
export interface QuestionSet extends Omit<QuestionSetPayload, 'questions'> {
  id: number; typeLabel: string | null; departmentLabel: string | null; questions: Question[];
  updatedByName: string | null; updatedAt: string | null;
}

// ── Page Profils (V1.1) ─────────────────────────────────────────────────────
/** `InternProfileRowDto` — an intern whose internship is En cours (`GET /active-profiles`). */
export interface InternProfileRow {
  internId: number; matricule: string; firstName: string; lastName: string; paysId: number | null; paysLabel: string | null;
  departmentLabel: string | null; supervisorName: string | null; internshipId: number; reference: string;
  startDate: string; endDate: string; effectiveEndDate: string;
}
