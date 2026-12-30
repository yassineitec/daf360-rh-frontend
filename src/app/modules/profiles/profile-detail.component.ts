import { DepartureReasonLabelService } from '../offboarding/departure-reason-labels.service';
import { Component, OnInit, computed, effect, inject, signal, TemplateRef, untracked, viewChild } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, forkJoin, of } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

import {
  BreadcrumbItem,
  ButtonComponent,
  DrawerComponent,
  type DrawerConfig,
  CheckboxComponent,
  FileUploadComponent,
  FormFieldComponent,
  ModalService,
  MultiDatePickerComponent,
  PageComponent,
  PageHeaderBadge,
  PageHeaderComponent,
  PermissionService,
  StatusBadgeComponent,
  TabItem,
  TabsComponent,
  type ModalRef,
  type SelectOption,
  type UploadedFile,
  tabParam,
} from '@khalilrebhiitec/daf360';

import { ProfileService } from './profile.service';
import { SENSITIVE_DOCUMENT_TYPES, canReadSection, type ProfileSection } from './profile-access';
import {
  DOCUMENT_TYPE_CODES,
  DocumentTypeOption,
  RemoteDocument,
  EmployeeDocument,
  EmployeeProfile,
  ProfileDocumentRow,
  LifecycleStatus,
  LIFECYCLE_TRANSITIONS,
  LIFECYCLE_LABELS,
  ProfileUpdateDto,
} from './models/profile.model';
import { statusBadge } from '../../shared/status-badge.utils';
import { genderOptions } from '../../shared/utils/gender.utils';
import { profilePhotoUrlFresh } from '../../shared/utils/avatar.utils';
import { splitPersonName } from '../../shared/utils/person-name.utils';
import { UserStore } from '../../core/user.store';
import { NotificationService } from '../../core/notification.service';
import { PdfDownloadService, GeneratedDocumentResponse } from '../../core/pdf/pdf-download.service';
import { RegimeService } from '../admin/regimes/regime.service';
import { EmployeeRegimeAssignment, ResolvedRegimeDto } from '../admin/regimes/regime.model';
import { RefDataService } from '../../core/ref/ref-data.service';
import { RefDataItem } from '../../core/ref/ref-data.model';
import { ContractHistoryService } from './contract-history/contract-history.service';
import { ContractHistoryDto } from './contract-history/contract-history.model';
import { ConfigurableListService } from '../../core/lists/configurable-list.service';
import { ListValue } from '../../core/lists/configurable-list.model';
import { contractLabel } from './profile-labels';
import { ContractLifecycleService } from './lifecycle/contract-lifecycle.service';
import {
  ContractListDto, ContractDetailDto, ContractTransitionHistoryDto,
  ContractDecisionOptions, ContractDecisionOption, ContractDecisionAction,
  ContractProcessActionCode, ContractProcessOption,
} from './lifecycle/contract-lifecycle.model';
import { HolidayScopeService } from '../admin/holiday-scope.service';
import { NewContractFormComponent } from './lifecycle/new-contract-form.component';
import { DocumentEditFormComponent } from './documents/document-edit-form.component';
import { ItAssetService } from './it-assets/it-asset.service';
import { ItAssetAssignmentDto } from './it-assets/it-asset.model';
import { AssetAssignFormComponent } from './it-assets/asset-assign-form.component';
import { AssetReturnFormComponent } from './it-assets/asset-return-form.component';
import { ConfirmService } from '../../core/confirm.service';
import { OffboardingService } from '../offboarding/offboarding.service';
import { DepartureReason } from '../offboarding/models/offboarding.model';

import { IdentityCardComponent, IdentityPill } from './detail-sections/identity-card.component';
import { EmploymentSectionComponent } from './detail-sections/employment-section.component';
import { PositionSectionComponent } from './detail-sections/position-section.component';
import { RegimeSectionComponent } from './detail-sections/regime-section.component';
import { ContactSectionComponent } from './detail-sections/contact-section.component';
import { EmergencySectionComponent } from './detail-sections/emergency-section.component';
import { BankingSectionComponent } from './detail-sections/banking-section.component';
import { LifecycleSectionComponent } from './detail-sections/lifecycle-section.component';
import { DocumentsSectionComponent } from './detail-sections/documents-section.component';
import { ItAssetsSectionComponent } from './detail-sections/it-assets-section.component';
import { DocumentsDrawerComponent } from './detail-sections/documents-drawer.component';
import { RemunerationSectionComponent } from './detail-sections/remuneration-section.component';
import { DocumentHistorySectionComponent } from './detail-sections/document-history-section.component';
import { ProfileHistorySectionComponent } from './detail-sections/profile-history-section.component';
import { fmtDate, fromDate, toDate } from './detail-sections/field-bridges';
import { CdiConversionService } from '../cdi-conversions/cdi-conversion.service';
import {
  CDI_PAGE_PERMISSIONS, CDI_PERMISSIONS, CdiConversion, SubmitCdiConversionForm, isAwaitingConversion,
} from '../cdi-conversions/cdi-conversion.model';
import { CdiConversionRequestModalComponent } from '../cdi-conversions/cdi-conversion-request-modal.component';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';

/**
 * One per section of the original page, minus Identité — the design keeps that
 * one permanently on screen in the left card rather than behind a tab.
 */
type TabId =
  | 'emploi' | 'contact' | 'bancaire'
  // One 'Contrats' tab, not two. 'contrats' (lifecycle) and 'historique' (the manual
  // historique_contrat log) were separate tabs showing two unrelated notions of "contract";
  // they are merged under 'historique' so the lifecycle actions — New contract, which is the
  // only way to change an employee's frozen préavis, plus trial validation / CDD renewal /
  // CDI conversion — stay reachable from one place.
  | 'historique'
  // The whole SharePoint dossier, every tree (rh-document-history-section). Sensitive-only.
  | 'docs-history'
  // The IT equipment ledger (it_asset_assignments, V76) — what the employee holds and
  // what they held before. Not part of 'documents': it is inventory, not paperwork.
  | 'materiel' | 'documents'
  // Payroll-backed configuration (country, contract type, benefits, current net salary) —
  // lives in daf360-payroll-service, not this service's own ProfileUpdateDto, so it is
  // self-contained like 'historique'/'materiel', not part of TAB_FIELDS/editForm below. See
  // docs/superpowers/specs/2026-09-22-employee-payroll-config-design.md.
  | 'remuneration'
  // Every change to the profile itself (audit_log): field edits before / after with the
  // reason, name, photo, lifecycle. Self-loading (rh-profile-history-section).
  | 'modifications';

/**
 * Departure types offered by the profile's "Démarrer l'offboarding" action.
 *
 * Only RESIGNATION for now, by request. Add the other codes of `DEPARTURE_REASONS` here
 * one line at a time — the modal, the request and the redirect are already generic, and
 * a single-entry list still renders as a chooser so the type is always a deliberate pick.
 */
const OFFERED_DEPARTURE_REASONS: readonly DepartureReason[] = ['RESIGNATION'];

/**
 * Guided tour of the file, started from the help center. The tab steps are built from
 * `tabs()` (see `guideSteps`), so a tab the user can't see has no step either; each one
 * switches to its tab and highlights the panel (`data-guide="panel"`).
 */
const GUIDE_TAB_STEPS: Record<TabId, { key: string; icon: string }> = {
  emploi:         { key: 'EMPLOI',       icon: 'work' },
  contact:        { key: 'CONTACT',      icon: 'contact_phone' },
  bancaire:       { key: 'BANK',         icon: 'account_balance' },
  historique:     { key: 'CONTRACTS',    icon: 'history_edu' },
  materiel:       { key: 'IT_ASSETS',    icon: 'devices' },
  documents:      { key: 'DOCUMENTS',    icon: 'folder_open' },
  remuneration:   { key: 'REMUNERATION', icon: 'payments' },
  'docs-history': { key: 'DOC_HISTORY',  icon: 'cloud' },
  modifications:  { key: 'CHANGES',      icon: 'history' },
};
const guideStep = (key: string, icon: string, target?: string, tab?: string): GuideStep =>
  ({ icon, target, tab, titleKey: `PROFILES.DETAIL_GUIDE.${key}.TITLE`, textKey: `PROFILES.DETAIL_GUIDE.${key}.TEXT` });

/**
 * Which `ProfileUpdateDto` keys belong to which tab. Drives the per-tab dirty
 * marker: with only one tab on screen at a time, a pending change three tabs
 * away is otherwise invisible until you save. Identité needs no entry — it is
 * never hidden.
 */
const TAB_FIELDS: Partial<Record<TabId, (keyof ProfileUpdateDto)[]>> = {
  // Emploi & poste is one tab, so its marker covers the contract, the pay and
  // the affectation blocks together.
  emploi:   ['payrollMatricule', 'hireDate', 'contractType', 'contractEndDate', 'probationEndDate', 'isOnProbation',
             'salaireNetCandidat', 'departmentId', 'gradeId', 'disciplineId', 'nogLevelId'],
  // Contact holds both the employee's own details and the emergency contact.
  contact:  ['personalEmail', 'personalPhone', 'phone', 'personalAddress',
             'emergencyContactName', 'emergencyContactRelation', 'emergencyContactPhone'],
  bancaire: ['bankId', 'iban', 'bankAccountNumber', 'rib', 'socialSecurityNumber', 'taxId', 'cnssNumber', 'cnssAffiliationDate'],
};

/*
 * The document-type list is no longer local to this page: the backend validates uploads
 * against the same set (EmployeeDocumentService.DOCUMENT_TYPES). The old array here was
 * missing CONTRACT_SIGNED — which onboarding itself writes — so a document the app had
 * created could not be re-selected, and the codes were shown to the user raw.
 */

/**
 * /rh/profiles/:id — the employee dossier.
 *
 * Shape follows UI-PLAYBOOK §1/§8b, the same as `/rh/recrutement`: `daf-page` +
 * `daf-page-header` (breadcrumbs + status badges) + an identity strip + a
 * `daf-tabs` strip, with one section component per tab and the Documents dossier
 * in a `daf-drawer`. It replaces ten copy-pasted collapsible `daf-card`s, a
 * hand-rolled breadcrumb and heading, and 150 lines of SCSS.
 *
 * **Edit is global, not per-tab.** The save endpoint takes one audited `reason`
 * per `ProfileUpdateDto`, and `/rh/profiles` deep-links here with `?edit=true`
 * meaning "open this dossier for editing". So the header button flips the whole
 * page and one sticky bar closes it — and because `editForm` lives here, moving
 * between tabs mid-edit keeps every pending change.
 */
