import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import {
  CandidateFilter, CandidateListItem, CandidateListQuery, CandidateDetail,
  CreateCandidateRequest, UpdateCandidateRequest,
  CandidateStats, CandidateDashboardStats, CandidateHistoryItem, PageResponse,
  HireCandidateRequest,
  HireCandidateResponse,
  CandidateAccess,
} from './candidate.model';

@Injectable({ providedIn: 'root' })
export class CandidateService {
  private http = inject(HttpClient);
  private base = `${environment.hrApiUrl}/api/hr/candidates`;

  list(filter: CandidateFilter = {}): Observable<CandidateListItem[]> {
    let params = new HttpParams();
    if (filter.paysId)  params = params.set('paysId',  filter.paysId);
    if (filter.status)  params = params.set('status',  filter.status);
    if (filter.search)  params = params.set('search',  filter.search);
    return this.http.get<CandidateListItem[]>(this.base, { params });
  }

  getById(id: number): Observable<CandidateDetail> {
    return this.http.get<CandidateDetail>(`${this.base}/${id}`);
  }

  create(dto: CreateCandidateRequest): Observable<CandidateDetail> {
    return this.http.post<CandidateDetail>(this.base, dto);
  }

  update(id: number, dto: UpdateCandidateRequest): Observable<CandidateDetail> {
    return this.http.put<CandidateDetail>(`${this.base}/${id}`, dto);
  }

  accept(id: number): Observable<CandidateDetail> {
    return this.http.post<CandidateDetail>(`${this.base}/${id}/accept`, {});
  }

  reject(id: number, reason: string): Observable<CandidateDetail> {
    return this.http.post<CandidateDetail>(
      `${this.base}/${id}/reject`,
      { rejectionReason: reason }
    );
  }

  /** Upload a CV file (PDF/DOC/DOCX, max 10 MB). */
  uploadCv(id: number, file: File): Observable<CandidateDetail> {
    const form = new FormData();
    form.append('file', file);
    return this.http.post<CandidateDetail>(`${this.base}/${id}/cv`, form);
  }

  /** Returns the URL to download the CV — used as href or in window.open(). */
  cvDownloadUrl(id: number): string {
    return `${this.base}/${id}/cv`;
  }

  /**
   * The CV file itself, through HttpClient so the auth interceptor adds the rh Bearer
   * token — a plain link or window.open carries only the portal cookie, which this
   * endpoint does not accept. Used by the profile tab's preview and by Télécharger.
   */
  getCvBlob(id: number): Observable<Blob> {
    return this.http.get(`${this.base}/${id}/cv`, { responseType: 'blob' });
  }

  /** May the caller open this candidate — with RH rights, or as an interviewer (V132)? */
  getAccess(id: number): Observable<CandidateAccess> {
    return this.http.get<CandidateAccess>(`${this.base}/${id}/access`);
  }

  getCandidates(filter: CandidateListQuery): Observable<PageResponse<CandidateListItem>> {
    let p = new HttpParams();
    if (filter.paysId)          p = p.set('paysId',  filter.paysId);
    if (filter.stage)           p = p.set('stage',   filter.stage);
    if (filter.search)          p = p.set('search',  filter.search);
    // Multi-sélection : un paramètre répété par valeur, jamais joint par des virgules.
    for (const v of [filter.status, ...(filter.statuses ?? [])]) if (v) p = p.append('status', v);
    for (const v of [filter.departmentId, ...(filter.departmentIds ?? [])]) if (v) p = p.append('departmentId', v);
    for (const v of [filter.demandId, ...(filter.demandIds ?? [])]) if (v) p = p.append('demandId', v);
    if (filter.spontaneous)     p = p.set('spontaneous', true);
    if (filter.createdFrom)     p = p.set('createdFrom', filter.createdFrom);
    if (filter.createdTo)       p = p.set('createdTo',   filter.createdTo);
    if (filter.sort)            p = p.set('sort',    filter.sort);
    if (filter.page != null)    p = p.set('page',    filter.page);
    if (filter.size != null)    p = p.set('size',    filter.size);
    return this.http.get<PageResponse<CandidateListItem>>(this.base, { params: p });
  }

  /**
   * Candidate funnel counts. Each is a `totalElements`-only page probe against
   * the paginated list endpoint (which supports `status` + tenant scoping).
   * The old `from`/`to` "this month" probe was dropped — the backend list
   * endpoint (CandidateController#list) does not accept date params, so it was
   * silently ignored and returned the all-time HIRED count anyway.
   */
  getStats(paysId?: number | string): Observable<CandidateStats> {
    const count = (status?: string) => {
      let params = new HttpParams().set('page', 0).set('size', 1);
      if (status) params = params.set('status', status);
      if (paysId) params = params.set('paysId', paysId);
      return this.http.get<PageResponse<CandidateListItem>>(this.base, { params })
        .pipe(map(r => r.totalElements ?? 0), catchError(() => of(0)));
    };
    return forkJoin({
      total:    count(),
      pending:  count('PENDING'),
      accepted: count('ACCEPTED'),
      hired:    count('HIRED'),
    }).pipe(catchError(() => of({ total: 0, pending: 0, accepted: 0, hired: 0 })));
  }

  /** KPI-row metrics for the /candidates dashboard (total/growth, avg delay, urgent positions). */
  /** `pays` : drapeaux de la navbar (`179,64`) ; absent = tout le périmètre du rôle. */
  getDashboardStats(pays?: string): Observable<CandidateDashboardStats> {
    return this.http.get<CandidateDashboardStats>(`${this.base}/stats/dashboard`, { params: pays ? { paysId: pays } : {} }).pipe(
      catchError(() => of({
        totalCandidates: 0, monthGrowthPct: null,
        avgRecruitmentDays: null, avgRecruitmentDaysDelta: null, urgentPositions: 0,
      } as CandidateDashboardStats)),
    );
  }

  /** « Activité » de la fiche : tout le parcours, au format du fil partagé. */
  getActivity(candidateId: number): Observable<import('../../shared/history/history-table.component').HistoryEntry[]> {
    return this.http.get<import('../../shared/history/history-table.component').HistoryEntry[]>(
      this.base + '/' + candidateId + '/activite');
  }

  /** One candidate's history. Errors swallowed to [] — the rail and the drawer must never block. */
  getHistory(candidateId: number): Observable<CandidateHistoryItem[]> {
    return this.http.get<CandidateHistoryItem[]>(this.base + '/' + candidateId + '/history')
      .pipe(catchError(() => of([])));
  }

  /**
   * « Historique » tab of /rh/candidates — every candidate of the user's entities over
   * [from, to] (yyyy-MM-dd, both included; none = the last 12 months). Errors kept: the tab
   * says when the history could not be loaded.
   */
  getGlobalHistory(from?: string | null, to?: string | null, pays?: string): Observable<CandidateHistoryItem[]> {
    let params = new HttpParams();
    if (pays) params = params.set('paysId', pays);   // drapeaux de la navbar (`179,64`)
    if (from) params = params.set('from', from);
    if (to)   params = params.set('to', to);
    return this.http.get<CandidateHistoryItem[]>(this.base + '/history', { params });
  }

  hireCandidate(id: number, dto: HireCandidateRequest): Observable<HireCandidateResponse> {
    return this.http.post<HireCandidateResponse>(`${this.base}/${id}/hire`, dto);
  }
}
