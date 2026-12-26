import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { HasUnsavedChanges } from '../../shared/guards/unsaved-changes.guard';
import { FormsModule } from '@angular/forms';
import { Observable, forkJoin, of, catchError } from 'rxjs';

import {
  BreadcrumbItem, CardComponent, ButtonComponent, DrawerComponent, PageComponent, PageHeaderComponent,
  StatusBadgeComponent, StepperComponent, StepperConfig, StepperStep,
} from '@khalilrebhiitec/daf360';
import type { DrawerConfig } from '@khalilrebhiitec/daf360';
import { OnboardingActivityComponent } from './onboarding-activity.component';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { OnboardingService } from './onboarding.service';
import {
  OnboardingFormData,
  OnboardingProfileDto,
  CompletionResult,
  STEPS,
  contractNeedsEndDate,
} from './onboarding.model';
import { StepIdentityComponent } from './steps/step-identity.component';
import { StepContractComponent } from './steps/step-contract.component';
import { StepContractTermsComponent } from './steps/step-contract-terms.component';
import { StepRegimeComponent } from './steps/step-regime.component';
import { StepPersonalComponent } from './steps/step-personal.component';
import { StepBankComponent } from './steps/step-bank.component';
import { StepEmergencyComponent } from './steps/step-emergency.component';
import { StepSummaryComponent } from './steps/step-summary.component';
import { ConfirmSubmitModalComponent } from './confirm-submit-modal.component';
import { isFemale } from '../../shared/utils/avatar.utils';
import { NotificationService } from '../../core/notification.service';
import { ProfileFieldComponent } from '../../shared/detail/profile-field.component';
import { SectionCardComponent } from '../../shared/detail/section-card.component';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';

/**
 * Steps of the page guide, started from « Aide & guides » on an onboarding file. `tab` is
 * the wizard step to show (see `onGuideStep`): the guide walks the wizard, saving nothing.
 */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'waving_hand', titleKey: 'ONBOARDING_GUIDE.FILE.WELCOME.TITLE', textKey: 'ONBOARDING_GUIDE.FILE.WELCOME.TEXT', tab: '1' },
  { icon: 'badge', titleKey: 'ONBOARDING_GUIDE.FILE.CARD.TITLE', textKey: 'ONBOARDING_GUIDE.FILE.CARD.TEXT', target: 'card', tab: '1' },
  { icon: 'linear_scale', titleKey: 'ONBOARDING_GUIDE.FILE.STEPPER.TITLE', textKey: 'ONBOARDING_GUIDE.FILE.STEPPER.TEXT', target: 'stepper', tab: '1' },
  { icon: 'badge', titleKey: 'ONBOARDING_GUIDE.FILE.IDENTITY.TITLE', textKey: 'ONBOARDING_GUIDE.FILE.IDENTITY.TEXT', target: 'step', tab: '1' },
  { icon: 'work', titleKey: 'ONBOARDING_GUIDE.FILE.POSITION.TITLE', textKey: 'ONBOARDING_GUIDE.FILE.POSITION.TEXT', target: 'step', tab: '2' },
  { icon: 'description', titleKey: 'ONBOARDING_GUIDE.FILE.CONTRACT.TITLE', textKey: 'ONBOARDING_GUIDE.FILE.CONTRACT.TEXT', target: 'step', tab: '3' },
  { icon: 'schedule', titleKey: 'ONBOARDING_GUIDE.FILE.REGIME.TITLE', textKey: 'ONBOARDING_GUIDE.FILE.REGIME.TEXT', target: 'step', tab: '4' },
  { icon: 'person', titleKey: 'ONBOARDING_GUIDE.FILE.PERSONAL.TITLE', textKey: 'ONBOARDING_GUIDE.FILE.PERSONAL.TEXT', target: 'step', tab: '5' },
  { icon: 'account_balance', titleKey: 'ONBOARDING_GUIDE.FILE.BANK.TITLE', textKey: 'ONBOARDING_GUIDE.FILE.BANK.TEXT', target: 'step', tab: '6' },
  { icon: 'emergency', titleKey: 'ONBOARDING_GUIDE.FILE.EMERGENCY.TITLE', textKey: 'ONBOARDING_GUIDE.FILE.EMERGENCY.TEXT', target: 'step', tab: '7' },
  { icon: 'fact_check', titleKey: 'ONBOARDING_GUIDE.FILE.SUMMARY.TITLE', textKey: 'ONBOARDING_GUIDE.FILE.SUMMARY.TEXT', target: 'step', tab: '8' },
  { icon: 'save', titleKey: 'ONBOARDING_GUIDE.FILE.ACTIONS.TITLE', textKey: 'ONBOARDING_GUIDE.FILE.ACTIONS.TEXT', target: 'actions', tab: '8' },
  { icon: 'help', titleKey: 'ONBOARDING_GUIDE.FILE.END.TITLE', textKey: 'ONBOARDING_GUIDE.FILE.END.TEXT', tab: '1' },
];

