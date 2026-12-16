import {
  ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  ButtonComponent, FormFieldComponent, MultiDatePickerComponent, SelectComponent,
} from '@khalilrebhiitec/daf360';
import type { SelectOption } from '@khalilrebhiitec/daf360';

import { DafModalComponent } from '../../../shared/daf-modal.component';
import { dateToIso } from '../../../shared/date-picker.utils';
import { NotificationService } from '../../../core/notification.service';
import {
  Mission, MissionExpenseCategory, MissionExpenseLinePayload, MISSION_CURRENCIES, MISSION_EXPENSE_CATEGORIES,
} from '../mission.model';
import { MissionService } from '../mission.service';
import {
  blobErrorMessage, categoryKey, destination, errorMessage, expensesEditable, formatAmount, localeDate, localeOf,
  parseIsoDate, sumLines,
} from '../mission-display';

/** One editable line; `key` tracks it before the server gives it an id. */
interface EditLine extends MissionExpenseLinePayload {
  key: string;
  attachmentName: string | null;
  hasAttachment: boolean;
}

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ALLOWED_EXT = /\.(pdf|jpe?g|png)$/i;

let keySeq = 0;
const nextKey = () => `l${++keySeq}`;

/**
 * « Frais des missions » › the expense editor of one mission (§5.2, RG11).
 *
 * - Currency first (required before the first line); it may change while the expenses are
 *   editable — the amounts are not converted, the hint says so.
 * - Lines: type, description, amount, date, receipt, comment; live total in the currency.
 * - A receipt can be attached once the line exists on the server (after the first save):
 *   pdf / jpg / png, 10 MB max. The file name opens it (blob through HttpClient, so the
 *   token goes along).
 * - « Enregistrer en brouillon » saves every line (DRAFT); « Soumettre pour validation »
 *   saves then submits (PENDING_FINANCE).
 * - PENDING_FINANCE: read-only. FINANCE_VALIDATED: editable, any change puts them back to
 *   DRAFT (banner). The last finance refusal is shown.
 *
 * Owns its requests; emits `changed` with the server's mission after every write so the
 * page can refresh its row, and `closed`.
 */
