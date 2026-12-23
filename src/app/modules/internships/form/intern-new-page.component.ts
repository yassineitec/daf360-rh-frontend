import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { catchError, concatMap, forkJoin, from, map, of, switchMap, toArray } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  ButtonComponent, CardComponent, FormFieldComponent, PageComponent, PageHeaderComponent, StepperComponent,
} from '@khalilrebhiitec/daf360';
import type {
  BreadcrumbItem, ButtonOptions, PageHeaderBadge, StepperConfig, StepperStep,
} from '@khalilrebhiitec/daf360';

import { UserStore } from '../../../core/user.store';
import { NotificationService } from '../../../core/notification.service';
import { ConfigurableListService } from '../../../core/lists/configurable-list.service';
import { ListValue } from '../../../core/lists/configurable-list.model';
import { RefDataService } from '../../../core/ref/ref-data.service';
import { RefDataItem } from '../../../core/ref/ref-data.model';
import { WizardStepCardComponent } from '../../../shared/wizard/wizard-step-card.component';
import { PageGuideComponent } from '../../../shared/guide/page-guide.component';
import { GuideStep } from '../../../shared/guide/page-guide.types';
import { InternshipService } from '../internship.service';
import {
  InternDossier, InternIdentityPayload, InternshipPayload, PaysOption, SupervisorOption,
} from '../internship.model';
import {
  dossierLink, EMAIL_PATTERN, errorMessage, FormError, formatAmount, localeDate, localeOf, STAGES_BASE, translateErrors,
} from '../internship-display';
import {
  cleanIdentity, emptyIdentity, identityErrors, InternIdentityFieldsComponent,
} from './intern-identity-fields.component';
import {
  cleanInternship, emptyInternship, internshipErrors, InternshipFieldsComponent,
} from './internship-fields.component';
import { PendingDocument, pendingDocErrors } from './pending-documents';
import { PendingDocumentsBlockComponent } from './pending-documents-block.component';

const GUIDE_STEPS: GuideStep[] = [
  { icon: 'person_add', titleKey: 'INTERNSHIPS_GUIDE.NEW.WELCOME.TITLE', textKey: 'INTERNSHIPS_GUIDE.NEW.WELCOME.TEXT' },
  { icon: 'linear_scale', titleKey: 'INTERNSHIPS_GUIDE.NEW.BLOCKS.TITLE', textKey: 'INTERNSHIPS_GUIDE.NEW.BLOCKS.TEXT', target: 'wizard-rail' },
  { icon: 'rule', titleKey: 'INTERNSHIPS_GUIDE.NEW.CHECKS.TITLE', textKey: 'INTERNSHIPS_GUIDE.NEW.CHECKS.TEXT', target: 'wizard-next' },
];

type Step = 1 | 2 | 3 | 4 | 5;
const LAST_STEP: Step = 5;

/** Card head of each step (i18n keys). */
const STEP_META: Record<Step, { icon: string; title: string; subtitle: string }> = {
  1: { icon: 'person',      title: 'INTERNSHIPS.NEW.WIZARD.STEP_INTERN',     subtitle: 'INTERNSHIPS.NEW.WIZARD.SUB_INTERN' },
  2: { icon: 'school',      title: 'INTERNSHIPS.NEW.WIZARD.STEP_ACADEMIC',   subtitle: 'INTERNSHIPS.NEW.WIZARD.SUB_ACADEMIC' },
  3: { icon: 'work',        title: 'INTERNSHIPS.NEW.WIZARD.STEP_INTERNSHIP', subtitle: 'INTERNSHIPS.NEW.WIZARD.SUB_INTERNSHIP' },
  4: { icon: 'folder_open', title: 'INTERNSHIPS.NEW.WIZARD.STEP_DOCUMENTS',  subtitle: 'INTERNSHIPS.NEW.WIZARD.SUB_DOCUMENTS' },
  5: { icon: 'fact_check',  title: 'INTERNSHIPS.NEW.WIZARD.STEP_RECAP',      subtitle: 'INTERNSHIPS.NEW.WIZARD.SUB_RECAP' },
};

