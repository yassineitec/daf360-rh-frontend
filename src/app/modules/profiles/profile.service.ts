import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { HistoryEntry, HistoryExportRow } from '../../shared/history/history-table.component';
import {
  DocumentMetadataRequest,
  DocumentTypeOption,
  EmployeeDocument,
  EmployeeListItem,
  EmployeeProfile,
  LifecycleTransitionDto,
  PageResponse,
  ProfileCreateDto,
  ProfileFilter,
  ProfileSummary,
  ProfileUpdateDto,
  RegimeAssignmentDto,
  RemoteDocument,
  WorkingTimeRegime,
} from './models/profile.model';

@Injectable({ providedIn: 'root' })
export class ProfileService {
  private http = inject(HttpClient);
  private base  = `${environment.hrApiUrl}/api/hr`;

  // ── Historique des modifications (onglet de la fiche) ───────────────────

  /** Every change to the profile: creation, field edits (before / after + reason), name, photo, lifecycle. */
  getProfileHistory(id: number): Observable<HistoryEntry[]> {
    return this.http.get<HistoryEntry[]>(`${this.base}/profiles/${id}/historique`);
  }

  /** Excel of the tab — the rows on screen, labels already translated. */
  exportProfileHistory(id: number, rows: HistoryExportRow[], lang: string): Observable<Blob> {
    return this.http.post(`${this.base}/profiles/${id}/historique/export.xlsx`, { rows },
      { params: new HttpParams().set('lang', lang), responseType: 'blob' });
  }

  // ── Profile CRUD ─────────────────────────────────────────────────────────

  list(filter: ProfileFilter = {}): Observable<PageResponse<ProfileSummary>> {
    let params = new HttpParams();
    if (filter.pays)      params = params.set('pays',      filter.pays);
    if (filter.status)    params = params.set('status',    filter.status);
    if (filter.department) params = params.set('department', filter.department);
    if (filter.grade)     params = params.set('grade',     filter.grade);
    if (filter.contract)  params = params.set('contract',  filter.contract);
    if (filter.search)    params = params.set('search',    filter.search);
    // Ces trois-là étaient perdus en route : l'écran les construisait, `ProfileFilter` ne
    // les déclarait pas, et le contrôleur ne les acceptait pas. Régler une période
    // d'embauche ne filtrait donc rien, sans le moindre signe à l'écran.
    if (filter.hireDateFrom) params = params.set('hireDateFrom', filter.hireDateFrom);
    if (filter.hireDateTo)   params = params.set('hireDateTo',   filter.hireDateTo);
    if (filter.includeInactive) params = params.set('includeInactive', true);
    if (filter.page != null) params = params.set('page',  filter.page);
    if (filter.size != null) params = params.set('size',  filter.size ?? 20);
    return this.http.get<PageResponse<ProfileSummary>>(`${this.base}/profiles`, { params });
  }

  getById(id: number): Observable<EmployeeProfile> {
    return this.http.get<EmployeeProfile>(`${this.base}/profiles/${id}`);
  }

  create(dto: ProfileCreateDto): Observable<EmployeeProfile> {
    return this.http.post<EmployeeProfile>(`${this.base}/profiles`, dto);
  }

  update(id: number, dto: ProfileUpdateDto): Observable<EmployeeProfile> {
    return this.http.patch<EmployeeProfile>(`${this.base}/profiles/${id}`, dto);
  }

  /**
   * POST /api/hr/profiles/{id}/lifecycle
   * Enforces state machine — backend returns 422 if transition is invalid.
   */
  transition(id: number, dto: LifecycleTransitionDto): Observable<EmployeeProfile> {
    return this.http.post<EmployeeProfile>(`${this.base}/profiles/${id}/lifecycle`, dto);
  }

