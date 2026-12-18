import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { EMPTY, Observable, Subscription } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  ButtonComponent, PageComponent, PageHeaderBadge, PageHeaderComponent,
} from '@khalilrebhiitec/daf360';
import type { BadgeVariant, BreadcrumbItem } from '@khalilrebhiitec/daf360';

import { UserStore } from '../../../core/user.store';
import { NotificationService } from '../../../core/notification.service';
import { SectionCardComponent } from '../../../shared/detail/section-card.component';
import { ProfileFieldComponent } from '../../../shared/detail/profile-field.component';
import { HistoryEntry, HistoryTableComponent } from '../../../shared/history/history-table.component';
import { PageGuideComponent } from '../../../shared/guide/page-guide.component';
import { GuideStep } from '../../../shared/guide/page-guide.types';
import { InternshipService } from '../internship.service';
import { InternDocument, InternDossier, Internship } from '../internship.model';
import { archiveNeedsWarning, INTERN_PERMS, internshipActions, InternshipActions } from '../internship-access';
import {
  errorMessage, fullName, localeDate, localeDateTime, localeOf, STAGES_BASE, statusKey, statusVariant,
} from '../internship-display';
import { InternEditModalComponent } from '../form/intern-edit-modal.component';
import { InternshipModalComponent } from '../form/internship-modal.component';
import { InternshipCardAction, InternshipCardComponent } from './internship-card.component';
import { InternshipActionDialogComponent, InternshipDialogMode } from './internship-action-dialog.component';
import { InternDocumentsPanelComponent } from './intern-documents-panel.component';
import { DocumentUploadModalComponent } from '../documents/document-upload-modal.component';
import { CloseInternshipDialogComponent } from './close-internship-dialog.component';

const GUIDE_STEPS: GuideStep[] = [
  { icon: 'badge', titleKey: 'INTERNSHIPS_GUIDE.DOSSIER.WELCOME.TITLE', textKey: 'INTERNSHIPS_GUIDE.DOSSIER.WELCOME.TEXT' },
  { icon: 'work', titleKey: 'INTERNSHIPS_GUIDE.DOSSIER.INTERNSHIPS.TITLE', textKey: 'INTERNSHIPS_GUIDE.DOSSIER.INTERNSHIPS.TEXT', target: 'internships' },
  { icon: 'folder_open', titleKey: 'INTERNSHIPS_GUIDE.DOSSIER.DOCUMENTS.TITLE', textKey: 'INTERNSHIPS_GUIDE.DOSSIER.DOCUMENTS.TEXT', target: 'documents' },
  { icon: 'history', titleKey: 'INTERNSHIPS_GUIDE.DOSSIER.HISTORY.TITLE', textKey: 'INTERNSHIPS_GUIDE.DOSSIER.HISTORY.TEXT', target: 'history' },
];

const AREA_BADGE: Record<string, BadgeVariant> = { INTERN: 'primary', INTERNSHIP: 'info' };

/**
 * `/rh/stages/stagiaires/:id` — the intern dossier: personal (A) and academic (B) blocks,
 * every internship (current first, the others folded under « Historique des stages »,
 * RG1/RG5) with their actions, the documents (RG7) and the action history (RG6).
 *
 * Every write answers with the whole dossier, which replaces the shown one. An archived
 * dossier is read-only — only « Désarchiver » remains (design decision 8).
 *
 * V1.1: « Clôturer » opens the closing dialog (HR questionnaire); coming from the creation
 * form, a banner lists the files whose upload failed (navigation state `uploadFailures`).
 */
@Component({
  selector: 'rh-intern-dossier',
  standalone: true,
  imports: [
    PageComponent, PageHeaderComponent, ButtonComponent, SectionCardComponent, ProfileFieldComponent,
    HistoryTableComponent, InternshipCardComponent, InternshipActionDialogComponent, InternDocumentsPanelComponent,
    InternEditModalComponent, InternshipModalComponent, DocumentUploadModalComponent, CloseInternshipDialogComponent,
    TranslatePipe, PageGuideComponent,
  ],
  templateUrl: './intern-dossier.component.html',
})
export class InternDossierComponent implements OnInit {
  readonly guideSteps = GUIDE_STEPS;

