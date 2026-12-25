import { BodyPortalDirective } from '../../shared/body-portal.directive';
import {
  Component, computed, DestroyRef, inject, OnInit, signal,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { SlicePipe } from '@angular/common';
import { catchError, of } from 'rxjs';
import {
  AvatarComponent, BadgeOptions, BreadcrumbItem, ButtonComponent, CardComponent, DrawerComponent,
  PageComponent, PageHeaderBadge, PageHeaderComponent,
} from '@khalilrebhiitec/daf360';
import type { DrawerConfig } from '@khalilrebhiitec/daf360';
import { RequestActivityComponent } from './request-activity.component';

import { RequestsService }      from './requests.service';
import { EmployeeRequest, GeneratedDocument, employeeMessageOf, requestTypeName } from './models/request.model';
import { PdfDownloadButtonComponent } from '../../shared/pdf-download-button/pdf-download-button.component';
import { PdfDownloadService, GeneratedDocumentResponse } from '../../core/pdf/pdf-download.service';
import { UserStore }       from '../../core/user.store';
import { PROFILE_ACCESS }  from '../profiles/profile-access';
import { REQUESTS_ACCESS, decisionAccess } from './requests-access';
import { DecisionMode, RequestDecisionModalComponent } from './request-decision-modal.component';
import { NotificationService } from '../../core/notification.service';
import { ConfirmService }  from '../../core/confirm.service';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';

const STATUS_VARIANTS: Record<string, BadgeOptions['variant']> = {
  SUBMITTED:  'info',
  IN_REVIEW:  'warning',
  PENDING_L2: 'warning',
  APPROVED:   'success',
  REJECTED:   'danger',
  CANCELLED:  'neutral',
};

const STATUS_LABELS: Record<string, string> = {
  SUBMITTED:  'Soumis',
  IN_REVIEW:  'En traitement',
  PENDING_L2: 'Attente L2',
  APPROVED:   'Approuvée',
  REJECTED:   'Refusée',
  CANCELLED:  'Annulée',
};

interface TimelineStep {
  label: string;
  done: boolean;
  rejected?: boolean;
  date: string | null;
  msg: string | null;
  estimatedDelay?: string;
}

/** Steps of the page guide, started from « Aide & guides » on a request. */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'waving_hand', titleKey: 'REQUESTS_GUIDE.DETAIL.WELCOME.TITLE', textKey: 'REQUESTS_GUIDE.DETAIL.WELCOME.TEXT' },
  { icon: 'bolt', titleKey: 'REQUESTS_GUIDE.DETAIL.HEADER.TITLE', textKey: 'REQUESTS_GUIDE.DETAIL.HEADER.TEXT', target: 'header' },
  { icon: 'gavel', titleKey: 'REQUESTS_GUIDE.DETAIL.ACTION.TITLE', textKey: 'REQUESTS_GUIDE.DETAIL.ACTION.TEXT', target: 'action' },
  { icon: 'compare_arrows', titleKey: 'REQUESTS_GUIDE.DETAIL.VALUES.TITLE', textKey: 'REQUESTS_GUIDE.DETAIL.VALUES.TEXT', target: 'values' },
  { icon: 'description', titleKey: 'REQUESTS_GUIDE.DETAIL.CONTENT.TITLE', textKey: 'REQUESTS_GUIDE.DETAIL.CONTENT.TEXT' },
  { icon: 'help', titleKey: 'REQUESTS_GUIDE.DETAIL.END.TITLE', textKey: 'REQUESTS_GUIDE.DETAIL.END.TEXT' },
];

