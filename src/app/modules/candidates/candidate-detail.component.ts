import { Component, OnInit, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { DatePipe } from '@angular/common';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Observable, catchError, of } from 'rxjs';
import {
  BreadcrumbItem,
  ButtonComponent,
  DrawerComponent,
  type DrawerConfig,
  PageComponent,
  PageHeaderBadge,
  PageHeaderComponent,
  SelectOption,
  TabItem,
  TabsComponent,
  tabParam,
} from '@khalilrebhiitec/daf360';

import { UserStore } from '../../core/user.store';
import { NotificationService } from '../../core/notification.service';
import { RefDataService } from '../../core/ref/ref-data.service';
import { RefDataItem } from '../../core/ref/ref-data.model';
import { ConfigurableListService } from '../../core/lists/configurable-list.service';
import { ListValue } from '../../core/lists/configurable-list.model';
import { RecruitmentDemandService } from '../recruitment-demands/recruitment-demand.service';
import { ApprovedDemandOption } from '../recruitment-demands/recruitment-demand.model';
import { statusBadge } from '../../shared/status-badge.utils';
import { genderOptions } from '../../shared/utils/gender.utils';
import { CandidateService } from './candidate.service';
import {
  CandidateDetail, CandidateHistoryItem, UpdateCandidateRequest,
} from './candidate.model';
import { CandidateCostApprovalDto, PayrollSimulationService } from './payroll-simulation.service';
import { CandidateInterviewsComponent } from './candidate-interviews.component';
import { InterviewService } from './interview.service';
import { CandidateInterview, interviewsNewestFirst } from './interview.model';
import { OfferResponse, OfferService } from '../pipeline/services/offer.service';
import { OfferSectionComponent } from './offer-section.component';
import { OfferEmailModalComponent } from './offer-email-modal.component';
import { RejectModalComponent } from './reject-modal.component';
import { CandidateIdentityCardComponent, CandidatePill } from './detail-sections/candidate-identity-card.component';
import { CandidateProfileSectionComponent } from './detail-sections/candidate-profile-section.component';
import { CandidateCvModalComponent } from './candidate-cv-modal.component';
import {
  CandidateNextStepComponent, NextStepActionKind, NextStepModel,
} from './detail-sections/candidate-next-step.component';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';
import { OnboardingActivityComponent } from '../onboarding/onboarding-activity.component';

/** The recruitment path, in order — same list the rail draws. */
const PIPELINE = [
  'PENDING', 'ACCEPTED', 'OFFER_SENT', 'IT_IN_PROGRESS',
  'EMAIL_RECEIVED', 'HR_IN_PROGRESS', 'HIRED',
] as const;

/**
 * The step (index in PIPELINE) from which each tab exists. A tab only appears once the
 * candidature has reached its step. Profil (salary included) holds what was typed at
 * creation and the interviews are the first step, so both are there from 0.
 *
 * No CV tab (the CV opens full size from « Prévisualiser le CV » on the identity card) and
 * no IT tab: once the offer is agreed the file leaves the candidate workflow, and IT
 * provisioning has its own screen.
 */
const TAB_FROM_STEP: Record<TabId, number> = {
  profil: 0, entretiens: 0, offre: 1,
};

const CV_ALLOWED_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];
const CV_MAX_BYTES = 10 * 1024 * 1024;

type TabId = 'profil' | 'entretiens' | 'offre';

/**
 * Steps of the page guide, started from « Aide & guides » (« Candidats » tab). `target` is
 * a `data-guide` anchor; `tab` is opened first. A step whose tab this candidate doesn't
 * have (status, rights) is dropped — see `guideSteps`.
 */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'waving_hand',      titleKey: 'CANDIDATE_DETAIL.GUIDE.WELCOME.TITLE',    textKey: 'CANDIDATE_DETAIL.GUIDE.WELCOME.TEXT' },
  { icon: 'bolt',             titleKey: 'CANDIDATE_DETAIL.GUIDE.HEADER.TITLE',     textKey: 'CANDIDATE_DETAIL.GUIDE.HEADER.TEXT',     target: 'header' },
  { icon: 'badge',            titleKey: 'CANDIDATE_DETAIL.GUIDE.IDENTITY.TITLE',   textKey: 'CANDIDATE_DETAIL.GUIDE.IDENTITY.TEXT',   target: 'identity' },
  { icon: 'person',           titleKey: 'CANDIDATE_DETAIL.GUIDE.PROFILE.TITLE',    textKey: 'CANDIDATE_DETAIL.GUIDE.PROFILE.TEXT',    target: 'panel', tab: 'profil' },
  { icon: 'record_voice_over', titleKey: 'CANDIDATE_DETAIL.GUIDE.INTERVIEWS.TITLE', textKey: 'CANDIDATE_DETAIL.GUIDE.INTERVIEWS.TEXT', target: 'panel', tab: 'entretiens' },
  { icon: 'handshake',        titleKey: 'CANDIDATE_DETAIL.GUIDE.OFFER.TITLE',      textKey: 'CANDIDATE_DETAIL.GUIDE.OFFER.TEXT',      target: 'panel', tab: 'offre' },
  { icon: 'help',             titleKey: 'CANDIDATE_DETAIL.GUIDE.END.TITLE',        textKey: 'CANDIDATE_DETAIL.GUIDE.END.TEXT',        tab: 'profil' },
];

/**
 * Which `UpdateCandidateRequest` keys belong to which tab. Drives the per-tab
 * dirty marker: with one tab on screen at a time, a pending change on a tab you
 * have navigated away from is otherwise invisible until you save.
 *
 * Only 'profil' has an entry. The identity card is never hidden, so it needs no
 * marker, and Rémunération keeps its own Save button (a separate, narrower call
 * that predates this edit mode) — its two fields are deliberately NOT part of the
 * global form, or the two savers would fight over the same record.
 */
const TAB_FIELDS: Partial<Record<TabId, (keyof UpdateCandidateRequest)[]>> = {
  profil: ['appliedPosition', 'employmentTypeId', 'recruitmentDemandId',
           'departmentId', 'appliedGradeId', 'appliedDisciplineId',
           'experienceYears', 'expectedStartDate', 'notes'],
};