  private svc = inject(InternshipService);
  private userStore = inject(UserStore);
  private translate = inject(TranslateService);
  private notify = inject(NotificationService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  readonly dossier = signal<InternDossier | null>(null);
  /** Files of the creation form not uploaded (V1.1 §2) — read once from the navigation state. */
  readonly uploadFailures = signal<string[]>(
    (this.router.currentNavigation()?.extras.state?.['uploadFailures'] as string[] | undefined) ?? []);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

  readonly has = (code: string) => this.userStore.hasPermission(code);
  readonly canManage = computed(() => this.userStore.permissions().includes(INTERN_PERMS.MANAGE));
  readonly manageable = computed(() => this.canManage() && !!this.dossier() && !this.dossier()!.archived);

  // ── Dialogs ──────────────────────────────────────────────────────────────
  readonly editingIntern = signal<InternDossier | null>(null);
  readonly internshipModal = signal<{ mode: 'new' | 'edit'; internship: Internship | null } | null>(null);
  readonly dialog = signal<{ mode: InternshipDialogMode; internship: Internship } | null>(null);
  readonly uploading = signal(false);
  /** Inline confirmations: on an internship card, or on the archive button. */
  readonly cardConfirm = signal<{ id: number; kind: 'resume' | 'reopen' } | null>(null);
  /** « Clôturer »: the closing dialog (HR questionnaire). */
  readonly closing = signal<Internship | null>(null);
  readonly archiveConfirm = signal(false);
  readonly busy = signal(false);
  readonly showPast = signal(false);

  ngOnInit(): void {
    // Shown once: a reload or a back/forward to this entry must not show the banner again.
    if (history.state && 'uploadFailures' in history.state) {
      const { uploadFailures: _shown, ...rest } = history.state as Record<string, unknown>;
      history.replaceState(rest, '');
    }
    this.route.paramMap.subscribe(p => {
      const id = Number(p.get('id'));
      this.load(id);
    });
  }

  private loadSub?: Subscription;

  /** A newer dossier (route param change) cancels the request of the previous one. */
  private load(id: number): void {
    this.loading.set(true);
    this.error.set(null);
    this.loadSub?.unsubscribe();
    this.loadSub = this.svc.get(id).subscribe({
      next: d => { this.dossier.set(d); this.loading.set(false); },
      error: err => { this.error.set(errorMessage(err, this.translate)); this.loading.set(false); },
    });
  }

  reload(): void {
    const d = this.dossier();
    if (!d) return;
    this.loadSub?.unsubscribe();
    this.loadSub = this.svc.get(d.id).subscribe({ next: x => this.dossier.set(x), error: () => undefined });
  }

  // ── Projections ──────────────────────────────────────────────────────────
  private readonly locale = computed(() => localeOf(this.translate.currentLang()));
  date(iso: string | null): string { return localeDate(iso, this.locale()); }
  dateTime(iso: string | null): string { return localeDateTime(iso, this.locale()); }

  readonly name = computed(() => {
    const d = this.dossier();
    return d ? fullName(d.firstName, d.lastName) : '';
  });
  readonly current = computed(() => this.dossier()?.internships[0] ?? null);
  readonly past = computed(() => this.dossier()?.internships.slice(1) ?? []);

  readonly subtitle = computed(() => {
    this.translate.currentLang();
    const d = this.dossier();
    return d ? this.translate.instant('INTERNSHIPS.DOSSIER.SUBTITLE', { matricule: d.matricule, pays: d.paysName ?? '—' }) : '';
  });

  readonly breadcrumbs = computed<BreadcrumbItem[]>(() => {
    this.translate.currentLang();
    return [
      { label: this.translate.instant('NAV.INTERNSHIPS_LIST'), link: [STAGES_BASE, 'stagiaires'] },
      { label: this.dossier()?.matricule ?? '…' },
    ];
  });

  readonly badges = computed<PageHeaderBadge[]>(() => {
    this.translate.currentLang();
    const d = this.dossier();
    const s = this.current();
    const out: PageHeaderBadge[] = [];
    if (s) out.push({ label: this.translate.instant(statusKey(s.status)), variant: statusVariant(s.status), dot: true });
    if (d?.archived) out.push({ label: this.translate.instant('INTERNSHIPS.COMMON.ARCHIVED_BADGE'), variant: 'neutral', icon: 'inventory_2' });
    return out;
  });

  readonly archiveWarning = computed(() => archiveNeedsWarning(this.current()?.status));

  actionsOf(s: Internship): InternshipActions {
    this.userStore.permissions();
    return internshipActions(s, !!this.dossier()?.archived, this.has);
  }

  readonly archivedSet = computed<ReadonlySet<number>>(() => {
    const d = this.dossier();
    return d?.archived ? new Set([d.id]) : new Set();
  });

  readonly personalRows = computed(() => {
    this.translate.currentLang();
    const d = this.dossier();
    if (!d) return [];
    const t = (k: string) => this.translate.instant(`INTERNSHIPS.FORM.${k}`);
    return [
      { label: t('LAST_NAME'), value: d.lastName }, { label: t('FIRST_NAME'), value: d.firstName },
      { label: t('PHONE'), value: d.phone }, { label: t('EMAIL'), value: d.email },
      { label: t('ID_NUMBER'), value: d.idNumber ?? '—' }, { label: t('BIRTH_DATE'), value: this.date(d.birthDate) },
      { label: t('ADDRESS'), value: d.address ?? '—' }, { label: t('PAYS'), value: d.paysName ?? '—' },
    ];
  });

  readonly academicRows = computed(() => {
    this.translate.currentLang();
    const d = this.dossier();
    if (!d) return [];
    const t = (k: string) => this.translate.instant(`INTERNSHIPS.FORM.${k}`);
    return [
      { label: t('SCHOOL'), value: d.schoolName ?? '—' }, { label: t('SPECIALTY'), value: d.specialty },
      { label: t('STUDY_LEVEL'), value: d.studyLevelLabel ?? '—' }, { label: t('ACADEMIC_YEAR'), value: d.academicYear },
    ];
  });

  readonly feed = computed<HistoryEntry[]>(() => (this.dossier()?.history ?? []).map(h => ({
    id: String(h.id),
    category: h.internshipId ? 'INTERNSHIP' : 'INTERN',
    eventType: h.event,
    performedAt: h.createdAt,
    userId: h.actorUserId,
    userName: h.actorName,
    reference: h.internshipReference,
    comment: h.details,
    changes: [],
  })));
  readonly areaBadges = AREA_BADGE;
  readonly areaOrder = ['INTERN', 'INTERNSHIP'];
  readonly noExport = (): Observable<Blob> => EMPTY;

  // ── Handlers ─────────────────────────────────────────────────────────────
  private apply(d: InternDossier, toastKey: string): void {
    this.dossier.set(d);
    this.notify.success(this.translate.instant(toastKey));
  }

  onCard(s: Internship, action: InternshipCardAction): void {
    switch (action) {
      case 'edit': this.cardConfirm.set(null); this.internshipModal.set({ mode: 'edit', internship: s }); break;
      case 'suspend': case 'cancel': case 'endDate': case 'hrAppraisal':
        this.cardConfirm.set(null); this.dialog.set({ mode: action, internship: s }); break;
      case 'close': this.cardConfirm.set(null); this.closing.set(s); break;
      case 'resume': case 'reopen': this.cardConfirm.set({ id: s.id, kind: action }); break;
      case 'cancel-confirm': this.cardConfirm.set(null); break;
      case 'confirm': this.runConfirmed(s); break;
    }
  }

  private runConfirmed(s: Internship): void {
    const c = this.cardConfirm();
    if (!c || c.id !== s.id || this.busy()) return;
    const call = c.kind === 'resume' ? this.svc.resume(s.id) : this.svc.reopen(s.id);
    const toast = { resume: 'INTERNSHIPS.TOAST.RESUMED', reopen: 'INTERNSHIPS.TOAST.REOPENED' }[c.kind];
    this.busy.set(true);
    call.subscribe({
      next: d => { this.busy.set(false); this.cardConfirm.set(null); this.apply(d, toast); },
      // 409 (overlap when reopening / resuming a cancelled one), 422 (transition): server detail.
      error: err => { this.busy.set(false); this.cardConfirm.set(null); this.notify.error(errorMessage(err, this.translate)); },
    });
  }

  /** The closing dialog already toasted. */
  onClosed(d: InternDossier): void {
    this.closing.set(null);
    this.dossier.set(d);
  }

  onDialogDone(d: InternDossier): void {
    const mode = this.dialog()?.mode;
    this.dialog.set(null);
    const toast = {
      suspend: 'INTERNSHIPS.TOAST.SUSPENDED', cancel: 'INTERNSHIPS.TOAST.CANCELLED',
      endDate: 'INTERNSHIPS.TOAST.END_DATE_SAVED', hrAppraisal: 'INTERNSHIPS.TOAST.HR_APPRAISAL_SAVED',
    }[mode ?? 'endDate'];
    this.apply(d, toast);
  }

  onInternshipSaved(d: InternDossier): void {
    const mode = this.internshipModal()?.mode;
    this.internshipModal.set(null);
    this.apply(d, mode === 'new' ? 'INTERNSHIPS.TOAST.INTERNSHIP_ADDED' : 'INTERNSHIPS.TOAST.INTERNSHIP_SAVED');
  }

  onInternSaved(d: InternDossier): void {
    this.editingIntern.set(null);
    this.apply(d, 'INTERNSHIPS.TOAST.INTERN_SAVED');
  }

  toggleArchive(): void {
    const d = this.dossier();
    if (!d || this.busy()) return;
    this.busy.set(true);
    (d.archived ? this.svc.unarchive(d.id) : this.svc.archive(d.id)).subscribe({
      next: x => {
        this.busy.set(false);
        this.archiveConfirm.set(false);
        this.apply(x, d.archived ? 'INTERNSHIPS.TOAST.UNARCHIVED' : 'INTERNSHIPS.TOAST.ARCHIVED');
      },
      error: err => { this.busy.set(false); this.archiveConfirm.set(false); this.notify.error(errorMessage(err, this.translate)); },
    });
  }

  onUploaded(_doc: InternDocument): void {
    this.uploading.set(false);
    this.notify.success(this.translate.instant('INTERNSHIPS.TOAST.DOC_ADDED'));
    this.reload();
  }

  back(): void {
    void this.router.navigate([STAGES_BASE, 'stagiaires']);
  }
}