@Component({
  selector: 'app-profile-detail',
  standalone: true,
  imports: [
    PageComponent, PageHeaderComponent, TabsComponent, ButtonComponent, PageGuideComponent,
    FormFieldComponent, MultiDatePickerComponent, StatusBadgeComponent, CheckboxComponent, FileUploadComponent,
    IdentityCardComponent, EmploymentSectionComponent,
    PositionSectionComponent, RegimeSectionComponent, ContactSectionComponent,
    EmergencySectionComponent, BankingSectionComponent, LifecycleSectionComponent,
    DocumentsSectionComponent, DocumentsDrawerComponent, ItAssetsSectionComponent,
    NewContractFormComponent, AssetAssignFormComponent, AssetReturnFormComponent,
    DocumentEditFormComponent,
    DocumentHistorySectionComponent,
    ProfileHistorySectionComponent, DrawerComponent,
    RemunerationSectionComponent,
    CdiConversionRequestModalComponent,
    TranslatePipe,
  ],
  templateUrl: './profile-detail.component.html',
})
export class ProfileDetailComponent implements OnInit {
  private route        = inject(ActivatedRoute);
  protected readonly reasons = inject(DepartureReasonLabelService);
  private router       = inject(Router);
  private confirm      = inject(ConfirmService);
  private svc          = inject(ProfileService);
  private userStore    = inject(UserStore);
  private pdfSvc       = inject(PdfDownloadService);
  private regimeSvc    = inject(RegimeService);
  private refSvc       = inject(RefDataService);
  private assetSvc     = inject(ItAssetService);
  private lcSvc        = inject(ContractLifecycleService);
  private contractHistorySvc = inject(ContractHistoryService);
  private configListSvc = inject(ConfigurableListService);
  private modalService = inject(ModalService);
  private offboardingSvc = inject(OffboardingService);
  private translate    = inject(TranslateService);
  private notify       = inject(NotificationService);

  profileId = 0;

  /** Panneau « Activité » : chaque modification du dossier (ex-onglet « Historique des
   *  modifications »), ouvert depuis la carte d'identité. */
  readonly activityLogOpen = signal(false);
  readonly activityLogConfig = computed<DrawerConfig>(() => {
    this.translate.currentLang();
    return {
      title:      this.translate.instant('PROFILES.ACTIVITY.TITLE'),
      icon:       'history',
      side:       'right',
      width:      '760px',
      closeLabel: this.translate.instant('PROFILES.ACTIVITY.BUTTON'),
      showToggle: false,
    };
  });

  // ── Data ───────────────────────────────────────────────────────────────────
  readonly profile       = signal<EmployeeProfile | null>(null);
  readonly documents     = signal<EmployeeDocument[]>([]);
  readonly generatedDocs = signal<GeneratedDocumentResponse[]>([]);
  readonly resolvedRegime = signal<ResolvedRegimeDto | null>(null);

  /** Whole-page skeleton — first load only (§5). */
  readonly firstLoad     = signal(true);
  readonly loadFailed    = signal(false);
  readonly saving        = signal(false);
  readonly docsLoading   = signal(true);
  readonly regimeLoading = signal(true);
  /** ok | none (nothing configured) | forbidden | error — shown differently by the section. */
  readonly regimeStatus = signal<'ok' | 'none' | 'forbidden' | 'error'>('none');
  /** Personal regimes in force or scheduled (RH only). */
  readonly personalAssignments = signal<EmployeeRegimeAssignment[]>([]);
  private readonly permissionSvc = inject(PermissionService);
  /** Same authorities the server accepts on the personal-assignment endpoints. */
  readonly canManageRegime = computed(() =>
    this.permissionSvc.has('ADMIN_REGIMES') || this.permissionSvc.has('HR_UPDATE_PROFILE'));

  // ── Edit ───────────────────────────────────────────────────────────────────
  readonly editMode      = signal(false);
  readonly editForm      = signal<ProfileUpdateDto>({ reason: '' });
  readonly editSaveError = signal<string | null>(null);

  /** Sections emit partials; the page is the only writer. */
  patch(part: Partial<ProfileUpdateDto>): void {
    this.editForm.update(f => ({ ...f, ...part }));
  }

  setReason(value: string | number | null): void {
    this.patch({ reason: value == null ? '' : String(value) });
  }

  // ── Tabs ───────────────────────────────────────────────────────────────────
  /**
   * Adossé au paramètre d'URL — voir `tabParam`. `merge` préserve `?edit=true`, que cette
   * page utilise aussi.
   *
   * La liste d'ids vient de `tabs()`, qui est construite conditionnellement : passer un
   * signal plutôt qu'un tableau fait que la validation suit ces variations, et qu'un
   * `?tab=` nommant un onglet absent retombe sur « emploi » au lieu de laisser le bandeau
   * sans sélection.
   */
  readonly activeTab = tabParam<TabId>(
    computed(() => this.tabs().map(t => t.id as TabId)), 'emploi');

  /**
   * tabParam falls back to « emploi », which a reader without the personal codes does not
   * have (review RH-002): land on the first tab they do have instead of an empty panel.
   */
  private readonly keepActiveTabVisible = effect(() => {
    const ids = this.tabs().map(t => t.id as TabId);
    const active = this.activeTab();
    if (ids.length && !ids.includes(active)) untracked(() => this.activeTab.set(ids[0]));
  });

  /** Guided tour: the file's frame, then one step per tab the user can see. */
  readonly guideSteps = computed<GuideStep[]>(() => [
    guideStep('WELCOME', 'waving_hand'),
    guideStep('IDENTITY', 'badge', 'identity'),
    guideStep('ACTIONS', 'touch_app', 'identity'),
    guideStep('EDIT', 'edit', 'identity'),
    guideStep('TABS', 'tab', 'tabs'),
    ...this.tabs().map(t => {
      const { key, icon } = GUIDE_TAB_STEPS[t.id as TabId];
      return guideStep(key, icon, 'panel', t.id);
    }),
    guideStep('DRAWER', 'description'),
    guideStep('END', 'help'),
  ]);

  onGuideTab(id: string): void {
    this.activeTab.set(id as TabId);
  }

