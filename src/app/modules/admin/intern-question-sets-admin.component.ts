import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { catchError, of } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  ButtonComponent, FormFieldComponent, SelectComponent, StatusBadgeComponent, ToggleComponent,
} from '@khalilrebhiitec/daf360';
import type { SelectOption } from '@khalilrebhiitec/daf360';

import { DafModalComponent } from '../../shared/daf-modal.component';
import { NotificationService } from '../../core/notification.service';
import { ConfigurableListService } from '../../core/lists/configurable-list.service';
import { ListValue } from '../../core/lists/configurable-list.model';
import { RefDataService } from '../../core/ref/ref-data.service';
import { RefDataItem } from '../../core/ref/ref-data.model';
import { InternshipService } from '../internships/internship.service';
import {
  QUESTION_KINDS, QuestionAudience, QuestionKind, QuestionSet, QuestionSetPayload,
} from '../internships/internship.model';
import { errorMessage } from '../internships/internship-display';

/** Same bounds as QuestionnaireRules (rh-service). */
const SET_LABEL_MAX = 255, LABEL_MAX = 500, MAX_QUESTIONS = 50, MAX_CHOICES = 20, CHOICE_MAX = 200;
const AUDIENCES: QuestionAudience[] = ['SUPERVISOR', 'HR'];

interface DraftQuestion { key: number; label: string; kind: QuestionKind; required: boolean; choicesText: string; }
interface Draft {
  id: number | null; audience: QuestionAudience; label: string; typeId: number | null; departmentId: number | null;
  active: boolean; questions: DraftQuestion[];
}
interface DraftError { key: string; params?: Record<string, unknown>; }

let nextKey = 1;
const emptyQuestion = (): DraftQuestion => ({ key: nextKey++, label: '', kind: 'TEXT', required: true, choicesText: '' });

function choicesOf(text: string): string[] {
  return text.split('\n').map(c => c.trim()).filter(Boolean);
}

/** Screen-side checks — same rules as InternQuestionnaireService.clean (the server re-checks). */
export function draftErrors(d: Draft): DraftError[] {
  const out: DraftError[] = [];
  const label = d.label.trim();
  if (!label) out.push({ key: 'INTERNSHIPS.ADMIN.QUESTION_SETS.ERRORS.LABEL_REQUIRED' });
  if (label.length > SET_LABEL_MAX) out.push({ key: 'INTERNSHIPS.ADMIN.QUESTION_SETS.ERRORS.LABEL_TOO_LONG', params: { max: SET_LABEL_MAX } });
  if (!d.questions.length) out.push({ key: 'INTERNSHIPS.ADMIN.QUESTION_SETS.ERRORS.NO_QUESTION' });
  if (d.questions.length > MAX_QUESTIONS) out.push({ key: 'INTERNSHIPS.ADMIN.QUESTION_SETS.ERRORS.TOO_MANY', params: { max: MAX_QUESTIONS } });
  d.questions.forEach((q, i) => {
    const n = i + 1;
    const ql = q.label.trim();
    if (!ql) out.push({ key: 'INTERNSHIPS.ADMIN.QUESTION_SETS.ERRORS.Q_LABEL_REQUIRED', params: { n } });
    if (ql.length > LABEL_MAX) out.push({ key: 'INTERNSHIPS.ADMIN.QUESTION_SETS.ERRORS.Q_LABEL_TOO_LONG', params: { n, max: LABEL_MAX } });
    if (q.kind === 'CHOICE') {
      const c = choicesOf(q.choicesText);
      if (c.length < 2 || c.length > MAX_CHOICES) out.push({ key: 'INTERNSHIPS.ADMIN.QUESTION_SETS.ERRORS.CHOICES_COUNT', params: { n, max: MAX_CHOICES } });
      if (c.some(x => x.length > CHOICE_MAX)) out.push({ key: 'INTERNSHIPS.ADMIN.QUESTION_SETS.ERRORS.CHOICE_TOO_LONG', params: { n, max: CHOICE_MAX } });
      if (new Set(c).size !== c.length) out.push({ key: 'INTERNSHIPS.ADMIN.QUESTION_SETS.ERRORS.CHOICE_DUPLICATE', params: { n } });
    }
  });
  return out;
}

