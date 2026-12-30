import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { catchError, Observable, of, shareReplay } from 'rxjs';

import { environment } from '../../../environments/environment';
import {
  AddMeetingPayload, AnswerPayload, CreateInternPayload, DocumentFilter, InternDocument, InternDossier, InternFilter,
  InternIdentityPayload, InternListRow, InternProfileRow, InternshipDashboard, InternshipMeeting, InternshipPayload,
  InternshipQuestionnaires, InternshipSettings, InternshipSettingsUpdate, TeamsTestResult, PaysOption, PlanMeetingsPayload, PlanningFilter, PlanningItem, PlanningMeeting,
  Questionnaire, QuestionSet, QuestionSetPayload, SupervisorOption,
} from './internship.model';

/**
 * One service for the « Stages » screens (`/api/hr/internships`, InternshipController).
 * The server re-checks every right and the country scope: out of scope → 404, missing
 * right → 403, invalid transition → 422, archived dossier / overlapping period → 409.
 * Every write on a dossier answers with the whole `InternDossier`.
 */
@Injectable({ providedIn: 'root' })
export class InternshipService {
  private http = inject(HttpClient);
  private base = `${environment.hrApiUrl}/api/hr/internships`;

  // ── Stagiaires ─────────────────────────────────────────────────────────────
  list(f: InternFilter = {}): Observable<InternListRow[]> {
    return this.http.get<InternListRow[]>(`${this.base}/interns`, { params: toParams(f) });
  }

  get(id: number): Observable<InternDossier> {
    return this.http.get<InternDossier>(`${this.base}/interns/${id}`);
  }

  create(p: CreateInternPayload): Observable<InternDossier> {
    return this.http.post<InternDossier>(`${this.base}/interns`, p);
  }

  updateIntern(id: number, p: InternIdentityPayload): Observable<InternDossier> {
    return this.http.put<InternDossier>(`${this.base}/interns/${id}`, p);
  }

  addInternship(internId: number, p: InternshipPayload): Observable<InternDossier> {
    return this.http.post<InternDossier>(`${this.base}/interns/${internId}/internships`, p);
  }

  archive(id: number): Observable<InternDossier> {
    return this.http.post<InternDossier>(`${this.base}/interns/${id}/archive`, {});
  }

  /** « Créer son profil » (V161): account + employee record + « Stage conventionné » contract. */
  createProfile(id: number, email: string): Observable<InternDossier> {
    return this.http.post<InternDossier>(`${this.base}/interns/${id}/profile`, { email });
  }

  unarchive(id: number): Observable<InternDossier> {
    return this.http.post<InternDossier>(`${this.base}/interns/${id}/unarchive`, {});
  }

  // ── Stages ─────────────────────────────────────────────────────────────────
  updateInternship(id: number, p: InternshipPayload): Observable<InternDossier> {
    return this.http.put<InternDossier>(`${this.base}/internships/${id}`, p);
  }

  suspend(id: number, reason: string): Observable<InternDossier> {
    return this.http.post<InternDossier>(`${this.base}/internships/${id}/suspend`, { reason });
  }

  cancel(id: number, reason: string): Observable<InternDossier> {
    return this.http.post<InternDossier>(`${this.base}/internships/${id}/cancel`, { reason });
  }

  resume(id: number): Observable<InternDossier> {
    return this.http.post<InternDossier>(`${this.base}/internships/${id}/resume`, {});
  }

  /** V1.1: the answers of the applicable HR questionnaire (required ones checked by the server). */
  close(id: number, answers: AnswerPayload[] = []): Observable<InternDossier> {
    return this.http.post<InternDossier>(`${this.base}/internships/${id}/close`, { answers });
  }

  reopen(id: number): Observable<InternDossier> {
    return this.http.post<InternDossier>(`${this.base}/internships/${id}/reopen`, {});
  }

  /** `null` clears the actual end date (the planned one applies again). */
  setActualEndDate(id: number, date: string | null): Observable<InternDossier> {
    return this.http.put<InternDossier>(`${this.base}/internships/${id}/actual-end-date`, { date });
  }

  setHrAppraisal(id: number, text: string | null): Observable<InternDossier> {
    return this.http.put<InternDossier>(`${this.base}/internships/${id}/hr-appraisal`, { text });
  }

  // ── Documents ──────────────────────────────────────────────────────────────
  documents(f: DocumentFilter = {}): Observable<InternDocument[]> {
    let p = paysParams(f.paysId);
    for (const id of f.typeIds ?? []) p = p.append('typeId', String(id));
    for (const id of f.internIds ?? []) p = p.append('internId', String(id));
    for (const id of f.internshipIds ?? []) p = p.append('internshipId', String(id));
    if (f.q?.trim()) p = p.set('q', f.q.trim());
    return this.http.get<InternDocument[]>(`${this.base}/documents`, { params: p });
  }

