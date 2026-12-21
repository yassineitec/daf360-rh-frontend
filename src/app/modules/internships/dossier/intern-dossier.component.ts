import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, EMPTY, Observable, of, Subscription } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  ActionMenuComponent, ButtonComponent, CardComponent, PageComponent, PageHeaderBadge, PageHeaderComponent,
  DrawerComponent, FormFieldComponent, StatusBadgeComponent, TabsComponent, tabParam,
} from '@khalilrebhiitec/daf360';
import type { ActionMenuItem, BadgeVariant, DrawerConfig, TabItem } from '@khalilrebhiitec/daf360';

import { UserStore } from '../../../core/user.store';
import { NotificationService } from '../../../core/notification.service';
import { ConfirmService } from '../../../core/confirm.service';
import { ConfigurableListService } from '../../../core/lists/configurable-list.service';
import { ListValue } from '../../../core/lists/configurable-list.model';
import { NoticeComponent } from '../../../shared/notice.component';
import { DafModalComponent } from '../../../shared/daf-modal.component';
import { EmptyStateComponent } from '../../../shared/empty-state.component';
import { SectionCardComponent } from '../../../shared/detail/section-card.component';
import { ProfileFieldComponent } from '../../../shared/detail/profile-field.component';
import { HistoryEntry, HistoryTableComponent } from '../../../shared/history/history-table.component';
import { PageGuideComponent } from '../../../shared/guide/page-guide.component';
import { GuideStep } from '../../../shared/guide/page-guide.types';
import { InternshipService } from '../internship.service';
import { InternDocument, InternDossier, Internship } from '../internship.model';
import { archiveNeedsWarning, INTERN_PERMS, internshipActions, InternshipActions } from '../internship-access';
import {
  errorMessage, fullName, initialsOf, localeDate, localeDateTime, localeOf, STAGES_BASE, statusKey, statusVariant,
} from '../internship-display';
import { InternEditModalComponent } from '../form/intern-edit-modal.component';
import { InternshipModalComponent } from '../form/internship-modal.component';
import { InternshipCardAction, InternshipCardComponent } from './internship-card.component';
import { InternshipActionDialogComponent, InternshipDialogMode } from './internship-action-dialog.component';
import { InternDocumentsAccordionComponent } from './intern-documents-accordion.component';
import { DocumentUploadModalComponent } from '../documents/document-upload-modal.component';
import { CloseInternshipDialogComponent } from './close-internship-dialog.component';
import { InternshipMeetingsComponent } from '../meetings/internship-meetings.component';

const GUIDE_STEPS: GuideStep[] = [
  { icon: 'badge', titleKey: 'INTERNSHIPS_GUIDE.DOSSIER.WELCOME.TITLE', textKey: 'INTERNSHIPS_GUIDE.DOSSIER.WELCOME.TEXT' },
  { icon: 'id_card', titleKey: 'INTERNSHIPS_GUIDE.DOSSIER.IDENTITY.TITLE', textKey: 'INTERNSHIPS_GUIDE.DOSSIER.IDENTITY.TEXT', target: 'identity' },
  { icon: 'tab', titleKey: 'INTERNSHIPS_GUIDE.DOSSIER.TABS.TITLE', textKey: 'INTERNSHIPS_GUIDE.DOSSIER.TABS.TEXT', target: 'tabs' },
  { icon: 'work', titleKey: 'INTERNSHIPS_GUIDE.DOSSIER.INTERNSHIPS.TITLE', textKey: 'INTERNSHIPS_GUIDE.DOSSIER.INTERNSHIPS.TEXT' },
  { icon: 'folder_open', titleKey: 'INTERNSHIPS_GUIDE.DOSSIER.DOCUMENTS.TITLE', textKey: 'INTERNSHIPS_GUIDE.DOSSIER.DOCUMENTS.TEXT' },
  { icon: 'history', titleKey: 'INTERNSHIPS_GUIDE.DOSSIER.HISTORY.TITLE', textKey: 'INTERNSHIPS_GUIDE.DOSSIER.HISTORY.TEXT', target: 'activity' },
];

type TabId = 'current' | 'meetings' | 'profile' | 'past' | 'documents';
const TAB_IDS: TabId[] = ['current', 'meetings', 'profile', 'past', 'documents'];

const AREA_BADGE: Record<string, BadgeVariant> = { INTERN: 'primary', INTERNSHIP: 'info' };

