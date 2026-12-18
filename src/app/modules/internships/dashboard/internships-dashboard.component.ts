import { Component, computed, effect, inject, OnInit, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ButtonComponent, MetricCardComponent, PageComponent, PageHeaderComponent } from '@khalilrebhiitec/daf360';

import { injectHeaderPays } from '../../../core/header-pays';
import { UserStore } from '../../../core/user.store';
import { PageGuideComponent } from '../../../shared/guide/page-guide.component';
import { GuideStep } from '../../../shared/guide/page-guide.types';
import { InternshipService } from '../internship.service';
import { CountItem, InternshipDashboard, INTERNSHIP_STATUSES, PlanningItem } from '../internship.model';
import { INTERN_PERMS, INTERNS_ADMIN } from '../internship-access';
import {
  dossierLink, errorMessage, localeDate, localeOf, STAGES_BASE, STATUS_COLORS, statusKey,
} from '../internship-display';

const GUIDE_STEPS: GuideStep[] = [
  { icon: 'dashboard', titleKey: 'INTERNSHIPS_GUIDE.DASHBOARD.WELCOME.TITLE', textKey: 'INTERNSHIPS_GUIDE.DASHBOARD.WELCOME.TEXT' },
  { icon: 'monitoring', titleKey: 'INTERNSHIPS_GUIDE.DASHBOARD.KPIS.TITLE', textKey: 'INTERNSHIPS_GUIDE.DASHBOARD.KPIS.TEXT', target: 'kpis' },
  { icon: 'bar_chart', titleKey: 'INTERNSHIPS_GUIDE.DASHBOARD.SPLIT.TITLE', textKey: 'INTERNSHIPS_GUIDE.DASHBOARD.SPLIT.TEXT', target: 'split' },
  { icon: 'event_upcoming', titleKey: 'INTERNSHIPS_GUIDE.DASHBOARD.SOON.TITLE', textKey: 'INTERNSHIPS_GUIDE.DASHBOARD.SOON.TEXT', target: 'soon' },
];

/**
 * `/rh/stages` — « Tableau de bord » (§6): Total broken down by status, En cours, À venir,
 * Terminés; split by department and by type; internships starting / ending within the
 * « prochainement » horizon (set in Administration › Stages). Every figure uses the
 * effective end date (§4.5) and comes from `GET /dashboard` (navbar flags applied).
 */
