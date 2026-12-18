import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, shareReplay } from 'rxjs';
import { environment } from '../../../environments/environment';
import { MissionExportRequest } from './mission-export';
import {
  CitySuggestion, Mission, MissionCalendarEvent, MissionEligibleEmployee, MissionFilter, MissionPayload,
  MissionPaysOption, PostponeMissionPayload, SaveMissionExpensesPayload,
} from './mission.model';

/**
 * One service for the three RH screens — Gestion des missions, Historique, Frais des
 * missions. They act on the same rows through the same controller (`/api/hr/missions`).
 * The server re-checks every permission and the perimeter: out of perimeter → 404,
 * missing action right → 403, invalid transition → 422, locked expenses → 409.
 */
@Injectable({ providedIn: 'root' })
export class MissionService {
  private http = inject(HttpClient);
  private base = `${environment.hrApiUrl}/api/hr/missions`;

  private pays$?: Observable<MissionPaysOption[]>;

  // ── Gestion des missions ───────────────────────────────────────────────────
  /** Active employees of the caller's country scope (RH_CREATE_MISSION or RH_EDIT_MISSION). */
  eligibleEmployees(): Observable<MissionEligibleEmployee[]> {
    return this.http.get<MissionEligibleEmployee[]>(`${this.base}/eligible-employees`);
  }

  list(f: MissionFilter = {}): Observable<Mission[]> {
    return this.http.get<Mission[]>(this.base, { params: toParams(f) });
  }

  calendar(f: MissionFilter & { from: string; to: string }): Observable<MissionCalendarEvent[]> {
    return this.http.get<MissionCalendarEvent[]>(`${this.base}/calendar`, { params: toParams(f) });
  }

  get(id: number): Observable<Mission> {
    return this.http.get<Mission>(`${this.base}/${id}`);
  }

  create(payload: MissionPayload): Observable<Mission> {
    return this.http.post<Mission>(this.base, payload);
  }

  update(id: number, payload: MissionPayload): Observable<Mission> {
    return this.http.put<Mission>(`${this.base}/${id}`, payload);
  }

  validate(id: number): Observable<Mission> {
    return this.http.post<Mission>(`${this.base}/${id}/validate`, {});
  }

  /** `MissionDecisionRequest` — the reason travels as `notes`. */
  refuse(id: number, notes: string): Observable<Mission> {
    return this.http.post<Mission>(`${this.base}/${id}/refuse`, { notes });
  }

  /** Excel file of what a missions screen shows (rows built by `missionExportRequest`). */
  exportXlsx(request: MissionExportRequest): Observable<Blob> {
    return this.http.post(`${this.base}/export`, request, { responseType: 'blob' });
  }

  postpone(id: number, payload: PostponeMissionPayload): Observable<Mission> {
    return this.http.post<Mission>(`${this.base}/${id}/postpone`, payload);
  }

  // ── Frais des missions ─────────────────────────────────────────────────────
  /** VALIDATED / COMPLETED missions of the scope. `pays` = navbar flags (`179,64`). */
  expenses(pays?: string): Observable<Mission[]> {
    return this.http.get<Mission[]>(`${this.base}/expenses`, { params: toParams({ paysId: pays }) });
  }

  /** The whole set of lines, every time: a line without id is created, a missing one deleted. */
  saveExpenses(id: number, payload: SaveMissionExpensesPayload): Observable<Mission> {
    return this.http.put<Mission>(`${this.base}/${id}/expenses`, payload);
  }

  submitExpenses(id: number): Observable<Mission> {
    return this.http.post<Mission>(`${this.base}/${id}/expenses/submit`, {});
  }

  uploadAttachment(id: number, lineId: number, file: File): Observable<Mission> {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<Mission>(`${this.base}/${id}/expenses/lines/${lineId}/attachment`, body);
  }

  /**
   * The receipt's bytes. Fetched through HttpClient (not a plain `<a href>`) so the
   * interceptor adds the token; the caller opens it with `URL.createObjectURL`.
   */
  attachment(id: number, lineId: number): Observable<Blob> {
    return this.http.get(`${this.base}/${id}/expenses/lines/${lineId}/attachment`, { responseType: 'blob' });
  }

  // ── Référentiel ────────────────────────────────────────────────────────────
  /**
   * « Ville de destination » suggestions: cities of `country` (ISO alpha-2) matching `q`.
   * The server proxies the maps provider and answers [] when it is off or failing.
   */
  citySuggestions(country: string, q: string): Observable<CitySuggestion[]> {
    return this.http.get<CitySuggestion[]>(`${this.base}/cities`, { params: { country, q } });
  }


  /** The group's pays — destination picker and labels. Fetched once per session. */
  paysOptions(): Observable<MissionPaysOption[]> {
    this.pays$ ??= this.http.get<MissionPaysOption[]>(`${environment.hrApiUrl}/api/hr/ref/pays`)
      .pipe(shareReplay({ bufferSize: 1, refCount: false }));
    return this.pays$;
  }
}

/**
 * Empty values are dropped; `paysId` (`179,64`) and `status` are repeated params, which is
 * what Spring binds to a `List`.
 */
export function toParams(f: MissionFilter): HttpParams {
  let p = new HttpParams();
  if (f.paysId) {
    for (const id of f.paysId.split(',').map(s => s.trim()).filter(Boolean)) p = p.append('paysId', id);
  }
  if (f.employeeId) p = p.set('employeeId', String(f.employeeId));
  if (f.scope) p = p.set('scope', f.scope);
  if (f.from) p = p.set('from', f.from);
  if (f.to) p = p.set('to', f.to);
  for (const s of f.status ?? []) p = p.append('status', s);
  return p;
}
