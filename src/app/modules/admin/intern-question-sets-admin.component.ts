import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal, viewChild } from '@angular/core';
import { catchError, of } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  ActionMenuComponent, ButtonComponent, DafCellDirective, DataTableComponent, FormFieldComponent, SearchToolbarComponent,
  SelectComponent, StatusBadgeComponent, ToggleComponent,
} from '@khalilrebhiitec/daf360';
import type {
  ActionMenuItem, FilterField, FilterResult, SearchToolbarFilterConfig, SelectOption, TableColumn, TableConfig, TableRow,
} from '@khalilrebhiitec/daf360';

import { DafModalComponent } from '../../shared/daf-modal.component';
import { NotificationService } from '../../core/notification.service';
import { ConfirmService } from '../../core/confirm.service';
import { NoticeComponent } from '../../shared/notice.component';
import { ConfigurableListService } from '../../core/lists/configurable-list.service';
import { ListValue } from '../../core/lists/configurable-list.model';
import { RefDataService } from '../../core/ref/ref-data.service';
import { RefDataItem } from '../../core/ref/ref-data.model';
import { InternshipService } from '../internships/internship.service';
import {
  QUESTION_KINDS, QuestionAudience, QuestionKind, QuestionSet, QuestionSetPayload,
} from '../internships/internship.model';
import { errorMessage, many } from '../internships/internship-display';