@Component({
  selector: 'app-request-detail',
  standalone: true,
  imports: [
    BodyPortalDirective,
    RouterLink, SlicePipe, PdfDownloadButtonComponent,
    AvatarComponent, ButtonComponent, CardComponent, PageComponent,
    PageHeaderComponent, TranslatePipe,
    PageGuideComponent, DrawerComponent, RequestActivityComponent, RequestDecisionModalComponent,
  ],
  template: `
    <!-- Same daf-page/daf-page-header scaffold as the other detail pages (candidates,
         profiles, recruitment demand): breadcrumbs carry the "back to list" affordance,
         badges show status on the title line — no hand-rolled header markup. -->
    <daf-page [loading]="loading()" [kpis]="0" [breadcrumbs]="true">

      <daf-page-header data-guide="header"
        [title]="requestTypeLabel() || ('REQUESTS.DETAIL.NOT_FOUND' | translate)"
        [subtitle]="headerSubtitle()"
        [badges]="headerBadges()"
        [breadcrumbs]="breadcrumbs()"
        [breadcrumbLabel]="'REQUESTS.DETAIL.BREADCRUMB' | translate">
        <ng-container pageActions>
          @if (req()?.status === 'SUBMITTED' && isOwn()) {
            <daf-button
              [options]="{ variant: 'ghost', size: 'sm', label: ('REQUESTS.DETAIL.CANCEL_BTN' | translate) }"
              (onClick)="cancelRequest()" />
          }
          @if (chargeKey(); as key) {
            <daf-button
              [options]="{ variant: 'teal', size: 'sm', iconStart: 'assignment_ind', label: (key | translate),
                           loading: charging(), disabled: charging() }"
              (onClick)="takeCharge()" />
          }
        </ng-container>
      </daf-page-header>

      @if (!req()) {
        <daf-card [options]="{ variant: 'glass', padding: 'lg', radius: 'xl' }">
          <div class="flex flex-col items-center gap-3 py-8 text-center">
            <span class="material-symbols-outlined text-[36px] text-outline-variant">search_off</span>
            <p class="m-0 text-[14px] font-semibold text-on-surface">
              {{ 'REQUESTS.DETAIL.NOT_FOUND' | translate }}
            </p>
            <daf-button
              [options]="{ variant: 'ghost', size: 'sm', iconStart: 'arrow_back',
                           label: ('REQUESTS.DETAIL.BACK_TO_REQUESTS' | translate) }"
              (onClick)="goBack()" />
          </div>
        </daf-card>
      } @else {
        <!-- Same scaffold as /rh/profiles/:id and /rh/requests-history/:id: a sticky
             reference card on the left (there, identity/job details; here, the requester)
             and everything else flowing in the right column. -->
        <div class="flex flex-col gap-6 lg:flex-row">

          <!-- ── Left: who this request is about, plus the officer's action panel right
               below it, always on screen ── -->
          <div class="lg:w-[32%] lg:shrink-0">
            <div class="flex flex-col gap-6 lg:sticky lg:top-6">
              <daf-card [options]="{ variant: 'glass', padding: 'lg', radius: 'xl' }">
                <h3 class="m-0 mb-3 text-[13px] font-semibold uppercase tracking-wider text-on-surface-variant">
                  {{ 'REQUESTS.DETAIL.REQUESTER' | translate }}
                </h3>
                <div class="flex items-center gap-3">
                  <!-- Real photo, same daf-avatar + endpoint as /rh/profiles and the
                       request card lists — falls back to initials on its own if it 404s. -->
                  <daf-avatar [data]="{ name: employeeLabel(), avatarUrl: employeeAvatarUrl() }" size="lg" />
                  <div class="min-w-0">
                    <p class="m-0 truncate text-[14px] font-semibold text-on-surface">{{ employeeLabel() }}</p>
                    <p class="m-0 text-[12px] text-on-surface-variant">{{ 'REQUESTS.DETAIL.EMPLOYEE' | translate }}</p>
                  </div>
                </div>
                <div class="mt-4 flex flex-col gap-2 border-t border-outline-variant/30 pt-4">
                  <div class="flex items-center justify-between gap-3 text-[13px]">
                    <span class="text-on-surface-variant">{{ 'REQUESTS.DETAIL.PROFILE_KEY' | translate }}</span>
                    <span class="truncate font-medium text-on-surface">{{ employeeLabel() }}</span>
                  </div>
                  <div class="flex items-center justify-between gap-3 text-[13px]">
                    <span class="text-on-surface-variant">{{ 'REQUESTS.DETAIL.COUNTRY_KEY' | translate }}</span>
                    <span class="font-medium text-on-surface">{{ paysLabel() }}</span>
                  </div>
                  @if (req()!.assignedOfficerId) {
                    <div class="flex items-center justify-between gap-3 text-[13px]">
                      <span class="text-on-surface-variant">{{ 'REQUESTS.DETAIL.OFFICER_KEY' | translate }}</span>
                      <span class="font-medium text-on-surface">
                        {{ req()!.assignedOfficerName || ('REQUESTS.DETAIL.OFFICER_NUMBER' | translate:{ id: req()!.assignedOfficerId }) }}
                      </span>
                    </div>
                  }
                </div>
                @if (canOpenProfile()) {
                  <a [routerLink]="['/rh/profiles', req()!.employeeProfileId]"
                     class="mt-4 inline-block w-fit cursor-pointer text-[13px] font-medium text-tertiary underline underline-offset-2 hover:text-teal">
                    {{ 'REQUESTS.DETAIL.VIEW_FULL_PROFILE' | translate }}
                  </a>
                }
                <!-- Activité : tout ce qui est arrivé à la demande, en panneau latéral (même
                     place et même geste que sur la fiche collaborateur). Lecture seule. -->
                <div class="-mx-2 mt-4 border-t border-outline-variant/30 pt-3">
                  <button type="button"
                          class="group flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-[14px]
                                 font-semibold text-on-surface-variant transition-colors
                                 hover:bg-surface-container-high hover:text-on-surface
                                 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                          data-guide="activity"
                          (click)="activityLogOpen.set(true)">
                    <span class="flex items-center gap-1.5">
                      <span class="material-symbols-outlined text-[18px]">history</span>
                      {{ 'REQUESTS.ACTIVITY.BUTTON' | translate }}
                    </span>
                    <span class="material-symbols-outlined text-[18px] text-outline transition-transform duration-200
                                 group-hover:translate-x-0.5">chevron_right</span>
                  </button>
                </div>
              </daf-card>

              <!-- Action panel, right under the Requérant card: what accepting will do, and the two
                   decisions. When the caller cannot decide, it says why instead of vanishing. -->
              @if (access() !== 'CLOSED') {
                <daf-card [options]="{ variant: 'glass', padding: 'lg', radius: 'xl' }" id="rd-action-panel" data-guide="action">
                  <h3 class="m-0 mb-3 flex items-center gap-2 text-[13px] font-semibold uppercase tracking-wider text-on-surface-variant">
                    <span class="material-symbols-outlined text-[18px] text-warning">gavel</span>
                    {{ 'REQUESTS.DETAIL.ACTION_TITLE' | translate }}
                  </h3>
                  @if (access() === 'OK') {
                    <p class="m-0 text-[13px] text-on-surface-variant">{{ effectKey() | translate }}</p>
                    <div class="mt-4 flex flex-col gap-2.5">
                      <daf-button
                        [options]="{ variant: 'teal', size: 'lg', fullWidth: true, iconStart: 'check_circle',
                                     label: ('REQUESTS.DETAIL.ACCEPT' | translate) }"
                        (onClick)="decide('accept')" />
                      <daf-button
                        [options]="{ variant: 'danger', size: 'lg', fullWidth: true, iconStart: 'cancel',
                                     label: ('REQUESTS.DETAIL.REJECT' | translate) }"
                        (onClick)="decide('refuse')" />
                    </div>
                  } @else {
                    <p class="m-0 text-[13px] text-on-surface-variant">{{ 'REQUESTS.DECISION.WHY_NOT.' + access() | translate }}</p>
                  }
                </daf-card>
              }
            </div>
          </div>

          <!-- ── Right: reason, documents, timeline. ── -->
          <div class="flex min-w-0 flex-1 flex-col gap-6">

            <!-- Motif de la demande -->
            <daf-card [options]="{ variant: 'glass', padding: 'lg', radius: 'xl' }">
              <h3 class="m-0 mb-3 flex items-center gap-2 text-[13px] font-semibold uppercase tracking-wider text-on-surface-variant">
                <span class="material-symbols-outlined text-[18px] text-teal">chat_bubble</span>
                {{ 'REQUESTS.DETAIL.REASON_TITLE' | translate }}
              </h3>
              <p class="m-0 whitespace-pre-wrap text-[14px] leading-relaxed text-on-surface">
                @if (message(); as text) {
                  "{{ text }}"
                } @else {
                  {{ 'REQUESTS.DETAIL.NO_COMMENT' | translate }}
                }
              </p>
            </daf-card>

            <!-- Informations du dossier : avant → demandé → appliqué (les deux derniers sont gardés,
                 les RH pouvant corriger une valeur). -->
            @if (fields().length) {
              <daf-card [options]="{ variant: 'glass', padding: 'lg', radius: 'xl' }" data-guide="values">
                <h3 class="m-0 mb-3 flex items-center gap-2 text-[13px] font-semibold uppercase tracking-wider text-on-surface-variant">
                  <span class="material-symbols-outlined text-[18px] text-teal">compare_arrows</span>
                  {{ 'REQUESTS.VALUES.TITLE' | translate }}
                </h3>
                <div class="flex flex-col divide-y divide-outline-variant/30">
                  @for (f of fields(); track f.field) {
                    <div class="flex flex-col gap-2 py-3">
                      <p class="m-0 text-[13px] font-semibold text-on-surface">{{ 'REQUESTS.FIELDS.' + f.field | translate }}</p>
                      <div class="grid gap-3 sm:grid-cols-3">
                        <div class="min-w-0">
                          <p class="m-0 text-[11px] text-outline">{{ (access() === 'CLOSED' ? 'REQUESTS.VALUES.BEFORE' : 'REQUESTS.VALUES.CURRENT') | translate }}</p>
                          <p class="m-0 break-words text-[14px] text-on-surface-variant">{{ f.current || '—' }}</p>
                        </div>
                        <div class="min-w-0">
                          <p class="m-0 text-[11px] text-outline">{{ 'REQUESTS.VALUES.REQUESTED' | translate }}</p>
                          <p class="m-0 break-words text-[14px] text-on-surface">{{ f.requested || ('REQUESTS.VALUES.NOT_GIVEN' | translate) }}</p>
                        </div>
                        @if (f.applied) {
                          <div class="min-w-0">
                            <p class="m-0 text-[11px] text-outline">{{ (req()!.status === 'APPROVED' ? 'REQUESTS.VALUES.APPLIED' : 'REQUESTS.VALUES.TO_APPLY') | translate }}</p>
                            <p class="m-0 break-words text-[14px] font-semibold text-teal">{{ f.applied }}</p>
                          </div>
                        }
                      </div>
                    </div>
                  }
                </div>
              </daf-card>
            }

            <!-- Mise à jour photo de profil: current photo → proposed one (applied on approval) -->
            @if (isPhotoRequest()) {
              <daf-card [options]="{ variant: 'glass', padding: 'lg', radius: 'xl' }">
                <h3 class="m-0 mb-4 flex items-center gap-2 text-[13px] font-semibold uppercase tracking-wider text-on-surface-variant">
                  <span class="material-symbols-outlined text-[18px] text-teal">add_a_photo</span>
                  {{ 'REQUESTS.PHOTO.TITLE' | translate }}
                </h3>
                <div class="flex flex-wrap items-center justify-center gap-8">
                  <div class="flex flex-col items-center gap-2">
                    <img [src]="employeeAvatarUrl()" alt="" class="h-36 w-36 rounded-full bg-surface-container object-cover object-top" />
                    <span class="text-[12px] font-semibold text-on-surface-variant">{{ 'REQUESTS.PHOTO.CURRENT' | translate }}</span>
                  </div>
                  <span class="material-symbols-outlined text-[32px] text-outline">arrow_forward</span>
                  <div class="flex flex-col items-center gap-2">
                    @if (proposedPhotoUrl(); as url) {
                      <img [src]="url" alt="" class="h-36 w-36 rounded-full bg-surface-container object-cover object-top" />
                    } @else {
                      <span class="flex h-36 w-36 items-center justify-center rounded-full border-2 border-dashed border-outline-variant
                                   px-4 text-center text-[12px] text-outline">{{ 'REQUESTS.PHOTO.MISSING' | translate }}</span>
                    }
                    <span class="text-[12px] font-semibold text-on-surface-variant">{{ 'REQUESTS.PHOTO.PROPOSED' | translate }}</span>
                  </div>
                </div>
                <p class="m-0 mt-4 text-center text-[12px] text-outline">
                  {{ (req()!.status === 'APPROVED' ? 'REQUESTS.PHOTO.APPLIED' : 'REQUESTS.PHOTO.HINT') | translate }}
                </p>
              </daf-card>
            }

            <!-- Documents joints -->
            @if (req()!.attachmentUrl && !isPhotoRequest()) {
              <daf-card [options]="{ variant: 'glass', padding: 'lg', radius: 'xl' }">
                <h3 class="m-0 mb-3 flex items-center gap-2 text-[13px] font-semibold uppercase tracking-wider text-on-surface-variant">
                  <span class="material-symbols-outlined text-[18px] text-teal">attachment</span>
                  {{ 'REQUESTS.DETAIL.ATTACHMENTS_TITLE' | translate }}
                </h3>
                <div class="flex items-center gap-3">
                  <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-teal/10 text-teal">
                    <span class="material-symbols-outlined text-[20px]">picture_as_pdf</span>
                  </div>
                  <div class="min-w-0 flex-1">
                    <p class="m-0 truncate text-[14px] font-medium text-on-surface">{{ 'REQUESTS.DETAIL.ATTACHMENT_NAME' | translate }}</p>
                    <p class="m-0 text-[12px] text-outline">{{ fmtDate(req()!.submissionDate) }}</p>
                  </div>
                  <a [href]="req()!.attachmentUrl" target="_blank" download
                     class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface"
                     [title]="'REQUESTS.DETAIL.DOWNLOAD' | translate">
                    <span class="material-symbols-outlined text-[20px]">download</span>
                  </a>
                </div>
              </daf-card>
            }

            <!-- Documents générés (after approval) -->
            @if (req()!.status === 'APPROVED' && documents().length > 0) {
              <daf-card [options]="{ variant: 'glass', padding: 'lg', radius: 'xl' }">
                <h3 class="m-0 mb-3 flex items-center gap-2 text-[13px] font-semibold uppercase tracking-wider text-on-surface-variant">
                  <span class="material-symbols-outlined text-[18px] text-teal">file_present</span>
                  {{ 'REQUESTS.DETAIL.GENERATED_DOCS_TITLE' | translate }}
                </h3>
                <div class="flex flex-col gap-3">
                  @for (doc of documents(); track doc.id) {
                    <div class="flex items-center gap-3">
                      <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-teal/10 text-teal">
                        <span class="material-symbols-outlined text-[20px]">description</span>
                      </div>
                      <div class="min-w-0 flex-1">
                        <p class="m-0 truncate text-[14px] font-medium text-on-surface">{{ doc.documentType }}</p>
                        @if (doc.verificationCode) {
                          <p class="m-0 text-[12px] text-outline">{{ 'REQUESTS.DETAIL.CODE' | translate:{ code: doc.verificationCode } }}</p>
                        }
                      </div>
                      <!-- Stream via the Spring endpoint (blob). doc.fileUrl is a
                           server filesystem path, NOT a browser URL — using it as an
                           href downloaded the SPA's index.html as a .htm ("No file"). -->
                      <app-pdf-download-button
                        [label]="'REQUESTS.DETAIL.DOWNLOAD' | translate"
                        [docId]="doc.id"
                        [filename]="(doc.documentType || 'document').toLowerCase() + '.pdf'"
                        variant="icon" />
                    </div>
                  }
                </div>
              </daf-card>
            }

            <!-- PDF doc section (document-type requests, approved) -->
            @if (isDocumentRequest() && req()!.status === 'APPROVED') {
              <daf-card [options]="{ variant: 'glass', padding: 'lg', radius: 'xl' }">
                <h3 class="m-0 mb-3 flex items-center gap-2 text-[13px] font-semibold uppercase tracking-wider text-on-surface-variant">
                  <span class="material-symbols-outlined text-[18px] text-teal">picture_as_pdf</span>
                  {{ 'REQUESTS.DETAIL.OFFICIAL_DOC_TITLE' | translate }}
                </h3>
                @if (generatedDoc()) {
                  <div class="flex flex-wrap items-center gap-3">
                    <span class="material-symbols-outlined text-[20px] text-success">check_circle</span>
                    <p class="m-0 flex-1 text-[14px] text-on-surface">
                      {{ 'REQUESTS.DETAIL.DOC_GENERATED_ON' | translate:{ date: (generatedDoc()!.generatedAt | slice:0:10) } }}
                    </p>
                    <app-pdf-download-button
                      [label]="'REQUESTS.DETAIL.DOWNLOAD' | translate"
                      [docId]="generatedDoc()!.id"
                      [filename]="(req()!.typeCode ?? 'document').toLowerCase() + '.pdf'"
                      variant="outline" />
                  </div>
                } @else {
                  <div class="flex flex-wrap items-center gap-3">
                    <span class="material-symbols-outlined text-[20px] text-warning">warning</span>
                    <p class="m-0 flex-1 text-[14px] text-on-surface">{{ 'REQUESTS.DETAIL.DOC_NOT_GENERATED' | translate }}</p>
                    <app-pdf-download-button
                      [label]="'REQUESTS.DETAIL.GENERATE_NOW' | translate"
                      [endpoint]="getDocEndpoint(req()!.typeCode ?? '')"
                      [body]="{ employeeProfileId: req()!.employeeProfileId, requestId: req()!.id }"
                      [filename]="(req()!.typeCode ?? 'document').toLowerCase() + '.pdf'"
                      variant="primary" />
                  </div>
                }
              </daf-card>
            }

            <!-- Historique -->
            <daf-card [options]="{ variant: 'glass', padding: 'lg', radius: 'xl' }">
              <h3 class="m-0 mb-4 flex items-center gap-2 text-[13px] font-semibold uppercase tracking-wider text-on-surface-variant">
                <span class="material-symbols-outlined text-[18px] text-teal">history</span>
                {{ 'REQUESTS.DETAIL.HISTORY_TITLE' | translate }}
              </h3>
              <div class="flex flex-col">
                @for (step of timelineSteps(); track step.label; let last = $last) {
                  <div class="flex gap-3">
                    <div class="flex flex-col items-center">
                      <div [class]="'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[14px] ' +
                                    (step.rejected ? 'bg-danger text-on-primary' : step.done ? 'bg-teal text-on-primary' : 'bg-surface-container text-outline')">
                        @if (step.done && !step.rejected) {
                          <span class="material-symbols-outlined text-[16px]">check</span>
                        } @else if (step.rejected) {
                          <span class="material-symbols-outlined text-[16px]">close</span>
                        } @else {
                          <div class="h-2 w-2 rounded-full bg-outline-variant"></div>
                        }
                      </div>
                      @if (!last) { <div class="my-1 w-px flex-1 bg-outline-variant/50"></div> }
                    </div>
                    <div class="min-w-0 flex-1 pb-5">
                      <div class="flex flex-wrap items-baseline justify-between gap-2">
                        <span [class]="'text-[14px] font-semibold ' + (step.done ? 'text-on-surface' : 'text-outline')">
                          {{ step.label }}
                        </span>
                        @if (step.date) {
                          <span class="text-[12px] text-outline">{{ fmtDateTime(step.date) }}</span>
                        }
                      </div>
                      @if (step.msg) {
                        <p class="m-0 mt-1 rounded-lg bg-surface-container-low px-3 py-2 text-[13px] text-on-surface-variant">
                          {{ step.msg }}
                        </p>
                      }
                      @if (step.estimatedDelay) {
                        <p class="m-0 mt-1 flex items-center gap-1.5 text-[12px] text-warning">
                          <span class="material-symbols-outlined text-[14px]">schedule</span>
                          {{ 'REQUESTS.DETAIL.ESTIMATED_DELAY' | translate:{ delay: step.estimatedDelay } }}
                        </p>
                      }
                    </div>
                  </div>
                }
              </div>
            </daf-card>

          </div>

        </div>
      }
    </daf-page>

    <rh-page-guide storageKey="request-detail" [steps]="guideSteps" />

    <app-request-decision-modal
      [requestId]="deciding() ? requestId : null"
      [mode]="decisionMode()"
      (closed)="deciding.set(false)"
      (decided)="loadRequest()" />

    <!-- ══ Panneau « Activité » de la demande (position: fixed) ; rechargé à chaque ouverture. ══ -->
    <daf-drawer rhBodyPortal [(open)]="activityLogOpen" [config]="activityLogConfig()">
      @if (activityLogOpen() && requestId) {
        <rh-request-activity [requestId]="requestId" />
      }
    </daf-drawer>
  `,
})
export class RequestDetailComponent implements OnInit {
  readonly guideSteps = GUIDE_STEPS;