/** Fields of block B (academic) in `identityErrors` — the rest belongs to block A. */
const ACADEMIC_FIELDS = new Set(['SCHOOL', 'SPECIALTY', 'STUDY_LEVEL', 'ACADEMIC_YEAR']);
const isAcademic = (e: FormError) =>
  e.key === 'INTERNSHIPS.FORM.ERR.ACADEMIC_YEAR' || ACADEMIC_FIELDS.has(String(e.params?.['field'] ?? ''));

interface RecapRow { label: string; value: string; wide?: boolean; }
interface RecapSection { step: Step; icon: string; title: string; rows: RecapRow[]; }

/**
 * `/rh/stages/stagiaires/nouveau` — « Nouveau dossier stagiaire » (§4.2) as a five-step
 * wizard, on the /finance/affaires/new model: Stagiaire (A + country) → Parcours (B) →
 * Stage (C) → Documents (D) → Récapitulatif. It creates the intern AND their first
 * internship in one call; the files are uploaded one by one right after (a failed upload
 * never undoes the dossier, which opens with the list of the files not sent).
 *
 * « Suivant » is enabled only when the current step passes the same checks as the server
 * (InternRules); the hint under the card names the first missing point. The rail lets the
 * user jump back to any step already reached. The country is picked at step 1 and locked
 * afterwards: changing it drops the department and supervisor (they belong to a country).
 */
@Component({
  selector: 'rh-intern-new-page',
  standalone: true,
  imports: [
    PageComponent, PageHeaderComponent, ButtonComponent, CardComponent, FormFieldComponent, StepperComponent, WizardStepCardComponent,
    InternIdentityFieldsComponent, InternshipFieldsComponent, PendingDocumentsBlockComponent, TranslatePipe,
    PageGuideComponent,
  ],
  templateUrl: './intern-new-page.component.html',
})
export class InternNewPageComponent implements OnInit {
  readonly guideSteps = GUIDE_STEPS;

  private svc = inject(InternshipService);
  private lists = inject(ConfigurableListService);
  private ref = inject(RefDataService);
  private userStore = inject(UserStore);
  private translate = inject(TranslateService);
  private notify = inject(NotificationService);
  private router = inject(Router);
  /** Leaving the page stops the uploads chain: `done()` never navigates from a page already left. */
  private destroyRef = inject(DestroyRef);

  readonly loading = signal(true);
  readonly submitting = signal(false);
  readonly error = signal<string | null>(null);

  readonly step = signal<Step>(1);
  /** Furthest step reached: the rail lets the user come back to any of them. */
  private readonly maxStep = signal<Step>(1);

  readonly paysOptions = signal<PaysOption[]>([]);
  readonly identity = signal<InternIdentityPayload>(emptyIdentity());
  readonly internship = signal<InternshipPayload>(emptyInternship());
  /** Step 1 — e-mail professionnel (facultatif) : rempli, le profil collaborateur est créé avec le dossier. */
  readonly workEmail = signal('');
  readonly workEmailError = computed(() => {
    this.lang();
    const e = this.workEmail().trim();
    return e && !EMAIL_PATTERN.test(e) ? this.translate.instant('INTERNSHIPS.FORM.ERR.EMAIL') : '';
  });
  onWorkEmail(v: string | number | null): void { this.workEmail.set(v == null ? '' : String(v)); }
  /** Step 4 — sent after the creation. */
  readonly documents = signal<PendingDocument[]>([]);

  readonly noPays = computed(() => !this.loading() && this.paysOptions().length === 0);
  readonly currency = computed(() =>
    this.paysOptions().find(p => p.id === this.identity().paysId)?.currency ?? null);