@Component({
  selector: 'app-onboarding-form',
  standalone: true,
  host: {
    '(window:beforeunload)': 'onBeforeUnload($event)',
    // Back on the tab while the file is locked: IT may have assigned the email meanwhile.
    '(window:focus)': 'onWindowFocus()',
  },
  imports: [
    CardComponent,
    ButtonComponent,
    PageComponent,
    PageHeaderComponent,
    StatusBadgeComponent,
    StepperComponent,
    ProfileFieldComponent,
    SectionCardComponent,
    FormsModule,
    StepIdentityComponent,
    StepContractComponent,
    StepContractTermsComponent,
    StepRegimeComponent,
    StepPersonalComponent,
    StepBankComponent,
    StepEmergencyComponent,
    StepSummaryComponent,
    ConfirmSubmitModalComponent,
    PageGuideComponent,
    DrawerComponent,
    OnboardingActivityComponent,
    TranslatePipe,
  ],
  templateUrl: './onboarding-form.component.html',
  styleUrl: './onboarding-form.component.scss',
})
export class OnboardingFormComponent implements OnInit, HasUnsavedChanges {
  private route   = inject(ActivatedRoute);
  private router  = inject(Router);
  private service = inject(OnboardingService);
  private translate = inject(TranslateService);
  private notify  = inject(NotificationService);

  /** Photo picked in step 1, held in memory; uploaded after the profile is created. */
  readonly selectedPhoto = signal<File | null>(null);
  /** RIB/bank attestation picked in the bank step; uploaded after the profile is created. */
  readonly selectedCertification = signal<File | null>(null);

  /** Panneau « Activité » du dossier : tout le parcours du nouvel arrivant. */
  readonly activityLogOpen = signal(false);
  readonly activityLogConfig = computed<DrawerConfig>(() => {
    this.translate.currentLang();
    return {
      title:      this.translate.instant('ONBOARDING.ACTIVITY.TITLE'),
      icon:       'history',
      side:       'right',
      width:      '760px',
      closeLabel: this.translate.instant('ONBOARDING.ACTIVITY.BUTTON'),
      showToggle: false,
    };
  });

  // State
  candidateId      = signal(0);
  currentStep      = signal(1);
  formData         = signal<OnboardingFormData | null>(null);
  draftData        = signal<OnboardingProfileDto>({});
  /**
   * Whole-page skeleton — first load only (UI-PLAYBOOK §5). Kept separate from
   * `loading` so a later re-fetch never blanks the header and the wizard.
   */
  firstLoad        = signal(true);
  loading          = signal(true);
  saving           = signal(false);
  submitting       = signal(false);
  showConfirmModal = signal(false);
  error            = signal<string | null>(null);
  successMsg       = signal<string | null>(null);