  private route     = inject(ActivatedRoute);
  private router    = inject(Router);
  private confirm   = inject(ConfirmService);
  private notify    = inject(NotificationService);
  private svc       = inject(RequestsService);
  private userStore = inject(UserStore);
  private pdfSvc    = inject(PdfDownloadService);
  private translate = inject(TranslateService);

  requestId    = 0;

  /** Panneau « Activité » de la demande. */
  readonly activityLogOpen = signal(false);
  readonly activityLogConfig = computed<DrawerConfig>(() => {
    this.translate.currentLang();
    return {
      title:      this.translate.instant('REQUESTS.ACTIVITY.TITLE'),
      icon:       'history',
      side:       'right',
      width:      '760px',
      closeLabel: this.translate.instant('REQUESTS.ACTIVITY.BUTTON'),
      showToggle: false,
    };
  });
  loading      = signal(true);
  charging     = signal(false);
  /** The decision window; its mode outlives the closing, so it does not flip while it fades. */
  deciding     = signal(false);
  decisionMode = signal<DecisionMode>('accept');
  req          = signal<EmployeeRequest | null>(null);
  documents    = signal<GeneratedDocument[]>([]);
  generatedDoc = signal<GeneratedDocumentResponse | null>(null);

  readonly DOCUMENT_TYPES = [
    'ATTESTATION_TRAVAIL',
    'ATTESTATION_SALAIRE',
    'ATTESTATION_NON_BENEFICE_PRET',
    'ATTESTATION_TITULARISATION',
    'ATTESTATION_DOMICILIATION_SALAIRE',
  ];