  /** Soft-archive + pseudonymise PII. */
  archive(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/profiles/${id}`);
  }

  // ── Documents ────────────────────────────────────────────────────────────

  listDocuments(profileId: number): Observable<EmployeeDocument[]> {
    return this.http.get<EmployeeDocument[]>(`${this.base}/profiles/${profileId}/documents`);
  }

  /**
   * The document types this employee's COUNTRY accepts, with their labels.
   *
   * Scoped to the profile, not global: the vocabulary lives in `document_types` (V87) keyed by
   * `(pays_id, code)`, because CNSS is Tunisian and Egypt has no equivalent. Offering a global
   * list would let the form propose a type the upload then rejects.
   *
   * Labels come from the DB rather than `PROFILES.DOC_TYPES.*` — that is what makes adding a
   * type a database row instead of a frontend release.
   */
  listDocumentTypes(profileId: number): Observable<DocumentTypeOption[]> {
    return this.http.get<DocumentTypeOption[]>(
      `${this.base}/profiles/${profileId}/documents/types`,
    );
  }

  /** The corbeille — soft-deleted rows, so the dossier can show what was withdrawn. */
  listDeletedDocuments(profileId: number): Observable<EmployeeDocument[]> {
    return this.http.get<EmployeeDocument[]>(
      `${this.base}/profiles/${profileId}/documents/deleted`);
  }

  /**
   * Uploads a document. This was commented out, which is why the Documents tab's drop zone
   * accepted a file and silently discarded it — the endpoint existed the whole time.
   */
  uploadDocument(
    profileId: number,
    file: File,
    documentType: string,
    meta: { expirationDate?: string | null; notes?: string | null } = {},
  ): Observable<EmployeeDocument> {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('documentType', documentType);
    // Omitted rather than sent empty: a blank string fails @DateTimeFormat parsing server-side.
    if (meta.expirationDate) fd.append('expirationDate', meta.expirationDate);
    if (meta.notes)          fd.append('notes', meta.notes);
    return this.http.post<EmployeeDocument>(
      `${this.base}/profiles/${profileId}/documents`, fd);
  }

  /**
   * Fetches the bytes as a blob. `fileUrl` is a path on the service's disk and the upload
   * directory is not served statically, so this endpoint is the only way to open a document.
   */
  downloadDocument(profileId: number, docId: number): Observable<Blob> {
    return this.http.get(
      `${this.base}/profiles/${profileId}/documents/${docId}/download`,
      { responseType: 'blob' });
  }

  /**
   * What is really in the employee's SharePoint folder for one type.
   *
   * Per type, and called on expand rather than on load: this is a Microsoft Graph round trip
   * behind the scenes, and listing every configured folder when the tab opens is how a page
   * earns a 429.
   */
  listRemoteDocuments(profileId: number, type: string): Observable<RemoteDocument[]> {
    return this.http.get<RemoteDocument[]>(
      `${this.base}/profiles/${profileId}/documents/remote`, { params: { type } });
  }

  /**
   * Bytes for a file that exists only in SharePoint.
   *
   * Sends a TYPE and a NAME — never a path. The folder is derived server-side from the profile
   * and the type, because this reaches a site holding every employee's contracts and identity
   * documents and a client-supplied path would be a traversal hole over exactly that.
   */
  downloadRemoteDocument(profileId: number, type: string, name: string): Observable<Blob> {
    return this.http.get(
      `${this.base}/profiles/${profileId}/documents/remote/download`,
      { params: { type, name }, responseType: 'blob' });
  }

  updateDocument(profileId: number, docId: number,
                 req: DocumentMetadataRequest): Observable<EmployeeDocument> {
    return this.http.patch<EmployeeDocument>(
      `${this.base}/profiles/${profileId}/documents/${docId}`, req);
  }

  /** Soft delete: the row and the file stay, the document leaves the dossier. */
  deleteDocument(profileId: number, docId: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/profiles/${profileId}/documents/${docId}`);
  }

  restoreDocument(profileId: number, docId: number): Observable<EmployeeDocument> {
    return this.http.post<EmployeeDocument>(
      `${this.base}/profiles/${profileId}/documents/${docId}/restore`, {});
  }

  verifyDocument(profileId: number, docId: number, status: 'VERIFIED' | 'REJECTED'): Observable<EmployeeDocument> {
    return this.http.patch<EmployeeDocument>(
      `${this.base}/profiles/${profileId}/documents/${docId}/verify`,
      null,
      { params: { status } }
    );
  }

  // ── Working time regimes ─────────────────────────────────────────────────

  listRegimes(paysId: number): Observable<WorkingTimeRegime[]> {
    return this.http.get<WorkingTimeRegime[]>(`${this.base}/regimes`, {
      params: { paysId },
    });
  }

  assignRegime(profileId: number, dto: RegimeAssignmentDto): Observable<void> {
    return this.http.post<void>(`${this.base}/profiles/${profileId}/regime`, dto);
  }

  // ── All-employees list (includes users without a profile) ────────────────

  listAllEmployees(
    filter: ProfileFilter,
    page: number,
    size: number,
  ): Observable<{ content: EmployeeListItem[]; totalElements: number; totalPages: number }> {
    const params: Record<string, string | number> = { page, size };
    if (filter.search) params['search'] = filter.search;
    // `pays`, le nom que lit /profiles/employees — `paysId` y était ignoré. Un ou plusieurs
    // pays_id : `179,64`.
    if (filter.pays)   params['pays'] = filter.pays;
    if (filter.status) params['status'] = filter.status;
    return this.http.get<{ content: EmployeeListItem[]; totalElements: number; totalPages: number }>(
      `${this.base}/profiles/employees`,
      { params },
    );
  }

  /**
   * GET /api/hr/profiles/employees/{userId} — one directory row, by user id.
   *
   * The only read that answers for a user with NO employee profile, which is exactly who
   * `/rh/profiles/user/:userId` is opened for: the full profile endpoint has nothing to
   * return for them, and the admin users API is gated on `GET_USERS`, which a reader of
   * the directory is not required to hold. 404 when the user is unknown or out of scope.
   */
  getEmployeeByUserId(userId: number): Observable<EmployeeListItem> {
    return this.http.get<EmployeeListItem>(`${this.base}/profiles/employees/${userId}`);
  }

  /** PATCH /api/hr/profiles/users/{userId} — update lightweight user fields */
  updateUserFields(userId: number, body: Record<string, unknown>): Observable<void> {
    return this.http.patch<void>(`${this.base}/profiles/users/${userId}`, body);
  }

  /** GET /api/hr/profiles/next-employee-id?paysId=X — auto-generate next employee ID */
  nextEmployeeId(paysId: number): Observable<{ employeeId: string }> {
    return this.http.get<{ employeeId: string }>(
      `${this.base}/profiles/next-employee-id`,
      { params: { paysId: paysId.toString() } },
    );
  }

  // ── Photo ────────────────────────────────────────────────────────────────

  uploadPhoto(profileId: number, file: File): Observable<EmployeeProfile> {
    const formData = new FormData();
    formData.append('file', file);
    return this.http.post<EmployeeProfile>(
      `${this.base}/profiles/${profileId}/photo`, formData
    );
  }

  /**
   * @deprecated Use `profilePhotoUrl(profileId, photoUrl)` from
   * `shared/utils/avatar.utils`. Prefixing the stored path with
   * `environment.hrApiUrl` makes the `<img>` cross-origin in dev, so it carries
   * no Authorization header and 401s — the profile detail page showed the gender
   * avatar instead of the real photo for exactly this reason. Currently unused.
   */
  photoUrl(photoPath: string | null): string | null {
    if (!photoPath) return null;
    // photo_url is stored as "/api/hr/profiles/{id}/photo" — prefix with API base
    if (photoPath.startsWith('/api/')) return environment.hrApiUrl + photoPath;
    return photoPath;
  }
}
