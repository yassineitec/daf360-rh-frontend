import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { StatusBadgeComponent, ButtonComponent, FormFieldComponent, ToggleComponent } from '@khalilrebhiitec/daf360';

import { NotificationService } from '../../core/notification.service';
import { InternshipService } from '../internships/internship.service';
import { errorMessage } from '../internships/internship-display';
import { TeamsTestResult } from '../internships/internship.model';
import { InternQuestionSetsAdminComponent } from './intern-question-sets-admin.component';
import { NoticeComponent } from '../../shared/notice.component';
import { DafModalComponent } from '../../shared/daf-modal.component';

/**
 * Admin › Stages — the « prochainement » horizon of the internships dashboard (§6, decision
 * 4), global (`hr_settings.INTERNSHIP_UPCOMING_DAYS`, 1..365, default 15). Gated on
 * ADMIN_LISTS (InternshipController PUT /settings). The four lists (type de stage, niveau
 * d'études, établissement, type de document stagiaire) are managed in « Listes
 * configurables ». V1.1: the horizon only feeds the dashboard, currently hidden; below it,
 * the configurable questionnaires (supervisor closing meeting, HR closing).
 */
@Component({
  selector: 'app-internship-settings-admin',
  standalone: true,
  imports: [StatusBadgeComponent, ButtonComponent, FormFieldComponent, ToggleComponent, RouterLink, TranslatePipe, InternQuestionSetsAdminComponent, NoticeComponent, DafModalComponent],
  styles: [`
    .isa-header { margin-bottom: 20px }
    .isa-title  { font-size: var(--text-headline-md); font-weight: 600; color: var(--color-on-surface); margin: 0 }
    .isa-sub    { font-size: var(--text-body-sm); color: var(--color-on-surface-variant); margin: 3px 0 0 }
  `],
  template: `
    <!-- Same shape as the other /rh/admin cards: title + subtitle, then the list (toolbar + lib table),
         then the module's settings in a section card. -->
    <div class="flex w-full flex-col gap-6">
      <div class="isa-header !mb-0 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 class="isa-title">{{ 'INTERNSHIPS.ADMIN.TITLE' | translate }}</h2>
          <p class="isa-sub">{{ 'INTERNSHIPS.ADMIN.SUBTITLE' | translate }}</p>
        </div>
        <!-- The module settings open in a pop-up. -->
        <daf-button [options]="{ variant: 'secondary', iconStart: 'tune', label: ('INTERNSHIPS.ADMIN.SETTINGS' | translate) }"
          (onClick)="openSettings()" />
      </div>

      <app-intern-question-sets-admin />

    </div>

    <app-daf-modal
      [title]="'INTERNSHIPS.ADMIN.SETTINGS' | translate"
      [visible]="settingsOpen()"
      [hasFooter]="true"
      size="md"
      (closed)="closeSettings()">
      <div class="flex flex-col gap-4">
        @if (error()) {
          <rh-notice tone="danger">{{ error() }}</rh-notice>
        }
        <daf-form-field
          [value]="days()"
          [options]="{ label: ('INTERNSHIPS.ADMIN.HORIZON' | translate), type: 'number', suffixText: ('INTERNSHIPS.ADMIN.DAYS' | translate),
                       hint: ('INTERNSHIPS.ADMIN.HORIZON_HINT' | translate), required: true, disabled: loading(), fullWidth: true,
                       error: valid() ? '' : ('INTERNSHIPS.ADMIN.RANGE' | translate) }"
          (valueChange)="onDays($event)" />
        <!-- Microsoft Teams : les identifiants Graph restent sur le serveur (MS_GRAPH_*) ; ici l'interrupteur,
             l'état, le test et la resynchronisation des réunions à venir. -->
        <section class="flex flex-col gap-3 rounded-xl border border-outline-variant p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <span class="material-symbols-outlined text-[20px] text-primary" aria-hidden="true">videocam</span>
              <h3 class="text-title-sm font-semibold text-on-surface">{{ 'INTERNSHIPS.ADMIN.TEAMS.TITLE' | translate }}</h3>
            </div>
            <daf-badge [label]="(teamsConfigured() ? 'INTERNSHIPS.ADMIN.TEAMS.CONFIGURED' : 'INTERNSHIPS.ADMIN.TEAMS.NOT_CONFIGURED') | translate"
              [options]="{ variant: teamsConfigured() ? 'success' : 'warning', size: 'sm' }" />
          </div>
          <daf-toggle
            [checked]="teams()"
            [options]="{ label: ('INTERNSHIPS.ADMIN.TEAMS.ENABLE' | translate), disabled: loading() }"
            (checkedChange)="teams.set($event)" />
          <p class="text-body-sm text-on-surface-variant">{{ 'INTERNSHIPS.ADMIN.TEAMS.HINT' | translate }}</p>
          @if (!teamsConfigured()) {
            <rh-notice tone="warning" icon="key_off">{{ 'INTERNSHIPS.ADMIN.TEAMS.SERVER_HINT' | translate }}</rh-notice>
          }
          @if (testResult(); as t) {
            <rh-notice [tone]="t.result === 'OK' ? 'success' : 'danger'">
              {{ ('INTERNSHIPS.ADMIN.TEAMS.RESULT.' + t.result) | translate:{ email: t.email || '—' } }}
              @if (t.detail && t.result !== 'OK' && t.result !== 'MAILBOX_NOT_FOUND') {
                <span class="mt-1 block text-xs opacity-80">{{ t.detail }}</span>
              }
            </rh-notice>
          }
          @if (resyncCount() !== null) {
            <rh-notice tone="success" icon="sync">{{ 'INTERNSHIPS.ADMIN.TEAMS.RESYNCED' | translate:{ n: resyncCount() } }}</rh-notice>
          }
          <div class="flex flex-wrap gap-2">
            <daf-button [options]="{ variant: 'secondary', size: 'sm', iconStart: 'network_check', label: ('INTERNSHIPS.ADMIN.TEAMS.TEST' | translate),
                                     loading: testing(), disabled: testing() || loading() }"
              (onClick)="testTeams()" />
            <daf-button [options]="{ variant: 'secondary', size: 'sm', iconStart: 'sync', label: ('INTERNSHIPS.ADMIN.TEAMS.RESYNC' | translate),
                                     loading: resyncing(), disabled: resyncing() || loading() || !teamsConfigured() || !savedTeams() }"
              [attr.title]="'INTERNSHIPS.ADMIN.TEAMS.RESYNC_HINT' | translate"
              (onClick)="resyncTeams()" />
          </div>
        </section>

        <rh-notice icon="list_alt">
          {{ 'INTERNSHIPS.ADMIN.LISTS_INFO' | translate }}
          <a class="ml-1 font-semibold text-primary hover:underline" [routerLink]="[]" [queryParams]="{ tab: 'lists' }"
             (click)="settingsOpen.set(false)">
            {{ 'INTERNSHIPS.ADMIN.LISTS_LINK' | translate }}
          </a>
        </rh-notice>
      </div>
      <div slot="footer">
        <daf-button [options]="{ variant: 'secondary', label: ('INTERNSHIPS.COMMON.CANCEL' | translate), disabled: saving() }"
          (onClick)="closeSettings()" />
        <daf-button
          [options]="{ variant: 'teal', iconStart: 'save', label: ('INTERNSHIPS.COMMON.SAVE' | translate),
                       loading: saving(), disabled: saving() || loading() || !valid() || !dirty() }"
          (onClick)="save()" />
      </div>
    </app-daf-modal>
  `,
})
export class InternshipSettingsAdminComponent implements OnInit {
  private svc = inject(InternshipService);
  private translate = inject(TranslateService);
  private notify = inject(NotificationService);