  /** The caller filed this request: may cancel it, may not process it (four-eyes, RH-017/019). */
  isOwn      = computed(() => {
    const r = this.req();
    return !!r && r.employeeProfileId === this.currentProfileId();
  });
  /** Whether the caller may decide now, else why not — what POST /process checks. */
  readonly access = computed(() => {
    const r = this.req();
    return r ? decisionAccess(r, {
      userId: this.officerId(),
      profileId: this.currentProfileId(),
      has: code => this.userStore.hasPermission(code),
    }) : 'CLOSED' as const;
  });
  /** « Prendre en charge », or take over a colleague's request; null = no button. */
  readonly chargeKey = computed(() => {
    const r = this.req();
    if (!r || this.access() !== 'OK') return null;
    if (r.status === 'SUBMITTED') return 'REQUESTS.DETAIL.TAKE_CHARGE';
    return r.status === 'IN_REVIEW' && r.assignedOfficerId !== this.officerId() ? 'REQUESTS.DETAIL.TAKE_OVER' : null;
  });
  /** What « Accepter » will do, in a sentence. */
  readonly effectKey = computed(() => {
    const r = this.req();
    if (r?.approvalLevel === 'L2' && r.status !== 'PENDING_L2') return 'REQUESTS.DECISION.EFFECT.FIRST';
    return 'REQUESTS.DECISION.EFFECT.' + (r?.acceptanceAction ?? 'REPLY');
  });
  readonly message = computed(() => {
    const r = this.req();
    return r ? employeeMessageOf(r) : null;
  });
  readonly fields = computed(() => this.req()?.fields ?? []);
  /** « Voir le profil complet » — the codes of /rh/profiles/:id (PROFILE_ACCESS.DETAIL, RH-002). */
  canOpenProfile = computed(() => PROFILE_ACCESS.DETAIL.some(p => this.userStore.hasPermission(p)));