  // ── Libellés (pastilles du titre + récapitulatif) ─────────────────────────
  // Lists are cached by ConfigurableListService / RefDataService: the field components ask the same.
  private readonly lang = computed(() => this.translate.currentLang());
  private readonly locale = computed(() => localeOf(this.lang()));
  private readonly types = this.listSignal('INTERNSHIP_TYPE');
  private readonly schools = this.listSignal('SCHOOL');
  private readonly studyLevels = this.listSignal('STUDY_LEVEL');
  private readonly docTypes = this.listSignal('INTERN_DOCUMENT_TYPE');
  private readonly departments = signal<RefDataItem[]>([]);
  private readonly supervisors = signal<SupervisorOption[]>([]);

  constructor() {
    toObservable(computed(() => this.identity().paysId)).pipe(
      switchMap(paysId => paysId
        ? forkJoin([
            this.svc.supervisors(paysId).pipe(catchError(() => of([] as SupervisorOption[]))),
            this.ref.getDepartments(paysId).pipe(catchError(() => of([] as RefDataItem[]))),
          ])
        : of([[], []] as [SupervisorOption[], RefDataItem[]])),
      takeUntilDestroyed(),
    ).subscribe(([supervisors, departments]) => {
      this.supervisors.set(supervisors);
      this.departments.set(departments);
    });
  }

  private listSignal(code: string) {
    return toSignal(this.lists.getListValues(code).pipe(catchError(() => of([] as ListValue[]))),
      { initialValue: [] as ListValue[] });
  }

  private label(v: { labelFr: string; labelEn: string } | undefined): string {
    if (!v) return '';
    return this.lang() === 'en' ? (v.labelEn || v.labelFr) : (v.labelFr || v.labelEn);
  }

  private readonly paysLabel = computed(() =>
    this.paysOptions().find(p => p.id === this.identity().paysId)?.label ?? '');
  private readonly typeLabel = computed(() =>
    this.label(this.types().find(v => v.id === this.internship().typeId)));
  private readonly supervisorName = computed(() =>
    this.supervisors().find(s => s.id === this.internship().supervisorUserId)?.fullName ?? '');
  private readonly period = computed(() => {
    const { startDate, endDate } = this.internship();
    if (!startDate || !endDate) return '';
    return `${localeDate(startDate, this.locale())} → ${localeDate(endDate, this.locale())}`;
  });

  // ── Contrôles par étape ──────────────────────────────────────────────────

  private stepErrors(step: Step): FormError[] {
    switch (step) {
      case 1: return [
        ...identityErrors(this.identity(), true).filter(e => !isAcademic(e)),
        ...(this.workEmailError() ? [{ key: 'INTERNSHIPS.FORM.ERR.EMAIL' }] : []),
      ];
      case 2: return identityErrors(this.identity(), true).filter(isAcademic);
      case 3: return internshipErrors(this.internship());
      case 4: return pendingDocErrors(this.documents().map(d => ({ name: d.file.name, size: d.file.size, typeId: d.typeId })));
      default: return [];
    }
  }

  private readonly currentErrors = computed(() => this.stepErrors(this.step()));
  private readonly canGoNext = computed(() => !this.noPays() && this.currentErrors().length === 0);

  /** The first point missing on the current step, under the card. */
  readonly stepHint = computed(() => {
    this.lang();
    const first = this.currentErrors()[0];
    if (!first || this.submitting()) return null;
    return translateErrors([first], (k, p) => this.translate.instant(k, p))[0] ?? null;
  });

  // ── En-tête ──────────────────────────────────────────────────────────────

  readonly stepMeta = computed(() => STEP_META[this.step()]);

  readonly breadcrumbs = computed<BreadcrumbItem[]>(() => {
    this.lang();
    return [
      { label: this.translate.instant('NAV.INTERNSHIPS_LIST'), link: [STAGES_BASE, 'stagiaires'] },
      { label: this.translate.instant('INTERNSHIPS.NEW.TITLE') },
    ];
  });

  /** The dossier being typed, in pills — a value not typed yet adds no empty pill. */
  readonly headerBadges = computed<PageHeaderBadge[]>(() => {
    const badges: PageHeaderBadge[] = [];
    if (this.paysLabel()) badges.push({ label: this.paysLabel(), icon: 'public', variant: 'neutral' });
    if (this.typeLabel()) badges.push({ label: this.typeLabel(), icon: 'work', variant: 'teal' });
    if (this.period()) badges.push({ label: this.period(), icon: 'date_range', variant: 'neutral' });
    if (this.supervisorName()) badges.push({ label: this.supervisorName(), icon: 'supervisor_account', variant: 'secondary' });
    return badges;
  });

