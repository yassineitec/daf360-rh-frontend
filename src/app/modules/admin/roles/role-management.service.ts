import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of } from 'rxjs';
import { tap } from 'rxjs/operators';
import { environment } from '../../../../environments/environment';
import {
  RoleListItem,
  RoleOption,
  RoleUserItem,
  PaysOption,
  PermissionGroup,
  CreateRoleRequest,
  UpdateRoleRequest,
} from './role.model';

@Injectable({ providedIn: 'root' })
export class RoleManagementService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.hrApiUrl}/api/hr/admin`;

  private catalogCache: PermissionGroup[] | null = null;
  private paysCache: PaysOption[] | null = null;

  getRoles(): Observable<RoleListItem[]> {
    return this.http.get<RoleListItem[]>(`${this.base}/roles`);
  }

  /**
   * GET /roles/options — id, names and user count only: the role PICKERS of other admin
   * screens (régimes, offboarding validator, leave types, new account). Readable by their own
   * codes; the full list above needs a role-administration code (review RH-050).
   */
  getRoleOptions(): Observable<RoleOption[]> {
    return this.http.get<RoleOption[]>(`${this.base}/roles/options`);
  }

  updateAllPermissions(roleId: number, codes: string[]): Observable<void> {
    return this.http.patch<void>(
      `${this.base}/roles/${roleId}/permissions`,
      { permissions: codes },
    );
  }

  createRole(dto: CreateRoleRequest): Observable<RoleListItem> {
    return this.http.post<RoleListItem>(`${this.base}/roles`, dto);
  }

  updateRole(id: number, dto: UpdateRoleRequest): Observable<RoleListItem> {
    return this.http.patch<RoleListItem>(`${this.base}/roles/${id}`, dto);
  }

  deleteRole(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/roles/${id}`);
  }

  addPermission(roleId: number, code: string): Observable<void> {
    return this.http.post<void>(
      `${this.base}/roles/${roleId}/permissions/${encodeURIComponent(code)}`,
      null,
    );
  }

  removePermission(roleId: number, code: string): Observable<void> {
    return this.http.delete<void>(
      `${this.base}/roles/${roleId}/permissions/${encodeURIComponent(code)}`,
    );
  }

  // ── User management ──────────────────────────────────────────────────────

  getRoleUsers(roleId: number): Observable<RoleUserItem[]> {
    return this.http.get<RoleUserItem[]>(`${this.base}/roles/${roleId}/users`);
  }

  searchUsersForRole(roleId: number, q: string): Observable<RoleUserItem[]> {
    return this.http.get<RoleUserItem[]>(
      `${this.base}/roles/${roleId}/users/search`, { params: { q } }
    );
  }

  assignUserToRole(roleId: number, userId: number): Observable<void> {
    return this.http.post<void>(`${this.base}/roles/${roleId}/users/${userId}`, null);
  }

  removeUserFromRole(roleId: number, userId: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/roles/${roleId}/users/${userId}`);
  }

  /** Full replacement of a role's country list (LIST mode only — see PaysScopeMode). */
  replacePaysScope(roleId: number, paysIds: number[]): Observable<RoleListItem> {
    return this.http.put<RoleListItem>(`${this.base}/roles/${roleId}/pays-scope`, paysIds);
  }

  /**
   * Countries for the scope picker. Served by the reference controller, not the admin one,
   * so the URL deliberately does not use `this.base`.
   */
  getPaysOptions(): Observable<PaysOption[]> {
    if (this.paysCache) {
      return of(this.paysCache);
    }
    return this.http
      .get<PaysOption[]>(`${environment.hrApiUrl}/api/hr/ref/pays`)
      .pipe(tap(data => (this.paysCache = data)));
  }

  getPermissionCatalog(): Observable<PermissionGroup[]> {
    if (this.catalogCache) {
      return of(this.catalogCache);
    }
    return this.http
      .get<PermissionGroup[]>(`${this.base}/permissions/catalog`)
      .pipe(tap(data => (this.catalogCache = data)));
  }
}