/** Same bounds as QuestionnaireRules (rh-service). */
const SET_LABEL_MAX = 255, LABEL_MAX = 500, MAX_QUESTIONS = 50, MAX_CHOICES = 20, CHOICE_MAX = 200;
const AUDIENCES: QuestionAudience[] = ['MEETING', 'SUPERVISOR', 'HR'];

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
    ActionMenuComponent, ButtonComponent, DafCellDirective, DataTableComponent, FormFieldComponent, SearchToolbarComponent,
    SelectComponent, StatusBadgeComponent, ToggleComponent, DafModalComponent, NoticeComponent, TranslatePipe,
  ],
  template: `
    <div class="flex flex-col gap-4">
      <!-- Same bar as the other admin lists: search, filters, « Nouveau questionnaire »; [table] puts the
           table's reset + column picker on the right. -->
      <daf-search-toolbar
        [placeholder]="'INTERNSHIPS.ADMIN.QUESTION_SETS.SEARCH' | translate"
        [value]="search()"
        [debounce]="200"
        (valueChange)="search.set($event)"
        [filterFields]="filterFields()"
        [filterConfig]="filterConfig()"
        (filterApply)="applyFilters($event)"
        [table]="table() ?? null">
        <daf-button
          [options]="{ variant: 'teal', iconStart: 'add', label: ('INTERNSHIPS.ADMIN.QUESTION_SETS.NEW' | translate) }"
          (onClick)="openNew('SUPERVISOR')" />
      </daf-search-toolbar>

      @if (error()) {
        <rh-notice tone="danger">{{ error() }}</rh-notice>
      }
      <rh-notice icon="rule">{{ 'INTERNSHIPS.ADMIN.QUESTION_SETS.HINT' | translate }}</rh-notice>

      <daf-data-table [columns]="columns()" [rows]="rows()" [config]="config()" (rowClick)="openEdit($any($event)['_source'])">
        <ng-template dafCell="label" let-row>
          <div class="flex flex-col">
            <span class="font-semibold text-on-surface">{{ row['label'] }}</span>
            <span class="text-body-sm text-outline">{{ 'INTERNSHIPS.ADMIN.QUESTION_SETS.QUESTIONS_N' | translate:{ n: row['_source'].questions.length } }}</span>
          </div>
        </ng-template>
        <ng-template dafCell="audience" let-row>
          <daf-badge [label]="row['audience']" [options]="{ variant: row['_source'].audience === 'HR' ? 'primary' : row['_source'].audience === 'MEETING' ? 'success' : 'info', size: 'sm' }" />
        </ng-template>
        <ng-template dafCell="active" let-row>
          <daf-badge [label]="row['active']" [options]="{ variant: row['_source'].active ? 'success' : 'neutral', size: 'sm', dot: true }" />
        </ng-template>
        <ng-template dafCell="_actions" let-row>
          <daf-action-menu [items]="row['_menu']" [config]="{ label: ('INTERNSHIPS.COMMON.ACTIONS' | translate) }"
            (itemClick)="onMenu(row['_source'], $event.id)" />
        </ng-template>
      </daf-data-table>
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
            <rh-notice tone="danger">{{ saveError() }}</rh-notice>
          }
          @if (tried() && errors().length) {
            <rh-notice tone="danger">
              <ul class="flex flex-col gap-1">
                @for (e of errors(); track $index) { <li>{{ e.key | translate:e.params }}</li> }
              </ul>
            </rh-notice>
          }
          <!-- Public: chosen on creation; an existing set keeps its own (another public = another set). -->
          @if (!d.id) {
            <daf-select
              [options]="audienceOptions()"
              [config]="{ label: ('INTERNSHIPS.ADMIN.QUESTION_SETS.AUDIENCE' | translate), required: true }"
              [selected]="[d.audience]"
              (selectedChange)="patch({ audience: $any($event[0] || 'SUPERVISOR') })" />
          } @else {
            <div class="flex flex-col gap-1 rounded-xl bg-surface-container-low px-4 py-3">
              <span class="text-label-caps text-outline">{{ 'INTERNSHIPS.ADMIN.QUESTION_SETS.AUDIENCE' | translate }}</span>
              <span class="text-body-md font-semibold text-on-surface">{{ ('INTERNSHIPS.ADMIN.QUESTION_SETS.' + d.audience + '_SECTION') | translate }}</span>
            </div>
          }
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
  private confirm = inject(ConfirmService);

  readonly table = viewChild(DataTableComponent);
  protected readonly search = signal('');
  /** Publics cochés ([] = tous). */
  protected readonly audienceFilter = signal<string[]>([]);
  protected readonly activeFilter = signal('');
  protected readonly loading = signal(true);
  protected readonly setLabelMax = SET_LABEL_MAX;
  protected readonly labelMax = LABEL_MAX;
  protected readonly maxQuestions = MAX_QUESTIONS;
  protected readonly maxChoices = MAX_CHOICES;

  protected readonly sets = signal<QuestionSet[]>([]);
  protected readonly error = signal<string | null>(null);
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
      next: list => { this.sets.set(list); this.error.set(null); this.loading.set(false); },
      error: err => { this.error.set(errorMessage(err, this.translate)); this.loading.set(false); },
    });
  }

  /** Sets kept by the search and the filters. */
  private readonly shown = computed(() => {
    const term = this.search().trim().toLowerCase();
    const aud = this.audienceFilter(), act = this.activeFilter();
    return this.sets().filter(s =>
      (!aud.length || aud.includes(s.audience))
      && (!act || (act === 'ACTIVE') === s.active)
      && (!term || [s.label, s.typeLabel, s.departmentLabel].some(v => (v ?? '').toLowerCase().includes(term))));
  });

  protected readonly audienceOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    return AUDIENCES.map(a => ({ value: a, label: this.translate.instant(`INTERNSHIPS.ADMIN.QUESTION_SETS.${a}_SECTION`) }));
  });

  protected readonly columns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const src = (row: TableRow) => row['_source'] as QuestionSet;
    return [
      { key: 'label', label: t('INTERNSHIPS.ADMIN.QUESTION_SETS.LABEL'), type: 'custom', sortable: true, sortAccessor: r => src(r).label.toLowerCase() },
      { key: 'audience', label: t('INTERNSHIPS.ADMIN.QUESTION_SETS.AUDIENCE'), type: 'custom', sortable: true, sortAccessor: r => src(r).audience },
      { key: 'type', label: t('INTERNSHIPS.ADMIN.QUESTION_SETS.TYPE'), sortable: true },
      { key: 'department', label: t('INTERNSHIPS.ADMIN.QUESTION_SETS.DEPARTMENT'), sortable: true },
      { key: 'active', label: t('INTERNSHIPS.ADMIN.QUESTION_SETS.ACTIVE'), type: 'custom', sortable: true, sortAccessor: r => (src(r).active ? 0 : 1) },
      { key: '_actions', label: '', type: 'custom', align: 'right', width: '56px', sortable: false },
    ];
  });

  protected readonly rows = computed<TableRow[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const busy = this.busy();
    return this.shown().map(s => ({
      label: s.label,
      audience: t(`INTERNSHIPS.ADMIN.QUESTION_SETS.AUDIENCE_${s.audience}`),
      type: s.typeLabel ?? t('INTERNSHIPS.ADMIN.QUESTION_SETS.ALL_TYPES'),
      department: s.departmentLabel ?? t('INTERNSHIPS.ADMIN.QUESTION_SETS.ALL_DEPARTMENTS'),
      active: t(s.active ? 'INTERNSHIPS.ADMIN.QUESTION_SETS.ACTIVE_YES' : 'INTERNSHIPS.ADMIN.QUESTION_SETS.ACTIVE_NO'),
      _menu: [
        { id: 'edit', icon: 'edit', label: t('INTERNSHIPS.ADMIN.QUESTION_SETS.EDIT') },
        { id: 'toggle', icon: s.active ? 'toggle_off' : 'toggle_on', disabled: busy,
          label: t(s.active ? 'INTERNSHIPS.ADMIN.QUESTION_SETS.DEACTIVATE' : 'INTERNSHIPS.ADMIN.QUESTION_SETS.ACTIVATE') },
        { id: 'delete', icon: 'delete', label: t('INTERNSHIPS.ADMIN.QUESTION_SETS.DELETE'), variant: 'danger', disabled: busy },
      ] satisfies ActionMenuItem[],
      _source: s,
    }));
  });

  protected readonly config = computed<TableConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return {
      showHeader: false, hoverable: true, loading: this.loading(), skeletonRows: 4,
      emptyMessage: t('INTERNSHIPS.ADMIN.QUESTION_SETS.EMPTY'),
      rowId: row => (row['_source'] as QuestionSet).id,
      resizableColumns: true, columnPicker: true,
      columnPickerLabel: t('REQUESTS.TABLE.COLUMN_PICKER'), sortLabel: t('REQUESTS.TABLE.SORT_BY'),
    };
  });

  protected readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return [
      { name: 'audience', label: t('INTERNSHIPS.ADMIN.QUESTION_SETS.AUDIENCE'), type: 'multiselect',
        placeholder: t('INTERNSHIPS.ADMIN.QUESTION_SETS.ALL_AUDIENCES'), options: this.audienceOptions() },
      { name: 'active', label: t('INTERNSHIPS.ADMIN.QUESTION_SETS.ACTIVE'), type: 'select',
        placeholder: t('INTERNSHIPS.ADMIN.QUESTION_SETS.ALL_STATES'),
        options: [{ value: 'ACTIVE', label: t('INTERNSHIPS.ADMIN.QUESTION_SETS.ACTIVE_YES') },
                  { value: 'INACTIVE', label: t('INTERNSHIPS.ADMIN.QUESTION_SETS.ACTIVE_NO') }] },
    ];
  });

  protected readonly filterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return {
      title: t('INTERNSHIPS.LIST.FILTERS.TITLE'), applyLabel: t('INTERNSHIPS.LIST.FILTERS.APPLY'),
      cancelLabel: t('INTERNSHIPS.LIST.FILTERS.CANCEL'), resetLabel: t('INTERNSHIPS.LIST.FILTERS.RESET'),
      triggerLabel: t('INTERNSHIPS.LIST.FILTERS.TRIGGER'), align: 'right',
      initialValues: {
        audience: this.audienceFilter(),
        active: this.activeFilter() ? [this.activeFilter()] : [],
      },
    };
  });

  protected applyFilters(result: FilterResult): void {
    const str = (key: string) => {
      const v = result[key];
      return typeof v === 'string' ? v : Array.isArray(v) && typeof v[0] === 'string' ? v[0] as string : '';
    };
    this.audienceFilter.set(many(result['audience']));
    this.activeFilter.set(str('active'));
  }

  protected onMenu(s: QuestionSet, id: string): void {
    if (id === 'edit') this.openEdit(s);
    else if (id === 'toggle') this.toggleActive(s);
    else if (id === 'delete') void this.askRemove(s);
  }

  private payloadOf(s: QuestionSet, active: boolean): QuestionSetPayload {
    return {
      audience: s.audience, typeId: s.typeId, departmentId: s.departmentId, label: s.label, active,
      questions: [...s.questions].sort((a, b) => a.order - b.order)
        .map(q => ({ label: q.label, kind: q.kind, required: q.required, choices: q.kind === 'CHOICE' ? (q.choices ?? []) : null })),
    };
  }

  /** Active ⟷ inactive straight from the ⋮ menu (409 when another active set has the same combination). */
  private toggleActive(s: QuestionSet): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.svc.updateQuestionSet(s.id, this.payloadOf(s, !s.active)).subscribe({
      next: () => { this.busy.set(false); this.notify.success(this.translate.instant('INTERNSHIPS.ADMIN.QUESTION_SETS.SAVED')); this.load(); },
      error: err => { this.busy.set(false); this.error.set(errorMessage(err, this.translate)); },
    });
  }

  private async askRemove(s: QuestionSet): Promise<void> {
    const t = (k: string) => this.translate.instant(k);
    const ok = await this.confirm.ask({
      title: t('INTERNSHIPS.ADMIN.QUESTION_SETS.DELETE'), message: `« ${s.label} » — ${t('INTERNSHIPS.ADMIN.QUESTION_SETS.DELETE_CONFIRM')}`,
      confirmLabel: t('INTERNSHIPS.COMMON.YES'), cancelLabel: t('INTERNSHIPS.COMMON.NO'), icon: 'delete',
    });
    if (ok) this.remove(s);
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
        this.notify.success(this.translate.instant('INTERNSHIPS.ADMIN.QUESTION_SETS.DELETED'));
        this.load();
      },
      error: err => { this.busy.set(false); this.error.set(errorMessage(err, this.translate)); },
    });
  }
}