/**
 * /rh/candidates/:id — the candidate record, laid out like `/rh/profiles/:id`
 * (UI-PLAYBOOK §1 + §10f): `daf-page` (`kpis="0"`, `breadcrumbs`) +
 * `daf-page-header`, then a **sticky left identity column** and a right column
 * holding the recruitment rail and `daf-tabs`, one tab per section of the record.
 *
 * The rail follows `/rh/offboarding/:id`'s treatment — a full-width card above the
 * tabs with progress and the next step — rather than the vertical strip it was in
 * the 32%-wide left column, where none of that fitted.
 *
 * Replaces a full-bleed teal hero header, a hand-rolled `h1`, a 12-column grid of
 * eight `bg-white rounded-xl border` cards and a full-page spinner. Every
 * behaviour is unchanged — accept / reject, hire, salary edit, CV upload, offer
 * and interview panels, IT provisioning, and all four permission gates.
 *
 * The page owns every piece of state; the sections are stateless input/output
 * shells, which is why the tab strip can be `daf-tabs` (strip only) with our own
 * panel: the offer and interview panels keep their own fetching.
 */
@Component({
  selector: 'app-candidate-detail',
  standalone: true,
  imports: [
    ButtonComponent,
    PageComponent,
    PageHeaderComponent,
    TabsComponent,
    CandidateIdentityCardComponent,
    CandidateProfileSectionComponent,
    CandidateNextStepComponent,
    CandidateCvModalComponent,
    CandidateInterviewsComponent,
    OfferSectionComponent,
    OfferEmailModalComponent,
    RejectModalComponent,
    TranslatePipe,
    DatePipe,
    PageGuideComponent,
    DrawerComponent,
    OnboardingActivityComponent,
  ],
  templateUrl: './candidate-detail.component.html',
})
export class CandidateDetailComponent implements OnInit {
  private readonly candidateService = inject(CandidateService);
  private readonly route     = inject(ActivatedRoute);
  private readonly router    = inject(Router);
  private readonly translate = inject(TranslateService);
  private readonly refSvc    = inject(RefDataService);
  private readonly listSvc   = inject(ConfigurableListService);
  private readonly demandSvc = inject(RecruitmentDemandService);
  private readonly notify    = inject(NotificationService);
  private readonly interviewSvc = inject(InterviewService);
  private readonly offerSvc     = inject(OfferService);
  private readonly simulationSvc = inject(PayrollSimulationService);
  readonly userStore = inject(UserStore);

  private candidateId = 0;

  // ── Data ───────────────────────────────────────────────────────────────────
  readonly candidate = signal<CandidateDetail | null>(null);
  /**
   * The audit trail, read for ONE thing: the date each pipeline step was reached, so the
   * rail says when as well as where. `getHistory` swallows its own errors and returns [],
   * and the rail degrades to undated steps — it must never block the page.
   */
  readonly history   = signal<CandidateHistoryItem[]>([]);
  /**
   * Interviews and offer rounds, read for the Profil tab's overview. The Entretiens and
   * Offre tabs keep their own fetching (they also write); these copies are refreshed on
   * every reload of the record, which follows every action that could change them.
   * Both degrade to [] on error — the overview must never block the page.
   */
  readonly interviews  = signal<CandidateInterview[]>([]);
  readonly offerRounds = signal<OfferResponse[]>([]);
  /** Whole-page skeleton — first load only (UI-PLAYBOOK §5). */
  readonly firstLoad = signal(true);
  readonly error     = signal<string | null>(null);

  // ── Edit state ─────────────────────────────────────────────────────────────
  // Declared up here, above the tab strip, because `tabs()` reads them through
  // `dirtyTabs()` — see the Edit section below for the rest of the machinery.
  readonly editMode      = signal(false);
  readonly editForm      = signal<UpdateCandidateRequest>({});
  readonly editSaveError = signal<string | null>(null);
  readonly saving        = signal(false);

  /** Panneau « Activité » : tout le parcours de la candidature. */
  readonly activityLogOpen = signal(false);
  readonly activityLogConfig = computed<DrawerConfig>(() => {
    this.translate.currentLang();
    return {
      title:      this.translate.instant('CANDIDATES.ACTIVITY.TITLE'),
      icon:       'history',
      side:       'right',
      width:      '760px',
      closeLabel: this.translate.instant('CANDIDATES.ACTIVITY.BUTTON'),
      showToggle: false,
    };
  });

  // ── Permissions ────────────────────────────────────────────────────────────
  readonly canAcceptReject = computed(() => this.userStore.hasPermission('ACCEPT_REJECT_CANDIDATE'));
  readonly canHire         = computed(() => this.userStore.hasPermission('RH_HIRE_CANDIDATE'));
  /** Approves / refuses the cost of the offer (Offre tab) — the server's exact code. */
  readonly canDecideCost   = computed(() => this.userStore.hasPermission('APPROVE_HIRING_COST'));
  /**
   * V132 — the record was served to an interviewer who holds no candidate right: a reduced
   * page (Profil, Entretiens, CV), no workflow card, no editing.
   */
  readonly interviewerView = computed(() => !!this.candidate()?.interviewerView);

  /**
   * What `GET /candidates/{id}/interviews` accepts: the planner, the PV readers, or a panel
   * member (V132). The panel case is only known from the record, hence `interviewerView` —
   * an RH user who also sits on a panel already passes on the codes.
   */
  readonly canManageInterviews = computed(() =>
    this.userStore.hasPermission('RH_MANAGE_INTERVIEWS')
    || this.userStore.hasPermission('RH_VALIDATE_INTERVIEW')
    || this.userStore.hasPermission('RH_VIEW_INTERVIEW_REPORTS')
    || this.interviewerView());

  /**
   * Exactly what `PUT /api/hr/candidates/{id}` enforces, not a looser page-level
   * rule: an edit button that leads to a 403 is worse than no button.
   *
   * A HIRED candidate is excluded. At that point the record has been copied into
   * an employee profile, and the dossier that matters is `/rh/profiles/:id` —
   * editing the candidature here would silently diverge from it.
   */
  readonly canEdit = computed(() =>
    this.candidate()?.status !== 'HIRED' && !this.interviewerView()
    && this.userStore.hasPermission('HR_ONBOARDING'),
  );

  /** Salary + cost simulation are budget data — RH hiring rights or admin. */
  readonly canViewSalary = computed(() => this.canHire() || this.userStore.isAdmin());