/**
 * `/rh/stages/stagiaires/:id` — the intern dossier, laid out like the employee record: a sticky
 * identity card on the left (initials, status, school, supervisor, period, contact, documents
 * checklist count, « Activité » opening the action history drawer, RG6) and lib tabs on the right
 * (?tab=): current internship, personal (A) and academic (B) blocks, past internships (RG1/RG5),
 * documents with the checklist of the expected types (RG7). Header: « Nouveau stage » + ⋮ (Modifier, Archiver).
 * Archiver / Désarchiver, Reprendre / Rouvrir are confirmed in the lib modal (ConfirmService).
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
    PageComponent, PageHeaderComponent, ButtonComponent, ActionMenuComponent, CardComponent, DrawerComponent, StatusBadgeComponent, TabsComponent,
    NoticeComponent, EmptyStateComponent, SectionCardComponent, ProfileFieldComponent,
    HistoryTableComponent, InternshipCardComponent, InternshipActionDialogComponent, InternDocumentsAccordionComponent,
    InternEditModalComponent, InternshipModalComponent, DocumentUploadModalComponent, CloseInternshipDialogComponent,
    TranslatePipe, PageGuideComponent, InternshipMeetingsComponent, RouterLink, DafModalComponent, FormFieldComponent,
  ],
  templateUrl: './intern-dossier.component.html',
})
export class InternDossierComponent implements OnInit {
  readonly guideSteps = GUIDE_STEPS;

  private svc = inject(InternshipService);
  private userStore = inject(UserStore);
  private translate = inject(TranslateService);
  private notify = inject(NotificationService);
  private confirm = inject(ConfirmService);
  private lists = inject(ConfigurableListService);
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
  /** Supprimer un document : RH_DELETE_INTERN_DOCUMENTS, jamais sur un dossier archivé. */
  readonly canDeleteDocs = computed(() =>
    this.userStore.permissions().includes(INTERN_PERMS.DELETE_DOCS) && !!this.dossier() && !this.dossier()!.archived);
  /** Sections de l'onglet Documents = les pièces attendues (checklist). */
  readonly docSections = computed(() => this.checklist().items.map(i => ({ typeId: i.typeId, label: i.label })));
  readonly manageable = computed(() => this.canManage() && !!this.dossier() && !this.dossier()!.archived);

  // ── Dialogs ──────────────────────────────────────────────────────────────
  readonly editingIntern = signal<InternDossier | null>(null);
  readonly internshipModal = signal<{ mode: 'new' | 'edit'; internship: Internship | null } | null>(null);
  readonly dialog = signal<{ mode: InternshipDialogMode; internship: Internship } | null>(null);
  readonly uploading = signal(false);
  /** Document type chosen from the checklist (« Déposer »), null = free choice. */
  readonly uploadType = signal<number | null>(null);
  /** « Clôturer »: the closing dialog (HR questionnaire). */
  readonly closing = signal<Internship | null>(null);
  readonly busy = signal(false);
  readonly docTypes = signal<ListValue[]>([]);

  /** An old `?tab=activity` link opens the « Activité » drawer (the tab became a drawer). */
  readonly activityOpen = signal(new URLSearchParams(window.location.search).get('tab') === 'activity');
  readonly activeTab = tabParam<TabId>(TAB_IDS, 'current');

  readonly activityConfig = computed<DrawerConfig>(() => {
    this.translate.currentLang();
    return {
      title: this.translate.instant('INTERNSHIPS.DOSSIER.ACTIVITY_TITLE'),
      icon: 'history',
      side: 'right',
      width: '760px',
      closeLabel: this.translate.instant('INTERNSHIPS.COMMON.CLOSE'),
      showToggle: false,
    };
  });

  ngOnInit(): void {
    // Shown once: a reload or a back/forward to this entry must not show the banner again.
    if (history.state && 'uploadFailures' in history.state) {
      const { uploadFailures: _shown, ...rest } = history.state as Record<string, unknown>;
      history.replaceState(rest, '');
    }
    this.lists.getListValues('INTERN_DOCUMENT_TYPE').pipe(catchError(() => of([] as ListValue[])))
      .subscribe(v => this.docTypes.set(v));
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

  readonly badges = computed<PageHeaderBadge[]>(() => {
    this.translate.currentLang();
    const d = this.dossier();
    const s = this.current();
    const out: PageHeaderBadge[] = [];
    if (s) out.push({ label: this.translate.instant(statusKey(s.status)), variant: statusVariant(s.status), dot: true });
    if (d?.archived) out.push({ label: this.translate.instant('INTERNSHIPS.COMMON.ARCHIVED_BADGE'), variant: 'neutral', icon: 'inventory_2' });
    return out;
  });

  readonly initials = computed(() => initialsOf(this.name()));

  private label(v: { labelFr: string; labelEn: string }): string {
    return this.translate.currentLang() === 'en' ? (v.labelEn || v.labelFr) : (v.labelFr || v.labelEn);
  }

  readonly identityPills = computed(() => {
    this.translate.currentLang();
    const s = this.current();
    const out: { label: string; variant: BadgeVariant; dot?: boolean }[] = [];
    if (s) out.push({ label: this.translate.instant(statusKey(s.status)), variant: statusVariant(s.status), dot: true });
    if (s?.typeLabel) out.push({ label: s.typeLabel, variant: 'info' });
    if (this.dossier()?.archived) out.push({ label: this.translate.instant('INTERNSHIPS.COMMON.ARCHIVED_BADGE'), variant: 'neutral' });
    return out;
  });

  readonly identityRows = computed(() => {
    this.translate.currentLang();
    const d = this.dossier();
    if (!d) return [];
    const s = this.current();
    const t = (k: string) => this.translate.instant(k);
    return [
      { label: t('INTERNSHIPS.CARD.SUPERVISOR'), value: s?.supervisorName ?? '—' },
      { label: t('INTERNSHIPS.CARD.DEPARTMENT'), value: s?.departmentLabel ?? '—' },
      { label: t('INTERNSHIPS.CARD.PLANNED_PERIOD'), value: s ? `${this.date(s.startDate)} → ${this.date(s.effectiveEndDate || s.endDate)}` : '—' },
    ];
  });

  /** Expected pieces = the active INTERN_DOCUMENT_TYPE values; provided = at least one file of that type. */
  readonly checklist = computed(() => {
    this.translate.currentLang();
    const docs = this.dossier()?.documents ?? [];
    const items = this.docTypes()
      .filter(v => v.isActive !== false)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
      .map(v => ({ typeId: v.id, label: this.label(v), count: docs.filter(d => d.typeId === v.id).length }));
    const done = items.filter(i => i.count > 0).length;
    return { items, done, total: items.length, missing: items.length - done };
  });

  readonly tabs = computed<TabItem[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const d = this.dossier();
    return [
      { id: 'current', label: t('INTERNSHIPS.DOSSIER.TAB_CURRENT'), icon: 'work' },
      { id: 'meetings', label: t('INTERNSHIPS.DOSSIER.TAB_MEETINGS'), icon: 'event_repeat' },
      { id: 'profile', label: t('INTERNSHIPS.DOSSIER.TAB_PROFILE'), icon: 'person' },
      { id: 'past', label: t('INTERNSHIPS.DOSSIER.TAB_PAST'), icon: 'history_edu', count: this.past().length || undefined },
      { id: 'documents', label: t('INTERNSHIPS.DOSSIER.TAB_DOCUMENTS'), icon: 'folder_open', count: d?.documents.length || undefined },
    ];
  });

  readonly headerMenu = computed<ActionMenuItem[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return [
      { id: 'edit', icon: 'edit', label: t('INTERNSHIPS.ACTIONS.EDIT_DOSSIER') },
      { id: 'archive', icon: 'inventory_2', label: t('INTERNSHIPS.ACTIONS.ARCHIVE'), variant: 'danger', disabled: this.busy() },
    ];
  });

  actionsOf(s: Internship): InternshipActions {
    this.userStore.permissions();
    return internshipActions(s, !!this.dossier()?.archived, this.has);
  }

  readonly personalRows = computed(() => {
    this.translate.currentLang();
    const d = this.dossier();
    if (!d) return [];
    const t = (k: string) => this.translate.instant(`INTERNSHIPS.FORM.${k}`);
    return [
      { label: t('PHONE'), value: d.phone, wide: false }, { label: t('ID_NUMBER'), value: d.idNumber ?? '—', wide: false },
      { label: t('EMAIL'), value: d.email, wide: true },
      { label: t('BIRTH_DATE'), value: this.date(d.birthDate), wide: false }, { label: t('PAYS'), value: d.paysName ?? '—', wide: false },
      { label: t('ADDRESS'), value: d.address ?? '—', wide: true },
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
      case 'edit': this.internshipModal.set({ mode: 'edit', internship: s }); break;
      case 'suspend': case 'cancel': case 'endDate': case 'hrAppraisal':
        this.dialog.set({ mode: action, internship: s }); break;
      case 'close': this.closing.set(s); break;
      case 'resume': case 'reopen': void this.runConfirmed(s, action); break;
    }
  }

  /** Reprendre / Rouvrir, after the lib modal's confirmation. */
  private async runConfirmed(s: Internship, kind: 'resume' | 'reopen'): Promise<void> {
    if (this.busy()) return;
    const t = (k: string) => this.translate.instant(k);
    const ok = await this.confirm.ask({
      title: t(kind === 'resume' ? 'INTERNSHIPS.ACTIONS.RESUME' : 'INTERNSHIPS.ACTIONS.REOPEN'),
      message: `${s.reference} — ${t(kind === 'resume' ? 'INTERNSHIPS.ACTIONS.CONFIRM_RESUME' : 'INTERNSHIPS.ACTIONS.CONFIRM_REOPEN')}`,
      confirmLabel: t('INTERNSHIPS.COMMON.YES'),
      cancelLabel: t('INTERNSHIPS.COMMON.NO'),
      icon: kind === 'resume' ? 'play_arrow' : 'lock_open',
    });
    if (!ok || this.busy()) return;
    const call = kind === 'resume' ? this.svc.resume(s.id) : this.svc.reopen(s.id);
    const toast = kind === 'resume' ? 'INTERNSHIPS.TOAST.RESUMED' : 'INTERNSHIPS.TOAST.REOPENED';
    this.busy.set(true);
    call.subscribe({
      next: d => { this.busy.set(false); this.apply(d, toast); },
      // 409 (overlap when reopening / resuming a cancelled one), 422 (transition): server detail.
      error: err => { this.busy.set(false); this.notify.error(errorMessage(err, this.translate)); },
    });
  }

  onHeaderMenu(id: string): void {
    const d = this.dossier();
    if (!d) return;
    if (id === 'edit') this.editingIntern.set(d);
    else if (id === 'archive') void this.toggleArchive();
  }

  upload(typeId: number | null): void {
    this.uploadType.set(typeId);
    this.uploading.set(true);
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

  /** Archive / unarchive after the lib modal's confirmation (warning when the current internship is alive). */
  async toggleArchive(): Promise<void> {
    const d = this.dossier();
    if (!d || this.busy()) return;
    const t = (k: string, p?: object) => this.translate.instant(k, p);
    const status = this.current()?.status;
    const message = d.archived
      ? t('INTERNSHIPS.ACTIONS.CONFIRM_UNARCHIVE')
      : [t('INTERNSHIPS.ACTIONS.CONFIRM_ARCHIVE'),
         archiveNeedsWarning(status) ? t('INTERNSHIPS.ACTIONS.ARCHIVE_WARNING', { status: t(statusKey(status)) }) : '',
         t('INTERNSHIPS.ACTIONS.ARCHIVE_HINT')].filter(Boolean).join(' ');
    const ok = await this.confirm.ask({
      title: t(d.archived ? 'INTERNSHIPS.ACTIONS.UNARCHIVE' : 'INTERNSHIPS.ACTIONS.ARCHIVE'),
      message: `${this.name()} (${d.matricule}) — ${message}`,
      confirmLabel: t('INTERNSHIPS.COMMON.YES'),
      cancelLabel: t('INTERNSHIPS.COMMON.NO'),
      icon: d.archived ? 'unarchive' : 'inventory_2',
    });
    if (!ok || this.busy()) return;
    this.busy.set(true);
    (d.archived ? this.svc.unarchive(d.id) : this.svc.archive(d.id)).subscribe({
      next: x => {
        this.busy.set(false);
        this.apply(x, d.archived ? 'INTERNSHIPS.TOAST.UNARCHIVED' : 'INTERNSHIPS.TOAST.ARCHIVED');
      },
      error: err => { this.busy.set(false); this.notify.error(errorMessage(err, this.translate)); },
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

  // ── Profil collaborateur (V161) ───────────────────────────────────────────
  readonly profileOpen = signal(false);
  readonly profileEmail = signal('');
  readonly profileBusy = signal(false);
  readonly profileError = signal<string | null>(null);
  /** Same shape as the server's check: one @, a dot in the domain, no space. */
  readonly profileEmailValid = computed(() => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.profileEmail().trim()));

  openProfile(): void {
    this.profileEmail.set(''); this.profileError.set(null); this.profileOpen.set(true);
  }

  createProfile(): void {
    const d = this.dossier();
    if (!d || this.profileBusy() || !this.profileEmailValid()) return;
    this.profileBusy.set(true); this.profileError.set(null);
    this.svc.createProfile(d.id, this.profileEmail().trim()).subscribe({
      next: x => {
        this.profileBusy.set(false); this.profileOpen.set(false);
        this.apply(x, 'INTERNSHIPS.PROFILE.CREATED');
      },
      error: err => { this.profileBusy.set(false); this.profileError.set(errorMessage(err, this.translate)); },
    });
  }

  asText(v: unknown): string { return typeof v === 'string' ? v : ''; }
}