  // Constants
  readonly STEPS = computed(() => {
    this.translate.currentLang();
    return STEPS.map(s => ({
      number: s.number,
      label: this.translate.instant('ONBOARDING.STEPS.' + s.key.toUpperCase()),
    }));
  });
  readonly totalSteps = STEPS.length;

  // ── daf-stepper (4.14.0) ───────────────────────────────────────────────────
  /**
   * No `completed` flag on purpose: progress here IS positional — a step counts as
   * done once you are past it — which is the lib's default inference. Setting the
   * flag on any step would switch that off for the whole rail (§10g).
   */
  /**
   * The rail's steps. Each carries its icon, as on `/rh/offboarding/:id` and
   * `/rh/candidates/:id` — eight steps at this width give each label about 80px, and an
   * icon is what makes a step recognisable once its name is truncated or quiet.
   */
  readonly stepperSteps = computed<StepperStep[]>(() =>
    this.STEPS().map((s, i) => ({ title: s.label, icon: this.STEP_ICONS[i] })),
  );

  /**
   * One Material Symbol per step, shared by the rail and by the heading of the section
   * card holding the step content — so the step reads like a section of the record on
   * `/rh/profiles/:id` rather than a bare panel. Indexed by `STEPS` order: identité ·
   * poste · contrat · régime · personnel · banque · urgence · récapitulatif — keep it
   * the same length as STEPS.
   */
  private readonly STEP_ICONS = [
    'badge', 'work', 'description', 'schedule', 'person', 'account_balance',
    'emergency', 'fact_check',
  ];
  readonly currentStepLabel = computed(() => this.STEPS()[this.currentStep() - 1]?.label ?? '');
  readonly currentStepIcon  = computed(() => this.STEP_ICONS[this.currentStep() - 1] ?? '');

  /**
   * `header-only`: the page keeps its own Précédent / Suivant / Soumettre bar.
   *
   * `labelDensity: 'quiet'` because the step's name is ALREADY printed,
   * as the heading of the section card immediately below the rail. In `strong`
   * (11px bold uppercase, tracked) eight labels competed with that heading and, at
   * roughly 80px per step, wrapped onto two and three lines at uneven heights — which
   * is what pulled the circles off the progress track.
   */
  readonly stepperConfig = computed<StepperConfig>(() => {
    this.translate.currentLang();
    return {
      chrome:         'header-only',
      labelDensity:   'quiet',
      clickableSteps: !this.itBlocked(),   // a hired file stays browsable, read-only
      stepperLabel:   this.translate.instant('ONBOARDING.STEPPER_ARIA'),
    };
  });

  /** Onboarding ▸ the employee being onboarded. */
  readonly breadcrumbs = computed<BreadcrumbItem[]>(() => {
    this.translate.currentLang();
    const name = `${this.firstName()} ${this.lastName()}`.trim();
    return [
      { label: this.translate.instant('ONBOARDING.LIST.TITLE'), link: '/rh/onboarding' },
      { label: name || `#${this.candidateId()}` },
    ];
  });

  // Computed
  readonly ms365Email  = computed(() => this.formData()?.ms365Email ?? '');
  readonly firstName   = computed(() => this.draftData().firstName  ?? this.formData()?.firstName ?? '');
  readonly lastName    = computed(() => this.draftData().lastName   ?? this.formData()?.lastName  ?? '');
  readonly hasDraft    = computed(() => this.formData()?.hasDraft   ?? false);
  readonly draftSavedAt = computed(() => this.formData()?.draftSavedAt ?? null);

  // ── IT gate (V163) ────────────────────────────────────────────────────────
  /**
   * IT has not assigned the Microsoft 365 email: the whole wizard is locked (the server
   * refuses draft, upload and completion too) and the alert offers « Relancer l'IT ».
   */
  readonly itBlocked = computed(() => this.formData()?.itBlocked ?? false);
  /**
   * The candidate is already HIRED: the employee file exists and the server refuses any
   * draft or completion (ONBOARDING_STATUS_INVALID). The wizard stays readable but locked.
   */
  readonly alreadyHired   = computed(() => this.formData()?.candidateStatus === 'HIRED');
  readonly hiredProfileId = computed(() => this.formData()?.employeeProfileId ?? null);
  /** Nothing can be edited: IT gate, or the file is already closed. */
  readonly locked = computed(() => this.itBlocked() || this.alreadyHired());