  // ── Steps ──────────────────────────────────────────────────────────────────
  /**
   * The furthest step this candidature has reached (index in PIPELINE). For REJECTED /
   * ARCHIVED, which are off the path, it is read from the history — so a candidate who
   * declined the offer still shows the interview and offer tabs they went through.
   */
  readonly reachedStep = computed(() => {
    const c = this.candidate();
    if (!c) return 0;
    const idx = PIPELINE.indexOf(c.status as (typeof PIPELINE)[number]);
    if (idx >= 0) return idx;
    let max = 0;
    for (const h of this.history()) {
      const i = PIPELINE.indexOf((h.resultingStatus ?? '') as (typeof PIPELINE)[number]);
      if (i > max) max = i;
    }
    if (this.offerRounds().length && max < 1) max = 1;
    return max;
  });

  /** Finance decisions on this candidate's offer rounds — the send gate reads it. */
  readonly approvals = signal<CandidateCostApprovalDto[]>([]);

  /** The live offer round: rounds come newest first, and a replaced one is superseded. */
  readonly currentRound = computed(() => this.offerRounds().find(r => !r.supersededAt) ?? null);

  readonly currentApprovalStatus = computed(() => {
    const r = this.currentRound();
    return r ? (this.approvals().find(a => a.jobOfferId === r.id)?.status ?? null) : null;
  });

  readonly nextBusy  = signal(false);
  readonly nextError = signal<string | null>(null);

  /**
   * The « Étape actuelle » card: what this step is, what it still needs, and the single
   * button that moves the candidature on. The button exists only for the user who may
   * press it, and stays disabled until every check is done — the backend enforces the
   * same gates (interviews on accept, finance approval on send).
   */
  readonly nextStep = computed<NextStepModel | null>(() => {
    this.translate.currentLang();
    const c = this.candidate();
    if (!c) return null;
    const t = (k: string, p?: Record<string, unknown>) => this.translate.instant('CANDIDATES.NEXT.' + k, p);

    // An interviewer reads the record to prepare and report on their interview; the
    // workflow is RH's and is not shown to them.
    if (this.interviewerView()) return null;

    switch (c.status) {
      case 'PENDING': {
        // First step of the process: prepare and hold the interviews.
        const ivs = this.interviews().filter(i => i.status !== 'CANCELLED');
        const pass = ivs.some(i => i.result === 'PASS');
        const fail = ivs.some(i => i.result === 'FAIL');
        const reportsIn = ivs.length > 0 && ivs.every(i => i.status === 'DONE');
        const allValidated = ivs.length > 0 && ivs.every(i => !!i.result);
        const ready = pass && !fail && allValidated;
        const hint = fail ? 'PENDING.BLOCKED_FAIL'
          : !ivs.length ? 'PENDING.BLOCKED'
          : !reportsIn ? 'PENDING.BLOCKED_PV'
          : !allValidated ? 'PENDING.BLOCKED_VALIDATION'
          : 'PENDING.BLOCKED';
        return {
          icon: 'record_voice_over', title: t('PENDING.TITLE'), text: t('PENDING.TEXT'),
          checks: [
            { label: t('PENDING.CHECK_PLANNED'), done: ivs.length > 0 },
            { label: t('PENDING.CHECK_PV'), done: reportsIn },
            { label: t('PENDING.CHECK_VALIDATED'), done: allValidated },
            { label: t('PENDING.CHECK_PASS'), done: pass },
            { label: t('PENDING.CHECK_NO_FAIL'), done: !fail },
          ],
          action: this.canAcceptReject()
            ? { kind: 'accept', label: t('PENDING.ACTION'), shortLabel: t('PENDING.ACTION_SHORT'),
                icon: 'arrow_forward', enabled: ready,
                blockedHint: ready ? null : t(hint) }
            : null,
          waiting: this.canAcceptReject() ? null : t('NO_RIGHT'),
          end: this.canAcceptReject() ? { label: t('END_CANDIDACY') } : null,
          done: false,
        };
      }

      case 'ACCEPTED':
      case 'OFFER_SENT': {
        const round = this.currentRound();
        // A renegotiated round is DRAFT again even though the candidate is OFFER_SENT:
        // it goes back through finance and is sent like the first one.
        // The candidate countered (V133): their figure waits on the DAF, whose approval
        // concludes the negotiation by itself — there is nothing to send.
        if (round?.status === 'DRAFT' && round.proposedBy === 'CANDIDATE') {
          const approval = this.currentApprovalStatus();
          return {
            icon: 'handshake', title: t('OFFER.TITLE'), text: t('OFFER.TEXT_CANDIDATE_COUNTER'),
            checks: [
              { label: t('OFFER.CHECK_COUNTER_RECORDED'), done: true },
              { label: t('OFFER.CHECK_DAF_DECIDED'), done: approval === 'APPROVED' || approval === 'REJECTED' },
            ],
            action: null,
            waiting: approval === 'REJECTED' ? t('OFFER.BLOCKED_REFUSED')
              : approval === 'PENDING' && this.canDecideCost() ? t('OFFER.DECIDE')
              : t('OFFER.WAITING_DAF_COUNTER'),
            end: null,
            done: false,
          };
        }
        if (c.status === 'ACCEPTED' || round?.status === 'DRAFT') {
          const prepared = round?.status === 'DRAFT';
          const approval = this.currentApprovalStatus();
          const approved = prepared && approval === 'APPROVED';
          const toDecide = prepared && approval === 'PENDING' && this.canDecideCost();
          const hint = !prepared ? 'OFFER.BLOCKED_PREPARE'
            : approval === 'REJECTED' ? 'OFFER.BLOCKED_REFUSED'
            : toDecide ? 'OFFER.DECIDE'
            : 'OFFER.BLOCKED_FINANCE';
          return {
            icon: 'handshake', title: t('OFFER.TITLE'),
            // The DAF's own counter-proposal: already approved, RH only has to send it.
            text: t(round?.proposedBy === 'DAF' && round.status === 'DRAFT' ? 'OFFER.TEXT_DAF' : 'OFFER.TEXT'),
            checks: [
              { label: t('OFFER.CHECK_PREPARED'), done: prepared },
              { label: t('OFFER.CHECK_APPROVED'), done: approved },
            ],
            action: this.canHire()
              ? { kind: 'send-offer', label: t('OFFER.ACTION'), shortLabel: t('OFFER.ACTION_SHORT'),
                  icon: 'send', enabled: approved,
                  blockedHint: approved ? null : t(hint) }
              : null,
            waiting: this.canHire() ? null : t(toDecide ? 'OFFER.DECIDE' : 'NO_RIGHT'),
            end: null,
            done: false,
          };
        }
        return {
          icon: 'mark_email_unread', title: t('ANSWER.TITLE'),
          // The offer on the table is the DAF's own counter-proposal: say so.
          text: t(round?.proposedBy === 'DAF' ? 'ANSWER.TEXT_DAF' : 'ANSWER.TEXT'),
          checks: [{ label: t('ANSWER.CHECK_SENT'), done: round?.status === 'SENT' }],
          action: this.canHire()
            ? { kind: 'offer-accepted', label: t('ANSWER.ACTION'), shortLabel: t('NEXT_STEP_SHORT'),
                icon: 'arrow_forward',
                enabled: round?.status === 'SENT', blockedHint: null }
            : null,
          // The candidate's three answers sit together: accept (the main button), ask for
          // another amount (the negotiation goes on), or decline the opportunity (« end »).
          secondary: this.canHire() && (round?.status === 'SENT' || round?.status === 'EXPIRED')
            ? { kind: 'candidate-counter', label: t('ANSWER.COUNTER'), icon: 'reply' }
            : null,
          waiting: this.canHire() ? null : t('NO_RIGHT'),
          end: this.canHire() && round?.status === 'SENT' ? { label: t('ANSWER.DECLINED') } : null,
          done: false,
        };
      }

      // The offer is agreed: the candidate is accepted and the file has LEFT the candidate
      // workflow. Onboarding (RH) and IT provisioning (IT) run in parallel on their own
      // screens, reached from the Lifecycle menu — this card only says where the file went.
      // No button here: the candidate page is the candidature, not the onboarding desk.
      case 'IT_IN_PROGRESS':
      case 'EMAIL_RECEIVED':
      case 'HR_IN_PROGRESS': {
        const email = c.itProvisioning?.ms365Email ?? null;
        return {
          icon: 'how_to_reg', title: t('HANDOFF.TITLE'), text: t('HANDOFF.TEXT'),
          checks: [
            { label: t('HANDOFF.CHECK_OFFER'), done: true },
            { label: t('HANDOFF.CHECK_IT_ACCOUNT'), done: !!email },
            { label: t('HANDOFF.CHECK_ONBOARDING'), done: false },
          ],
          action: null,
          waiting: null,
          end: null,
          done: true,
        };
      }

      case 'HIRED':
        return {
          icon: 'how_to_reg', title: t('HIRED.TITLE'), text: t('HIRED.TEXT'),
          checks: [],
          action: null,
          waiting: null, end: null, done: true,
        };

      default:
        // REJECTED / ARCHIVED: the rail already says so, and nothing moves on from here.
        return null;
    }
  });