@Component({
  selector: 'rh-internships-dashboard',
  standalone: true,
  imports: [PageComponent, PageHeaderComponent, MetricCardComponent, ButtonComponent, RouterLink, TranslatePipe, PageGuideComponent],
  template: `
    <daf-page [loading]="firstLoad()" [kpis]="4">
      <daf-page-header data-guide="header"
        [title]="'INTERNSHIPS.DASHBOARD.TITLE' | translate"
        [subtitle]="'INTERNSHIPS.DASHBOARD.SUBTITLE' | translate">
        @if (canManage()) {
          <daf-button pageActions
            [options]="{ variant: 'teal', iconStart: 'person_add', label: ('NAV.INTERNSHIPS_NEW' | translate) }"
            (onClick)="newIntern()" />
        }
      </daf-page-header>

      @if (error()) {
        <div class="flex items-center gap-2 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
          <span class="material-symbols-outlined text-[18px]">error</span>{{ error() }}
        </div>
      }

      @if (data(); as d) {
        <section data-guide="kpis" class="grid grid-cols-2 gap-2 sm:gap-6 lg:grid-cols-4">
          <daf-metric-card [label]="'INTERNSHIPS.DASHBOARD.TOTAL' | translate" [value]="d.total"
            [options]="{ icon: 'school', iconColor: 'text-primary', iconBg: 'bg-primary/10', help: breakdown() }" />
          <daf-metric-card [label]="'INTERNSHIPS.DASHBOARD.IN_PROGRESS' | translate" [value]="d.inProgress"
            [options]="{ icon: 'play_circle', iconColor: 'text-success', iconBg: 'bg-success/10' }" />
          <daf-metric-card [label]="'INTERNSHIPS.DASHBOARD.UPCOMING' | translate" [value]="d.upcoming"
            [options]="{ icon: 'hourglass_top', iconColor: 'text-info', iconBg: 'bg-info/10' }" />
          <daf-metric-card [label]="'INTERNSHIPS.DASHBOARD.COMPLETED' | translate" [value]="d.completed"
            [options]="{ icon: 'task_alt', iconColor: 'text-outline', iconBg: 'bg-outline/10' }" />
        </section>

        <!-- « Total » ventilé par statut (décision 5) -->
        <section class="flex flex-col gap-3 rounded-xl border border-outline-variant/40 bg-surface p-5">
          <h3 class="text-label-caps text-outline">{{ 'INTERNSHIPS.DASHBOARD.BY_STATUS' | translate }}</h3>
          @if (d.total > 0) {
            <div class="flex h-3 w-full overflow-hidden rounded-full bg-surface-container-low">
              @for (s of statuses; track s) {
                @if (count(s) > 0) {
                  <span [class]="colors[s]" [style.width.%]="(count(s) / d.total) * 100" [attr.title]="(statusKey(s) | translate) + ' : ' + count(s)"></span>
                }
              }
            </div>
          }
          <div class="flex flex-wrap gap-x-6 gap-y-2 text-body-md text-on-surface">
            @for (s of statuses; track s) {
              <span class="flex items-center gap-2">
                <span class="inline-block h-2.5 w-2.5 rounded-full" [class]="colors[s]"></span>
                {{ statusKey(s) | translate }} <strong>{{ count(s) }}</strong>
              </span>
            }
          </div>
        </section>

        <div data-guide="split" class="grid grid-cols-1 gap-6 lg:grid-cols-2">
          @for (block of splits(); track block.key) {
            <section class="flex flex-col gap-3 rounded-xl border border-outline-variant/40 bg-surface p-5">
              <h3 class="text-title-sm font-semibold text-on-surface">{{ block.key | translate }}</h3>
              @for (row of block.rows; track $index) {
                <div class="flex flex-col gap-1">
                  <div class="flex items-center justify-between gap-3 text-body-sm">
                    <span class="truncate text-on-surface">{{ row.label ?? ('INTERNSHIPS.DASHBOARD.UNASSIGNED' | translate) }}</span>
                    <span class="font-semibold text-on-surface">{{ row.count }}</span>
                  </div>
                  <div class="h-2 w-full overflow-hidden rounded-full bg-surface-container-low">
                    <div class="h-full rounded-full bg-tertiary" [style.width.%]="block.max ? (row.count / block.max) * 100 : 0"></div>
                  </div>
                </div>
              } @empty {
                <p class="text-body-md text-on-surface-variant">{{ 'INTERNSHIPS.DASHBOARD.NO_DATA' | translate }}</p>
              }
            </section>
          }
        </div>

        <div data-guide="soon" class="grid grid-cols-1 gap-6 lg:grid-cols-2">
          @for (list of soonLists(); track list.key) {
            <section class="flex flex-col gap-3 rounded-xl border border-outline-variant/40 bg-surface p-5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h3 class="text-title-sm font-semibold text-on-surface">{{ list.key | translate:{ n: d.upcomingDays } }}</h3>
                @if (isAdmin()) {
                  <a class="text-body-sm text-primary hover:underline" [routerLink]="['/rh/admin']" [queryParams]="{ tab: 'internships' }">
                    {{ 'INTERNSHIPS.DASHBOARD.EDIT_HORIZON' | translate }}
                  </a>
                }
              </div>
              <ul class="flex flex-col divide-y divide-outline-variant/30">
                @for (it of list.items; track it.internshipId) {
                  <li>
                    <a class="flex items-center justify-between gap-3 py-2 hover:bg-surface-container-low/60" [routerLink]="dossierLink(it.internId)">
                      <span class="flex min-w-0 flex-col">
                        <span class="truncate text-body-md font-semibold text-on-surface">{{ it.internName }}</span>
                        <span class="truncate text-body-sm text-outline">{{ it.reference }} · {{ it.departmentLabel ?? '—' }}</span>
                      </span>
                      <span class="shrink-0 text-body-sm text-on-surface-variant">{{ date(list.start ? it.startDate : it.effectiveEndDate) }}</span>
                    </a>
                  </li>
                } @empty {
                  <li class="py-4 text-body-md text-on-surface-variant">{{ 'INTERNSHIPS.DASHBOARD.NONE' | translate }}</li>
                }
              </ul>
            </section>
          }
        </div>
      }
    </daf-page>
    <rh-page-guide storageKey="internships" [steps]="guideSteps" />
  `,
})
export class InternshipsDashboardComponent implements OnInit {
  readonly guideSteps = GUIDE_STEPS;

