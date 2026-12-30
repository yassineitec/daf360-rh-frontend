import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, catchError, of } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { EmployeeListItem, PageResponse } from '../models/profile.model';

export interface EmployeeListParams {
  page:          number;
  size:          number;
  search?:       string;
  /** One or several numeric pays_id, comma-separated (`179,64`) — the navbar's flags. */
  pays?:         string;
  /** employee_profiles.payroll_matricule, recherche partielle. */
  matricule?:    string;
  /**
   * Multi-sélection : envoyées en paramètres répétés (`department=a&department=b`), jamais
   * jointes par des virgules — certains libellés en contiennent une.
   */
  department?:   string[];
  grade?:        string[];
  status?:       string[];
  contract?:     string[];
  /** ISO `yyyy-MM-dd`; the backend parses with @DateTimeFormat(ISO.DATE). */
  hireDateFrom?: string;
  hireDateTo?:   string;
  /**
   * Inclut les statuts hors service. Par défaut le backend ne renvoie que les
   * personnes EN service — ACTIVE / ON_LEAVE / ON_MISSION, plus les comptes sans
   * fiche RH — donc sans ce drapeau un partant est introuvable dans la liste.
   *
   * Sans effet quand `status` est renseigné : demander un statut, c'est déjà dire
   * lequel on veut voir.
   */
  includeInactive?: boolean;
  sort?:         string;
}

/**
 * A dropdown entry: `value` is what /employees expects, `label` what we show.
 * Structurally assignable to the lib's `FilterOption`, so these go straight into
 * a `FilterField.options` without mapping — named distinctly to avoid shadowing it.
 */
export interface ProfileFilterOption {
  value: string;
  /** French label. */
  label: string;
  /** English label, display-only — `value` stays the same in both languages. */
  labelEn?: string | null;
}

export interface FilterOptions {
  departments:   ProfileFilterOption[];
  grades:        ProfileFilterOption[];
  pays:          ProfileFilterOption[];
  /** Raw contract_type codes; translated client-side via PROFILES.CONTRACT_TYPE.*. */
  contractTypes: string[];
}

/**
 * `GET /profiles/employees/stats` — counted with the list's criteria (pays, search, filters).
 */
export interface EmployeeStats {
  total:   number;
  /** Hired over the last 3 months, today included. */
  recentHires: number;
  /** Rows with a contract type — CDI + CDD + the others. */
  withContract: number;
  /** Contract of CDI nature (an admin-made type flagged as CDI counts). */
  cdi:     number;
  /** Contract of CDD nature, same rule. */
  cdd:     number;
  /** The three in-service statuses; a profile-less account counts in none of them. */
  active:    number;
  onLeave:   number;
  onMission: number;
}

const EMPTY_OPTIONS: FilterOptions = {
  departments: [], grades: [], pays: [], contractTypes: [],
};

@Injectable({ providedIn: 'root' })
export class ProfileListService {
  private http = inject(HttpClient);
  private base = `${environment.hrApiUrl}/api/hr`;

  getEmployees(params: EmployeeListParams): Observable<PageResponse<EmployeeListItem>> {
    let p = this.filterParams(params)
      .set('page', params.page)
      .set('size', params.size);
    if (params.sort)         p = p.set('sort',         params.sort);
    return this.http.get<PageResponse<EmployeeListItem>>(
      `${this.base}/profiles/employees`, { params: p });
  }

  /**
   * The KPI row — the list's own criteria (pays, search, panel filters), without paging or
   * sort: the cards count the whole filtered result, every page included.
   */
  getStats(params: Omit<EmployeeListParams, 'page' | 'size' | 'sort'>): Observable<EmployeeStats> {
    return this.http.get<EmployeeStats>(`${this.base}/profiles/employees/stats`,
      { params: this.filterParams({ ...params, page: 0, size: 0 }) });
  }

  /** Everything but paging and sort. */
  private filterParams(params: EmployeeListParams): HttpParams {
    let p = new HttpParams();
    if (params.search)       p = p.set('search',       params.search);
    if (params.pays)         p = p.set('pays',         params.pays);
    if (params.matricule)    p = p.set('matricule',    params.matricule);
    for (const v of params.department ?? []) p = p.append('department', v);
    for (const v of params.grade      ?? []) p = p.append('grade',      v);
    for (const v of params.status     ?? []) p = p.append('status',     v);
    for (const v of params.contract   ?? []) p = p.append('contract',   v);
    if (params.hireDateFrom) p = p.set('hireDateFrom', params.hireDateFrom);
    if (params.hireDateTo)   p = p.set('hireDateTo',   params.hireDateTo);
    if (params.includeInactive) p = p.set('includeInactive', true);
    return p;
  }

  getFilterOptions(): Observable<FilterOptions> {
    return this.http.get<FilterOptions>(`${this.base}/profiles/filter-options`).pipe(
      // A dead reference-data call must not take the whole page down — the filter
      // panel just renders with empty dropdowns.
      catchError(() => of(EMPTY_OPTIONS)),
    );
  }
}