/**
 * Admin › Stages › questionnaires (design V1.1 §3, ADMIN_LISTS like the whole « Stages » card):
 * the supervisor's closing-meeting questionnaires and the HR closing ones, each by internship
 * type and department (empty = all). The applied one is the most specific (type + department,
 * then type, then department, then « all »); one active set per combination and audience
 * (409 otherwise, the server's wording shown). Deleting a set or a question keeps the answers.
 */
@Component({
  selector: 'app-intern-question-sets-admin',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonComponent, FormFieldComponent, SelectComponent, StatusBadgeComponent, ToggleComponent, DafModalComponent, TranslatePipe,
  ],
  template: `
    <div class="flex flex-col gap-6">
      <div>
        <h3 class="text-title-sm font-bold text-on-surface">{{ 'INTERNSHIPS.ADMIN.QUESTION_SETS.TITLE' | translate }}</h3>
        <p class="text-body-md text-on-surface-variant">{{ 'INTERNSHIPS.ADMIN.QUESTION_SETS.HINT' | translate }}</p>
      </div>

      @if (error()) {
        <div class="flex items-center gap-2 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
          <span class="material-symbols-outlined text-[18px]">error</span>{{ error() }}
        </div>
      }

      @for (aud of audiences; track aud) {
        <section class="flex flex-col gap-3 rounded-xl border border-outline-variant/40 bg-surface p-5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h4 class="text-body-lg font-semibold text-on-surface">{{ ('INTERNSHIPS.ADMIN.QUESTION_SETS.' + aud + '_SECTION') | translate }}</h4>
            <daf-button [options]="{ variant: 'teal', size: 'sm', iconStart: 'add', label: ('INTERNSHIPS.ADMIN.QUESTION_SETS.NEW' | translate) }"
              (onClick)="openNew(aud)" />
          </div>
          @if (!setsOf(aud).length) {
            <p class="text-body-md italic text-on-surface-variant">{{ 'INTERNSHIPS.ADMIN.QUESTION_SETS.EMPTY' | translate }}</p>
          } @else {
            <div class="overflow-x-auto rounded-xl border border-outline-variant/40">
              <table class="w-full min-w-[720px] text-left text-body-sm">
                <thead class="bg-surface-container-low text-label-caps text-outline">
                  <tr>
                    <th class="px-3 py-2">{{ 'INTERNSHIPS.ADMIN.QUESTION_SETS.LABEL' | translate }}</th>
                    <th class="px-3 py-2">{{ 'INTERNSHIPS.ADMIN.QUESTION_SETS.TYPE' | translate }}</th>
                    <th class="px-3 py-2">{{ 'INTERNSHIPS.ADMIN.QUESTION_SETS.DEPARTMENT' | translate }}</th>
                    <th class="px-3 py-2 text-right">{{ 'INTERNSHIPS.ADMIN.QUESTION_SETS.QUESTIONS' | translate }}</th>
                    <th class="px-3 py-2">{{ 'INTERNSHIPS.ADMIN.QUESTION_SETS.ACTIVE' | translate }}</th>
                    <th class="px-3 py-2 text-right">{{ 'INTERNSHIPS.COMMON.ACTIONS' | translate }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (s of setsOf(aud); track s.id) {
                    <tr class="border-t border-outline-variant/30 align-middle">
                      <td class="px-3 py-2 font-semibold text-on-surface">{{ s.label }}</td>
                      <td class="px-3 py-2 text-on-surface-variant">{{ s.typeLabel ?? ('INTERNSHIPS.ADMIN.QUESTION_SETS.ALL_TYPES' | translate) }}</td>
                      <td class="px-3 py-2 text-on-surface-variant">{{ s.departmentLabel ?? ('INTERNSHIPS.ADMIN.QUESTION_SETS.ALL_DEPARTMENTS' | translate) }}</td>
                      <td class="px-3 py-2 text-right text-on-surface-variant">{{ s.questions.length }}</td>
                      <td class="px-3 py-2">
                        <daf-badge [label]="(s.active ? 'INTERNSHIPS.ADMIN.QUESTION_SETS.ACTIVE_YES' : 'INTERNSHIPS.ADMIN.QUESTION_SETS.ACTIVE_NO') | translate"
                          [options]="{ variant: s.active ? 'success' : 'neutral', size: 'sm', dot: true }" />
                      </td>
                      <td class="px-3 py-2">
                        @if (deletingId() === s.id) {
                          <div class="flex flex-wrap items-center justify-end gap-2">
                            <span class="text-on-surface">{{ 'INTERNSHIPS.ADMIN.QUESTION_SETS.DELETE_CONFIRM' | translate }}</span>
                            <daf-button [options]="{ variant: 'danger', size: 'xs', label: ('INTERNSHIPS.COMMON.YES' | translate), loading: busy() }" (onClick)="remove(s)" />
                            <daf-button [options]="{ variant: 'secondary', size: 'xs', label: ('INTERNSHIPS.COMMON.NO' | translate), disabled: busy() }" (onClick)="deletingId.set(null)" />
                          </div>
                        } @else {
                          <div class="flex items-center justify-end gap-1">
                            <daf-button [options]="{ variant: 'ghost', size: 'xs', iconStart: 'edit', title: ('INTERNSHIPS.ADMIN.QUESTION_SETS.EDIT' | translate), ariaLabel: ('INTERNSHIPS.ADMIN.QUESTION_SETS.EDIT' | translate) }"
                              (onClick)="openEdit(s)" />
                            <daf-button [options]="{ variant: 'ghost', size: 'xs', iconStart: 'delete', title: ('INTERNSHIPS.ADMIN.QUESTION_SETS.DELETE' | translate), ariaLabel: ('INTERNSHIPS.ADMIN.QUESTION_SETS.DELETE' | translate) }"
                              class="text-danger" (onClick)="deletingId.set(s.id)" />
                          </div>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </section>
      }
    </div>

    <app-daf-modal
      [title]="(draft()?.id ? 'INTERNSHIPS.ADMIN.QUESTION_SETS.EDIT' : 'INTERNSHIPS.ADMIN.QUESTION_SETS.NEW') | translate"
      [visible]="!!draft()"
      [hasFooter]="true"
      size="xl"
      (closed)="draft.set(null)">
      @if (draft(); as d) {
        <div class="flex flex-col gap-5">
          @if (saveError()) {
            <div class="flex items-center gap-2 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
              <span class="material-symbols-outlined text-[18px]">error</span>{{ saveError() }}
            </div>
          }
          @if (tried() && errors().length) {
            <ul class="flex flex-col gap-1 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
              @for (e of errors(); track $index) { <li>{{ e.key | translate:e.params }}</li> }
            </ul>
          }
          <div class="flex flex-col gap-1 rounded-xl bg-surface-container-low px-4 py-3">
            <span class="text-label-caps text-outline">{{ 'INTERNSHIPS.ADMIN.QUESTION_SETS.AUDIENCE' | translate }}</span>
            <span class="text-body-md font-semibold text-on-surface">{{ ('INTERNSHIPS.ADMIN.QUESTION_SETS.' + d.audience + '_SECTION') | translate }}</span>
          </div>
          <daf-form-field
            [value]="d.label"
            [options]="{ label: ('INTERNSHIPS.ADMIN.QUESTION_SETS.LABEL' | translate), required: true, fullWidth: true, maxLength: setLabelMax }"
            (valueChange)="patch({ label: asText($event) })" />
          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <daf-select
              [options]="typeOptions()"
              [config]="{ label: ('INTERNSHIPS.ADMIN.QUESTION_SETS.TYPE' | translate) }"
              [selected]="[d.typeId ? '' + d.typeId : '']"
              (selectedChange)="patch({ typeId: $event[0] ? +$event[0] : null })" />
            <daf-select
              [options]="departmentOptions()"
              [config]="{ label: ('INTERNSHIPS.ADMIN.QUESTION_SETS.DEPARTMENT' | translate), searchable: true }"
              [selected]="[d.departmentId ? '' + d.departmentId : '']"
              (selectedChange)="patch({ departmentId: $event[0] ? +$event[0] : null })" />
          </div>
          <daf-toggle [checked]="d.active" [options]="{ label: ('INTERNSHIPS.ADMIN.QUESTION_SETS.ACTIVE' | translate) }"
            (checkedChange)="patch({ active: $event })" />

          <div class="flex flex-col gap-3">
            <h4 class="text-body-lg font-semibold text-on-surface">{{ 'INTERNSHIPS.ADMIN.QUESTION_SETS.QUESTIONS' | translate }} ({{ d.questions.length }})</h4>
            @for (q of d.questions; track q.key; let i = $index; let first = $first; let last = $last) {
              <div class="flex flex-col gap-3 rounded-xl border border-outline-variant/40 p-4">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <span class="text-label-caps text-outline">{{ 'INTERNSHIPS.ADMIN.QUESTION_SETS.QUESTION_N' | translate:{ n: i + 1 } }}</span>
                  <div class="flex items-center gap-1">
                    <daf-button [options]="{ variant: 'ghost', size: 'xs', iconStart: 'arrow_upward', disabled: first, title: ('INTERNSHIPS.ADMIN.QUESTION_SETS.UP' | translate), ariaLabel: ('INTERNSHIPS.ADMIN.QUESTION_SETS.UP' | translate) }"
                      (onClick)="move(i, -1)" />
                    <daf-button [options]="{ variant: 'ghost', size: 'xs', iconStart: 'arrow_downward', disabled: last, title: ('INTERNSHIPS.ADMIN.QUESTION_SETS.DOWN' | translate), ariaLabel: ('INTERNSHIPS.ADMIN.QUESTION_SETS.DOWN' | translate) }"
                      (onClick)="move(i, 1)" />
                    <daf-button [options]="{ variant: 'ghost', size: 'xs', iconStart: 'delete', title: ('INTERNSHIPS.ADMIN.QUESTION_SETS.REMOVE' | translate), ariaLabel: ('INTERNSHIPS.ADMIN.QUESTION_SETS.REMOVE' | translate) }"
                      class="text-danger" (onClick)="removeQuestion(q.key)" />
                  </div>
                </div>
                <daf-form-field
                  [value]="q.label"
                  [options]="{ label: ('INTERNSHIPS.ADMIN.QUESTION_SETS.QUESTION_LABEL' | translate), required: true, fullWidth: true, maxLength: labelMax }"
                  (valueChange)="patchQuestion(q.key, { label: asText($event) })" />
                <div class="grid grid-cols-1 items-center gap-4 sm:grid-cols-2">
                  <daf-select
                    [options]="kindOptions()"
                    [config]="{ label: ('INTERNSHIPS.ADMIN.QUESTION_SETS.KIND_LABEL' | translate), required: true }"
                    [selected]="[q.kind]"
                    (selectedChange)="patchQuestion(q.key, { kind: $any($event[0] || 'TEXT') })" />
                  <daf-toggle [checked]="q.required" [options]="{ label: ('INTERNSHIPS.ADMIN.QUESTION_SETS.REQUIRED' | translate) }"
                    (checkedChange)="patchQuestion(q.key, { required: $event })" />
                </div>
                @if (q.kind === 'CHOICE') {
                  <daf-form-field
                    [value]="q.choicesText"
                    [options]="{ type: 'textarea', rows: 4, fullWidth: true, required: true,
                                 label: ('INTERNSHIPS.ADMIN.QUESTION_SETS.CHOICES' | translate),
                                 hint: ('INTERNSHIPS.ADMIN.QUESTION_SETS.CHOICES_HINT' | translate:{ max: maxChoices }) }"
                    (valueChange)="patchQuestion(q.key, { choicesText: asText($event) })" />
                }
              </div>
            }
            <div>
              <daf-button [options]="{ variant: 'secondary', size: 'sm', iconStart: 'add', label: ('INTERNSHIPS.ADMIN.QUESTION_SETS.ADD_QUESTION' | translate),
                                       disabled: d.questions.length >= maxQuestions }"
                (onClick)="addQuestion()" />
            </div>
          </div>
        </div>
      }
      <div slot="footer">
        <daf-button [options]="{ variant: 'secondary', label: ('INTERNSHIPS.COMMON.CANCEL' | translate) }" (onClick)="draft.set(null)" />
        <daf-button [options]="{ variant: 'teal', iconStart: 'save', label: ('INTERNSHIPS.COMMON.SAVE' | translate), loading: busy(), disabled: busy() }"
          (onClick)="save()" />
      </div>
    </app-daf-modal>
  `,
})
export class InternQuestionSetsAdminComponent implements OnInit {
  private svc = inject(InternshipService);
  private lists = inject(ConfigurableListService);
  private ref = inject(RefDataService);
  private translate = inject(TranslateService);
  private notify = inject(NotificationService);