  /** « Mise à jour photo de profil » carrying the proposed picture (pending-photo:…). */
  readonly isPhotoRequest = computed(() => {
    const r = this.req();
    return r?.typeCode === 'CHANGEMENT_PHOTO' && !!r.attachmentUrl?.startsWith('pending-photo:');
  });
  /** Object URL of the proposed picture, fetched with the token. */
  readonly proposedPhotoUrl = signal<string | null>(null);
  private readonly destroyRef = inject(DestroyRef);
  isDocumentRequest = computed(() => {
    const r = this.req();
    return r ? this.DOCUMENT_TYPES.includes(r.typeCode ?? '') : false;
  });

  private currentProfileId = computed(() => {
    const u = this.userStore.currentUser();
    if (!u) return 0;
    const fromEmployee = parseInt(u.employeeId ?? '', 10);
    return isNaN(fromEmployee) ? u.userId : fromEmployee;
  });

  private officerId = computed(() => this.userStore.currentUser()?.userId ?? 0);

  /** Falls back to "Profil #N" until the backend enriches `employeeName`. */
  readonly employeeLabel = computed(() => {
    const r = this.req();
    if (!r) return '';
    return r.employeeName
      ?? this.translate.instant('REQUESTS.COMMON.PROFILE_NUMBER', { id: r.employeeProfileId });
  });