  readonly tabs = computed<TabItem[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const dirty = this.dirtyTabs();
    const items: TabItem[] = [];
    // Personal tabs: RH_VIEW_PROFILES / HR_UPDATE_PROFILE only (review RH-002) — someone who
    // enters through, say, the IT or the pay code sees neither.
    if (this.canViewPersonal()) {
      items.push(
        { id: 'emploi',  label: t('PROFILES.SECTIONS.EMPLOYMENT_POSITION'), marker: dirty.has('emploi')  },
        { id: 'contact', label: t('PROFILES.SECTIONS.CONTACT'),             marker: dirty.has('contact') },
      );
    }
    // Filtered out entirely rather than disabled — a greyed tab still advertises
    // that confidential data exists.
    if (this.canViewSensitive()) {
      items.push({ id: 'bancaire', label: t('PROFILES.SECTIONS.BANK'), marker: dirty.has('bancaire') });
    }
    // Each tab below carries its own read permission (profile-access.ts); without it the tab
    // is not offered at all, rather than opening on an empty list or a 403.
    if (this.canViewContracts()) {
      // Count is the lifecycle contracts, not the historique rows: those are the ones with a
      // state machine, a trial period and a préavis.
      items.push({ id: 'historique', label: t('PROFILES.SECTIONS.CONTRACTS'), count: this.lcContracts().length || null });
    }
    if (this.canViewItAssets()) {
      // Count is what the employee holds TODAY, not the whole ledger: the badge answers
      // 'how much hardware is out with this person', which is the operational question.
      items.push({ id: 'materiel', label: t('PROFILES.SECTIONS.IT_ASSETS'), count: this.currentAssetCount() || null });
    }
    if (this.canViewDocuments()) {
      // documentRows(), not documents(): the badge counted uploaded pieces only while the tab
      // listed both sources, so a dossier with six attestations and no upload showed no badge
      // and six rows.
      items.push({ id: 'documents', label: t('PROFILES.SECTIONS.DOCUMENTS'), count: this.documentRows().length || null });
    }
    if (this.canViewRemuneration()) {
      // Payroll-backed, self-contained like 'historique'/'materiel' — no dirty marker, since
      // it never touches editForm/TAB_FIELDS (see the RemunerationSectionComponent's own
      // header comment).
      items.push({ id: 'remuneration', label: t('PROFILES.SECTIONS.REMUNERATION') });
    }
    // The SharePoint dossier holds the payroll tree (every payslip): sensitive rule.
    if (this.canViewSensitive()) {
      items.push({ id: 'docs-history', label: t('PROFILES.DOC_HISTORY.TAB') });
      // L'historique des modifications n'est plus un onglet : c'est le panneau « Activité »,
      // ouvert depuis la carte d'identité (même droit, champs confidentiels).
    }
    return items;
  });

  /** Tabs whose fields differ from the loaded profile. Empty outside edit mode. */
  private readonly dirtyTabs = computed<Set<TabId>>(() => {
    const out = new Set<TabId>();
    if (!this.editMode()) return out;
    const p = this.profile();
    const f = this.editForm();
    if (!p) return out;
    // The DTO and the profile share these field names but not their types (and the
    // DTO has no index signature), so the profile side is read through an indexable
    // view. `normalise` then treats '' / null / undefined alike: the form seeds ''
    // where the profile holds null, and that is not a user edit.
    const profileFields = p as unknown as Record<string, unknown>;
    for (const [tab, keys] of Object.entries(TAB_FIELDS) as [TabId, (keyof ProfileUpdateDto)[]][]) {
      if (keys.some(k => normalise(f[k]) !== normalise(profileFields[k]))) {
        out.add(tab);
      }
    }
    return out;
  });

  // ── Header ─────────────────────────────────────────────────────────────────
  readonly breadcrumbs = computed<BreadcrumbItem[]>(() => {
    this.translate.currentLang();
    const p = this.profile();
    // Last crumb = the active daf-tabs tab (Collaborateurs › Nom › Contact).
    const tab = this.tabs().find(t => t.id === this.activeTab());
    return [
      { label: this.translate.instant('PROFILES.LIST.TITLE'), link: '/rh/profiles' },
      // Clickable: back to the first tab the reader can see (activeTab is URL-backed via
      // tabParam). Same route = component reused, so edit mode and pending changes stay;
      // `edit` is carried over to keep the URL in step.
      {
        label: p?.fullName ?? this.translate.instant('PROFILES.DETAIL.PROFILE_NUM', { id: this.profileId }),
        link: ['/rh/profiles', this.profileId],
        queryParams: { tab: this.tabs()[0]?.id ?? 'emploi', edit: this.editMode() ? 'true' : null },
      },
      ...(tab ? [{ label: tab.label }] : []),
    ];
  });

  readonly headerTitle = computed(() => {
    this.translate.currentLang();
    const p = this.profile();
    return p?.fullName ?? this.translate.instant('PROFILES.DETAIL.PROFILE_NUM', { id: this.profileId });
  });

  /** Grade · département — the contract type moved up into a badge. */
  readonly headerSubtitle = computed(() => {
    const p = this.profile();
    if (!p) return '';
    return [p.grade, p.department].filter(Boolean).join(' · ');
  });

  readonly headerBadges = computed<PageHeaderBadge[]>(() => {
    this.translate.currentLang();
    const p = this.profile();
    if (!p) return [];
    const badges: PageHeaderBadge[] = [{
      label:   this.lifecycleLabel(p.lifecycleStatus),
      variant: statusBadge(p.lifecycleStatus).options.variant,
      size:    'sm',
    }];
    if (p.contractType) {
      badges.push({ label: this.contractTypeLabel(p.contractType), variant: 'neutral', size: 'sm' });
    }
    if (p.matricule) {
      badges.push({ label: p.matricule, variant: 'secondary', size: 'sm', icon: 'badge' });
    }
    if (p.paysLabel) {
      badges.push({ label: p.paysLabel, variant: 'neutral', size: 'sm', icon: 'public' });
    }
    if (this.canViewSensitive()) {
      badges.push({ label: this.translate.instant('PROFILES.SECTIONS.CONFIDENTIAL'), variant: 'warning', size: 'sm', pill: true });
    }
    return badges;
  });

  /** Lifecycle + contract type, the two pills under the name in the design. */
  readonly identityPills = computed<IdentityPill[]>(() => {
    this.translate.currentLang();
    const p = this.profile();
    if (!p) return [];
    const pills: IdentityPill[] = [{
      label:   this.lifecycleLabel(p.lifecycleStatus),
      variant: statusBadge(p.lifecycleStatus).options.variant ?? 'neutral',
    }];
    if (p.contractType) {
      pills.push({ label: this.contractTypeLabel(p.contractType), variant: 'secondary' });
    }
    if (p.paysLabel) {
      pills.push({ label: p.paysLabel, variant: 'neutral' });
    }
    return pills;
  });

  /**
   * The detail page's avatar: full size, and re-read from SharePoint on every load.
   *
   *  is affordable here and only here — one employee, two Graph calls, on an image that
   * loads asynchronously. It means this page can never show a photo that has since been replaced
   * or deleted directly in SharePoint, which the 24-hour revalidation window otherwise allows.
   * Lists stay on the plain URL and are kept current by the delta sync instead.
   */
  readonly photoSrc = computed(() => {
    const p = this.profile();
    return profilePhotoUrlFresh(p?.id, p?.photoUrl);
  });

  // ── Permissions ────────────────────────────────────────────────────────────
  /**
   * What `PATCH /api/hr/profiles/{id}` enforces.
   *
   * Was a hardcoded `signal(true)`, so every reader of the annuaire — the page needs no
   * permission to open — got the edit toggle, the document upload and the sticky save bar,
   * all of which could only end in a 403 on submit.
   */
  readonly canEdit          = computed(() => this.userStore.hasPermission('HR_UPDATE_PROFILE'));
  /**
   * One flag per section, from `profile-access.ts` — the same lists rh-service enforces
   * (security/ProfileAccess, V142). A tab whose flag is false is filtered out, and its data is
   * never requested. `canViewSensitive` used to be `isHrManager() || isAdmin()`, which showed
   * the Bancaire tab to leave and role-admin codes the server then answered with masked fields.
   */
  private readonly can = (s: ProfileSection) =>
    canReadSection(s, code => this.userStore.hasPermission(code));
  readonly canViewPersonal     = computed(() => this.can('PERSONAL'));
  readonly canViewSensitive    = computed(() => this.can('SENSITIVE'));
  readonly canViewDocuments    = computed(() => this.can('DOCUMENTS'));
  /** Opening a filed piece + the SharePoint-only block (RH-002). */
  readonly canOpenDocumentFiles = computed(() => this.can('DOCUMENT_FILES'));
  readonly canWriteDocuments   = computed(() => this.can('DOCUMENT_WRITE'));
  readonly canVerifyDocuments  = computed(() => this.can('DOCUMENT_VERIFY'));
  /** Contract buttons — exactly the service-layer checks of rh-service (EmployeeLifecycleService). */
  readonly canCreateContract   = computed(() => this.userStore.hasPermission('RH_CREATE_CONTRACT'));
  readonly canDecideTrial      = computed(() => this.userStore.hasPermission('RH_VALIDATE_TRIAL_PERIOD'));
  readonly canManageLifecycle  = computed(() => this.userStore.hasPermission('RH_MANAGE_LIFECYCLE'));
  readonly canViewContracts    = computed(() => this.can('CONTRACTS'));
  readonly canViewItAssets     = computed(() => this.can('IT_ASSETS'));
  readonly canViewRemuneration = computed(() => this.can('REMUNERATION'));
  readonly canViewSalary       = computed(() => this.can('SALARY'));
  /**
   * « Activité » panel — exactly the codes rh-service's ProfileHistoryController accepts
   * (GET /profiles/{id}/historique). NOT canViewSensitive: the button was wired to it when
   * that flag still meant « HR manager or admin »; once V142 made it RH_VIEW_PROFILE_SENSITIVE
   * (bank data) the button vanished for roles the endpoint does serve (merge of 2026-12-03).
   */
  readonly canViewActivity     = computed(() =>
    ['HR_UPDATE_PROFILE', 'HR_CREATE_PROFILE', 'HR_ADMIN_ROLES', 'ADMIN_ROLES']
      .some(code => this.userStore.hasPermission(code)));
  /** « Changer le statut » — review RH-002: the three profile codes (server: POST /lifecycle). */
  readonly canTransition    = computed(() =>
    this.profile() !== null && this.allowedTransitions().length > 0
      && ['HR_CREATE_PROFILE', 'HR_UPDATE_PROFILE', 'HR_ARCHIVE_PROFILE'].some(c => this.userStore.hasPermission(c)),
  );

  readonly allowedTransitions = computed((): LifecycleStatus[] => {
    const p = this.profile();
    return p ? (LIFECYCLE_TRANSITIONS[p.lifecycleStatus] ?? []) : [];
  });

  /**
   * `RH_MANAGE_OFFBOARDING` is what `OffboardingController` enforces, and the profile must
   * be in a state the lifecycle can move to OFFBOARDING from. Derived from
   * `LIFECYCLE_TRANSITIONS` rather than hardcoded, so it cannot drift from the state
   * machine the server enforces — an already-OFFBOARDING profile is excluded for free.
   */
  readonly canStartOffboarding = computed(() => {
    const status = this.profile()?.lifecycleStatus;
    return !!status
      && (LIFECYCLE_TRANSITIONS[status] ?? []).includes('OFFBOARDING')
      && this.userStore.hasPermission('RH_MANAGE_OFFBOARDING');
  });

  lifecycleLabel(s: LifecycleStatus): string {
    return LIFECYCLE_LABELS[s] ? this.translate.instant('PROFILES.LIFECYCLE.' + s) : s;
  }

  /**
   * The admin list (type_contrat) wins; a code it does not hold (deactivated type, or a
   * legacy CDI/CDD… value) falls back to the PROFILES.CONTRACT_TYPE.* catalog, then the code.
   */
  contractTypeLabel(code: string | null | undefined): string {
    if (!code) return '—';
    const v = this.contractTypes().find(t => t.valueCode === code);
    if (v) return (this.translate.currentLang() === 'en' && v.labelEn) || v.labelFr;
    return contractLabel(code, this.translate);
  }

  protected readonly statusBadge = statusBadge;
  /**
   * The lifecycle modals hold their dates as plain ISO strings, so they need the
   * same picker bridges the sections use. `fromDate` (not `toISOString()`) is
   * load-bearing: the picker hands back local midnight, and in any positive-offset
   * zone `toISOString()` rolls that back to the previous day.
   */
  protected readonly toDate   = toDate;
  protected readonly fromDate = fromDate;
  protected readonly fmtDate  = fmtDate;

  // ── Ref data for the edit dropdowns ────────────────────────────────────────
  private readonly grades        = signal<RefDataItem[]>([]);
  private readonly disciplines   = signal<RefDataItem[]>([]);
  private readonly nogLevels     = signal<RefDataItem[]>([]);
  private readonly departments   = signal<RefDataItem[]>([]);
  private readonly banks         = signal<RefDataItem[]>([]);
  private readonly nationalities = signal<RefDataItem[]>([]);

  private blankOption(): SelectOption {
    return { value: '', label: this.translate.instant('PROFILES.COMMON.SELECT_PLACEHOLDER') };
  }
  /** Admin › Référentiels label in the UI language — English falls back to French when unset. */
  private refText(item: RefDataItem): string {
    return (this.translate.currentLang() === 'en' && item.labelEn) || item.labelFr;
  }
  private refOptions(items: RefDataItem[]): SelectOption[] {
    return [this.blankOption(), ...items.map(i => ({ value: String(i.id), label: this.refText(i) }))];
  }
  /**
   * Read-mode label for a ref-data FK. The profile DTO only carries the French label, so the
   * item is resolved by id; an id the list no longer holds (deactivated) keeps the DTO's text.
   */
  private refLabel(items: RefDataItem[], id: number | null | undefined, fallback: string | null): string | null {
    const item = id != null ? items.find(i => i.id === id) : undefined;
    return item ? this.refText(item) : fallback;
  }

  readonly positionLabels = computed(() => {
    const p = this.profile();
    if (!p) return {};
    return {
      department: this.refLabel(this.departments(), p.departmentId, p.department),
      grade:      this.refLabel(this.grades(),      p.gradeId,      p.grade),
      discipline: this.refLabel(this.disciplines(), p.disciplineId, p.discipline),
      nogLevel:   this.refLabel(this.nogLevels(),   p.nogLevelId,   p.nogLevel),
    };
  });

  readonly genderOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    return [this.blankOption(), ...genderOptions(this.translate)];
  });

  readonly maritalStatusOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    return [
      this.blankOption(),
      { value: 'Célibataire', label: this.translate.instant('PROFILES.MARITAL.SINGLE')   },
      { value: 'Marié(e)',    label: this.translate.instant('PROFILES.MARITAL.MARRIED')  },
      { value: 'Divorcé(e)',  label: this.translate.instant('PROFILES.MARITAL.DIVORCED') },
      { value: 'Veuf(ve)',    label: this.translate.instant('PROFILES.MARITAL.WIDOWED')  },
    ];
  });

  /** Admin › Listes configurables › Type de contrat (CONTRACT_TYPE) — an addition there shows here. */
  private readonly contractTypes = signal<ListValue[]>([]);
  private readonly contractTypesLoaded = signal(false);
  readonly contractTypesEmpty = computed(() => this.contractTypesLoaded() && this.contractTypes().length === 0);

  readonly contractTypeOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    const options = this.contractTypes().map(v => ({ value: v.valueCode, label: this.contractTypeLabel(v.valueCode) }));
    // Keep the profile's current code selectable even if the admin has since deactivated it,
    // otherwise the select would show empty and the next save could not round-trip it.
    const current = this.profile()?.contractType;
    if (current && !options.some(o => o.value === current)) {
      options.push({ value: current, label: this.contractTypeLabel(current) });
    }
    return [this.blankOption(), ...options];
  });

  readonly nationalityOptions = computed(() => this.refOptions(this.nationalities()));
  readonly departmentOptions  = computed(() => this.refOptions(this.departments()));
  readonly gradeOptions       = computed(() => this.refOptions(this.grades()));
  readonly disciplineOptions  = computed(() => this.refOptions(this.disciplines()));
  readonly nogLevelOptions    = computed(() => this.refOptions(this.nogLevels()));
  readonly bankOptions        = computed(() => this.refOptions(this.banks()));

  /**
   * Types accepted for THIS employee's country, from the backend.
   *
   * Empty until the fetch lands (and after a failed one), which is when the computed below
   * falls back to the compiled-in list — the dropdown must never be empty, or the upload
   * control silently stops working.
   */
  private readonly docTypes = signal<DocumentTypeOption[]>([]);

  /**
   * The dropdown options: DB labels when the backend answered, i18n keys otherwise.
   *
   * The fallback is not cosmetic. `document_types` (V87) is applied by hand — rh-service has no
   * Flyway — so on a server that missed it the endpoint returns the pre-V87 codes labelled by
   * code, and here we relabel them through `PROFILES.DOC_TYPES.*` so the form reads the same as
   * it did before. Once the table is in place its own labels win, which is what lets a new type
   * appear without a frontend release.
   */
  readonly docTypeOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    const fromDb = this.docTypes();
    if (!fromDb.length) {
      return DOCUMENT_TYPE_CODES.map(code => ({
        value: code,
        label: this.translate.instant('PROFILES.DOC_TYPES.' + code),
      }));
    }
    const english = this.translate.currentLang() === 'en';
    return fromDb.map(t => {
      // A DB label equal to the code is the backend's own fallback marker (see
      // DocumentTypeService.fallback) — translate those, don't show a bare code.
      const dbLabel = (english && t.labelEn) || t.labelFr;
      const label = dbLabel === t.code
        ? this.translate.instant('PROFILES.DOC_TYPES.' + t.code)
        : dbLabel;
      return { value: t.code, label };
    });
  });

  // ── Photo / documents upload ───────────────────────────────────────────────
  readonly photoUploading = signal(false);

  /** Staged files per type code — each section owns its own upload control. */
  readonly uploadFiles    = signal<Record<string, UploadedFile[]>>({});

  /** Which type's upload is in flight, for the per-section busy line. */
  readonly uploadingType  = signal<string | null>(null);

  /** SharePoint listings, per type, filled on expand. An absent key means "never fetched",
   *  which is what {@link loadRemote} tests — an empty array means "fetched, folder empty". */
  readonly remoteDocs     = signal<Record<string, RemoteDocument[]>>({});
  readonly remoteLoading  = signal<Record<string, boolean>>({});

  /** Sections to render: the country's types, with the label the backend resolved. */
  readonly documentSections = computed(() =>
    this.docTypeOptions().map(o => ({ code: String(o.value), label: o.label })));
  readonly docUploading   = signal(false);

  /**
   * The two document sources, merged and sorted newest first.
   *
   * Uploaded pieces and generated attestations live in different tables with different
   * endpoints; the tab used to show only the first, so a dossier with six attestations and
   * no upload read as empty. Merging here — not in the section — keeps the component free of
   * both services.
   */
  readonly documentRows = computed<ProfileDocumentRow[]>(() => {
    // CIN, passport, RIB, CNSS… only for RH_VIEW_PROFILE_SENSITIVE: the server refuses to
    // open them for anyone else (2026-12-01), so the rows are not offered either.
    const sensitiveOk = this.canViewSensitive();
    const uploaded: ProfileDocumentRow[] = this.documents()
      .filter(d => sensitiveOk || !SENSITIVE_DOCUMENT_TYPES.includes((d.documentType ?? '').toUpperCase()))
      .map(d => ({
      source: 'UPLOADED',
      id: d.id,
      documentType: d.documentType,
      fileName: d.fileName,
      fileSizeKb: d.fileSizeKb,
      date: d.uploadedAt,
      authorName: d.uploadedByName,
      verificationStatus: d.verificationStatus,
      expirationDate: d.expirationDate,
      notes: d.notes,
    }));
    const generated: ProfileDocumentRow[] = this.generatedDocs().map(g => ({
      source: 'GENERATED',
      id: g.id,
      documentType: g.documentType,
      // The generated PDF has no user-chosen name; the type IS the name of the piece.
      fileName: null,
      fileSizeKb: null,
      date: g.generatedAt,
      authorName: null,
      verificationStatus: null,
      expirationDate: null,
      notes: null,
      verificationCode: g.verificationCode,
    }));
    return [...uploaded, ...generated]
      .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  });

  // ── Lifecycle transition modal ─────────────────────────────────────────────
  readonly transitionTarget = signal<LifecycleStatus | null>(null);
  readonly transitionError  = signal<string | null>(null);
  transitionReason = '';

  // ── Contract lifecycle ─────────────────────────────────────────────────────
  readonly lcContracts = signal<ContractListDto[]>([]);
  readonly lcHistory   = signal<ContractTransitionHistoryDto[]>([]);
  /** The dossier log (historique_contrat), rendered as cards by rh-lifecycle-section. */
  readonly lcContractLog = signal<ContractHistoryDto[]>([]);
  readonly lcLoading   = signal(false);
  readonly lcSaving    = signal(false);
  readonly lcError     = signal<string | null>(null);
  readonly showNewContractModal = signal(false);
  private lcLoaded = false;

  // ── CIVP → CDI requests (V119) ─────────────────────────────────────────────
  private cdiSvc = inject(CdiConversionService);
  /** Latest request per CIVP contract id (null = none yet). */
  readonly lcCdiRequests = signal<Record<number, CdiConversion | null>>({});
  readonly canRequestCdi = computed(() => this.userStore.hasPermission(CDI_PERMISSIONS.REQUEST));
  private readonly canReadCdi = computed(() => CDI_PAGE_PERMISSIONS.some(c => this.userStore.hasPermission(c)));
  /** The CIVP contract the request modal is open for. */
  readonly cdiRequestContract = signal<ContractListDto | null>(null);
  readonly cdiSubmitting = signal(false);
  readonly cdiError = signal<string | null>(null);
  /** The approved request behind the CIVP contract being converted — shown in the modal. */
  readonly selectedCdiApproval = signal<CdiConversion | null>(null);

  // ── IT equipment ledger (V76) ──────────────────────────────────────────────
  readonly itAssets       = signal<ItAssetAssignmentDto[]>([]);
  readonly assetsLoading  = signal(false);
  readonly assetsSyncing  = signal(false);
  readonly assetTypes     = signal<RefDataItem[]>([]);
  /** Both the 'Affecter' and the 'Corriger' modal — 'editingAsset' tells them apart. */
  readonly showAssetForm  = signal(false);
  readonly editingAsset   = signal<ItAssetAssignmentDto | null>(null);
  readonly returningAsset = signal<ItAssetAssignmentDto | null>(null);
  private assetsLoaded = false;

  /** Still held, i.e. no return date — the same rule the backend puts in 'isCurrent'. */
  readonly currentAssetCount = computed(() => this.itAssets().filter(a => a.isCurrent).length);

  /**
   * What ItAssetAssignmentController accepts for WRITE. IT_PROVISIONING is in there because
   * handing hardware over is the IT team's job whether it happens on hire day or two years
   * in; the tab itself is readable by anyone who can open the dossier.
   */
  readonly canManageAssets = computed(() =>
    this.userStore.hasPermission('RH_MANAGE_IT_ASSETS')
    || this.userStore.hasPermission('IT_PROVISIONING'),
  );

  private selectedContractId: number | null = null;
  // ── « Décider » (end of trial / end of contract) ──
  /** Choices offered on the selected contract — null while loading. */
  readonly decisionOptions = signal<ContractDecisionOptions | null>(null);
  readonly decisionId      = signal<number | null>(null);
  decisionDate    = '';
  decisionComment = '';
  /** The picked choice, or null. */
  readonly decisionPicked = computed<ContractDecisionOption | null>(() =>
    this.decisionOptions()?.options.find(o => o.id === this.decisionId()) ?? null);
  /** Label of a decision card in the current language (FR as fallback). */
  decisionLabel(o: ContractDecisionOption): string {
    return (this.translate.currentLang() === 'en' ? o.labelEn : o.labelFr) || o.labelFr;
  }
  /** Days left before the deadline (negative = overdue), null without deadline. */
  readonly decisionDaysLeft = computed<number | null>(() => {
    const d = this.decisionOptions()?.deadline;
    if (!d) return null;
    const end = new Date(d.substring(0, 10) + 'T00:00:00');
    const today = new Date(); today.setHours(0, 0, 0, 0);
    return Math.round((end.getTime() - today.getTime()) / 86_400_000);
  });
  /** Icon + colour classes of a decision card, from its action (full class names so Tailwind sees them). */
  decisionLook(action: ContractDecisionAction | null | undefined): { icon: string; badge: string; active: string; dot: string } {
    const tones = {
      success: { badge: 'bg-success/10 text-success', active: 'border-success bg-success/5 ring-4 ring-success/10', dot: 'border-success bg-success' },
      primary: { badge: 'bg-primary/10 text-primary', active: 'border-primary bg-primary/5 ring-4 ring-primary/10', dot: 'border-primary bg-primary' },
      warning: { badge: 'bg-warning/10 text-warning', active: 'border-warning bg-warning/5 ring-4 ring-warning/10', dot: 'border-warning bg-warning' },
      danger:  { badge: 'bg-danger/10 text-danger',   active: 'border-danger bg-danger/5 ring-4 ring-danger/10',    dot: 'border-danger bg-danger' },
    };
    switch (action) {
      case 'CONFIRM_TRIAL': return { icon: 'verified',       ...tones.success };
      case 'RENEW_TRIAL':   return { icon: 'update',         ...tones.primary };
      case 'BREAK_TRIAL':   return { icon: 'block',          ...tones.danger  };
      case 'RENEW_CDD':     return { icon: 'autorenew',      ...tones.primary };
      case 'EXTEND':        return { icon: 'event_upcoming', ...tones.warning };
      case 'END_CONTRACT':  return { icon: 'logout',         ...tones.danger  };
      default:              return { icon: 'task_alt',       ...tones.primary };
    }
  }
  renewDateFin  = '';
  renewComment  = '';
  cdiStartDate  = '';
  cdiComment    = '';

  // ── Process steps (start, signatures, détachement, mission — spec « Cycle de vie ») ──
  private scopeSvc = inject(HolidayScopeService);
  /** Entity names by pays id — the détachement line of a contract card. */
  readonly lcPaysLabels = signal<Record<number, string>>({});
  /** The contract and step the process modal is open for. */
  readonly processCtx = signal<{ contract: ContractListDto; option: ContractProcessOption } | null>(null);
  /**
   * Starting a contract after its planned date: the trial still counts from that date, so RH is
   * told how much of it is left — or that it is already over.
   */
  readonly processLate = computed(() => {
    const ctx = this.processCtx();
    if (ctx?.option.action !== 'START_CONTRACT' || !ctx.contract.dateDebut) return null;
    const now = new Date();
    const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-');
    const start = ctx.contract.dateDebut.slice(0, 10);
    if (start >= today) return null;
    const end = ctx.contract.dateFinPeriodeEssai?.slice(0, 10) ?? null;
    const hasTrial = !!end && end > start;
    return {
      key: 'PROFILES.PROCESS.' + (!hasTrial ? 'LATE' : end < today ? 'LATE_TRIAL_OVER' : 'LATE_TRIAL'),
      start: fmtDate(start),
      end: hasTrial ? fmtDate(end) : '',
    };
  });
  processDate    = '';
  processComment = '';
  processConsent = false;
  processAvenant = false;
  /** The signed contract attached to the step (option `requiresFile`). */
  readonly processFiles = signal<UploadedFile[]>([]);
  /** Same limits as rh-service EmployeeDocumentService. */
  readonly signedContractAccept = '.pdf,.jpg,.jpeg,.png';
  readonly signedContractMaxMb  = 10;

  // ── Modal bodies, opened imperatively via ModalService ─────────────────────
  transitionTpl    = viewChild<TemplateRef<unknown>>('transitionTpl');
  offboardingTpl   = viewChild<TemplateRef<unknown>>('offboardingTpl');
  decisionTpl      = viewChild<TemplateRef<unknown>>('decisionTpl');
  renewCDDTpl      = viewChild<TemplateRef<unknown>>('renewCDDTpl');
  convertCDITpl    = viewChild<TemplateRef<unknown>>('convertCDITpl');
  processTpl       = viewChild<TemplateRef<unknown>>('processTpl');

  constructor() {
    // Contracts are fetched the first time their tab is opened, not on page load.
    effect(() => {
      if (this.activeTab() === 'historique') this.loadContracts();
      // Same deal for the equipment ledger: two extra requests nobody asked for on a page
      // whose default tab is Emploi.
      if (this.activeTab() === 'materiel') this.loadItAssets();
    });
  }

  // ── Init ───────────────────────────────────────────────────────────────────
  private openInEditMode = false;

  ngOnInit(): void {
    this.profileId = Number(this.route.snapshot.paramMap.get('id'));
    const qp = this.route.snapshot.queryParamMap;
    this.openInEditMode = qp.get('edit') === 'true';

    // The documents call feeds both the drawer and the identity strip's n/3
    // tile, so it runs up front rather than on drawer open.
    // Types are fetched with the documents, not on drawer open: the upload control lives in the
    // tab itself, so an empty list at that moment would show a dropdown with nothing in it.
    // A failure degrades to the compiled-in list (see docTypeOptions) rather than blocking.
    // No documents read right → the three document calls are not made at all (the server
    // would refuse them, V142); the tab and the n/3 tile simply have nothing to show.
    const docsAllowed = this.canViewDocuments();
    forkJoin({
      profile: this.svc.getById(this.profileId).pipe(catchError(() => of(null))),
      docs:    docsAllowed
        ? this.svc.listDocuments(this.profileId).pipe(catchError(() => of([] as EmployeeDocument[])))
        : of([] as EmployeeDocument[]),
      types:   docsAllowed
        ? this.svc.listDocumentTypes(this.profileId).pipe(catchError(() => of([] as DocumentTypeOption[])))
        : of([] as DocumentTypeOption[]),
    }).subscribe(({ profile, docs, types }) => {
      this.docTypes.set(types);
      // Loaded up front, not on edit: the header badges and the read-mode row need labels too.
      this.configListSvc.getListValues('CONTRACT_TYPE', profile?.paysId)
        .pipe(catchError(() => of([] as ListValue[])))
        .subscribe(v => { this.contractTypes.set(v); this.contractTypesLoaded.set(true); });
      // Same reason: the Affectation tiles and the identity card's grade show these labels
      // in read mode, in the UI language. The service caches them, so edit mode reuses them.
      if (profile) this.loadPositionRefs(profile.paysId);
      this.documents.set(docs);
      this.docsLoading.set(false);
      this.profile.set(profile);
      this.loadFailed.set(!profile);
      this.firstLoad.set(false);

      if (profile) {
        this.loadResolvedRegime(profile.id);
        if (docsAllowed) {
          this.pdfSvc.generateDocument('/api/hr/documents/by-profile/' + profile.id, null)
            .subscribe({ next: (d: any) => this.generatedDocs.set(d), error: () => {} });
        }
        if (this.openInEditMode) {
          this.openInEditMode = false;
          this.startEdit();
        }
      }
    });
  }

  /** Re-reads the uploaded pieces only; the generated ones have their own endpoint. */
  private reloadDocuments(): void {
    this.svc.listDocuments(this.profileId)
      .pipe(catchError(() => of([] as EmployeeDocument[])))
      .subscribe(docs => this.documents.set(docs));
  }

  // ── Errors ─────────────────────────────────────────────────────────────────
  /**
   * Backend errors are Spring ProblemDetail bodies — the message is under
   * `detail` (and, for validation failures, a per-field `errors` map), never
   * `message`.
   */
  private extractErrorMessage(err: unknown, fallback: string): string {
    const body = (err as { error?: { detail?: string; errors?: Record<string, string> } })?.error;
    if (body?.errors && typeof body.errors === 'object') {
      const messages = Object.values(body.errors).filter((v): v is string => typeof v === 'string');
      if (messages.length) return messages.join(' ');
    }
    return body?.detail ?? fallback;
  }

  // ── Edit ───────────────────────────────────────────────────────────────────
  toggleEdit(): void {
    if (this.editMode()) {
      this.editMode.set(false);
      this.editSaveError.set(null);
    } else {
      this.startEdit();
    }
  }

  startEdit(): void {
    const p = this.profile();
    // canEdit as well as the profile: this is reachable from `?edit=true`, which is just a
    // URL anyone can type — the check on the button is not the only way in.
    if (!p || !this.canEdit()) return;
    this.editForm.set({
      reason: '',
      ...splitPersonName(p.fullName),
      dateOfBirth: p.dateOfBirth ?? '', gender: p.gender ?? '',
      nationalityId: p.nationalityId ?? null, nationalId: p.nationalId ?? '',
      passportNumber: p.passportNumber ?? '', maritalStatus: p.maritalStatus ?? '',
      numberOfChildren: p.numberOfChildren ?? null,
      // Prefilled so an admin can correct it; re-sending the stored value is a no-op server-side.
      payrollMatricule: p.matricule ?? '',
      hireDate: p.hireDate ?? '', contractType: p.contractType ?? '',
      contractEndDate: p.contractEndDate ?? '', probationEndDate: p.probationEndDate ?? '',
      isOnProbation: p.isOnProbation ?? false,
      departmentId: p.departmentId ?? null, gradeId: p.gradeId ?? null,
      disciplineId: p.disciplineId ?? null, nogLevelId: p.nogLevelId ?? null,
      personalEmail: p.personalEmail ?? '', personalPhone: p.personalPhone ?? '',
      phone: p.phone ?? '', personalAddress: p.personalAddress ?? '',
      emergencyContactName: p.emergencyContactName ?? '',
      emergencyContactRelation: p.emergencyContactRelation ?? '',
      emergencyContactPhone: p.emergencyContactPhone ?? '',
      bankId: p.bankId ?? null, iban: p.iban ?? '', bankAccountNumber: p.bankAccountNumber ?? '',
      rib: p.rib ?? '', socialSecurityNumber: p.socialSecurityNumber ?? '', taxId: p.taxId ?? '',
      cnssNumber: p.cnssNumber ?? '', cnssAffiliationDate: p.cnssAffiliationDate ?? '',
      salaireNetCandidat: p.salaireNetCandidat ?? null, salaireNetRh: p.salaireNetRh ?? null,
    });
    this.editMode.set(true);
    this.editSaveError.set(null);

    const paysId = p.paysId;
    this.loadPositionRefs(paysId);
    this.refSvc.getBanks(paysId).subscribe(r => this.banks.set(r));
    this.refSvc.getNationalities().subscribe(r => this.nationalities.set(r));
  }

  private loadPositionRefs(paysId: number | null | undefined): void {
    const id = paysId ?? undefined;
    this.refSvc.getGrades(id).subscribe(r => this.grades.set(r));
    this.refSvc.getDisciplines(id).subscribe(r => this.disciplines.set(r));
    this.refSvc.getNogLevels(id).subscribe(r => this.nogLevels.set(r));
    this.refSvc.getDepartments(id).subscribe(r => this.departments.set(r));
  }

  saveProfile(): void {
    const form = this.editForm();
    if (!form.reason?.trim()) {
      this.editSaveError.set(this.translate.instant('PROFILES.EDIT.ERR_REASON_REQUIRED'));
      return;
    }
    this.saving.set(true);
    this.editSaveError.set(null);

    // Empty strings mean "not provided", not "clear it" — the backend treats
    // undefined as no-change.
    const dto: ProfileUpdateDto = { ...form };
    Object.keys(dto).forEach(k => {
      if (k !== 'reason' && (dto as any)[k] === '') (dto as any)[k] = undefined;
    });

    this.svc.update(this.profileId, dto)
      .pipe(catchError(err => {
        this.saving.set(false);
        const message = this.extractErrorMessage(err, this.translate.instant('PROFILES.EDIT.ERR_SAVE'));
        // Both surfaces on purpose: the toast is what the user notices, the
        // inline error stays next to the field they have to fix.
        this.editSaveError.set(message);
        this.notify.error(message, this.translate.instant('PROFILES.EDIT.SAVE_ERROR_TITLE'));
        return of(null);
      }))
      .subscribe(updated => {
        if (updated) {
          this.profile.set(updated);
          this.editMode.set(false);
          this.saving.set(false);
          this.editSaveError.set(null);
          this.notify.success(this.translate.instant('PROFILES.EDIT.SAVE_SUCCESS'));
        }
      });
  }

  // ── Lifecycle transition ───────────────────────────────────────────────────
  openTransitionModal(): void {
    this.transitionTarget.set(null);
    this.transitionReason = '';
    this.transitionError.set(null);
    const tpl = this.transitionTpl();
    if (!tpl) return;
    this.modalService.open({
      title: this.translate.instant('PROFILES.TRANSITION.MODAL_TITLE'),
      body: tpl,
      minWidth:    '360px',
      minHeight:   '260px',
      resizable:   true,
      maximizable: true,
      buttons: [
        { label: this.translate.instant('PROFILES.COMMON.CANCEL'),  variant: 'secondary', action: ref => ref.close() },
        { label: this.translate.instant('PROFILES.COMMON.CONFIRM'), variant: 'primary',   action: ref => this.confirmTransition(ref) },
      ],
    });
  }

  confirmTransition(ref: ModalRef): void {
    const target = this.transitionTarget();
    if (!target || !this.transitionReason.trim()) {
      this.transitionError.set(this.translate.instant('PROFILES.TRANSITION.ERR_SELECT'));
      return;
    }
    if (this.saving()) return;
    this.transitionError.set(null);
    this.saving.set(true);
    this.svc.transition(this.profileId, { newStatus: target, reason: this.transitionReason })
      .pipe(catchError(err => {
        this.saving.set(false);
        this.transitionError.set(this.extractErrorMessage(err, this.translate.instant('PROFILES.TRANSITION.ERR_CHANGE')));
        return of(null);
      }))
      .subscribe(updated => {
        if (updated) {
          this.saving.set(false);
          this.profile.set(updated);
          ref.close();
          this.notify.success(this.translate.instant('PROFILES.TRANSITION.SUCCESS', {
            status: this.lifecycleLabel(updated.lifecycleStatus),
          }));
        }
      });
  }

  onTransitionReason(v: string | number | null): void {
    this.transitionReason = v == null ? '' : String(v);
  }

  // ── Start an offboarding ───────────────────────────────────────────────────
  readonly offboardingReasons = OFFERED_DEPARTURE_REASONS;
  readonly offboardingReason  = signal<DepartureReason | null>(null);
  readonly offboardingError   = signal<string | null>(null);
  readonly startingOffboarding = signal(false);

  offboardingReasonLabel(r: DepartureReason): string {
    return this.reasons.label(r);
  }

  openOffboardingModal(): void {
    // Pre-selected when there is only one type on offer, so the single-option case is
    // one click rather than two — but still visible, so the type is never implicit.
    this.offboardingReason.set(
      this.offboardingReasons.length === 1 ? this.offboardingReasons[0] : null,
    );
    this.offboardingError.set(null);
    const tpl = this.offboardingTpl();
    if (!tpl) return;
    this.modalService.open({
      title: this.translate.instant('PROFILES.OFFBOARDING.MODAL_TITLE'),
      body: tpl,
      minWidth:    '360px',
      minHeight:   '260px',
      resizable:   true,
      maximizable: true,
      buttons: [
        { label: this.translate.instant('PROFILES.COMMON.CANCEL'), variant: 'secondary', action: ref => ref.close() },
        {
          label: this.translate.instant('PROFILES.OFFBOARDING.CONFIRM'),
          variant: 'primary',
          action: ref => this.confirmStartOffboarding(ref),
        },
      ],
    });
  }

  /**
   * Sends the type and nothing else. `triggerDate` is still required by the API (and is
   * `NOT NULL` in the schema), so it is stamped with today — which is factually the date
   * the departure was declared. `lastWorkingDay` is deliberately left unset: that is the
   * negotiated date, it is what stage 1 is for, and leaving it null is exactly what puts
   * the new file in the Déclaration column (see `isDeclarationComplete`).
   */
  confirmStartOffboarding(ref: ModalRef): void {
    const reason = this.offboardingReason();
    if (!reason) {
      this.offboardingError.set(this.translate.instant('PROFILES.OFFBOARDING.ERR_SELECT'));
      return;
    }
    if (this.startingOffboarding()) return;
    this.offboardingError.set(null);
    this.startingOffboarding.set(true);

    this.offboardingSvc.startOffboarding({
      employeeProfileId: this.profileId,
      departureReason:   reason,
      // `fromDate`, not `toISOString().slice(0,10)`: the latter is UTC, so before 01:00
      // in Tunis it would declare the departure as yesterday.
      triggerDate:       fromDate(new Date()),
    }).pipe(
      catchError(err => {
        this.startingOffboarding.set(false);
        this.offboardingError.set(
          this.extractErrorMessage(err, this.translate.instant('PROFILES.OFFBOARDING.ERR_START')),
        );
        return of(null);
      }),
    ).subscribe(created => {
      this.startingOffboarding.set(false);
      if (created) {
        ref.close();
        this.notify.success(this.translate.instant('PROFILES.OFFBOARDING.STARTED'));
        // Straight into the file: the declaration still has to be filled in, and the
        // profile page has nowhere to do that.
        this.router.navigate(['/rh/offboarding', created.id]);
      }
    });
  }

  // ── Uploads ────────────────────────────────────────────────────────────────
  /**
   * Actually uploads. This used to set a signal and re-read the list, so the drop zone
   * accepted a file, showed it, and sent nothing — the document never existed.
   */
  /**
   * A file dropped into one type's section.
   *
   * The type now comes from the section the control lives in, not from a separate select that
   * had to be set first — which is what made it possible to file a contract as whatever the
   * dropdown happened to be showing.
   */
  onDocumentFilesChange(event: { type: string; files: UploadedFile[] }): void {
    const { type, files } = event;
    this.uploadFiles.update(m => ({ ...m, [type]: files }));
    const pending = files.map(f => f.file).filter((f): f is File => !!f);
    if (!pending.length) return;

    this.uploadingType.set(type);
    this.docUploading.set(true);
    // One POST per file, in parallel, each with its OWN catchError: a file the server
    // rejects (wrong MIME, over 10 MB) reports itself and resolves to null instead of
    // aborting the whole batch, so the others still land.
    forkJoin(pending.map(file => this.svc.uploadDocument(this.profileId, file, type).pipe(
      catchError(err => {
        this.notify.error(this.extractErrorMessage(
          err, this.translate.instant('PROFILES.DOCUMENTS.ERR_UPLOAD')));
        return of(null);
      }),
    ))).subscribe(results => {
      this.docUploading.set(false);
      this.uploadingType.set(null);
      this.uploadFiles.update(m => ({ ...m, [type]: [] }));
      const ok = results.filter(r => r !== null).length;
      if (ok) {
        this.notify.success(this.translate.instant('PROFILES.DOCUMENTS.UPLOADED', { count: ok }));
      }
      this.reloadDocuments();
      // The upload mirrors to SharePoint, so a listing already on screen is now one file
      // behind. Refetch only the type that changed, and only if it was open.
      if (this.remoteDocs()[type]) this.loadRemote(type, true);
    });
  }

  /**
   * Loads one type's SharePoint listing, once.
   *
   * <p>Cached per type for the life of the page: expanding, collapsing and expanding again is a
   * chevron, and turning it into repeated Graph round trips is exactly the throttling the
   * per-type design avoids. `force` is for after an upload, when the cached listing is stale.
   */
  loadRemote(type: string, force = false): void {
    // The SharePoint-only block is RH_VIEW_EMPLOYEE_DOCUMENTS (review RH-002): no fetch without it.
    if (!this.canOpenDocumentFiles()) return;
    if (!force && this.remoteDocs()[type]) return;
    this.remoteLoading.update(m => ({ ...m, [type]: true }));
    this.svc.listRemoteDocuments(this.profileId, type)
      .pipe(catchError(() => of([] as RemoteDocument[])))
      .subscribe(files => {
        this.remoteDocs.update(m => ({ ...m, [type]: files }));
        this.remoteLoading.update(m => ({ ...m, [type]: false }));
      });
  }

  /**
   * Opens a file that exists only in SharePoint.
   *
   * Same blob-in-a-new-tab shape as {@link openDocument}: the bytes come through the app rather
   * than a SharePoint link, so the permission check stays ours and the viewer needs no access to
   * the HR site.
   */
  openRemoteDocument(event: { type: string; file: RemoteDocument }): void {
    this.svc.downloadRemoteDocument(this.profileId, event.type, event.file.name).subscribe({
      next: blob => {
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank');
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      },
      error: err => this.notify.error(this.extractErrorMessage(
        err, this.translate.instant('PROFILES.DOCUMENTS.ERR_OPEN'))),
    });
  }

  /**
   * Opens a document in a new tab.
   *
   * Both sources are fetched as blobs and handed to the browser through an object URL:
   * `fileUrl` is a server-side path, and the endpoints need the Authorization header that a
   * plain <a href> would not send.
   */
  openDocument(row: ProfileDocumentRow): void {
    const call$ = row.source === 'GENERATED'
      ? this.pdfSvc.downloadBlobById(row.id)
      : this.svc.downloadDocument(this.profileId, row.id);
    call$.subscribe({
      next: blob => {
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank');
        // Revoked late: revoking immediately can race the new tab's own load.
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      },
      error: err => this.notify.error(this.extractErrorMessage(
        err, this.translate.instant('PROFILES.DOCUMENTS.ERR_OPEN'))),
    });
  }

  verifyDocument(event: { doc: ProfileDocumentRow; status: 'VERIFIED' | 'REJECTED' }): void {
    this.svc.verifyDocument(this.profileId, event.doc.id, event.status).subscribe({
      next: () => {
        this.reloadDocuments();
        this.notify.success(this.translate.instant(
          event.status === 'VERIFIED'
            ? 'PROFILES.DOCUMENTS.VERIFIED_OK'
            : 'PROFILES.DOCUMENTS.REJECTED_OK'));
      },
      error: err => this.notify.error(this.extractErrorMessage(
        err, this.translate.instant('PROFILES.DOCUMENTS.ERR_VERIFY'))),
    });
  }

  /**
   * Soft delete — the row and the file both survive, so the dossier can still show that the
   * piece was filed and withdrawn. Confirmed first: it disappears from the tab.
   */
  async removeDocument(row: ProfileDocumentRow): Promise<void> {
    if (!(await this.confirm.ask({
      title:   this.translate.instant('PROFILES.DOCUMENTS.DELETE_CONFIRM_TITLE'),
      message: this.translate.instant('PROFILES.DOCUMENTS.DELETE_CONFIRM_MESSAGE',
                                      { name: row.fileName ?? row.documentType }),
      confirmLabel: this.translate.instant('PROFILES.COMMON.DELETE'), icon: 'delete',
    }))) return;

    this.svc.deleteDocument(this.profileId, row.id).subscribe({
      next: () => {
        this.reloadDocuments();
        this.notify.success(this.translate.instant('PROFILES.DOCUMENTS.DELETED_OK'));
      },
      error: err => this.notify.error(this.extractErrorMessage(
        err, this.translate.instant('PROFILES.DOCUMENTS.ERR_DELETE'))),
    });
  }

  readonly editingDocument = signal<EmployeeDocument | null>(null);

  /** The section hands back a merged row; the form needs the uploaded document itself. */
  openEditDocument(row: ProfileDocumentRow): void {
    const doc = this.documents().find(d => d.id === row.id);
    if (doc) this.editingDocument.set(doc);
  }

  onDocumentUpdated(): void {
    this.editingDocument.set(null);
    this.reloadDocuments();
    this.notify.success(this.translate.instant('PROFILES.DOCUMENTS.SAVED_OK'));
  }

  onPhotoChange(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    // Upload problems are toasts now, not an inline red box under the avatar —
    // a *missing* photo is never an error, it just falls back to the avatar.
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      this.notify.error(this.translate.instant('PROFILES.PHOTO.ERR_FORMAT'));
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      this.notify.error(this.translate.instant('PROFILES.PHOTO.ERR_SIZE'));
      return;
    }
    this.photoUploading.set(true);
    this.svc.uploadPhoto(this.profileId, file).subscribe({
      next: updated => {
        this.profile.set(updated);
        this.photoUploading.set(false);
        this.notify.success(this.translate.instant('PROFILES.PHOTO.UPLOAD_SUCCESS'));
      },
      error: err => {
        this.photoUploading.set(false);
        this.notify.error(this.extractErrorMessage(err, this.translate.instant('PROFILES.PHOTO.ERR_UPLOAD')));
      },
    });
  }

  // ── Régime ─────────────────────────────────────────────────────────────────
  /**
   * Resolved regime + (for RH) the personal assignments. Reads /profiles/{id}/regime,
   * which tells 204 (nothing configured) from 403 (not allowed): the old call swallowed
   * every error into « aucun régime configuré ».
   */
  private loadResolvedRegime(profileId: number): void {
    this.regimeLoading.set(true);
    this.regimeSvc.resolveProfile(profileId).subscribe(res => {
      this.regimeStatus.set(res.status);
      this.resolvedRegime.set(res.status === 'ok' ? res.regime : null);
      this.regimeLoading.set(false);
    });
    // Shown to every reader of the Emploi tab since review RH-002 (row 30) — only the
    // « Retirer » buttons stay on canManageRegime.
    if (this.canViewPersonal()) {
      this.regimeSvc.getEmployeeAssignments(profileId)
        .subscribe(list => this.personalAssignments.set(list));
    }
  }

  /** Ends every current and upcoming personal regime — back to the role / entity default. */
  async removeEmployeeRegimeOverride(): Promise<void> {
    const p = this.profile();
    if (!p) return;
    if (!(await this.confirm.ask({
      title:   this.translate.instant('PROFILES.REGIME_OVERRIDE.CONFIRM_TITLE'),
      message: this.translate.instant('PROFILES.REGIME_OVERRIDE.CONFIRM_MESSAGE'),
      confirmLabel: this.translate.instant('PROFILES.COMMON.DELETE'), icon: 'delete',
    }))) return;
    this.regimeSvc.removeEmployeeOverride(p.id).subscribe({
      next:  () => this.loadResolvedRegime(p.id),
      error: err => this.notify.error(this.extractErrorMessage(err, this.translate.instant('PROFILES.REGIME_OVERRIDE.ERR'))),
    });
  }

  /** Ends (started) or cancels (scheduled) ONE personal regime. */
  async endPersonalRegime(assignmentId: number): Promise<void> {
    const p = this.profile();
    if (!p) return;
    if (!(await this.confirm.ask({
      title:   this.translate.instant('PROFILES.REGIME_OVERRIDE.END_ONE_TITLE'),
      message: this.translate.instant('PROFILES.REGIME_OVERRIDE.END_ONE_MESSAGE'),
      confirmLabel: this.translate.instant('PROFILES.COMMON.DELETE'), icon: 'delete',
    }))) return;
    this.regimeSvc.endEmployeeAssignment(p.id, assignmentId).subscribe({
      next:  () => this.loadResolvedRegime(p.id),
      error: err => this.notify.error(this.extractErrorMessage(err, this.translate.instant('PROFILES.REGIME_OVERRIDE.ERR'))),
    });
  }

  // ── Contract lifecycle ─────────────────────────────────────────────────────
  loadContracts(): void {
    if (this.lcLoaded) return;
    this.lcLoaded = true;
    this.lcLoading.set(true);
    this.lcSvc.getContracts(this.profileId).pipe(catchError(() => of([])))
      .subscribe(cs => {
        this.lcContracts.set(cs); this.lcLoading.set(false);
        this.loadCdiRequests(cs);
      });
    this.lcSvc.getLifecycleHistory(this.profileId).pipe(catchError(() => of([])))
      .subscribe(h => this.lcHistory.set(h));
    // The dossier log used to be fetched by app-contract-history itself. That component is
    // gone from this tab, so the page owns the read and passes it down — which is also what
    // lets one refresh after a contract is created cover both lists.
    this.contractHistorySvc.getHistory(this.profileId).pipe(catchError(() => of([])))
      .subscribe(l => this.lcContractLog.set(l));
    // Entity names for the détachement line (origin → host). Fetched once.
    if (!Object.keys(this.lcPaysLabels()).length) {
      this.scopeSvc.scopedPays().subscribe(list =>
        this.lcPaysLabels.set(Object.fromEntries(list.map(p => [p.id, p.frenchLabel]))));
    }
  }

  /**
   * A process step of a contract (start, signature, détachement / mission step). Opens a
   * confirmation modal that explains the step (spec wording) and asks what it needs: a date,
   * a reason, the consents of an intégration définitive.
   */
  openProcessModal(e: { contractId: number; action: ContractProcessActionCode }): void {
    const contract = this.lcContracts().find(c => c.id === e.contractId);
    const option = contract?.processActions?.find(o => o.action === e.action);
    const tpl = this.processTpl();
    if (!contract || !option || !tpl) return;
    this.processCtx.set({ contract, option });
    this.processDate = '';
    this.processComment = '';
    this.processConsent = false;
    this.processAvenant = false;
    this.processFiles.set([]);
    this.lcError.set(null);
    this.modalService.open({
      title: this.translate.instant('PROFILES.PROCESS.ACTION.' + e.action),
      body: tpl,
      minWidth:    '420px',
      minHeight:   '260px',
      resizable:   true,
      maximizable: true,
      buttons: [
        { label: this.translate.instant('PROFILES.COMMON.CANCEL'),  variant: 'secondary', action: ref => ref.close() },
        { label: this.translate.instant('PROFILES.COMMON.CONFIRM'), variant: 'primary',   action: ref => this.confirmProcess(ref) },
      ],
    });
  }

  confirmProcess(ref: ModalRef): void {
    const ctx = this.processCtx();
    if (!ctx || this.lcSaving()) return;
    const o = ctx.option;
    if (o.requiresDate && !this.processDate) {
      this.lcError.set(this.translate.instant('PROFILES.PROCESS.ERR_DATE')); return;
    }
    if (o.requiresComment && !this.processComment.trim()) {
      this.lcError.set(this.translate.instant('PROFILES.PROCESS.ERR_COMMENT')); return;
    }
    if (o.requiresConsent && !(this.processConsent && this.processAvenant)) {
      this.lcError.set(this.translate.instant('PROFILES.PROCESS.ERR_CONSENT')); return;
    }
    // daf-file-upload keeps a rejected file in the list with its error.
    const file = this.processFiles().find(f => !f.error)?.file ?? null;
    if (o.requiresFile && !file) {
      this.lcError.set(this.translate.instant('PROFILES.PROCESS.ERR_FILE')); return;
    }
    this.lcSaving.set(true);
    this.lcError.set(null);
    const call = o.requiresFile && file
      ? this.lcSvc.processWithFile(ctx.contract.id, o.action, this.processComment.trim() || null, file)
      : this.lcSvc.process(ctx.contract.id, {
      action:          o.action,
      date:            o.requiresDate ? this.processDate : null,
      commentaire:     this.processComment.trim() || null,
      employeeConsent: o.requiresConsent ? this.processConsent : undefined,
      avenantSigned:   o.requiresConsent ? this.processAvenant : undefined,
    });
    call.pipe(catchError(err => {
      this.lcError.set(this.extractErrorMessage(err, this.translate.instant('PROFILES.COMMON.GENERIC_ERROR')));
      this.lcSaving.set(false);
      return of(null);
    })).subscribe(r => {
      if (r) {
        this.lcSaving.set(false);
        this.refreshContracts();
        ref.close();
        this.notify.success(this.translate.instant('PROFILES.PROCESS.DONE'));
      }
    });
  }

  onProcessComment(v: string | number | null): void { this.processComment = v == null ? '' : String(v); }

  private refreshContracts(): void {
    this.lcLoaded = false;
    this.loadContracts();
  }

  /** The latest CDI request of each CIVP contract — the contract card shows its status. */
  private loadCdiRequests(contracts: ContractListDto[]): void {
    if (!this.canReadCdi()) return;
    const civp = contracts.filter(c => c.contractTypeCode === 'CIVP');
    if (!civp.length) { this.lcCdiRequests.set({}); return; }
    forkJoin(civp.map(c => this.cdiSvc.latestForContract(c.id).pipe(catchError(() => of(null)))))
      .subscribe(reqs => {
        const byContract: Record<number, CdiConversion | null> = {};
        civp.forEach((c, i) => byContract[c.id] = reqs[i]);
        this.lcCdiRequests.set(byContract);
      });
  }

  openCdiRequestModal(contractId: number): void {
    this.cdiError.set(null);
    this.cdiRequestContract.set(this.lcContracts().find(c => c.id === contractId) ?? null);
  }

  submitCdiRequest(form: SubmitCdiConversionForm): void {
    const contract = this.cdiRequestContract();
    if (!contract || this.cdiSubmitting()) return;
    this.cdiSubmitting.set(true);
    this.cdiError.set(null);
    this.cdiSvc.submit(contract.id, form.payload, form.evaluation).subscribe({
      next: () => {
        this.cdiSubmitting.set(false);
        this.cdiRequestContract.set(null);
        this.notify.success(this.translate.instant('CDI_CONVERSION.REQUEST.SENT'));
        this.loadCdiRequests(this.lcContracts());
      },
      error: err => {
        this.cdiSubmitting.set(false);
        this.cdiError.set(this.extractErrorMessage(err, this.translate.instant('PROFILES.COMMON.GENERIC_ERROR')));
      },
    });
  }

  // ── IT equipment ledger ────────────────────────────────────────────────────
  loadItAssets(force = false): void {
    if (this.assetsLoaded && !force) return;
    this.assetsLoaded = true;
    this.assetsLoading.set(true);
    this.assetSvc.getHistory(this.profileId).subscribe(rows => {
      this.itAssets.set(rows);
      this.assetsLoading.set(false);
    });
    // Needed by the assign form's type picker; cached by RefDataService, so asking again
    // on a later open costs nothing.
    if (!this.assetTypes().length) {
      this.refSvc.getItAssetTypes().subscribe(types => this.assetTypes.set(types));
    }
  }

  openAssignAsset(): void {
    this.editingAsset.set(null);
    this.showAssetForm.set(true);
  }

  openEditAsset(asset: ItAssetAssignmentDto): void {
    this.editingAsset.set(asset);
    this.showAssetForm.set(true);
  }

  closeAssetForm(): void {
    this.showAssetForm.set(false);
    this.editingAsset.set(null);
  }

  onAssetSaved(): void {
    const wasEdit = this.editingAsset() !== null;
    this.closeAssetForm();
    // Re-read rather than splice the returned row in: the tab shows two derived lists and a
    // count, and the server is the one that decides which side a row lands on.
    this.loadItAssets(true);
    this.notify.success(this.translate.instant(
      wasEdit ? 'PROFILES.IT_ASSETS.SAVED' : 'PROFILES.IT_ASSETS.ASSIGNED'));
  }

  openReturnAsset(asset: ItAssetAssignmentDto): void {
    this.returningAsset.set(asset);
  }

  onAssetReturned(): void {
    this.returningAsset.set(null);
    this.loadItAssets(true);
    this.notify.success(this.translate.instant('PROFILES.IT_ASSETS.RETURNED_OK'));
  }

  /**
   * Pulls anything marked 'fourni' on the IT provisioning dossier that is not in the ledger
   * yet. Idempotent server-side, so the button is safe to press twice; an empty result means
   * the ledger is already up to date, which is worth saying rather than looking like a no-op.
   */
  syncItAssets(): void {
    if (this.assetsSyncing()) return;
    this.assetsSyncing.set(true);
    this.assetSvc.syncFromProvisioning(this.profileId).subscribe({
      next: (added) => {
        this.assetsSyncing.set(false);
        this.loadItAssets(true);
        this.notify.success(this.translate.instant(
          added.length ? 'PROFILES.IT_ASSETS.SYNC_ADDED' : 'PROFILES.IT_ASSETS.SYNC_NONE',
          { count: added.length }));
      },
      error: (err) => {
        this.assetsSyncing.set(false);
        this.notify.error(err?.error?.message
          ?? this.translate.instant('PROFILES.IT_ASSETS.SYNC_ERROR'));
      },
    });
  }

  onContractCreated(_contract: ContractDetailDto): void {
    this.showNewContractModal.set(false);
    // One refresh covers both lists now: refreshContracts re-reads the contracts, the
    // lifecycle timeline AND the dossier log, all of which that single submit wrote to.
    this.refreshContracts();
  }

  /**
   * « Décider » — the choices come from the backend (GET /decisions): the admin names them
   * (list « Décision de contrat ») and picks which ones each contract type offers
   * (Listes configurables › Type de contrat). The modal opens at once and fills when they arrive.
   */
  openDecisionModal(contractId: number): void {
    this.selectedContractId = contractId;
    this.decisionOptions.set(null);
    this.decisionId.set(null);
    this.decisionDate = '';
    this.decisionComment = '';
    this.lcError.set(null);
    const tpl = this.decisionTpl();
    if (!tpl) return;
    const contract = this.lcContracts().find(c => c.id === contractId);
    this.modalService.open({
      title: this.translate.instant(contract?.currentStatusCode === 'PERIODE_ESSAI'
        ? 'PROFILES.DECISION.TITLE_TRIAL' : 'PROFILES.DECISION.TITLE_END'),
      body: tpl,
      minWidth:    '420px',
      minHeight:   '300px',
      resizable:   true,
      maximizable: true,
      buttons: [
        { label: this.translate.instant('PROFILES.COMMON.CANCEL'),  variant: 'secondary', action: ref => ref.close() },
        { label: this.translate.instant('PROFILES.COMMON.CONFIRM'), variant: 'primary',   action: ref => this.confirmDecision(ref) },
      ],
    });
    this.lcSvc.getDecisions(contractId).pipe(catchError(err => {
      this.lcError.set(this.extractErrorMessage(err, this.translate.instant('PROFILES.COMMON.GENERIC_ERROR')));
      return of<ContractDecisionOptions>({ moment: null, deadline: null, options: [] });
    })).subscribe(o => {
      this.decisionOptions.set(o);
      // A single available choice is pre-selected; otherwise RH picks explicitly.
      const available = o.options.filter(x => !x.blockedReason);
      if (available.length === 1) this.decisionId.set(available[0].id);
    });
  }

  confirmDecision(ref: ModalRef): void {
    const picked = this.decisionPicked();
    if (this.selectedContractId === null || this.lcSaving()) return;
    if (!picked) {
      this.lcError.set(this.translate.instant('PROFILES.DECISION.ERR_PICK'));
      return;
    }
    if (picked.requiresDate && !this.decisionDate) {
      this.lcError.set(this.translate.instant('PROFILES.DECISION.ERR_DATE'));
      return;
    }
    this.lcSaving.set(true);
    this.lcError.set(null);
    this.lcSvc.decide(this.selectedContractId, {
      decisionId:  picked.id,
      newDate:     picked.requiresDate ? this.decisionDate : null,
      commentaire: this.decisionComment || null,
    }).pipe(catchError(err => {
      this.lcError.set(this.extractErrorMessage(err, this.translate.instant('PROFILES.COMMON.GENERIC_ERROR')));
      this.lcSaving.set(false);
      return of(null);
    })).subscribe(r => {
      if (r) { this.lcSaving.set(false); this.refreshContracts(); ref.close(); }
    });
  }

  onDecisionPick(v: string): void {
    this.decisionId.set(v ? Number(v) : null);
    this.lcError.set(null);
  }

  onDecisionComment(v: string | number | null): void { this.decisionComment = v == null ? '' : String(v); }

  openRenewCDDModal(contractId: number): void {
    this.selectedContractId = contractId;
    this.renewDateFin = '';
    this.renewComment = '';
    this.lcError.set(null);
    const tpl = this.renewCDDTpl();
    if (!tpl) return;
    this.modalService.open({
      title: this.translate.instant('PROFILES.RENEW.MODAL_TITLE'),
      body: tpl,
      minWidth:    '360px',
      minHeight:   '260px',
      resizable:   true,
      maximizable: true,
      buttons: [
        { label: this.translate.instant('PROFILES.COMMON.CANCEL'), variant: 'secondary', action: ref => ref.close() },
        { label: this.translate.instant('PROFILES.RENEW.CONFIRM'), variant: 'primary',   action: ref => this.confirmRenewCDD(ref) },
      ],
    });
  }

  confirmRenewCDD(ref: ModalRef): void {
    if (this.selectedContractId === null || !this.renewDateFin) {
      this.lcError.set(this.translate.instant('PROFILES.RENEW.ERR_DATE'));
      return;
    }
    if (this.lcSaving()) return;
    this.lcSaving.set(true);
    this.lcSvc.renewCDD(this.selectedContractId, {
      newDateFin: this.renewDateFin, commentaire: this.renewComment || null,
    }).pipe(catchError(err => {
      this.lcError.set(this.extractErrorMessage(err, this.translate.instant('PROFILES.COMMON.GENERIC_ERROR')));
      this.lcSaving.set(false);
      return of(null);
    })).subscribe(r => {
      if (r) { this.lcSaving.set(false); this.refreshContracts(); ref.close(); }
    });
  }

  openConvertCDIModal(contractId: number): void {
    this.selectedContractId = contractId;
    // CIVP: start from what the validation retained (V119) — the backend refuses the
    // conversion without an approved request anyway.
    const approved = this.lcCdiRequests()[contractId];
    this.selectedCdiApproval.set(isAwaitingConversion(approved) ? approved : null);
    this.cdiStartDate = isAwaitingConversion(approved) ? (approved!.validatedStartDate ?? '') : '';
    this.cdiComment = '';
    this.lcError.set(null);
    const tpl = this.convertCDITpl();
    if (!tpl) return;
    this.modalService.open({
      title: this.translate.instant('PROFILES.CONVERT.MODAL_TITLE'),
      body: tpl,
      minWidth:    '360px',
      minHeight:   '260px',
      resizable:   true,
      maximizable: true,
      buttons: [
        { label: this.translate.instant('PROFILES.COMMON.CANCEL'),   variant: 'secondary', action: ref => ref.close() },
        { label: this.translate.instant('PROFILES.CONVERT.CONFIRM'), variant: 'primary',   action: ref => this.confirmConvertCDI(ref) },
      ],
    });
  }

  confirmConvertCDI(ref: ModalRef): void {
    if (this.selectedContractId === null || !this.cdiStartDate) {
      this.lcError.set(this.translate.instant('PROFILES.CONVERT.ERR_DATE'));
      return;
    }
    if (this.lcSaving()) return;
    this.lcSaving.set(true);
    this.lcSvc.convertToCDI(this.selectedContractId, {
      cdiStartDate: this.cdiStartDate, commentaire: this.cdiComment || null,
    }).pipe(catchError(err => {
      this.lcError.set(this.extractErrorMessage(err, this.translate.instant('PROFILES.COMMON.GENERIC_ERROR')));
      this.lcSaving.set(false);
      return of(null);
    })).subscribe(r => {
      if (!r) return;
      this.lcSaving.set(false);
      this.refreshContracts();
      ref.close();
      // The validated CDI salary (CIVP → CDI): waiting for approval, or what RH has to do.
      const salary = r.payrollSalaryStatus;
      if (!salary) return;
      const message = this.translate.instant('PROFILES.CONVERT.SALARY.' + salary);
      if (salary === 'SUBMITTED') this.notify.success(message); else this.notify.warning(message);
    });
  }

  // ── Modal-body field bridges ───────────────────────────────────────────────
  onRenewComment(v: string | number | null): void { this.renewComment = v == null ? '' : String(v); }
  onCdiComment(v: string | number | null): void   { this.cdiComment   = v == null ? '' : String(v); }
}

/** `''`, `null` and `undefined` all mean "no value" when diffing form vs profile. */
function normalise(v: unknown): unknown {
  return v === '' || v === undefined ? null : v;
}