  protected readonly audiences = AUDIENCES;
  protected readonly setLabelMax = SET_LABEL_MAX;
  protected readonly labelMax = LABEL_MAX;
  protected readonly maxQuestions = MAX_QUESTIONS;
  protected readonly maxChoices = MAX_CHOICES;

  protected readonly sets = signal<QuestionSet[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly deletingId = signal<number | null>(null);
  protected readonly busy = signal(false);
  protected readonly draft = signal<Draft | null>(null);
  protected readonly tried = signal(false);
  protected readonly saveError = signal<string | null>(null);

  private readonly types = signal<ListValue[]>([]);
  private readonly departments = signal<RefDataItem[]>([]);
  private readonly paysNames = signal<Map<number, string>>(new Map());

  ngOnInit(): void {
    this.load();
    this.lists.getListValues('INTERNSHIP_TYPE').pipe(catchError(() => of([] as ListValue[]))).subscribe(v => this.types.set(v));
    this.ref.getDepartments().subscribe(v => this.departments.set(v));
    this.svc.refPays().subscribe(list => this.paysNames.set(new Map(list.map(x => [x.id, x.frenchLabel ?? '']))));
  }

  private load(): void {
    this.svc.questionSets().subscribe({
      next: list => { this.sets.set(list); this.error.set(null); },
      error: err => this.error.set(errorMessage(err, this.translate)),
    });
  }

  protected setsOf(aud: QuestionAudience): QuestionSet[] {
    return this.sets().filter(s => s.audience === aud);
  }

  private en(): boolean { return this.translate.currentLang() === 'en'; }

  protected readonly typeOptions = computed<SelectOption[]>(() => {
    const en = this.en();
    return [
      { value: '', label: this.translate.instant('INTERNSHIPS.ADMIN.QUESTION_SETS.ALL_TYPES') },
      ...this.types().map(v => ({ value: String(v.id), label: en ? (v.labelEn || v.labelFr) : (v.labelFr || v.labelEn) })),
    ];
  });

  /** « Département — Pays »: departments are per country, a set may target any of the scope. */
  protected readonly departmentOptions = computed<SelectOption[]>(() => {
    const en = this.en();
    const names = this.paysNames();
    const opts = this.departments().map(d => {
      const label = en ? (d.labelEn || d.labelFr) : (d.labelFr || d.labelEn);
      const pays = d.paysId != null ? names.get(d.paysId) : null;
      return { value: String(d.id), label: pays ? `${label} — ${pays}` : label };
    }).sort((a, b) => a.label.localeCompare(b.label));
    return [{ value: '', label: this.translate.instant('INTERNSHIPS.ADMIN.QUESTION_SETS.ALL_DEPARTMENTS') }, ...opts];
  });

  protected readonly kindOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    return QUESTION_KINDS.map(k => ({ value: k, label: this.translate.instant(`INTERNSHIPS.ADMIN.QUESTION_SETS.KIND.${k}`) }));
  });

  protected readonly errors = computed(() => {
    const d = this.draft();
    return d ? draftErrors(d) : [];
  });

  protected asText(value: unknown): string { return typeof value === 'string' ? value : ''; }

  protected openNew(audience: QuestionAudience): void {
    this.open({ id: null, audience, label: '', typeId: null, departmentId: null, active: true, questions: [emptyQuestion()] });
  }

  protected openEdit(s: QuestionSet): void {
    this.open({
      id: s.id, audience: s.audience, label: s.label, typeId: s.typeId, departmentId: s.departmentId, active: s.active,
      questions: [...s.questions].sort((a, b) => a.order - b.order).map(q => ({
        key: nextKey++, label: q.label, kind: q.kind, required: q.required, choicesText: (q.choices ?? []).join('\n'),
      })),
    });
  }

  private open(d: Draft): void {
    this.deletingId.set(null);
    this.tried.set(false);
    this.saveError.set(null);
    this.draft.set(d);
  }

  protected patch(change: Partial<Draft>): void {
    this.draft.update(d => d ? { ...d, ...change } : d);
  }

  protected patchQuestion(key: number, change: Partial<DraftQuestion>): void {
    this.draft.update(d => d ? { ...d, questions: d.questions.map(q => q.key === key ? { ...q, ...change } : q) } : d);
  }

  protected addQuestion(): void {
    this.draft.update(d => d && d.questions.length < MAX_QUESTIONS ? { ...d, questions: [...d.questions, emptyQuestion()] } : d);
  }

  protected removeQuestion(key: number): void {
    this.draft.update(d => d ? { ...d, questions: d.questions.filter(q => q.key !== key) } : d);
  }

  protected move(index: number, delta: number): void {
    this.draft.update(d => {
      if (!d) return d;
      const qs = [...d.questions];
      const j = index + delta;
      if (j < 0 || j >= qs.length) return d;
      [qs[index], qs[j]] = [qs[j], qs[index]];
      return { ...d, questions: qs };
    });
  }

  protected save(): void {
    const d = this.draft();
    this.tried.set(true);
    if (!d || this.busy() || this.errors().length) return;
    const payload: QuestionSetPayload = {
      audience: d.audience, typeId: d.typeId, departmentId: d.departmentId, label: d.label.trim(), active: d.active,
      questions: d.questions.map(q => ({
        label: q.label.trim(), kind: q.kind, required: q.required, choices: q.kind === 'CHOICE' ? choicesOf(q.choicesText) : null,
      })),
    };
    this.busy.set(true);
    this.saveError.set(null);
    (d.id ? this.svc.updateQuestionSet(d.id, payload) : this.svc.createQuestionSet(payload)).subscribe({
      next: () => {
        this.busy.set(false);
        this.draft.set(null);
        this.notify.success(this.translate.instant('INTERNSHIPS.ADMIN.QUESTION_SETS.SAVED'));
        this.load();
      },
      // 409 = another active set for the same audience × type × department: the server's wording.
      error: err => { this.busy.set(false); this.saveError.set(errorMessage(err, this.translate)); },
    });
  }

  protected remove(s: QuestionSet): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.svc.deleteQuestionSet(s.id).subscribe({
      next: () => {
        this.busy.set(false);
        this.deletingId.set(null);
        this.notify.success(this.translate.instant('INTERNSHIPS.ADMIN.QUESTION_SETS.DELETED'));
        this.load();
      },
      error: err => { this.busy.set(false); this.deletingId.set(null); this.error.set(errorMessage(err, this.translate)); },
    });
  }
}
