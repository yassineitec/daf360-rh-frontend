import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FormFieldComponent, SelectComponent } from '@khalilrebhiitec/daf360';
import type { SelectOption } from '@khalilrebhiitec/daf360';

import { Question } from '../internship.model';
import { ANSWER_TEXT_MAX, AnswerDraft } from './questionnaire-validation';

/**
 * Answers to a configurable questionnaire (V1.1): one row per question, in `order` —
 * TEXT (textarea ≤ 2000), RATING_1_5 (5 chips), YES_NO (Oui = 1 / Non = 0), CHOICE (select).
 * Required questions carry « * »; when `showErrors`, an empty required one says so.
 */
@Component({
  selector: 'rh-questionnaire-form',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormFieldComponent, SelectComponent, TranslatePipe],
  template: `
    <div class="flex flex-col gap-5">
      @for (q of ordered(); track q.id) {
        @let a = answerOf(q.id);
        <div class="flex flex-col gap-2">
          @if (q.kind !== 'TEXT') {
            <span class="text-label-md font-semibold text-on-surface">{{ q.label }}@if (q.required) { <span class="text-danger"> *</span> }</span>
          }
          @switch (q.kind) {
            @case ('TEXT') {
              <daf-form-field
                [value]="a?.text ?? ''"
                [options]="{ type: 'textarea', rows: 3, fullWidth: true, maxLength: textMax, label: q.label, required: q.required }"
                (valueChange)="patch(q.id, { text: asText($event) })" />
              <span class="self-end text-body-sm text-outline">{{ (a?.text ?? '').length }} / {{ textMax }}</span>
            }
            @case ('RATING_1_5') {
              <div class="flex flex-wrap gap-2" role="group" [attr.aria-label]="q.label">
                @for (n of ratings; track n) {
                  <button type="button"
                    class="h-9 w-9 rounded-full border text-body-md font-semibold transition-colors"
                    [class.border-primary]="a?.number === n" [class.bg-primary]="a?.number === n" [class.text-on-primary]="a?.number === n"
                    [class.border-outline-variant]="a?.number !== n" [class.text-on-surface]="a?.number !== n"
                    [attr.aria-pressed]="a?.number === n" [attr.aria-label]="'INTERNSHIPS.QUESTIONNAIRES.RATING' | translate:{ n: n }"
                    (click)="patch(q.id, { number: n })">{{ n }}</button>
                }
              </div>
            }
            @case ('YES_NO') {
              <div class="flex gap-2" role="group" [attr.aria-label]="q.label">
                @for (o of yesNo; track o.value) {
                  <button type="button"
                    class="rounded-full border px-4 py-1.5 text-body-md font-semibold transition-colors"
                    [class.border-primary]="a?.number === o.value" [class.bg-primary]="a?.number === o.value"
                    [class.text-on-primary]="a?.number === o.value"
                    [class.border-outline-variant]="a?.number !== o.value" [class.text-on-surface]="a?.number !== o.value"
                    [attr.aria-pressed]="a?.number === o.value"
                    (click)="patch(q.id, { number: o.value })">{{ o.key | translate }}</button>
                }
              </div>
            }
            @case ('CHOICE') {
              <daf-select
                [options]="choiceOptions(q)" [ariaLabel]="q.label"
                [config]="{ placeholder: ('INTERNSHIPS.COMMON.SELECT' | translate), required: q.required }"
                [selected]="a?.text ? [a!.text!] : []"
                (selectedChange)="patch(q.id, { text: $event[0] || null })" />
            }
          }
          @if (showErrors() && q.required && !isFilled(q, a)) {
            <span class="text-body-sm text-danger">{{ 'INTERNSHIPS.QUESTIONNAIRES.MISSING' | translate }}</span>
          }
        </div>
      }
    </div>
  `,
})
export class QuestionnaireFormComponent {
  readonly questions = input<Question[]>([]);
  readonly value = input<AnswerDraft[]>([]);
  readonly showErrors = input(false);
  readonly valueChange = output<AnswerDraft[]>();

  protected readonly textMax = ANSWER_TEXT_MAX;
  protected readonly ratings = [1, 2, 3, 4, 5];
  protected readonly yesNo = [
    { value: 1, key: 'INTERNSHIPS.QUESTIONNAIRES.YES' }, { value: 0, key: 'INTERNSHIPS.QUESTIONNAIRES.NO' },
  ];

  protected readonly ordered = computed(() => [...this.questions()].sort((a, b) => a.order - b.order));
  private readonly byId = computed(() => new Map(this.value().map(a => [a.questionId, a])));

  protected answerOf(id: number): AnswerDraft | undefined { return this.byId().get(id); }

  protected choiceOptions(q: Question): SelectOption[] {
    return q.choices.map(c => ({ value: c, label: c }));
  }

  protected isFilled(q: Question, a: AnswerDraft | undefined): boolean {
    if (!a) return false;
    return q.kind === 'TEXT' || q.kind === 'CHOICE' ? !!a.text?.trim() : a.number !== null;
  }

  protected asText(value: unknown): string | null {
    return typeof value === 'string' ? value : null;
  }

  protected patch(questionId: number, change: Partial<AnswerDraft>): void {
    const list = this.value();
    const next = list.some(a => a.questionId === questionId)
      ? list.map(a => a.questionId === questionId ? { ...a, ...change } : a)
      : [...list, { questionId, text: null, number: null, ...change }];
    this.valueChange.emit(next);
  }
}