  // ── Rail + barre d'actions ───────────────────────────────────────────────

  readonly stepperSteps = computed<StepperStep[]>(() => {
    this.lang();
    const reached = Math.max(this.maxStep(), this.step());
    return ([1, 2, 3, 4, 5] as Step[]).map(s => ({
      title: this.translate.instant(STEP_META[s].title),
      completed: s < reached,
      disabled: s > reached || this.submitting(),
    }));
  });

  readonly stepperConfig = computed((): StepperConfig => {
    this.lang();
    return {
      nextLabel: this.translate.instant('INTERNSHIPS.NEW.WIZARD.NEXT'),
      prevLabel: this.translate.instant('INTERNSHIPS.NEW.WIZARD.PREV'),
      cancelLabel: this.translate.instant('INTERNSHIPS.COMMON.CANCEL'),
      finishLabel: this.translate.instant('INTERNSHIPS.NEW.SUBMIT'),
      showCancel: true,
      chrome: 'header-only',
      labelDensity: 'quiet',
      clickableSteps: true,
      stepperLabel: this.translate.instant('INTERNSHIPS.NEW.WIZARD.PROGRESS'),
    };
  });

  readonly nextButton = computed<ButtonOptions>(() => {
    this.lang();
    const last = this.step() === LAST_STEP;
    return {
      variant: 'teal',
      pill: true,
      label: this.translate.instant(last ? 'INTERNSHIPS.NEW.SUBMIT' : 'INTERNSHIPS.NEW.WIZARD.NEXT'),
      iconEnd: last ? 'person_add' : 'arrow_forward',
      loading: this.submitting(),
      disabled: !this.canGoNext() || this.submitting(),
    };
  });

  // ── Récapitulatif ────────────────────────────────────────────────────────

  readonly recap = computed<RecapSection[]>(() => {
    const id = this.identity();
    const s = this.internship();
    const loc = this.locale();
    const school = id.schoolValueId ? this.label(this.schools().find(v => v.id === id.schoolValueId)) : (id.schoolLabel ?? '');
    const department = this.label(this.departments().find(d => d.id === s.departmentId));
    const f = (k: string) => `INTERNSHIPS.FORM.${k}`;
    return [
      { step: 1, icon: STEP_META[1].icon, title: STEP_META[1].title, rows: [
        { label: f('PAYS'), value: this.paysLabel() },
        { label: f('LAST_NAME'), value: id.lastName },
        { label: f('FIRST_NAME'), value: id.firstName },
        { label: f('PHONE'), value: id.phone },
        { label: f('EMAIL'), value: id.email },
        { label: 'INTERNSHIPS.NEW.WORK_EMAIL', value: this.workEmail().trim()
            || this.translate.instant('INTERNSHIPS.NEW.WORK_EMAIL_NONE') },
        { label: f('ID_NUMBER'), value: id.idNumber ?? '' },
        { label: f('BIRTH_DATE'), value: id.birthDate ? localeDate(id.birthDate, loc) : '' },
        { label: f('ADDRESS'), value: id.address ?? '', wide: true },
      ] },
      { step: 2, icon: STEP_META[2].icon, title: STEP_META[2].title, rows: [
        { label: f('SCHOOL'), value: school, wide: true },
        { label: f('SPECIALTY'), value: id.specialty },
        { label: f('STUDY_LEVEL'), value: this.label(this.studyLevels().find(v => v.id === id.studyLevelId)) },
        { label: f('ACADEMIC_YEAR'), value: id.academicYear },
      ] },
      { step: 3, icon: STEP_META[3].icon, title: STEP_META[3].title, rows: [
        { label: f('TYPE'), value: this.typeLabel() },
        { label: f('DEPARTMENT'), value: department },
        { label: f('SUBJECT'), value: s.subject, wide: true },
        { label: f('SUPERVISOR'), value: this.supervisorName() },
        { label: 'INTERNSHIPS.NEW.WIZARD.PERIOD', value: this.period() },
        { label: f('STIPEND'), value: s.stipendAmount !== null ? formatAmount(s.stipendAmount, this.currency(), loc) : '' },
        { label: f('COMMENT'), value: s.comment ?? '', wide: true },
      ] },
      { step: 4, icon: STEP_META[4].icon, title: STEP_META[4].title, rows: this.documents().map(d => ({
        label: d.file.name, value: this.label(this.docTypes().find(v => v.id === d.typeId)),
      })) },
    ];
  });

