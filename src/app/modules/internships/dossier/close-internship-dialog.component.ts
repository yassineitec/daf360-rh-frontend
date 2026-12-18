import {
  ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked,
} from '@angular/core';
import { Subscription } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ButtonComponent, SkeletonComponent } from '@khalilrebhiitec/daf360';

import { DafModalComponent } from '../../../shared/daf-modal.component';
import { NotificationService } from '../../../core/notification.service';
import { InternshipService } from '../internship.service';
import { InternDossier, Internship, Questionnaire } from '../internship.model';
import { errorMessage, localeDate, localeOf, statusKey } from '../internship-display';
import { QuestionnaireFormComponent } from '../questionnaires/questionnaire-form.component';
import { AnswerDraft, emptyAnswers, missingRequired, toPayload } from '../questionnaires/questionnaire-validation';

/**
 * « Clôturer le stage » (V1.1) — replaces the V1 inline confirmation: loads the HR
 * questionnaire applicable to the internship (type × department, the most specific wins);
 * the required answers are checked here and again by the server, which then closes the
 * internship and cancels its future follow-up meetings (Teams included).
 */
@Component({
  selector: 'rh-close-internship-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DafModalComponent, ButtonComponent, SkeletonComponent, QuestionnaireFormComponent, TranslatePipe],
  template: `
    <app-daf-modal
      [title]="'INTERNSHIPS.CLOSE_DIALOG.TITLE' | translate"
      [visible]="!!internship()"
      [hasFooter]="true"
      size="lg"
      (closed)="closed.emit()">
      <div class="flex flex-col gap-5">
        @if (internship(); as s) {
          <div class="flex flex-col gap-1 rounded-xl bg-surface-container-low px-4 py-3">
            <span class="text-label-caps text-outline">{{ s.reference }} · {{ statusKey(s.status) | translate }}</span>
            <span class="text-body-md font-semibold text-on-surface">{{ s.subject }}</span>
            <span class="text-body-sm text-on-surface-variant">{{ date(s.startDate) }} → {{ date(s.effectiveEndDate) }}</span>
          </div>
        }
        <div class="flex items-start gap-2 rounded-xl bg-primary/5 px-4 py-3 text-sm text-on-surface-variant">
          <span class="material-symbols-outlined text-[18px] text-primary">info</span>{{ 'INTERNSHIPS.CLOSE_DIALOG.TEXT' | translate }}
        </div>
        @if (error()) {
          <div class="flex items-center gap-2 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
            <span class="material-symbols-outlined text-[18px]">error</span>{{ error() }}
          </div>
        }

        @if (loading()) {
          <daf-skeleton variant="block" radius="xl" width="100%" height="120px" />
        } @else if (questionnaire(); as q) {
          @if (q.setId) {
            <div class="flex flex-col gap-4">
              <h4 class="flex items-center gap-2 text-title-sm font-semibold text-on-surface">
                <span class="material-symbols-outlined text-[18px] text-primary">quiz</span>{{ q.label }}
              </h4>
              <rh-questionnaire-form [questions]="q.questions" [value]="answers()" [showErrors]="showErrors()"
                (valueChange)="answers.set($event)" />
            </div>
          } @else {
            <p class="text-body-md italic text-on-surface-variant">{{ 'INTERNSHIPS.CLOSE_DIALOG.NO_QUESTIONNAIRE' | translate }}</p>
          }
        }
      </div>

      <div slot="footer">
        <daf-button [options]="{ variant: 'secondary', label: ('INTERNSHIPS.COMMON.CANCEL' | translate) }" (onClick)="closed.emit()" />
        <daf-button
          [options]="{ variant: 'teal', iconStart: 'task_alt', label: ('INTERNSHIPS.CLOSE_DIALOG.SUBMIT' | translate),
                       loading: submitting(), disabled: submitting() || loading() || !questionnaire() }"
          (onClick)="submit()" />
      </div>
    </app-daf-modal>
  `,
})
export class CloseInternshipDialogComponent {
  private svc = inject(InternshipService);
  private translate = inject(TranslateService);
  private notify = inject(NotificationService);

  /** The internship to close; null = closed dialog. */
  readonly internship = input<Internship | null>(null);
  readonly closed = output<void>();
  readonly done = output<InternDossier>();

  protected readonly questionnaire = signal<Questionnaire | null>(null);
  protected readonly answers = signal<AnswerDraft[]>([]);
  protected readonly loading = signal(false);
  protected readonly submitting = signal(false);
  protected readonly showErrors = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly statusKey = statusKey;
  private sub?: Subscription;

  constructor() {
    effect(() => {
      const s = this.internship();
      untracked(() => {
        this.sub?.unsubscribe();
        this.questionnaire.set(null);
        this.answers.set([]);
        this.showErrors.set(false);
        this.submitting.set(false);
        this.error.set(null);
        if (!s) return;
        this.loading.set(true);
        this.sub = this.svc.hrQuestionnaire(s.id).subscribe({
          next: q => { this.questionnaire.set(q); this.answers.set(emptyAnswers(q.questions)); this.loading.set(false); },
          error: err => { this.loading.set(false); this.error.set(errorMessage(err, this.translate)); },
        });
      });
    });
  }

  private readonly locale = computed(() => localeOf(this.translate.currentLang()));
  protected date(iso: string | null): string { return localeDate(iso, this.locale()); }

  protected submit(): void {
    const s = this.internship();
    const q = this.questionnaire();
    if (!s || !q || this.submitting()) return;
    if (missingRequired(q.questions, this.answers()).length) {
      this.showErrors.set(true);
      return;
    }
    this.submitting.set(true);
    this.error.set(null);
    this.svc.close(s.id, toPayload(q.questions, this.answers())).subscribe({
      next: d => {
        this.submitting.set(false);
        this.notify.success(this.translate.instant('INTERNSHIPS.TOAST.CLOSED'));
        this.done.emit(d);
      },
      error: err => { this.submitting.set(false); this.error.set(errorMessage(err, this.translate)); },
    });
  }
}