  openHiredProfile(): void {
    const id = this.hiredProfileId();
    if (id) this.router.navigate(['/rh/profiles', id]);
  }

  readonly reminding = signal(false);
  readonly reminderLastAt   = signal<string | null>(null);
  readonly reminderLastBy   = signal<string | null>(null);
  readonly reminderNextAt   = signal<string | null>(null);
  /** One reminder per 24 h per file — the server enforces it, the button mirrors it. */
  readonly canRemind = computed(() => {
    const next = this.reminderNextAt();
    return !this.reminding() && (!next || new Date(next).getTime() <= Date.now());
  });
  private refreshing = false;

  // Profile photo card
  readonly photoFailed = signal(false);
  /** Data-URL preview of a picked photo — overrides the placeholder avatar in the card. */
  readonly photoPreview = signal<string | null>(null);

  resolvePhoto(fd: OnboardingFormData): string {
    return isFemale(fd.gender)
      ? '/images/avatars/female.png'
      : '/images/avatars/male.png';
  }

  /**
   * Photo picked via the candidate card. Validated client-side (same rules as the
   * profile page), previewed in-memory, and held in `selectedPhoto` for upload after
   * the profile is created. Warns that it's only persisted once onboarding completes.
   */
  onPhotoChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) { this.notify.error(this.translate.instant('PROFILES.PHOTO.ERR_FORMAT')); input.value = ''; return; }
    if (file.size > 3 * 1024 * 1024)  { this.notify.error(this.translate.instant('PROFILES.PHOTO.ERR_SIZE'));   input.value = ''; return; }
    const reader = new FileReader();
    reader.onload = () => this.photoPreview.set(reader.result as string);
    reader.readAsDataURL(file);
    this.selectedPhoto.set(file);
    this.photoFailed.set(false);
    this.notify.warning(this.translate.instant('ONBOARDING.FORM.PHOTO_WARNING'));
  }

  candidateInitials(fd: OnboardingFormData): string {
    return ((fd.firstName ?? '')[0] ?? '').toUpperCase()
         + ((fd.lastName  ?? '')[0] ?? '').toUpperCase();
  }

  ngOnInit(): void {
    const id = Number(this.route.snapshot.paramMap.get('candidateId'));
    this.candidateId.set(id);

    this.service.getOnboardingForm(id).subscribe({
      next: (data) => {
        this.applyForm(data);
        this.loading.set(false);
        this.firstLoad.set(false);
      },
      error: () => {
        this.error.set(this.translate.instant('ONBOARDING.FORM.ERR_LOAD_FORM'));
        this.loading.set(false);
        this.firstLoad.set(false);
      },
    });
  }

  /**
   * The tab regains focus while the file is locked: re-read it, so it unlocks as soon as
   * IT has assigned the email — without a reload. Nothing can have been typed while locked
   * (the wizard is inert), so re-seeding the draft loses nothing.
   */
  onWindowFocus(): void {
    if (!this.itBlocked() || this.refreshing || !this.candidateId()) return;
    this.refreshing = true;
    this.service.getOnboardingForm(this.candidateId()).subscribe({
      next: (data) => {
        this.refreshing = false;
        if (!data.itBlocked) {
          this.applyForm(data);
          this.error.set(null);
          this.flash(this.translate.instant('ONBOARDING.FORM.IT_GATE.UNLOCKED'));
        }
      },
      error: () => { this.refreshing = false; },
    });
  }

  /** « Relancer l'IT » — in-app reminder to the IT team, once per 24 h per file. */
  onRemindIt(): void {
    if (!this.canRemind()) return;
    this.reminding.set(true);
    this.service.remindIt(this.candidateId()).subscribe({
      next: (res) => {
        this.reminding.set(false);
        this.reminderLastAt.set(res.itReminderLastSentAt);
        this.reminderLastBy.set(res.itReminderLastSentBy);
        this.reminderNextAt.set(res.itReminderNextAllowedAt);
        this.notify.success(this.translate.instant('ONBOARDING.FORM.IT_GATE.REMIND_SENT'));
      },
      error: (err) => {
        this.reminding.set(false);
        const code = err?.error?.code;
        if (code === 'ONBOARDING_IT_ALREADY_READY') {
          // IT finished in the meantime: re-read the file, which unlocks it.
          this.onWindowFocus();
          return;
        }
        this.notify.error(this.translate.instant(code === 'ONBOARDING_IT_REMINDER_TOO_SOON'
          ? 'ONBOARDING.FORM.IT_GATE.REMIND_TOO_SOON'
          : 'ONBOARDING.FORM.IT_GATE.REMIND_FAILED'));
      },
    });
  }

  /** Date + time of a reminder, in the UI language. */
  formatDateTime(value: string | null | undefined): string {
    if (!value) return '—';
    const lang = this.translate.currentLang() || 'fr';
    const locale = lang === 'en' ? 'en-GB' : lang === 'ar' ? 'ar-TN' : 'fr-FR';
    return new Date(value).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' });
  }

  private applyForm(data: OnboardingFormData): void {
    this.formData.set(data);
    this.reminderLastAt.set(data.itReminderLastSentAt ?? null);
    this.reminderLastBy.set(data.itReminderLastSentBy ?? null);
    this.reminderNextAt.set(data.itReminderNextAllowedAt ?? null);
    this.draftData.set({
      // Identity
      firstName:               data.firstName,
      lastName:                data.lastName,
      dateOfBirth:             data.dateOfBirth             ?? undefined,
      nationality:             data.nationality             ?? undefined,
      nationalityId:           data.nationalityId           ?? undefined,
      nationalId:              data.nationalId              ?? undefined,
      gender:                  data.gender                  ?? undefined,
      passportNumber:          data.passportNumber          ?? undefined,
      personalPhone:           data.personalPhone           ?? undefined,
      // Employment
      contractType:            data.contractType            ?? undefined,
      hireDate:                data.hireDate                ?? undefined,
      contractEndDate:         data.contractEndDate         ?? undefined,
      probationEndDate:        data.probationEndDate        ?? undefined,
      isOnProbation:           data.isOnProbation           ?? false,
      civpAnetiReference:      data.civpAnetiReference      ?? undefined,
      civpConventionDate:      data.civpConventionDate      ?? undefined,
      // The signed PDF of the draft: without it, submitting before opening step 3 dropped it.
      contractDocumentUrl:     data.contractDocumentUrl     ?? undefined,
      contractDocumentName:    data.contractDocumentName    ?? undefined,
      // Dimension FK IDs (for dropdowns)
      gradeId:                 data.gradeId                 ?? undefined,
      disciplineId:            data.disciplineId            ?? undefined,
      nogLevelId:              data.nogLevelId              ?? undefined,
      departmentId:            data.departmentId            ?? undefined,
      // Regime
      regimeTemplateId:        data.selectedRegimeId        ?? undefined,
      // Personal & Social
      cnssNumber:              data.cnssNumber              ?? undefined,
      cnssAffiliationDate:     data.cnssAffiliationDate     ?? undefined,
      maritalStatus:           data.maritalStatus           ?? undefined,
      numberOfChildren:        data.numberOfChildren        ?? undefined,
      personalAddress:         data.personalAddress         ?? undefined,
      // Bank / RIB
      bankId:                  data.bankId                  ?? undefined,
      bankName:                data.bankName                ?? undefined,
      bankAccountNumber:       data.bankAccountNumber       ?? undefined,
      rib:                     data.rib                     ?? undefined,
      iban:                    data.iban                    ?? undefined,
      socialSecurityNumber:    data.socialSecurityNumber    ?? undefined,
      taxId:                   data.taxId                   ?? undefined,
      // Emergency contact
      emergencyContactName:    data.emergencyContactName    ?? undefined,
      emergencyContactRelation: data.emergencyContactRelation ?? undefined,
      emergencyContactPhone:   data.emergencyContactPhone   ?? undefined,
    });
    this.savedDraft.set(JSON.stringify(this.draftData()));
  }

  // ── Unsaved changes ───────────────────────────────────────────────────────
  /** The draft as last loaded or saved; null until the form is loaded. */
  private readonly savedDraft = signal<string | null>(null);
  /** Set once the file is created, so the guard lets the success page open. */
  private submitted = false;

  /**
   * Read by `unsavedChangesGuard` and on `beforeunload`. The photo and the bank
   * certificate count too: they are never part of the draft, so leaving loses them.
   */
  hasUnsavedChanges(): boolean {
    const saved = this.savedDraft();
    if (this.submitted || saved === null) return false;
    return saved !== JSON.stringify(this.draftData())
      || !!this.selectedPhoto() || !!this.selectedCertification();
  }

  /** Closing the tab or reloading: the browser's own « leave the page? » prompt. */
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges()) event.preventDefault();
  }

  onStepChanged(partial: Partial<OnboardingProfileDto>): void {
    this.draftData.update(d => ({ ...d, ...partial }));
  }

  nextStep(): void {
    if (this.currentStep() < this.totalSteps) {
      this.currentStep.update(s => s + 1);
    }
  }

  prevStep(): void {
    if (this.currentStep() > 1) {
      this.currentStep.update(s => s - 1);
    }
  }

  goToStep(n: number): void {
    this.currentStep.set(n);
  }

  readonly guideSteps = GUIDE_STEPS;

  /** The guide shows a wizard step (its `tab`): plain navigation, nothing is saved. */
  onGuideStep(step: string): void {
    const n = Number(step);
    if (n >= 1 && n <= this.totalSteps) this.goToStep(n);
  }

  onSaveDraft(): void {
    if (this.locked()) return;
    this.saving.set(true);
    const sent = JSON.stringify(this.draftData());
    this.service.saveDraft(this.candidateId(), this.draftData()).subscribe({
      next: () => {
        this.savedDraft.set(sent);
        this.saving.set(false);
        this.flash(this.translate.instant('ONBOARDING.FORM.DRAFT_SAVED'));
      },
      error: (err) => {
        this.saving.set(false);
        this.error.set(this.translate.instant(err?.error?.code === 'ONBOARDING_IT_NOT_READY'
          ? 'ONBOARDING.FORM.IT_GATE.ERR_LOCKED'
          : 'ONBOARDING.FORM.ERR_SAVE_DRAFT'));
      },
    });
  }

  openConfirmModal(): void {
    const d = this.draftData();
    if (this.alreadyHired()) return;
    // The whole file is locked until IT assigns the Microsoft 365 email (V163); the
    // profile is created on that account.
    if (this.itBlocked() || !this.ms365Email()) {
      this.error.set(this.translate.instant('ONBOARDING.FORM.ERR_IT_ACCOUNT_PENDING'));
      return;
    }
    if (!d.hireDate) {
      this.error.set(this.translate.instant('ONBOARDING.FORM.ERR_HIRE_DATE_REQUIRED'));
      this.currentStep.set(2);
      return;
    }
    if (!d.contractType) {
      this.error.set(this.translate.instant('ONBOARDING.FORM.ERR_CONTRACT_REQUIRED'));
      this.currentStep.set(2);
      return;
    }
    // Without it the server refuses the contract (CDD, CIVP, stage, détachement).
    if (contractNeedsEndDate(d.contractNature ?? d.contractType) && !d.contractEndDate) {
      this.error.set(this.translate.instant('ONBOARDING.FORM.ERR_CONTRACT_END_REQUIRED'));
      this.currentStep.set(2);
      return;
    }
    // Contrat is step 3 now, so every target below shifted by one. The préavis is
    // deliberately NOT required: it can legitimately be unknown, and completion then resolves
    // it from the offer or the grade. Blocking here would strand a hire over a figure the
    // backend can work out.
    if (!d.regimeTemplateId) {
      this.error.set(this.translate.instant('ONBOARDING.FORM.ERR_REGIME_REQUIRED'));
      this.currentStep.set(4);
      return;
    }
    if (!d.cnssNumber) {
      this.error.set(this.translate.instant('ONBOARDING.FORM.ERR_CNSS_REQUIRED'));
      this.currentStep.set(5);
      return;
    }
    if (!d.rib) {
      this.error.set(this.translate.instant('ONBOARDING.FORM.ERR_RIB_REQUIRED'));
      this.currentStep.set(6);
      return;
    }
    if (!this.selectedCertification()) {
      this.error.set(this.translate.instant('ONBOARDING.FORM.ERR_CERT_REQUIRED'));
      this.currentStep.set(6);
      return;
    }
    this.error.set(null);
    this.showConfirmModal.set(true);
  }

  onSubmitConfirmed(): void {
    this.submitting.set(true);
    this.service.completeProfile(this.candidateId(), this.draftData()).subscribe({
      next: (result) => {
        this.showConfirmModal.set(false);
        // Profile now exists — upload the in-memory attachments (photo + RIB attestation)
        // if picked, then navigate. Upload failures are non-blocking: the profile was
        // created either way; the HR can re-attach from the profile page.
        const pid = result.employeeProfileId;
        const photo = this.selectedPhoto();
        const cert  = this.selectedCertification();
        let failed = false;
        const uploads: Observable<unknown>[] = [];
        if (photo && pid) uploads.push(this.service.uploadPhoto(pid, photo).pipe(catchError(() => { failed = true; return of(null); })));
        if (cert && pid)  uploads.push(this.service.uploadDocument(pid, cert, 'RIB').pipe(catchError(() => { failed = true; return of(null); })));

        if (!uploads.length) {
          this.submitting.set(false);
          this.goToSuccess(result);
          return;
        }
        forkJoin(uploads).subscribe(() => {
          this.submitting.set(false);
          if (failed) this.notify.warning(this.translate.instant('ONBOARDING.FORM.UPLOAD_PARTIAL_FAILED'));
          this.goToSuccess(result);
        });
      },
      error: (err) => {
        this.submitting.set(false);
        this.showConfirmModal.set(false);
        const msg = err?.error?.detail ?? err?.error?.title ?? this.translate.instant('ONBOARDING.FORM.ERR_CREATE');
        this.error.set(msg);
      },
    });
  }

  private goToSuccess(result: CompletionResult): void {
    this.submitted = true;   // the file exists now: nothing left to lose
    this.router.navigate(['../success'], {
      relativeTo: this.route,
      queryParams: {
        profileId:  result.employeeProfileId,
        userId:     result.userId,
        ms365Email: result.ms365Email,
        fullName:   this.firstName() + ' ' + this.lastName(),
        contractId:     result.contractId ?? '',
        contractStatus: result.contractStatusCode ?? '',
        contractStart:  result.contractStartDate ?? '',
        salaryStatus:   result.payrollSalaryStatus ?? '',
        awaitingSignature: result.contractAwaitingSignature ? '1' : '',
      },
    });
  }

  private flash(msg: string): void {
    this.successMsg.set(msg);
    setTimeout(() => this.successMsg.set(null), 3500);
  }

  formatDate(value: string | null | undefined): string {
    if (!value) return '—';
    return value.slice(0, 10);
  }

  goBack(): void {
    this.router.navigate(['../'], { relativeTo: this.route });
  }
}