@Component({
  selector: 'rh-mission-expense-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DafModalComponent, ButtonComponent, FormFieldComponent, MultiDatePickerComponent, SelectComponent,
    TranslatePipe,
  ],
  template: `
    <app-daf-modal
      [title]="(readOnly() ? 'MISSIONS.EXPENSES.TITLE_VIEW' : 'MISSIONS.EXPENSES.TITLE') | translate"
      [visible]="!!mission()"
      [hasFooter]="true"
      size="xl"
      (closed)="closed.emit()">

      <div class="flex flex-col gap-5">
        @if (current(); as m) {
          <div class="flex flex-col gap-0.5 rounded-xl bg-surface-container-low px-4 py-3">
            <span class="text-body-md font-semibold text-on-surface">{{ m.title }}</span>
            <span class="text-body-sm text-on-surface-variant">
              {{ m.employeeName }} · {{ destination(m) }} ·
              {{ localeDate(m.startDate) }} → {{ localeDate(m.endDate) }}
              ({{ 'MISSIONS.FORM.DURATION' | translate:{ days: m.durationDays } }})
            </span>
          </div>

          @if (m.expenseStatus === 'PENDING_FINANCE') {
            <div class="flex items-start gap-2 rounded-xl bg-warning/10 px-4 py-3 text-sm text-on-surface">
              <span class="material-symbols-outlined text-[18px] text-warning">hourglass_top</span>
              {{ 'MISSIONS.EXPENSES.PENDING_FINANCE_BANNER' | translate }}
            </div>
          }
          @if (m.expenseStatus === 'FINANCE_VALIDATED') {
            <div class="flex items-start gap-2 rounded-xl bg-success/10 px-4 py-3 text-sm text-on-surface">
              <span class="material-symbols-outlined text-[18px] text-success">verified</span>
              {{ 'MISSIONS.EXPENSES.VALIDATED_BANNER' | translate }}
            </div>
          }
          @if (m.lastFinanceRefusal && m.expenseStatus === 'DRAFT') {
            <div class="flex items-start gap-2 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
              <span class="material-symbols-outlined text-[18px]">report</span>
              {{ 'MISSIONS.EXPENSES.LAST_REFUSAL' | translate:{ reason: m.lastFinanceRefusal } }}
            </div>
          }
        }

        @if (error()) {
          <div class="flex items-center gap-2 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
            <span class="material-symbols-outlined text-[18px]">error</span>
            {{ error() }}
          </div>
        }

        <div class="grid grid-cols-1 items-end gap-4 sm:grid-cols-2">
          <daf-select
            [options]="currencyOptions"
            [config]="{
              label: ('MISSIONS.EXPENSES.CURRENCY' | translate),
              placeholder: ('MISSIONS.COMMON.SELECT' | translate),
              required: true, disabled: readOnly()
            }"
            [selected]="currency() ? [currency()!] : []"
            (selectedChange)="currency.set($event[0] || null)" />
          @if (lines().length && !readOnly()) {
            <p class="text-body-sm text-on-surface-variant">{{ 'MISSIONS.EXPENSES.CURRENCY_HINT' | translate }}</p>
          }
        </div>

        <!-- Lines -->
        <div class="flex flex-col gap-3">
          @for (line of lines(); track line.key; let i = $index) {
            <div class="flex flex-col gap-3 rounded-xl border border-outline-variant/40 p-4">
              <div class="flex items-center justify-between gap-2">
                <span class="text-label-caps text-outline">{{ 'MISSIONS.EXPENSES.LINE' | translate:{ n: i + 1 } }}</span>
                @if (!readOnly()) {
                  <daf-button
                    [options]="{ variant: 'ghost', size: 'sm', iconStart: 'delete', label: ('MISSIONS.EXPENSES.REMOVE_LINE' | translate) }"
                    (onClick)="removeLine(line.key)" />
                }
              </div>
              <div class="grid grid-cols-1 gap-4 sm:grid-cols-4">
                <daf-select
                  [options]="categoryOptions()"
                  [config]="{ label: ('MISSIONS.EXPENSES.COL_CATEGORY' | translate), required: true, disabled: readOnly() }"
                  [selected]="[line.category]"
                  (selectedChange)="patchLine(line.key, { category: $any($event[0] || line.category) })" />
                <daf-form-field class="sm:col-span-2"
                  [value]="line.description"
                  [options]="{ label: ('MISSIONS.EXPENSES.COL_DESCRIPTION' | translate), maxLength: 500, fullWidth: true, disabled: readOnly() }"
                  (valueChange)="patchLine(line.key, { description: asText($event) })" />
                <daf-form-field
                  [value]="line.amount || null"
                  [options]="{ type: 'number', align: 'end', label: amountLabel(), required: true, fullWidth: true, disabled: readOnly() }"
                  (valueChange)="patchLine(line.key, { amount: asNumber($event) })" />
              </div>
              <div class="grid grid-cols-1 gap-4 sm:grid-cols-4">
                <daf-multi-date-picker
                  [value]="toDate(line.expenseDate)"
                  [config]="{ label: ('MISSIONS.EXPENSES.COL_DATE' | translate), required: true, selectionMode: 'single', disabled: readOnly() }"
                  (valueChange)="patchLine(line.key, { expenseDate: dateToIso($event) })" />
                <daf-form-field class="sm:col-span-2"
                  [value]="line.comment"
                  [options]="{ label: ('MISSIONS.EXPENSES.COL_COMMENT' | translate), maxLength: 1000, fullWidth: true, disabled: readOnly() }"
                  (valueChange)="patchLine(line.key, { comment: asText($event) })" />
                <div class="flex flex-col gap-1">
                  <span class="text-body-sm font-medium text-on-surface-variant">{{ 'MISSIONS.EXPENSES.COL_RECEIPT' | translate }}</span>
                  @if (line.hasAttachment) {
                    <button type="button" class="flex items-center gap-1 truncate text-left text-body-md text-primary underline"
                            (click)="openAttachment(line)">
                      <span class="material-symbols-outlined text-[18px]">attach_file</span>
                      <span class="truncate">{{ line.attachmentName || ('MISSIONS.EXPENSES.RECEIPT' | translate) }}</span>
                    </button>
                  }
                  @if (!readOnly()) {
                    @if (line.id) {
                      <daf-button
                        [options]="{
                          variant: 'secondary', size: 'sm', iconStart: 'upload_file',
                          label: ((line.hasAttachment ? 'MISSIONS.EXPENSES.REPLACE_RECEIPT' : 'MISSIONS.EXPENSES.ATTACH') | translate),
                          loading: uploadingKey() === line.key, disabled: !!uploadingKey()
                        }"
                        (onClick)="fileInput.click()" />
                      <input #fileInput type="file" class="hidden" accept=".pdf,.jpg,.jpeg,.png"
                             (change)="onFile(line, fileInput)" />
                    } @else {
                      <span class="text-body-sm italic text-outline">{{ 'MISSIONS.EXPENSES.ATTACH_AFTER_SAVE' | translate }}</span>
                    }
                  } @else if (!line.hasAttachment) {
                    <span class="text-body-sm text-outline">—</span>
                  }
                </div>
              </div>
            </div>
          } @empty {
            <p class="rounded-xl border border-dashed border-outline-variant/50 px-6 py-8 text-center text-body-md text-on-surface-variant">
              {{ 'MISSIONS.EXPENSES.NO_LINES' | translate }}
            </p>
          }

          @if (!readOnly()) {
            <div class="flex flex-wrap items-center gap-3">
              <daf-button
                [options]="{ variant: 'secondary', iconStart: 'add', label: ('MISSIONS.EXPENSES.ADD_LINE' | translate), disabled: !currency() }"
                (onClick)="addLine()" />
              @if (!currency()) {
                <span class="text-body-sm text-on-surface-variant">{{ 'MISSIONS.EXPENSES.CURRENCY_FIRST' | translate }}</span>
              }
            </div>
          }
        </div>

        <div class="flex items-center justify-between gap-4 rounded-xl bg-teal/10 px-4 py-3">
          <span class="text-label-caps text-outline">{{ 'MISSIONS.EXPENSES.TOTAL' | translate }}</span>
          <span class="text-title-md font-semibold text-teal">{{ formatAmount(total(), currency()) }}</span>
        </div>
      </div>

      <div slot="footer">
        <daf-button
          [options]="{ variant: 'secondary', label: ((readOnly() ? 'MISSIONS.COMMON.CLOSE' : 'MISSIONS.COMMON.CANCEL') | translate) }"
          (onClick)="closed.emit()" />
        @if (!readOnly()) {
          <daf-button
            [options]="{
              variant: 'secondary', iconStart: 'save', label: ('MISSIONS.EXPENSES.SAVE_DRAFT' | translate),
              loading: busy() === 'save', disabled: !!busy() || !canSave()
            }"
            (onClick)="save(false)" />
          <daf-button
            [options]="{
              variant: 'teal', iconStart: 'send', label: ('MISSIONS.EXPENSES.SUBMIT' | translate),
              loading: busy() === 'submit', disabled: !!busy() || !canSave() || !lines().length
            }"
            (onClick)="save(true)" />
        }
      </div>
    </app-daf-modal>
  `,
})
export class MissionExpenseEditorComponent {
  private svc = inject(MissionService);
  private translate = inject(TranslateService);
  private notify = inject(NotificationService);

