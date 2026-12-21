import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Subscription } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

import { InternshipService } from '../internship.service';
import { Answer, InternshipQuestionnaires } from '../internship.model';
import { localeDateTime, localeOf } from '../internship-display';
import { SectionCardComponent } from '../../../shared/detail/section-card.component';

/**
 * Answers of the internship's questionnaires (V1.1): the supervisor's closing questionnaire
 * (given with the feedback of the final meeting) and the HR one (given at the closing). Each
 * sub-block is hidden while empty; the whole block too. Reloads when `refreshKey` changes
 * (the dossier passes the internship's `closedAt`), or through `reload()`. Shown in a collapsible
 * section (closed at first), its title carrying the number of answers.
 */
@Component({
  selector: 'rh-questionnaire-answers',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe, SectionCardComponent],
  template: `
    @if (data(); as d) {
      @if (d.supervisor.length || d.hr.length) {
        <rh-section-card [collapsible]="true" icon="quiz"
          [title]="('INTERNSHIPS.QUESTIONNAIRES.TITLE' | translate) + ' (' + (d.supervisor.length + d.hr.length) + ')'">
          <div class="flex flex-col gap-4">
          @for (block of blocks(); track block.key) {
            @if (block.answers.length) {
              <div class="flex flex-col gap-2">
                <div class="flex flex-wrap items-baseline justify-between gap-2">
                  <h5 class="text-label-caps text-outline">{{ block.key | translate }}</h5>
                  <span class="text-body-sm text-outline">{{ byOn(block.answers[0]) }}</span>
                </div>
                <dl class="flex flex-col divide-y divide-outline-variant/30 rounded-xl bg-surface-container-low">
                  @for (a of block.answers; track $index) {
                    <div class="flex flex-col gap-1 px-4 py-2 sm:flex-row sm:gap-4">
                      <dt class="text-body-sm font-semibold text-on-surface sm:w-1/2">{{ a.questionLabel }}</dt>
                      <dd class="whitespace-pre-line text-body-md text-on-surface-variant sm:w-1/2">{{ value(a) }}</dd>
                    </div>
                  }
                </dl>
              </div>
            }
          }
          </div>
        </rh-section-card>
      }
    }
  `,
})
export class QuestionnaireAnswersComponent {
  private svc = inject(InternshipService);
  private translate = inject(TranslateService);

  readonly internshipId = input.required<number>();
  readonly refreshKey = input<unknown>(null);

  protected readonly data = signal<InternshipQuestionnaires | null>(null);
  private sub?: Subscription;
  private readonly locale = computed(() => localeOf(this.translate.currentLang()));

  constructor() {
    effect(() => {
      const id = this.internshipId();
      this.refreshKey();
      untracked(() => this.load(id));
    });
  }

  reload(): void { this.load(this.internshipId()); }

  private load(id: number): void {
    this.sub?.unsubscribe();
    // A failure (rights, network) leaves the block hidden — it is a read-only complement.
    this.sub = this.svc.questionnaires(id).subscribe({ next: d => this.data.set(d), error: () => this.data.set(null) });
  }

  protected readonly blocks = computed(() => {
    const d = this.data();
    const sort = (l: Answer[]) => [...l].sort((a, b) => a.order - b.order);
    return d ? [
      { key: 'INTERNSHIPS.QUESTIONNAIRES.SUPERVISOR', answers: sort(d.supervisor) },
      { key: 'INTERNSHIPS.QUESTIONNAIRES.HR', answers: sort(d.hr) },
    ] : [];
  });

  protected value(a: Answer): string {
    this.translate.currentLang();
    switch (a.kind) {
      case 'RATING_1_5': return a.number === null ? '—' : this.translate.instant('INTERNSHIPS.QUESTIONNAIRES.RATING', { n: a.number });
      case 'YES_NO': return a.number === null ? '—'
        : this.translate.instant(a.number === 1 ? 'INTERNSHIPS.QUESTIONNAIRES.YES' : 'INTERNSHIPS.QUESTIONNAIRES.NO');
      default: return a.text?.trim() || '—';
    }
  }

  protected byOn(a: Answer): string {
    this.translate.currentLang();
    return this.translate.instant('INTERNSHIPS.QUESTIONNAIRES.BY', {
      by: a.answeredByName ?? '—', date: localeDateTime(a.answeredAt, this.locale()),
    });
  }
}