  /** Same photo endpoint as /rh/profiles and the request card lists — daf-avatar falls
   *  back to initials on its own if it 404s. */
  readonly employeeAvatarUrl = computed(() => {
    const r = this.req();
    return r ? `/api/hr/profiles/${r.employeeProfileId}/photo` : '';
  });

  /** Entity (pays) in the UI language — English label when the UI is English and one exists. */
  readonly paysLabel = computed(() => {
    const r = this.req();
    if (!r) return '';
    return (this.translate.currentLang() === 'en' && r.paysNameEn) || r.paysName || ('#' + r.paysId);
  });

  /** Falls back to "Demande #N" until the backend enriches `typeDisplayNameFr` — doubles
   *  as the page title and the current breadcrumb, so the two never drift. */
  readonly requestTypeLabel = computed(() => {
    this.translate.currentLang();
    const r = this.req();
    if (!r) return '';
    return requestTypeName(r, this.translate.currentLang())
      ?? this.translate.instant('REQUESTS.COMMON.REQUEST_NUMBER', { id: r.requestTypeId });
  });

  readonly headerSubtitle = computed(() => {
    this.translate.currentLang();
    const r = this.req();
    return r ? this.translate.instant('REQUESTS.DETAIL.SUBMITTED_ON', { date: this.fmtDate(r.submissionDate) }) : undefined;
  });

