import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuditLog } from '../models/audit.model';
import { Page } from '../models/page.model';

@Injectable({ providedIn: 'root' })
export class AuditService {
  private base = `${environment.hrApiUrl}/audit`;

  constructor(private http: HttpClient) {}

  logs(page = 0, size = 30, filters: AuditLogFilters = {}): Observable<Page<AuditLog>> {
    let params = new HttpParams().set('page', page).set('size', size);
    if (filters.q)      params = params.set('q', filters.q);
    if (filters.from)   params = params.set('from', filters.from);
    if (filters.to)     params = params.set('to', filters.to);
    if (filters.source) params = params.set('source', filters.source);
    if (filters.actor)  params = params.set('actor', filters.actor);
    for (const a of filters.actions ?? [])     params = params.append('actions', a);
    for (const e of filters.entityTypes ?? []) params = params.append('entityTypes', e);
    return this.http.get<Page<AuditLog>>(`${this.base}/logs`, { params });
  }

  /** The values the filter selects offer: every element, actor and event action ever logged. */
  facets(): Observable<AuditFacets> {
    return this.http.get<AuditFacets>(`${this.base}/logs/facets`);
  }
}

/** Server-side filters of GET /audit/logs — every one optional; dates are ISO `yyyy-MM-dd`. */
export interface AuditLogFilters {
  q?: string;
  from?: string;
  to?: string;
  source?: string;
  actor?: string;
  actions?: string[];
  entityTypes?: string[];
}

export interface AuditFacets {
  entityTypes: string[];
  actors: string[];
  eventActions: string[];
}

/** `actor` value the backend reads as « no user » (scheduled job, ad-hoc SQL). */
export const AUDIT_SYSTEM_ACTOR = '__SYSTEM__';