  onNextStep(kind: NextStepActionKind): void {
    switch (kind) {
      case 'send-offer': this.openOfferEmail(); return;
      case 'candidate-counter': {
        // The counter is entered in the Offre tab's modal (amount + costing). Panel already
        // on screen → ask it now; otherwise open the tab and ask once the panel exists.
        const section = this.offerSection();
        if (section) { section.requestCandidateCounter(); return; }
        this.pendingCounter = true;
        this.activeTab.set('offre');
        return;
      }
    }
    const call: Observable<unknown> = kind === 'accept'
      ? this.candidateService.accept(this.candidateId)
      : this.offerSvc.acceptOffer(this.candidateId);
    this.nextBusy.set(true);
    this.nextError.set(null);
    call.subscribe({
      next: () => {
        this.nextBusy.set(false);
        this.notify.success(this.translate.instant('CANDIDATES.NEXT.MOVED'));
        this.loadCandidate();
      },
      error: err => {
        this.nextBusy.set(false);
        this.nextError.set(this.extractErrorMessage(err, this.translate.instant('CANDIDATES.NEXT.ERROR')));
      },
    });
  }

  private readonly offerEmailModal = viewChild.required<OfferEmailModalComponent>('offerEmailModal');

  /** The Offre panel — present only while its tab is shown. */
  private readonly offerSection = viewChild<OfferSectionComponent>('offerSection');
  /** « Le candidat propose un autre montant » clicked from another tab: hand it over on arrival. */
  private pendingCounter = false;
  private readonly handCounterToOfferTab = effect(() => {
    const section = this.offerSection();
    if (!section || !this.pendingCounter) return;
    this.pendingCounter = false;
    // A method call, not a signal write: nothing of this page changes during the render.
    untracked(() => section.requestCandidateCounter());
  });

  /**
   * « Envoyer l'offre » (V134): the email is rendered from the entity's template and shown
   * first; RH may edit it, and only the confirmation sends the offer — RH's round or the
   * DAF's own counter-proposal alike.
   */
  private openOfferEmail(): void {
    this.nextBusy.set(true);
    this.nextError.set(null);
    this.offerSvc.previewOfferEmail(this.candidateId).subscribe({
      next: preview => {
        this.nextBusy.set(false);
        this.offerEmailModal().open(preview, (subject, body, done) => {
          this.offerSvc.sendOffer(this.candidateId, { emailSubject: subject, emailBody: body }).subscribe({
            next: () => {
              done();
              this.notify.success(this.translate.instant('CANDIDATES.OFFER_EMAIL.SENT'));
              this.loadCandidate();
            },
            error: err => done(this.extractErrorMessage(err, this.translate.instant('CANDIDATES.NEXT.ERROR'))),
          });
        });
      },
      error: err => {
        this.nextBusy.set(false);
        this.nextError.set(this.extractErrorMessage(err, this.translate.instant('CANDIDATES.NEXT.ERROR')));
      },
    });
  }

  /** PENDING → RH ends the candidature; OFFER_SENT → the candidate declined the offer. */
  readonly rejectMode = computed<'candidate' | 'offer'>(() =>
    this.candidate()?.status === 'OFFER_SENT' ? 'offer' : 'candidate');