  readonly headerBadges = computed<PageHeaderBadge[]>(() => {
    this.translate.currentLang();
    const r = this.req();
    if (!r) return [];
    return [{ label: this.statusLabel(r.status), variant: this.statusBadgeOptions(r.status).variant, pill: true }];
  });

  /**
   * Ouverte depuis l'Historique (`?from=history`) : le retour y ramène, là où l'utilisateur
   * a laissé ses filtres, plutôt qu'à la file des demandes en cours.
   *
   * Le retour pointait auparavant vers `/requests`, chemin qui n'existe pas une fois l'app
   * montée dans le shell (sous `/rh`) : le fil d'Ariane et « Retour » menaient à la page 404.
   */
  private readonly fromHistory = this.route.snapshot.queryParamMap.get('from') === 'history';
  private readonly backLink = this.fromHistory ? '/rh/requests-history' : '/rh/requests';

  readonly breadcrumbs = computed<BreadcrumbItem[]>(() => {
    this.translate.currentLang();
    return [
      this.fromHistory
        ? { label: this.translate.instant('RECRUITMENT_DEMANDS.LIST.TITLE'), link: this.backLink }
        : { label: this.translate.instant('REQUESTS.DETAIL.BREADCRUMB'), link: this.backLink },
      { label: this.requestTypeLabel() },
    ];
  });

  timelineSteps = computed((): TimelineStep[] => {
    this.translate.currentLang();
    const r = this.req();
    if (!r) return [];

    const t = (k: string): string => this.translate.instant('REQUESTS.TIMELINE.' + k);
    const steps: TimelineStep[] = [
      {
        label: this.translate.instant('REQUESTS.TIMELINE.SUBMITTED_LABEL'),
        done: true,
        date: r.submissionDate,
        msg: this.translate.instant('REQUESTS.TIMELINE.SUBMITTED_MSG'),
      },
    ];

    if (r.status === 'CANCELLED') {
      steps.push({ label: this.translate.instant('REQUESTS.TIMELINE.CANCELLED_LABEL'), done: true, rejected: true, date: r.updatedAt ?? null, msg: this.translate.instant('REQUESTS.TIMELINE.CANCELLED_MSG') });
      return steps;
    }

    // Taken in charge (or decided directly, which assigns it too).
    const inReviewDone = r.status !== 'SUBMITTED';
    steps.push({
      label: t('IN_REVIEW_LABEL'),
      done: inReviewDone,
      date: r.takenInChargeAt ?? null,
      msg: !inReviewDone ? null : r.assignedOfficerName
        ? this.translate.instant('REQUESTS.TIMELINE.TAKEN_BY', { name: r.assignedOfficerName })
        : t('IN_REVIEW_MSG'),
      estimatedDelay: !inReviewDone ? '24h' : undefined,
    });

    // Two approvals: the first one is a step of its own.
    const first = r.approvals?.find(a => a.level === 'L1' && a.decision === 'APPROVED');
    if (r.approvalLevel === 'L2' || r.status === 'PENDING_L2') {
      steps.push({
        label: t('FIRST_APPROVAL_LABEL'),
        done: !!first,
        date: first?.decisionDate ?? null,
        msg: first ? first.comment || t('PENDING_L2_MSG') : null,
      });
    }

    const finalDone = r.status === 'APPROVED' || r.status === 'REJECTED';
    steps.push({
      label: t(r.status === 'REJECTED' ? 'REJECTED_LABEL' : 'FINAL_LABEL'),
      done: finalDone,
      rejected: r.status === 'REJECTED',
      date: r.resolutionDate ?? null,
      msg: finalDone ? r.decisionComment || t(r.status === 'APPROVED' ? 'APPROVED_MSG' : 'REJECTED_MSG') : null,
    });

    return steps;
  });