  readonly days = signal<number | null>(null);
  readonly saved = signal<number | null>(null);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly settingsOpen = signal(false);

  readonly teams = signal(true);
  readonly savedTeams = signal(true);
  readonly teamsConfigured = signal(false);
  readonly testing = signal(false);
  readonly testResult = signal<TeamsTestResult | null>(null);
  readonly resyncing = signal(false);
  readonly resyncCount = signal<number | null>(null);

  readonly dirty = computed(() => this.days() !== this.saved() || this.teams() !== this.savedTeams());

  openSettings(): void {
    this.days.set(this.saved());
    this.teams.set(this.savedTeams());
    this.testResult.set(null);
    this.resyncCount.set(null);
    this.error.set(null);
    this.settingsOpen.set(true);
  }

  closeSettings(): void {
    if (this.saving()) return;
    this.days.set(this.saved());
    this.teams.set(this.savedTeams());
    this.settingsOpen.set(false);
  }

  testTeams(): void {
    this.testing.set(true);
    this.testResult.set(null);
    this.svc.testTeams().subscribe({
      next: r => { this.testing.set(false); this.testResult.set(r); },
      error: err => { this.testing.set(false); this.error.set(errorMessage(err, this.translate)); },
    });
  }

  resyncTeams(): void {
    this.resyncing.set(true);
    this.resyncCount.set(null);
    this.svc.resyncTeams().subscribe({
      next: r => { this.resyncing.set(false); this.resyncCount.set(r.count); },
      error: err => { this.resyncing.set(false); this.error.set(errorMessage(err, this.translate)); },
    });
  }

  readonly valid = computed(() => {
    const d = this.days();
    return d !== null && Number.isInteger(d) && d >= 1 && d <= 365;
  });

  ngOnInit(): void {
    this.svc.settings().subscribe({
      next: s => { this.apply(s); this.loading.set(false); },
      error: err => { this.error.set(errorMessage(err, this.translate)); this.loading.set(false); },
    });
  }

  private apply(s: { upcomingDays: number; teamsEnabled: boolean; teamsConfigured: boolean }): void {
    this.days.set(s.upcomingDays);
    this.saved.set(s.upcomingDays);
    this.teams.set(s.teamsEnabled);
    this.savedTeams.set(s.teamsEnabled);
    this.teamsConfigured.set(s.teamsConfigured);
  }

  onDays(raw: unknown): void {
    const text = String(raw ?? '').trim();
    this.days.set(text === '' ? null : Number(text));
  }

  save(): void {
    const d = this.days();
    if (!this.valid() || d === null) return;
    this.saving.set(true);
    this.error.set(null);
    this.svc.saveSettings({ upcomingDays: d, teamsEnabled: this.teams() }).subscribe({
      next: s => {
        this.saving.set(false);
        this.apply(s);
        this.settingsOpen.set(false);
        this.notify.success(this.translate.instant('INTERNSHIPS.TOAST.SETTINGS_SAVED'));
      },
      error: err => { this.saving.set(false); this.error.set(errorMessage(err, this.translate)); },
    });
  }
}