  upload(internId: number, file: File, typeId: number, internshipId?: number | null): Observable<InternDocument> {
    const body = new FormData();
    body.append('file', file);
    body.append('typeId', String(typeId));
    if (internshipId) body.append('internshipId', String(internshipId));
    return this.http.post<InternDocument>(`${this.base}/interns/${internId}/documents`, body);
  }

  /**
   * The file's bytes, through HttpClient so the interceptor adds the token; the caller opens
   * it with `URL.createObjectURL` (see `openBlob`).
   */
  documentBlob(docId: number, download: boolean): Observable<Blob> {
    return this.http.get(`${this.base}/documents/${docId}`, {
      params: download ? { download: 'true' } : {}, responseType: 'blob',
    });
  }

  deleteDocument(docId: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/documents/${docId}`);
  }

  // ── Réunions de suivi (V1.1) — every write answers with the internship's whole list ──
  meetings(internshipId: number): Observable<InternshipMeeting[]> {
    return this.http.get<InternshipMeeting[]>(`${this.base}/internships/${internshipId}/meetings`);
  }

  planMeetings(internshipId: number, p: PlanMeetingsPayload): Observable<InternshipMeeting[]> {
    return this.http.post<InternshipMeeting[]>(`${this.base}/internships/${internshipId}/meetings/plan`, p);
  }

  addMeeting(internshipId: number, p: AddMeetingPayload): Observable<InternshipMeeting[]> {
    return this.http.post<InternshipMeeting[]>(`${this.base}/internships/${internshipId}/meetings`, p);
  }

  cancelMeeting(meetingId: number, reason: string | null): Observable<InternshipMeeting[]> {
    return this.http.post<InternshipMeeting[]>(`${this.base}/meetings/${meetingId}/cancel`, { reason });
  }

  /** « Compte rendu (PDF) » of a meeting's PV (V160) — same template as a candidate's interview PV. */
  meetingPvPdf(meetingId: number): Observable<Blob> {
    return this.http.get(`${this.base}/meetings/${meetingId}/pv/pdf`, { responseType: 'blob' });
  }

  /** Report d'UNE réunion par le RH (mêmes règles que l'encadrant ; l'encadrant est prévenu). */
  postponeMeeting(meetingId: number, startAt: string, reason: string): Observable<InternshipMeeting[]> {
    return this.http.post<InternshipMeeting[]>(`${this.base}/meetings/${meetingId}/postpone`, { startAt, reason });
  }

  resyncMeeting(meetingId: number): Observable<InternshipMeeting[]> {
    return this.http.post<InternshipMeeting[]>(`${this.base}/meetings/${meetingId}/resync`, {});
  }

  // ── Questionnaires (V1.1) ──
  questionnaires(internshipId: number): Observable<InternshipQuestionnaires> {
    return this.http.get<InternshipQuestionnaires>(`${this.base}/internships/${internshipId}/questionnaires`);
  }

  /** The HR questionnaire applicable to the internship (RH_MANAGE_INTERNS). */
  hrQuestionnaire(internshipId: number): Observable<Questionnaire> {
    return this.http.get<Questionnaire>(`${this.base}/internships/${internshipId}/hr-questionnaire`);
  }

  questionSets(): Observable<QuestionSet[]> {
    return this.http.get<QuestionSet[]>(`${this.base}/question-sets`);
  }

  createQuestionSet(p: QuestionSetPayload): Observable<QuestionSet> {
    return this.http.post<QuestionSet>(`${this.base}/question-sets`, p);
  }

  updateQuestionSet(id: number, p: QuestionSetPayload): Observable<QuestionSet> {
    return this.http.put<QuestionSet>(`${this.base}/question-sets/${id}`, p);
  }

  deleteQuestionSet(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/question-sets/${id}`);
  }

  // ── Page Profils (V1.1) ──
  /**
   * Interns whose internship is En cours. `department` = the label (same filter as the Profils
   * page); `pays` = navbar flags (`179,64`), sent as repeated `pays` params.
   */
  activeProfiles(f: { search?: string; department?: string; pays?: string }): Observable<InternProfileRow[]> {
    let p = new HttpParams();
    if (f.search?.trim()) p = p.set('search', f.search.trim());
    if (f.department?.trim()) p = p.set('department', f.department.trim());
    for (const id of (f.pays ?? '').split(',').map(s => s.trim()).filter(Boolean)) p = p.append('pays', id);
    return this.http.get<InternProfileRow[]>(`${this.base}/active-profiles`, { params: p });
  }

  // ── Planning, tableau de bord ──────────────────────────────────────────────
  planning(f: PlanningFilter = {}): Observable<PlanningItem[]> {
    return this.http.get<PlanningItem[]>(`${this.base}/planning`, { params: toParams(f) });
  }

  /** Calendar of the planning: follow-up meetings of the filtered internships on [from, to] (62 days at most). */
  planningMeetings(f: PlanningFilter): Observable<PlanningMeeting[]> {
    return this.http.get<PlanningMeeting[]>(`${this.base}/planning/meetings`, { params: toParams(f) });
  }

  dashboard(pays?: string): Observable<InternshipDashboard> {
    return this.http.get<InternshipDashboard>(`${this.base}/dashboard`, { params: paysParams(pays) });
  }

  // ── Référentiel, paramètres ────────────────────────────────────────────────
  /**
   * Active employees eligible as supervisor. `paysId` = the intern's country (forms: the
   * supervisor must be an employee OF that country); omitted = the caller's whole scope
   * (list filter only).
   */
  supervisors(paysId?: number | null): Observable<SupervisorOption[]> {
    return this.http.get<SupervisorOption[]>(`${this.base}/supervisors`, { params: paysId ? { paysId: String(paysId) } : {} });
  }

  /** Countries proposable at creation, with their stipend currency (RH_MANAGE_INTERNS). */
  paysOptions(): Observable<PaysOption[]> {
    return this.http.get<PaysOption[]>(`${this.base}/pays-options`);
  }

  private refPays$?: Observable<{ id: number; frenchLabel: string | null }[]>;

  /**
   * The group's countries (`/api/hr/ref/pays`, same source as the missions), fetched once —
   * names the country in filter labels. Open to every user, unlike `/pays-options` (MANAGE).
   */
  refPays(): Observable<{ id: number; frenchLabel: string | null }[]> {
    this.refPays$ ??= this.http.get<{ id: number; frenchLabel: string | null }[]>(`${environment.hrApiUrl}/api/hr/ref/pays`)
      .pipe(catchError(() => of([])), shareReplay({ bufferSize: 1, refCount: false }));
    return this.refPays$;
  }

  settings(): Observable<InternshipSettings> {
    return this.http.get<InternshipSettings>(`${this.base}/settings`);
  }

  saveSettings(s: InternshipSettingsUpdate): Observable<InternshipSettings> {
    return this.http.put<InternshipSettings>(`${this.base}/settings`, s);
  }

  /** Teste Microsoft Graph avec la boîte de l'utilisateur connecté (rien n'est créé). */
  testTeams(): Observable<TeamsTestResult> {
    return this.http.post<TeamsTestResult>(`${this.base}/settings/teams/test`, {});
  }

  /** Repousse vers Outlook / Teams les réunions à venir sans événement ; renvoie leur nombre. */
  resyncTeams(): Observable<{ count: number }> {
    return this.http.post<{ count: number }>(`${this.base}/settings/teams/resync`, {});
  }
}