  statusLabel(status: string): string {
    this.translate.currentLang();
    return STATUS_LABELS[status] ? this.translate.instant('REQUESTS.STATUS.' + status) : status;
  }

  statusBadgeOptions(status: string): BadgeOptions {
    return { variant: STATUS_VARIANTS[status] ?? 'neutral' };
  }

  getDocEndpoint(typeCode: string): string {
    const map: Record<string, string> = {
      'ATTESTATION_TRAVAIL':               '/api/hr/documents/attestation-travail',
      'ATTESTATION_SALAIRE':               '/api/hr/documents/attestation-salaire',
      'ATTESTATION_NON_BENEFICE_PRET':     '/api/hr/documents/attestation-non-benefice-pret',
      'ATTESTATION_TITULARISATION':        '/api/hr/documents/attestation-titularisation',
      'ATTESTATION_DOMICILIATION_SALAIRE': '/api/hr/documents/attestation-domiciliation-salaire',
    };
    return map[typeCode] ?? '/api/hr/documents/generate';
  }

  goBack(): void {
    this.router.navigate([this.backLink]);
  }

  ngOnInit() {
    this.requestId = Number(this.route.snapshot.paramMap.get('id'));
    this.loadRequest();
    this.destroyRef.onDestroy(() => this.setProposedPhoto(null));
  }

  private loadProposedPhoto(): void {
    if (!this.isPhotoRequest()) { this.setProposedPhoto(null); return; }
    this.svc.pendingPhoto(this.requestId).pipe(catchError(() => of(null)))
      .subscribe(b => this.setProposedPhoto(b ? URL.createObjectURL(b) : null));
  }

  private setProposedPhoto(url: string | null): void {
    const old = this.proposedPhotoUrl();
    if (old) URL.revokeObjectURL(old);
    this.proposedPhotoUrl.set(url);
  }

  loadRequest() {
    // Skeleton on the first load only: a refresh must not blank the page behind the window.
    this.loading.set(!this.req());
    this.svc.getRequest(this.requestId).pipe(catchError(() => of(null)))
      .subscribe(r => {
        this.loading.set(false);
        this.req.set(r);
        this.loadProposedPhoto();
        if (r?.status === 'APPROVED') {
          this.loadDocuments();
          if (this.isDocumentRequest()) {
            this.pdfSvc.generateDocument('/api/hr/documents/by-request/' + r.id, null)
              .subscribe({
                next: doc => this.generatedDoc.set(doc as GeneratedDocumentResponse),
                error: ()  => this.generatedDoc.set(null),
              });
          }
        }
      });
  }

  private loadDocuments() {
    this.svc.listDocuments(this.requestId).pipe(catchError(() => of([])))
      .subscribe(docs => this.documents.set(docs));
  }

  async cancelRequest() {
    if (!(await this.confirm.ask({
      title: this.translate.instant('REQUESTS.CANCEL.TITLE'),
      message: this.translate.instant('REQUESTS.CANCEL.MESSAGE'),
      confirmLabel: this.translate.instant('REQUESTS.CANCEL.CONFIRM'),
      cancelLabel: this.translate.instant('REQUESTS.CANCEL.BACK'),
    }))) return;
    this.svc.cancelRequest(this.requestId, this.currentProfileId())
      .pipe(catchError(() => of(null)))
      .subscribe(updated => { if (updated) this.req.set(updated); });
  }

  decide(mode: DecisionMode): void {
    this.decisionMode.set(mode);
    this.deciding.set(true);
  }

  /** The request becomes the caller's: IN_REVIEW, and the employee can no longer cancel it. */
  async takeCharge() {
    const r = this.req();
    if (!r || this.charging()) return;
    if (r.status === 'IN_REVIEW' && !(await this.confirm.ask({
      title: this.translate.instant('REQUESTS.TAKE_OVER.TITLE'),
      message: this.translate.instant('REQUESTS.TAKE_OVER.MESSAGE', { name: r.assignedOfficerName ?? '—' }),
      confirmLabel: this.translate.instant('REQUESTS.TAKE_OVER.CONFIRM'),
      cancelLabel: this.translate.instant('REQUESTS.CANCEL.BACK'),
    }))) return;
    this.charging.set(true);
    this.svc.takeCharge(r.id).subscribe({
      next: updated => {
        this.charging.set(false);
        this.req.set(updated);
        this.notify.success(this.translate.instant('REQUESTS.DETAIL.TAKEN'));
      },
      error: err => {
        this.charging.set(false);
        this.notify.error(err?.error?.detail ?? this.translate.instant('REQUESTS.DETAIL.ERROR_PROCESSING'));
        this.loadRequest();   // decided or cancelled meanwhile: show it as it is
      },
    });
  }

  fmtDate(iso: string | null): string {
    if (!iso) return '—';
    try { return new Date(iso).toLocaleDateString('fr-FR'); }
    catch { return iso; }
  }

  fmtDateTime(iso: string | null): string {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch { return iso; }
  }
}