  private svc = inject(InternshipService);
  private userStore = inject(UserStore);
  private translate = inject(TranslateService);
  private router = inject(Router);

  readonly headerPays = injectHeaderPays();
  readonly data = signal<InternshipDashboard | null>(null);
  readonly firstLoad = signal(true);
  readonly error = signal<string | null>(null);

  readonly canManage = computed(() => this.userStore.permissions().includes(INTERN_PERMS.MANAGE));
  readonly isAdmin = computed(() => INTERNS_ADMIN.some(c => this.userStore.permissions().includes(c)));

  protected readonly statuses = INTERNSHIP_STATUSES;
  protected readonly colors = STATUS_COLORS;
  protected readonly statusKey = statusKey;
  protected readonly dossierLink = dossierLink;

  private shownPays = this.headerPays();
  private readonly followHeaderPays = effect(() => {
    const pays = this.headerPays();
    untracked(() => {
      if (pays === this.shownPays) return;
      this.shownPays = pays;
      this.load();
    });
  });

  ngOnInit(): void { this.load(); }

  private sub?: Subscription;
  load(): void {
    this.error.set(null);
    this.sub?.unsubscribe();
    this.sub = this.svc.dashboard(this.headerPays()).subscribe({
      next: d => { this.data.set(d); this.firstLoad.set(false); },
      error: err => { this.error.set(errorMessage(err, this.translate)); this.firstLoad.set(false); },
    });
  }

  private readonly locale = computed(() => localeOf(this.translate.currentLang()));
  date(iso: string | null): string { return localeDate(iso, this.locale()); }

  count(s: string): number {
    return (this.data()?.byStatus as Record<string, number> | undefined)?.[s] ?? 0;
  }

  /** « 3 en préparation · 5 en cours · … » — shown on the Total tile. */
  readonly breakdown = computed(() => {
    this.translate.currentLang();
    this.data();
    return INTERNSHIP_STATUSES.map(s => `${this.translate.instant(statusKey(s))} : ${this.count(s)}`).join(' · ');
  });

  readonly splits = computed(() => {
    const d = this.data();
    const block = (key: string, rows: CountItem[]) => ({ key, rows, max: Math.max(0, ...rows.map(r => r.count)) });
    return d ? [block('INTERNSHIPS.DASHBOARD.BY_DEPARTMENT', d.byDepartment), block('INTERNSHIPS.DASHBOARD.BY_TYPE', d.byType)] : [];
  });

  readonly soonLists = computed<{ key: string; items: PlanningItem[]; start: boolean }[]>(() => {
    const d = this.data();
    return d ? [
      { key: 'INTERNSHIPS.DASHBOARD.STARTING_SOON', items: d.startingSoon, start: true },
      { key: 'INTERNSHIPS.DASHBOARD.ENDING_SOON', items: d.endingSoon, start: false },
    ] : [];
  });

  newIntern(): void { void this.router.navigate([STAGES_BASE, 'stagiaires', 'nouveau']); }
}