  // ── Header ─────────────────────────────────────────────────────────────────
  /**
   * La page d'où la fiche a été ouverte, pour que le retour y ramène — là où l'utilisateur
   * a laissé ses filtres : `/rh/recrutement` (`?from=recrutement`), la liste
   * `/rh/candidates/list` (`?from=list`), sinon le Kanban de `/rh/candidates`.
   */
  private readonly back: { labelKey: string; link: string; queryParams?: Record<string, string> } = (() => {
    // An interviewer without candidate rights (V132) cannot open the lists below: their way
    // back is their interviews — the « Entretiens » tab of the shell's self-service.
    const listRights = ['VIEW_CANDIDATES', 'HR_ONBOARDING', 'EDIT_CANDIDATE', 'CREATE_CANDIDATE']
      .some(p => this.userStore.hasPermission(p));
    const fromInterviews = this.route.snapshot.queryParamMap.get('from') === 'mes-entretiens';
    // Finance opens the page to decide on the offer, without the candidate lists: back to the
    // approval queue the request sits in.
    if (!listRights && !fromInterviews && this.userStore.hasPermission('APPROVE_HIRING_COST')) {
      return { labelKey: 'CANDIDATES.DETAIL.BACK_TO_APPROVALS', link: '/finance/cost/approval', queryParams: { tab: 'requests' } };
    }
    if (!listRights || fromInterviews) {
      return { labelKey: 'NAV.MY_INTERVIEWS', link: '/home/self-service', queryParams: { tab: 'entretiens' } };
    }
    switch (this.route.snapshot.queryParamMap.get('from')) {
      case 'recrutement': return { labelKey: 'CANDIDATES.PIPELINE_RH.TITLE', link: '/rh/recrutement' };
      case 'list':        return { labelKey: 'CANDIDATES.LIST.TITLE',        link: '/rh/candidates/list' };
      default:            return { labelKey: 'CANDIDATES.DETAIL.BREADCRUMB', link: '/rh/candidates' };
    }
  })();

  readonly breadcrumbs = computed<BreadcrumbItem[]>(() => {
    this.translate.currentLang();
    const c = this.candidate();
    // Last crumb = the active daf-tabs tab. The name crumb carries no link: the lib renders
    // it as a button and onCrumb() goes back to the first tab (keeps ?from= in the URL).
    const tab = this.tabs().find(t => t.id === this.activeTab());
    return [
      { label: this.translate.instant(this.back.labelKey), link: this.back.link, queryParams: this.back.queryParams },
      { label: c ? `${c.firstName} ${c.lastName}` : `#${this.candidateId}` },
      ...(tab ? [{ label: tab.label }] : []),
    ];
  });

  onCrumb(crumb: BreadcrumbItem): void {
    const first = this.tabs()[0]?.id as TabId | undefined;
    if (!crumb.link && first) this.activeTab.set(first);
  }

  readonly headerTitle = computed(() => {
    const c = this.candidate();
    return c ? `${c.firstName} ${c.lastName}` : `#${this.candidateId}`;
  });

  /** Poste · département — the contract type is a badge, as on the profile page. */
  readonly headerSubtitle = computed(() => {
    const c = this.candidate();
    if (!c) return '';
    return [c.appliedPosition, c.department].filter(Boolean).join(' · ');
  });

  readonly headerBadges = computed<PageHeaderBadge[]>(() => {
    this.translate.currentLang();
    const c = this.candidate();
    if (!c) return [];
    const badges: PageHeaderBadge[] = [{
      label:   this.translate.instant('CANDIDATES.STATUS.' + c.status),
      variant: statusBadge(c.status).options.variant,
      size:    'sm',
    }];
    const labels = this.readLabels();
    if (labels.employmentType) {
      badges.push({ label: labels.employmentType, variant: 'neutral', size: 'sm' });
    }
    if (labels.grade) {
      badges.push({ label: labels.grade, variant: 'secondary', size: 'sm', icon: 'badge' });
    }
    return badges;
  });

  /** Status + contract type, the pills under the name in the identity card. */
  readonly identityPills = computed<CandidatePill[]>(() => {
    this.translate.currentLang();
    const c = this.candidate();
    if (!c) return [];
    const pills: CandidatePill[] = [{
      label:   this.translate.instant('CANDIDATES.STATUS.' + c.status),
      variant: statusBadge(c.status).options.variant ?? 'neutral',
    }];
    const labels = this.readLabels();
    if (labels.employmentType) pills.push({ label: labels.employmentType, variant: 'secondary' });
    if (labels.discipline)     pills.push({ label: labels.discipline,     variant: 'neutral'   });
    return pills;
  });

  // ── Tabs ───────────────────────────────────────────────────────────────────
  /**
   * Adossé au paramètre d'URL : survit au rechargement, au signet, au lien partagé et au
   * bouton précédent.
   *
   * La liste d'ids est passée en SIGNAL, et c'est indispensable ici : les onglets sont
   * filtrés par permission et par statut du candidat (voir `tabs` juste en dessous), donc
   * elle n'est pas connue à la construction et elle change ensuite. Un lien vers
   * `?tab=offre` reçu par quelqu'un sans droit sur l'offre retombe ainsi sur
   * « profil » au lieu de laisser le bandeau sans onglet sélectionné — ce que faisait la
   * restauration manuelle précédente, qui ne validait rien.
   *
   * Le `computed` est créé ici et non plus haut : son corps n'est évalué que
   * paresseusement, donc `this.tabs` est déjà défini quand il s'exécute.
   */
  readonly activeTab = tabParam<TabId>(
    computed(() => this.tabs().map(t => t.id as TabId)), 'profil');

