import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  EmployeeRequest, GeneratedDocument, PageResponse,
  RequestCounts, RequestDecision, RequestFilter, RequestStatus, RequestType,
} from './models/request.model';

@Injectable({ providedIn: 'root' })
export class RequestsService {
  private http = inject(HttpClient);
  private base  = `${environment.hrApiUrl}/api/hr`;

  // ── Catalog ───────────────────────────────────────────────────────────────
  listTypes(paysId: number): Observable<RequestType[]> {
    return this.http.get<RequestType[]>(`${this.base}/request-types`, {
      params: { paysId },
    });
  }

  // ── Employee requests ─────────────────────────────────────────────────────
  listRequests(filter: RequestFilter = {}): Observable<PageResponse<EmployeeRequest>> {
    let params = new HttpParams();
    if (filter.profileId != null) params = params.set('profileId', filter.profileId);
    if (filter.status)            params = params.set('status',    filter.status);
    if (filter.typeId   != null)  params = params.set('typeId',    filter.typeId);
    if (filter.paysId   != null)  params = params.set('paysId',    filter.paysId);
    params = this.panelParams(params, filter);
    if (filter.sort)              params = params.set('sort',      filter.sort);
    if (filter.page     != null)  params = params.set('page',      filter.page);
    if (filter.size     != null)  params = params.set('size',      filter.size ?? 20);
    return this.http.get<PageResponse<EmployeeRequest>>(`${this.base}/requests`, { params });
  }

  /** Cartes KPI des écrans RH : comptées par le serveur sur toutes les demandes filtrées. */
  countRequests(filter: RequestFilter = {}): Observable<RequestCounts> {
    let params = new HttpParams();
    if (filter.status)            params = params.set('status',    filter.status);
    if (filter.typeId   != null)  params = params.set('typeId',    filter.typeId);
    if (filter.paysId   != null)  params = params.set('paysId',    filter.paysId);
    params = this.panelParams(params, filter);
    return this.http.get<RequestCounts>(`${this.base}/requests/counts`, { params });
  }

  private panelParams(params: HttpParams, f: RequestFilter): HttpParams {
    if (f.open)                  params = params.set('open', true);
    if (f.decided)               params = params.set('decided', true);
    // Choix multiples : paramètres répétés (jamais joints par des virgules).
    for (const s of f.statuses ?? []) params = params.append('statuses', s);
    for (const id of f.typeIds ?? []) params = params.append('typeId', id);
    const q = f.search?.trim();
    if (q)                       params = params.set('search', q);
    if (f.urgency)               params = params.set('urgency', f.urgency);
    if (f.submittedFrom)         params = params.set('submittedFrom', f.submittedFrom);
    if (f.submittedBefore)       params = params.set('submittedBefore', f.submittedBefore);
    if (f.decidedFrom)           params = params.set('decidedFrom', f.decidedFrom);
    if (f.decidedBefore)         params = params.set('decidedBefore', f.decidedBefore);
    return params;
  }

  getRequest(id: number): Observable<EmployeeRequest> {
    return this.http.get<EmployeeRequest>(`${this.base}/requests/${id}`);
  }

  /** « Activité » de la demande : dépôt, traitement, validations, documents. */
  getActivity(id: number): Observable<import('../../shared/history/history-table.component').HistoryEntry[]> {
    return this.http.get<import('../../shared/history/history-table.component').HistoryEntry[]>(
      `${this.base}/requests/${id}/historique`);
  }

  /** « Mise à jour photo de profil »: the picture the employee proposes (rh-service, 2026-12-14). */
  pendingPhoto(id: number): Observable<Blob> {
    return this.http.get(`${this.base}/requests/${id}/pending-photo`, { responseType: 'blob' });
  }

  /** Submit a new request for a profile. Attachment is sent via FormData when present. */
  submitRequest(profileId: number, typeId: number, comment: string, file?: File | null): Observable<EmployeeRequest> {
    if (file) {
      const fd = new FormData();
      fd.append('file', file);
      // Backend /api/hr/requests/{profileId} expects body with typeId
      // We encode extra fields as query params to avoid multipart complexity
      const params = new HttpParams()
        .set('typeId', typeId)
        .set('comment', comment);
      return this.http.post<EmployeeRequest>(`${this.base}/requests/${profileId}`, fd, { params });
    }
    return this.http.post<EmployeeRequest>(`${this.base}/requests/${profileId}`, { typeId, comment });
  }

  cancelRequest(id: number, profileId: number): Observable<EmployeeRequest> {
    return this.http.post<EmployeeRequest>(`${this.base}/requests/${id}/cancel`, null, {
      params: { profileId },
    });
  }

  // ── Officer processing ────────────────────────────────────────────────────
  /** « Prendre en charge », or take over a colleague's request. */
  takeCharge(id: number): Observable<EmployeeRequest> {
    return this.http.post<EmployeeRequest>(`${this.base}/requests/${id}/take-charge`, null);
  }

  /** Accept (does the work and closes) or refuse; `file` = the PDF handed to the employee. */
  processRequest(id: number, decision: RequestDecision, file?: File | null): Observable<EmployeeRequest> {
    const url = `${this.base}/requests/${id}/process`;
    if (!file) return this.http.post<EmployeeRequest>(url, decision);
    const fd = new FormData();
    fd.append('decision', new Blob([JSON.stringify(decision)], { type: 'application/json' }));
    fd.append('file', file, file.name);
    return this.http.post<EmployeeRequest>(url, fd);
  }

  /** The PDF as accepting would generate it — nothing is saved. */
  previewDocument(id: number, lang: 'fr' | 'en'): Observable<Blob> {
    return this.http.get(`${this.base}/requests/${id}/document/preview`, { params: { lang }, responseType: 'blob' });
  }

  documentFile(id: number, documentId: number): Observable<Blob> {
    return this.http.get(`${this.base}/requests/${id}/document/${documentId}/file`, { responseType: 'blob' });
  }

  // ── Documents ─────────────────────────────────────────────────────────────
  listDocuments(requestId: number): Observable<GeneratedDocument[]> {
    return this.http.get<GeneratedDocument[]>(`${this.base}/requests/${requestId}/document`);
  }

}
