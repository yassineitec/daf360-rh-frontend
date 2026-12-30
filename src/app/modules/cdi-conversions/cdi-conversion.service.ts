import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  CdiConversion, CdiDecisionPayload, SubmitCdiConversionPayload,
} from './cdi-conversion.model';
import { HistoryEntry, XlsxExportRequest } from '../../shared/history/history.model';

@Injectable({ providedIn: 'root' })
export class CdiConversionService {
  private http = inject(HttpClient);
  private base = environment.hrApiUrl;

  /** `todo` = what waits for me (validator / arbiter / RH to convert); else every visible request. */
  /** `pays` : drapeaux de la navbar (`179,64`) ; absent = tout le périmètre du rôle. */
  list(todo: boolean, pays?: string): Observable<CdiConversion[]> {
    return this.http.get<CdiConversion[]>(`${this.base}/api/hr/cdi-conversions`, { params: pays ? { todo, paysId: pays } : { todo } });
  }

  /** « Historique » tab — every step of the visible requests over [from, to] (yyyy-MM-dd; none = 12 months). */
  history(from: string | null, to: string | null, pays?: string): Observable<HistoryEntry[]> {
    const params: Record<string, string> = {};
    if (pays) params['paysId'] = pays;   // drapeaux de la navbar (`179,64`)
    if (from) params['from'] = from;
    if (to)   params['to'] = to;
    return this.http.get<HistoryEntry[]>(`${this.base}/api/hr/cdi-conversions/history`, { params });
  }

  /** Excel file of a tab, built by rh-service from the rows the page shows. */
  exportXlsx(request: XlsxExportRequest): Observable<Blob> {
    return this.http.post(`${this.base}/api/hr/cdi-conversions/export`, request, { responseType: 'blob' });
  }

  get(id: number): Observable<CdiConversion> {
    return this.http.get<CdiConversion>(`${this.base}/api/hr/cdi-conversions/${id}`);
  }

  /** Latest request of a contract, null when there is none (204). */
  latestForContract(contractId: number): Observable<CdiConversion | null> {
    return this.http.get<CdiConversion>(`${this.base}/api/hr/contracts/${contractId}/cdi-conversion`,
      { observe: 'response' }).pipe(map(res => res.body ?? null));
  }

  /**
   * Multipart, one call: the request (JSON part, typed so Spring binds it) and the mandatory
   * evaluation file. No Content-Type header here — the browser sets the multipart boundary.
   */
  submit(contractId: number, payload: SubmitCdiConversionPayload, evaluation: File): Observable<CdiConversion> {
    const form = new FormData();
    form.append('request', new Blob([JSON.stringify(payload)], { type: 'application/json' }));
    form.append('evaluation', evaluation, evaluation.name);
    return this.http.post<CdiConversion>(`${this.base}/api/hr/contracts/${contractId}/cdi-conversion`, form);
  }

  /** The evaluation file as a blob — opened through an object URL, the endpoint needs the auth header. */
  evaluation(id: number): Observable<Blob> {
    return this.http.get(`${this.base}/api/hr/cdi-conversions/${id}/evaluation`, { responseType: 'blob' });
  }

  decide(id: number, payload: CdiDecisionPayload): Observable<CdiConversion> {
    return this.http.post<CdiConversion>(`${this.base}/api/hr/cdi-conversions/${id}/decision`, payload);
  }

  cancel(id: number, comment: string | null): Observable<CdiConversion> {
    return this.http.post<CdiConversion>(`${this.base}/api/hr/cdi-conversions/${id}/cancel`, { comment });
  }
}