function paysParams(pays: string | undefined): HttpParams {
  let p = new HttpParams();
  for (const id of (pays ?? '').split(',').map(s => s.trim()).filter(Boolean)) p = p.append('paysId', id);
  return p;
}

/**
 * Empty values are dropped; `paysId` (`179,64`) and `status` are repeated params (Spring
 * binds them to a `List`); `archived` is sent only when true. Type, département, encadrant :
 * paramètres répétés aussi (`typeId=3&typeId=7`), lus un par un par le contrôleur.
 */
export function toParams(f: InternFilter): HttpParams {
  let p = paysParams(f.paysId);
  if (f.q?.trim()) p = p.set('q', f.q.trim());
  for (const id of f.typeIds ?? []) p = p.append('typeId', String(id));
  for (const id of f.departmentIds ?? []) p = p.append('departmentId', String(id));
  for (const id of f.supervisorIds ?? []) p = p.append('supervisorId', String(id));
  for (const s of f.status ?? []) p = p.append('status', s);
  if (f.from) p = p.set('from', f.from);
  if (f.to) p = p.set('to', f.to);
  if (f.archived) p = p.set('archived', 'true');
  return p;
}

/**
 * Opens a blob in a tab opened beforehand (popup blockers allow `window.open` only inside
 * the click), or saves it under `fileName`. The object URL is revoked after 60 s.
 */
export function openBlob(blob: Blob, fileName: string, tab: Window | null, download: boolean): void {
  const url = URL.createObjectURL(blob);
  if (!download && tab) {
    tab.location.href = url;
  } else {
    tab?.close();
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