  /**
   * Tabs are **filtered out**, never disabled: a greyed "Rémunération" tab still
   * advertises that budget data exists. Which is also why the set depends on the
   * candidate's status — an interview tab on a rejected candidate is noise.
   */
  readonly tabs = computed<TabItem[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const dirty = this.dirtyTabs();
    // Only the tabs of the current and past steps (TAB_FROM_STEP) — a future step's tab
    // has nothing in it yet and only makes the page harder to read.
    const reached = this.reachedStep();
    const open = (id: TabId) => reached >= TAB_FROM_STEP[id];
    const items: TabItem[] = [
      { id: 'profil', label: t('CANDIDATES.DETAIL.TABS.PROFILE'), marker: dirty.has('profil') },
    ];
    // An interviewer gets their interview — nothing of the budget or the offer. The CV is
    // read through « Prévisualiser le CV » on the identity card, for them as for RH.
    if (this.interviewerView()) {
      items.push({ id: 'entretiens', label: t('CANDIDATES.DETAIL.TABS.INTERVIEWS') });
      return items;
    }
    // Interviews are the first step: the tab is there from creation. The salary typed at
    // creation is read on the Profil tab — there is no Rémunération tab.
    // Review RH-009: the Entretiens tab only for the codes that may list the interviews.
    if (open('entretiens') && this.canManageInterviews()) {
      items.push({ id: 'entretiens', label: t('CANDIDATES.DETAIL.TABS.INTERVIEWS') });
    }
    if (open('offre'))         items.push({ id: 'offre',      label: t('CANDIDATES.DETAIL.TABS.OFFER')      });
    return items;
  });

  /**
   * The Entretiens and Offre tabs write through their own components, which never tell
   * the page. Every tab change refetches, so the overview and the « Étape actuelle »
   * checklist (a PASS just recorded, an offer just prepared) are current.
   */
  private readonly refreshOverviewOnTab = effect(() => {
    this.activeTab();
    untracked(() => { if (this.candidateId) this.loadOverview(); });
  });

  /** The guide's steps for this candidate: only the tabs it actually shows. */
  readonly guideSteps = computed(() => {
    const ids = new Set(this.tabs().map(t => t.id));
    return GUIDE_STEPS.filter(s => !s.tab || ids.has(s.tab));
  });

  /** The guide opens a step's tab before highlighting it. */
  onGuideTab(id: string): void {
    this.activeTab.set(id as TabId);
  }

  /** Tabs whose fields differ from the loaded candidate. Empty outside edit mode. */
  private readonly dirtyTabs = computed<Set<TabId>>(() => {
    const out = new Set<TabId>();
    if (!this.editMode()) return out;
    const c = this.candidate();
    const f = this.editForm();
    if (!c) return out;
    // The DTO and the record share these names but not their types (and the DTO has
    // no index signature), so the candidate side is read through an indexable view.
    // `normalise` then treats '' / null / undefined alike: the form seeds '' where
    // the record holds null, and that is not a user edit.
    const fields = c as unknown as Record<string, unknown>;
    for (const [tab, keys] of Object.entries(TAB_FIELDS) as [TabId, (keyof UpdateCandidateRequest)[]][]) {
      if (keys.some(k => normalise(f[k]) !== normalise(fields[k]))) out.add(tab);
    }
    return out;
  });

  // ── Edit ───────────────────────────────────────────────────────────────────
  //
  // Global, not per-tab, and modelled on `/rh/profiles/:id`: the header/card
  // button flips the whole page and one sticky bar closes it. Because `editForm`
  // lives here, moving between tabs mid-edit keeps every pending change.
  //
  // One deliberate difference from the profile page: there is no audited `reason`
  // field. `UpdateCandidateRequest` has none server-side — the candidate audit log
  // records the actor and the diff by itself — so asking for one would be a
  // required field that goes nowhere.
  //
  // The four signals themselves are declared at the top of the class, next to the
  // loaded record: `tabs()` reads them to draw its dirty marker.

  /** Sections emit partials; the page is the only writer. */
  patch(part: Partial<UpdateCandidateRequest>): void {
    this.editForm.update(f => ({ ...f, ...part }));
  }

  toggleEdit(): void {
    if (this.editMode()) {
      this.editMode.set(false);
      this.editSaveError.set(null);
    } else {
      this.startEdit();
    }
  }

  startEdit(): void {
    const c = this.candidate();
    if (!c) return;
    // Salary is left out on purpose — it is the figure typed at creation, read-only here.
    this.editForm.set({
      firstName: c.firstName ?? '', lastName: c.lastName ?? '',
      emailPersonal: c.emailPersonal ?? '', phone: c.phone ?? '',
      dateOfBirth: c.dateOfBirth ?? '', gender: c.gender ?? '',
      nationalityId: c.nationalityId ?? null,
      location: c.location ?? '',
      appliedPosition: c.appliedPosition ?? '',
      employmentTypeId: c.employmentTypeId ?? null,
      recruitmentDemandId: c.recruitmentDemandId ?? null,
      departmentId: c.departmentId ?? null,
      appliedGradeId: c.appliedGradeId ?? null,
      appliedDisciplineId: c.appliedDisciplineId ?? null,
      experienceYears: c.experienceYears ?? null,
      expectedStartDate: c.expectedStartDate ?? '',
      notes: c.notes ?? '',
    });
    this.editMode.set(true);
    this.editSaveError.set(null);

    this.loadAdminLists(c.paysId);
    this.demandSvc.getApprovedOptions(c.paysId)
      .pipe(catchError(() => of([] as ApprovedDemandOption[])))
      .subscribe(d => this.demands.set(d));
  }

  /**
   * The rh/admin lists behind this page's selects AND its read-mode labels — loaded with
   * the record, not on edit, because read mode resolves its labels from them too.
   *
   * Scoped to the candidate's own entity, like the hire and contract forms:
   * grades and departments are per-pays, and the unscoped list would offer
   * another entity's structure. Nationalities are global.
   */
  private loadAdminLists(paysId: number): void {
    this.refSvc.getGrades(paysId).subscribe(r => this.grades.set(r));
    this.refSvc.getDisciplines(paysId).subscribe(r => this.disciplines.set(r));
    this.refSvc.getDepartments(paysId).subscribe(r => this.departments.set(r));
    this.refSvc.getNationalities().subscribe(r => this.nationalities.set(r));
    // The same lists the create wizard offers, and for contract types the exact
    // set the backend now validates against (active CONTRACT_TYPE values of this pays).
    this.listSvc.getListValues('CONTRACT_TYPE', paysId)
      .pipe(catchError(() => of([] as ListValue[])))
      .subscribe(v => this.employmentTypes.set(v));
    this.listSvc.getListValues('GENDER')
      .pipe(catchError(() => of([] as ListValue[])))
      .subscribe(v => this.genders.set(v));
  }

  saveCandidate(): void {
    if (this.saving()) return;
    const form = this.editForm();

    // Required by the backend's own column constraints — caught here so the user
    // is not sent round a 400 for a field they can see is blank.
    if (!form.firstName?.trim() || !form.lastName?.trim() || !form.emailPersonal?.trim()) {
      this.editSaveError.set(this.translate.instant('CANDIDATES.DETAIL_ERRORS.EDIT_REQUIRED'));
      return;
    }

    this.saving.set(true);
    this.editSaveError.set(null);

    // Empty strings mean "not provided", not "clear it": the backend maps with
    // NullValuePropertyMappingStrategy.IGNORE, so an absent key is a no-change.
    const dto: UpdateCandidateRequest = { ...form };
    Object.keys(dto).forEach(k => {
      if ((dto as Record<string, unknown>)[k] === '') (dto as Record<string, unknown>)[k] = undefined;
    });

    /*
     * The vacancy is the one key where presence itself is the instruction: the server
     * reads "key present, value null" as DETACH. So it is sent only when it actually
     * changed, and dropped otherwise.
     *
     * Dropping it is not an optimisation. `applyRecruitmentDemand` re-validates on every
     * write, and a demand that has since left APPROUVEE would make an unrelated edit —
     * fixing a phone number — fail on a field the user never touched.
     */
    if ((this.candidate()?.recruitmentDemandId ?? null) === (form.recruitmentDemandId ?? null)) {
      delete dto.recruitmentDemandId;
    } else {
      dto.recruitmentDemandId = form.recruitmentDemandId ?? null;
    }

    this.candidateService.update(this.candidateId, dto)
      .pipe(catchError(err => {
        this.saving.set(false);
        const message = this.extractErrorMessage(err, this.translate.instant('CANDIDATES.DETAIL_ERRORS.EDIT_SAVE'));
        // Both surfaces on purpose: the toast is what the user notices, the inline
        // error stays next to the button they pressed.
        this.editSaveError.set(message);
        this.notify.error(message);
        return of(null);
      }))
      .subscribe(updated => {
        if (!updated) return;
        this.candidate.set(updated);
        this.editMode.set(false);
        this.saving.set(false);
        this.editSaveError.set(null);
        this.notify.success(this.translate.instant('CANDIDATES.DETAIL.EDIT_SAVED'));
      });
  }

  /**
   * Backend errors are Spring ProblemDetail bodies — the message is under `detail`
   * (and, for validation failures, a per-field `errors` map), never `message`.
   */
  private extractErrorMessage(err: unknown, fallback: string): string {
    const body = (err as { error?: { detail?: string; message?: string; errors?: Record<string, string> } })?.error;
    if (body?.errors && typeof body.errors === 'object') {
      const messages = Object.values(body.errors).filter((v): v is string => typeof v === 'string');
      if (messages.length) return messages.join(' ');
    }
    return body?.detail ?? body?.message ?? fallback;
  }

  // ── Ref data for the edit dropdowns ────────────────────────────────────────
  private readonly grades        = signal<RefDataItem[]>([]);
  private readonly disciplines   = signal<RefDataItem[]>([]);
  private readonly departments   = signal<RefDataItem[]>([]);
  private readonly nationalities = signal<RefDataItem[]>([]);
  private readonly employmentTypes = signal<ListValue[]>([]);
  private readonly genders         = signal<ListValue[]>([]);
  private readonly demands         = signal<ApprovedDemandOption[]>([]);

  private blankOption(): SelectOption {
    return { value: '', label: this.translate.instant('CANDIDATES.COMMON.SELECT_PLACEHOLDER') };
  }
  /**
   * rh/admin label in the UI language (Référentiels and Listes configurables both carry
   * labelFr / labelEn); an entry with no English label falls back to the French one.
   */
  private adminLabel(item: { labelFr: string; labelEn: string }): string {
    return (this.translate.currentLang() === 'en' && item.labelEn) || item.labelFr || item.labelEn;
  }
  private refOptions(items: RefDataItem[]): SelectOption[] {
    return [this.blankOption(), ...items.map(i => ({ value: String(i.id), label: this.adminLabel(i) }))];
  }
  /**
   * Read-mode label for an rh/admin FK. The candidate DTO only carries the French label,
   * so the entry is resolved by id; an id the list no longer holds keeps the DTO's text.
   */
  private adminLabelById<T extends { id: number; labelFr: string; labelEn: string }>(
    items: T[], id: number | null | undefined, fallback: string | null,
  ): string | null {
    const item = id != null ? items.find(i => i.id === id) : undefined;
    return item ? this.adminLabel(item) : fallback;
  }

  readonly nationalityOptions = computed(() => this.refOptions(this.nationalities()));
  readonly departmentOptions  = computed(() => this.refOptions(this.departments()));
  readonly gradeOptions       = computed(() => this.refOptions(this.grades()));
  readonly disciplineOptions  = computed(() => this.refOptions(this.disciplines()));

  /** Admin GENDER values for the canonical codes — Homme / Femme, as the create wizard offers. */
  private readonly adminGenders = computed(() =>
    this.genders().filter(v => v.valueCode === 'MALE' || v.valueCode === 'FEMALE'));

  /** From the admin GENDER list; the static options only while that list is empty. */
  readonly genderOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    const fromAdmin = this.adminGenders().map(v => ({ value: v.valueCode, label: this.adminLabel(v) }));
    return [this.blankOption(), ...(fromAdmin.length ? fromAdmin : genderOptions(this.translate))];
  });

  /** Read-mode labels of the record, in the UI language, from the same rh/admin lists. */
  readonly readLabels = computed(() => {
    const c = this.candidate();
    if (!c) return {};
    const gender = c.gender
      ? this.adminGenders().find(v => v.valueCode === c.gender!.trim().toUpperCase())
      : undefined;
    return {
      department:     this.adminLabelById(this.departments(),     c.departmentId,        c.department),
      grade:          this.adminLabelById(this.grades(),          c.appliedGradeId,      c.appliedGrade),
      discipline:     this.adminLabelById(this.disciplines(),     c.appliedDisciplineId, c.appliedDiscipline),
      nationality:    this.adminLabelById(this.nationalities(),   c.nationalityId,       c.nationality),
      employmentType: this.adminLabelById(this.employmentTypes(), c.employmentTypeId,    c.employmentTypeLabel),
      gender:         gender ? this.adminLabel(gender) : null,
    };
  });

  /**
   * Contract types — no blank option, deliberately. There is no "no contract type":
   * downstream, an unset one silently resolves to CDI (ContractTypeBridge), so offering
   * an empty choice would be offering a hidden default.
   */
  readonly employmentTypeOptions = computed<SelectOption[]>(() =>
    this.employmentTypes().map(t => ({ value: String(t.id), label: this.adminLabel(t) })),
  );

  /**
   * Approved vacancies, plus — when the candidate is attached to one that is no longer
   * approved — that one, kept at the top.
   *
   * Without the fallback the select would render blank for a candidature attached to a
   * since-closed demand, and the first edit of any other field would read as "you detached
   * this candidature" when the user never touched the field.
   */
  readonly demandOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    const c = this.candidate();
    const options = this.demands().map(d => ({
      value: String(d.id),
      label: d.department ? `${d.label} — ${d.department}` : d.label,
    }));
    const current = c?.recruitmentDemandId;
    if (current != null && !options.some(o => o.value === String(current))) {
      options.unshift({
        value: String(current),
        label: c?.recruitmentDemandJobTitle
          ?? this.translate.instant('CANDIDATES.DETAIL.VACANCY_NUM', { id: current }),
      });
    }
    // Blank IS meaningful here, unlike the contract type: it detaches a spontaneous
    // application from a vacancy it turned out not to match.
    return [
      { value: '', label: this.translate.instant('CANDIDATES.DETAIL.VACANCY_NONE') },
      ...options,
    ];
  });

  // ── Load ───────────────────────────────────────────────────────────────────
  /** `?edit=true` — "open this dossier for editing", as on `/rh/profiles/:id`. */
  private openInEditMode = false;

  ngOnInit(): void {
    this.candidateId = +(this.route.snapshot.paramMap.get('id') ?? 0);
    this.openInEditMode = this.route.snapshot.queryParamMap.get('edit') === 'true';
    this.loadCandidate();
  }

  /**
   * Holds a candidate right, as opposed to reaching the page as an interviewer only (V132).
   * Known before the record arrives, so the RH-only calls are not even attempted for an
   * interviewer — each would be a 403.
   */
  private readonly hasCandidateRights = computed(() =>
    ['VIEW_CANDIDATES', 'HR_ONBOARDING', 'EDIT_CANDIDATE', 'CREATE_CANDIDATE', 'IT_PROVISIONING', 'APPROVE_HIRING_COST']
      .some(p => this.userStore.hasPermission(p)));

  private loadCandidate(): void {
    this.error.set(null);
    // Refetched alongside the record, not once: every reload here follows an action that
    // moved the pipeline (accept, reject, offer, hire), which is exactly what adds a row.
    if (this.hasCandidateRights()) {
      this.candidateService.getHistory(this.candidateId).subscribe(h => this.history.set(h));
    }
    this.loadOverview();
    this.candidateService.getById(this.candidateId).subscribe({
      next: data => {
        this.candidate.set(data);
        // An interviewer may hold none of the rh/admin read rights; the record's own
        // French labels are what read mode falls back to anyway.
        if (!data.interviewerView) this.loadAdminLists(data.paysId);
        this.firstLoad.set(false);
        // Once only: a later reload (after accept, hire or an offer change) must
        // not silently reopen the editor.
        if (this.openInEditMode) {
          this.openInEditMode = false;
          if (this.canEdit()) this.startEdit();
        }
      },
      error: err => {
        this.error.set(err?.error?.message ?? this.translate.instant('CANDIDATES.ERRORS.LOAD_CANDIDATE'));
        this.firstLoad.set(false);
      },
    });
  }

  /**
   * Interviews + offer rounds for the Profil tab. Interviews only with the right the
   * endpoint enforces — calling it without would be a guaranteed 403.
   */
  loadOverview(): void {
    // Asked of everyone: an interviewer without codes is only known once the record is in,
    // and the endpoint answers them (V132). A 403 for anyone else degrades to [].
    this.interviewSvc.listByCandidate(this.candidateId)
      .pipe(catchError(() => of([] as CandidateInterview[])))
      .subscribe(list => this.interviews.set(interviewsNewestFirst(list)));
    if (!this.hasCandidateRights() && !this.canHire()) return;
    this.offerSvc.getRounds(this.candidateId)
      .pipe(catchError(() => of([] as OfferResponse[])))
      .subscribe(rounds => this.offerRounds.set(rounds));
    this.simulationSvc.getByCandidate(this.candidateId)
      .pipe(catchError(() => of([] as CandidateCostApprovalDto[])))
      .subscribe(a => this.approvals.set(a));
  }

  // ── End the candidature ────────────────────────────────────────────────────
  // No « Recruter » shortcut any more: hiring happens by walking the steps (offer →
  // IT → onboarding), which is the only path that runs every side effect.
  readonly showReject = signal(false);

  onRejected(): void {
    this.showReject.set(false);
    this.loadCandidate();
  }

  // ── CV ─────────────────────────────────────────────────────────────────────
  private readonly cvModal = viewChild<CandidateCvModalComponent>('cvModal');

  /** « Prévisualiser le CV » on the identity card. */
  openCv(): void {
    this.cvError.set(null);
    this.cvSuccess.set(null);
    this.cvModal()?.open();
  }

  readonly cvUploading = signal(false);
  readonly cvError     = signal<string | null>(null);
  readonly cvSuccess   = signal<string | null>(null);

  onCvFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    if (!CV_ALLOWED_TYPES.includes(file.type)) {
      this.cvError.set(this.translate.instant('CANDIDATES.DETAIL_ERRORS.CV_FORMAT'));
      return;
    }
    if (file.size > CV_MAX_BYTES) {
      this.cvError.set(this.translate.instant('CANDIDATES.DETAIL_ERRORS.CV_SIZE'));
      return;
    }

    this.cvError.set(null);
    this.cvSuccess.set(null);
    this.cvUploading.set(true);

    this.candidateService.uploadCv(this.candidateId, file).subscribe({
      next: updated => {
        this.candidate.set(updated);
        this.cvUploading.set(false);
        this.cvSuccess.set(this.translate.instant('CANDIDATES.DETAIL_ERRORS.CV_UPLOAD_SUCCESS', { name: file.name }));
        input.value = ''; // so re-picking the same file still fires `change`
        setTimeout(() => this.cvSuccess.set(null), 4000);
      },
      error: err => {
        this.cvUploading.set(false);
        this.cvError.set(
          err?.error?.detail ?? err?.error?.message ?? this.translate.instant('CANDIDATES.DETAIL_ERRORS.CV_UPLOAD'),
        );
      },
    });
  }

  /**
   * Through HttpClient, not window.open: the endpoint needs the rh Bearer token, which
   * only the interceptor adds — a bare link carries the portal cookie alone.
   */
  downloadCv(): void {
    const name = this.candidate()?.cvOriginalName || 'cv';
    this.candidateService.getCvBlob(this.candidateId).subscribe({
      next: blob => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      error: () => this.notify.error(this.translate.instant('CANDIDATES.DETAIL.CV_DOWNLOAD_ERROR')),
    });
  }

  // ── Offer panel ────────────────────────────────────────────────────────────
  onOfferChanged(): void {
    this.loadCandidate();
  }

  // ── Navigation ─────────────────────────────────────────────────────────────
  navigateToCandidate(): void {
    this.router.navigate([this.back.link], { queryParams: this.back.queryParams });
  }
}

/** `''`, `null` and `undefined` all mean "no value" when diffing form vs record. */
function normalise(v: unknown): unknown {
  return v === '' || v === undefined ? null : v;
}