  // ── Cycle de vie ─────────────────────────────────────────────────────────

  ngOnInit(): void {
    this.svc.paysOptions().pipe(catchError(err => {
      this.error.set(errorMessage(err, this.translate));
      return of([] as PaysOption[]);
    })).subscribe(list => {
      this.paysOptions.set(list);
      const own = this.userStore.currentUser()?.paysId;
      const pick = list.find(p => p.id === own) ?? list[0];
      if (pick) this.identity.update(v => ({ ...v, paysId: pick.id }));
      this.loading.set(false);
    });
  }

  /** A country change drops the department and the supervisor: both belong to a country. */
  onIdentity(next: InternIdentityPayload): void {
    const before = this.identity().paysId;
    this.identity.set(next);
    if (next.paysId !== before) {
      this.internship.update(s => ({ ...s, departmentId: null, supervisorUserId: null }));
    }
  }

  goNext(): void {
    if (!this.canGoNext() || this.submitting()) return;
    this.error.set(null);
    if (this.step() === LAST_STEP) return this.submit();
    this.goTo((this.step() + 1) as Step, true);
  }

  goPrev(): void {
    if (this.step() > 1) this.goTo((this.step() - 1) as Step);
  }

  /** Rail click (or « Modifier » in the recap): only steps already reached. */
  goTo(target: number, forward = false): void {
    const t = target as Step;
    if (this.submitting() || t < 1 || t > LAST_STEP || t === this.step()) return;
    if (!forward && t > this.maxStep()) return;
    this.step.set(t);
    if (t > this.maxStep()) this.maxStep.set(t);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  private submit(): void {
    // Every step again: a step reached earlier may have been emptied since.
    const invalid = ([1, 2, 3, 4] as Step[]).find(s => this.stepErrors(s).length);
    if (invalid) return this.goTo(invalid);
    this.submitting.set(true);
    this.svc.create({ intern: cleanIdentity(this.identity()), internship: cleanInternship(this.internship()),
                      workEmail: this.workEmail().trim().toLowerCase() || null })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: dossier => {
        const internshipId = dossier.internships[0]?.id ?? null;
        const docs = this.documents();
        if (!docs.length) return this.done(dossier, []);
        from(docs).pipe(
          concatMap(d => this.svc.upload(dossier.id, d.file, d.typeId!, internshipId).pipe(
            map(() => null as string | null),
            catchError(() => of(d.file.name)))),          // a failed upload never undoes the dossier
          toArray(),
          takeUntilDestroyed(this.destroyRef),
        ).subscribe(results => this.done(dossier, results.filter((n): n is string => !!n)));
      },
      error: err => {
        this.submitting.set(false);
        this.error.set(errorMessage(err, this.translate));
      },
    });
  }

  /** Opens the dossier; `uploadFailures` lists the files not sent (banner on the dossier). */
  private done(dossier: InternDossier, failed: string[]): void {
    this.submitting.set(false);
    this.notify.success(this.translate.instant('INTERNSHIPS.TOAST.CREATED', { matricule: dossier.matricule }));
    if (dossier.userId) this.notify.success(this.translate.instant('INTERNSHIPS.PROFILE.CREATED'));
    void this.router.navigate(dossierLink(dossier.id), { state: { uploadFailures: failed } });
  }

  back(): void {
    void this.router.navigate([STAGES_BASE, 'stagiaires']);
  }
}
