import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ButtonComponent, FormFieldComponent } from '@khalilrebhiitec/daf360';

import { NotificationService } from '../../core/notification.service';
import { InternshipService } from '../internships/internship.service';
import { errorMessage } from '../internships/internship-display';
import { InternQuestionSetsAdminComponent } from './intern-question-sets-admin.component';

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
  imports: [ButtonComponent, FormFieldComponent, RouterLink, TranslatePipe, InternQuestionSetsAdminComponent],
  template: `
    <div class="flex max-w-5xl flex-col gap-6">
      <div>
        <h2 class="text-title-md font-bold text-on-surface">{{ 'INTERNSHIPS.ADMIN.TITLE' | translate }}</h2>
        <p class="text-body-md text-on-surface-variant">{{ 'INTERNSHIPS.ADMIN.SUBTITLE' | translate }}</p>
      </div>

      @if (error()) {
        <div class="flex items-center gap-2 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
          <span class="material-symbols-outlined text-[18px]">error</span>{{ error() }}
        </div>
      }

      <section class="flex max-w-2xl flex-col gap-4 rounded-xl border border-outline-variant/40 bg-surface p-5">
        <daf-form-field
          [value]="days()"
          [options]="{ label: ('INTERNSHIPS.ADMIN.HORIZON' | translate), type: 'number', suffixText: ('INTERNSHIPS.ADMIN.DAYS' | translate),
                       hint: ('INTERNSHIPS.ADMIN.HORIZON_HINT' | translate), required: true, disabled: loading(),
                       error: valid() ? '' : ('INTERNSHIPS.ADMIN.RANGE' | translate) }"
          (valueChange)="onDays($event)" />
        <div class="flex justify-end">
          <daf-button
            [options]="{ variant: 'teal', iconStart: 'save', label: ('INTERNSHIPS.COMMON.SAVE' | translate),
                         loading: saving(), disabled: saving() || loading() || !valid() || days() === saved() }"
            (onClick)="save()" />
        </div>
      </section>

      <div class="flex max-w-2xl items-start gap-2 rounded-xl bg-primary/5 px-4 py-3 text-sm text-on-surface-variant">
        <span class="material-symbols-outlined text-[18px] text-primary">list_alt</span>
        <span>
          {{ 'INTERNSHIPS.ADMIN.LISTS_INFO' | translate }}
          <a class="ml-1 font-semibold text-primary hover:underline" [routerLink]="[]" [queryParams]="{ tab: 'lists' }">
            {{ 'INTERNSHIPS.ADMIN.LISTS_LINK' | translate }}
          </a>
        </span>
      </div>

      <app-intern-question-sets-admin />
    </div>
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

  readonly valid = computed(() => {
    const d = this.days();
    return d !== null && Number.isInteger(d) && d >= 1 && d <= 365;
  });

  ngOnInit(): void {
    this.svc.settings().subscribe({
      next: s => { this.days.set(s.upcomingDays); this.saved.set(s.upcomingDays); this.loading.set(false); },
      error: err => { this.error.set(errorMessage(err, this.translate)); this.loading.set(false); },
    });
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
    this.svc.saveSettings({ upcomingDays: d }).subscribe({
      next: s => {
        this.saving.set(false);
        this.days.set(s.upcomingDays);
        this.saved.set(s.upcomingDays);
        this.notify.success(this.translate.instant('INTERNSHIPS.TOAST.SETTINGS_SAVED'));
      },
      error: err => { this.saving.set(false); this.error.set(errorMessage(err, this.translate)); },
    });
  }
}