  /** The mission WITH its detail (expense lines); null = closed. */
  readonly mission = input<Mission | null>(null);

  readonly closed  = output<void>();
  /** The server's mission after a save / upload / submission. */
  readonly changed = output<Mission>();
  /** Emitted after a successful submission (the page closes the editor). */
  readonly submitted = output<Mission>();

  /** The mission as last returned by the server (status banners follow saves / uploads). */
  protected readonly current = signal<Mission | null>(null);
  protected readonly currency = signal<string | null>(null);
  protected readonly lines = signal<EditLine[]>([]);
  protected readonly busy = signal<'save' | 'submit' | null>(null);
  protected readonly uploadingKey = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);

  constructor() {
    effect(() => {
      const m = this.mission();
      untracked(() => {
        this.error.set(null);
        this.busy.set(null);
        this.uploadingKey.set(null);
        this.current.set(m);
        if (m) this.seed(m);
      });
    });
  }

  private readonly locale = computed(() => localeOf(this.translate.currentLang()));
  protected readonly destination = destination;
  protected readonly dateToIso = dateToIso;
  protected readonly localeDate = (iso: string | null) => localeDate(iso, this.locale());
  protected readonly formatAmount = (v: number | null | undefined, c: string | null) => formatAmount(v, c, this.locale());
  protected readonly toDate = (iso: string) => parseIsoDate(iso) ?? null;

  protected readonly currencyOptions: SelectOption[] = MISSION_CURRENCIES.map(c => ({ value: c, label: c }));

  protected readonly categoryOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    return MISSION_EXPENSE_CATEGORIES.map(c => ({ value: c, label: this.translate.instant(categoryKey(c)) }));
  });

  protected readonly amountLabel = computed(() => {
    this.translate.currentLang();
    const label = this.translate.instant('MISSIONS.EXPENSES.COL_AMOUNT');
    return this.currency() ? `${label} (${this.currency()})` : label;
  });

  /** PENDING_FINANCE (locked) or a mission that no longer accepts expenses. */
  protected readonly readOnly = computed(() => {
    const m = this.current();
    return !m || !expensesEditable(m);
  });

  protected readonly total = computed(() => sumLines(this.lines()));

  /** Mirrors the backend's validation: currency, and every line typed, dated and > 0. */
  protected readonly canSave = computed(() =>
    !!this.currency() && this.lines().every(l => !!l.category && l.amount > 0 && !!l.expenseDate));

  private seed(m: Mission): void {
    this.current.set(m);
    this.currency.set(m.expenseCurrency);
    this.lines.set((m.expenseLines ?? []).map(l => ({
      key: nextKey(), id: l.id, category: l.category, description: l.description, amount: Number(l.amount),
      expenseDate: l.expenseDate, comment: l.comment, attachmentName: l.attachmentName, hasAttachment: l.hasAttachment,
    })));
  }

  protected addLine(): void {
    const m = this.mission();
    this.lines.update(list => [...list, {
      key: nextKey(), id: null, category: 'TRANSPORT' as MissionExpenseCategory, description: null, amount: 0,
      expenseDate: m?.startDate ?? '', comment: null, attachmentName: null, hasAttachment: false,
    }]);
  }

  protected removeLine(key: string): void {
    this.lines.update(list => list.filter(l => l.key !== key));
  }

  protected patchLine(key: string, change: Partial<EditLine>): void {
    this.lines.update(list => list.map(l => (l.key === key ? { ...l, ...change } : l)));
  }

  protected save(submit: boolean): void {
    const m = this.mission();
    const currency = this.currency();
    if (!m || !currency || !this.canSave() || this.busy()) return;
    this.busy.set(submit ? 'submit' : 'save');
    this.error.set(null);
    const payload = {
      currency,
      lines: this.lines().map(l => ({
        id: l.id, category: l.category, description: l.description, amount: l.amount,
        expenseDate: l.expenseDate, comment: l.comment,
      })),
    };
    this.svc.saveExpenses(m.id, payload).subscribe({
      next: saved => {
        if (!submit) {
          this.busy.set(null);
          this.seed(saved);
          this.changed.emit(saved);
          this.notify.success(this.translate.instant('MISSIONS.TOAST.EXPENSES_SAVED'));
          return;
        }
        this.svc.submitExpenses(m.id).subscribe({
          next: submitted => {
            this.busy.set(null);
            this.changed.emit(submitted);
            this.submitted.emit(submitted);
            this.notify.success(this.translate.instant('MISSIONS.TOAST.EXPENSES_SUBMITTED'));
          },
          error: err => {
            // The draft is saved; only the submission failed.
            this.busy.set(null);
            this.seed(saved);
            this.changed.emit(saved);
            this.error.set(errorMessage(err, this.translate));
          },
        });
      },
      error: err => {
        this.busy.set(null);
        this.error.set(errorMessage(err, this.translate));
      },
    });
  }

  protected onFile(line: EditLine, inputEl: HTMLInputElement): void {
    const file = inputEl.files?.[0];
    inputEl.value = '';
    const m = this.mission();
    if (!file || !m || !line.id) return;
    if (!ALLOWED_EXT.test(file.name)) {
      this.error.set(this.translate.instant('MISSIONS.EXPENSES.RECEIPT_TYPE'));
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      this.error.set(this.translate.instant('MISSIONS.EXPENSES.RECEIPT_SIZE'));
      return;
    }
    this.error.set(null);
    this.uploadingKey.set(line.key);
    this.svc.uploadAttachment(m.id, line.id, file).subscribe({
      next: saved => {
        this.uploadingKey.set(null);
        // Only this line's receipt changes: unsaved edits of the other lines stay.
        this.current.set(saved);
        const fresh = saved.expenseLines?.find(l => l.id === line.id);
        this.patchLine(line.key, {
          attachmentName: fresh?.attachmentName ?? file.name,
          hasAttachment: fresh?.hasAttachment ?? true,
        });
        this.changed.emit(saved);
      },
      error: err => {
        this.uploadingKey.set(null);
        this.error.set(errorMessage(err, this.translate));
      },
    });
  }

  /**
   * Opens the receipt in a new tab. The tab is opened synchronously (popup blockers allow
   * it only inside the click), then pointed at the blob once it arrived.
   */
  protected openAttachment(line: EditLine): void {
    const m = this.mission();
    if (!m || !line.id) return;
    const tab = window.open('', '_blank');
    this.svc.attachment(m.id, line.id).subscribe({
      next: blob => {
        const url = URL.createObjectURL(blob);
        if (tab) {
          tab.location.href = url;
        } else {
          const a = document.createElement('a');
          a.href = url;
          a.download = line.attachmentName ?? 'justificatif';
          a.click();
        }
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      },
      error: err => {
        tab?.close();
        void blobErrorMessage(err, this.translate).then(msg => this.error.set(msg));
      },
    });
  }

  protected asText(value: unknown): string | null {
    const text = typeof value === 'string' ? value.trim() : '';
    return text.length ? text : null;
  }

  protected asNumber(value: unknown): number {
    const n = typeof value === 'number' ? value : parseFloat(String(value ?? '').replace(',', '.'));
    return Number.isFinite(n) ? n : 0;
  }
}
