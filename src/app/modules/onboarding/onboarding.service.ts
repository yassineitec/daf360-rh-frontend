import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { HistoryEntry } from '../../shared/history/history.model';
import { OnboardingListItem, OnboardingFormData, OnboardingProfileDto, CompletionResult, OnboardingKpiStats, ItReminderResult } from './onboarding.model';
/** The « Activité » feed's line — a different shape from the « Historique » tab's HistoryEntry. */
import type { HistoryEntry as ActivityEntry } from '../../shared/history/history-table.component';

@Injectable({ providedIn: 'root' })
export class OnboardingService {
  private http = inject(HttpClient);
  private base = `${environment.hrApiUrl}/api/hr/onboarding`;

  /** `pays` : drapeaux de la navbar (`179,64`) ; absent = tout le périmètre du rôle. */
  getKpiStats(pays?: string): Observable<OnboardingKpiStats> {
    return this.http.get<OnboardingKpiStats>(`${this.base}/kpi`, { params: pays ? { paysId: pays } : {} });
  }

  /** `pays` : drapeaux de la navbar (`179,64`) ; absent = tout le périmètre du rôle. */
  getPendingList(pays?: string): Observable<OnboardingListItem[]> {
    return this.http.get<OnboardingListItem[]>(`${this.base}/pending`, { params: pays ? { paysId: pays } : {} });
  }

  /** « Historique » tab — onboarding actions over [from, to] (yyyy-MM-dd; none = 12 months). */
  getHistory(from: string | null, to: string | null, pays?: string): Observable<HistoryEntry[]> {
    let params = new HttpParams();
    if (pays) params = params.set('paysId', pays);   // drapeaux de la navbar (`179,64`)
    if (from) params = params.set('from', from);
    if (to)   params = params.set('to', to);
    return this.http.get<HistoryEntry[]>(`${this.base}/history`, { params });
  }

  /** « Activité » du dossier : candidature, entretiens, offre, dotation IT, dossier RH. */
  getActivity(candidateId: number): Observable<ActivityEntry[]> {
    return this.http.get<ActivityEntry[]>(`${this.base}/${candidateId}/historique`);
  }

  getOnboardingForm(candidateId: number): Observable<OnboardingFormData> {
    return this.http.get<OnboardingFormData>(`${this.base}/${candidateId}/form`);
  }

  saveDraft(candidateId: number, dto: OnboardingProfileDto): Observable<{ candidateId: number; savedAt: string }> {
    return this.http.post<{ candidateId: number; savedAt: string }>(`${this.base}/${candidateId}/draft`, dto);
  }

  /** « Relancer l'IT » on a file locked by the IT gate — once per 24 h per file (429 otherwise). */
  remindIt(candidateId: number): Observable<ItReminderResult> {
    return this.http.post<ItReminderResult>(`${this.base}/${candidateId}/it-reminder`, {});
  }

  completeProfile(candidateId: number, dto: OnboardingProfileDto): Observable<CompletionResult> {
    return this.http.post<CompletionResult>(`${this.base}/${candidateId}/complete`, dto);
  }

  /**
   * Upload the signed contract PDF on the Contrat step.
   *
   * Goes to the candidate, not the profile: the profile does not exist until completion, so
   * the file is staged and the returned {url, name} travel in the draft. Completion turns it
   * into a CONTRACT_SIGNED document on the profile.
   */
  uploadContractDocument(candidateId: number, file: File): Observable<{ url: string; name: string }> {
    const formData = new FormData();
    formData.append('file', file);
    return this.http.post<{ url: string; name: string }>(
      `${this.base}/${candidateId}/contract-document`, formData);
  }

  /**
   * Upload the profile photo to the freshly-created employee profile. Reuses the
   * existing profiles endpoint (POST /api/hr/profiles/{id}/photo) — the profile only
   * exists after completeProfile(), so this is called right after completion.
   */
  uploadPhoto(profileId: number, file: File): Observable<unknown> {
    const formData = new FormData();
    formData.append('file', file);
    return this.http.post(`${environment.hrApiUrl}/api/hr/profiles/${profileId}/photo`, formData);
  }

  /**
   * Upload a document (e.g. the RIB/bank attestation) to the freshly-created profile.
   * Reuses the existing profiles documents endpoint; called after completeProfile().
   */
  uploadDocument(profileId: number, file: File, documentType: string): Observable<unknown> {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('documentType', documentType);
    return this.http.post(`${environment.hrApiUrl}/api/hr/profiles/${profileId}/documents`, formData);
  }
}
