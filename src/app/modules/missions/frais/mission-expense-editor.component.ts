import {
  ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  AmountFieldComponent, ButtonComponent, CardComponent, FileUploadComponent, FormFieldComponent,
  MultiDatePickerComponent, SelectComponent,
} from '@khalilrebhiitec/daf360';
import type { SelectOption, UploadedFile } from '@khalilrebhiitec/daf360';

import { DafModalComponent } from '../../../shared/daf-modal.component';
import { dateToIso } from '../../../shared/date-picker.utils';
import { NotificationService } from '../../../core/notification.service';
import {
  Mission, MissionExpenseCategory, MissionExpenseLinePayload, MISSION_CURRENCIES,
} from '../mission.model';
import { MissionService } from '../mission.service';
import { RefDataService } from '../../../core/ref/ref-data.service';
import { MissionExpenseType } from '../../../core/ref/ref-data.model';
import {
  blobErrorMessage, categoryLabel, destination, errorMessage, expensesEditable, formatAmount, localeDate, localeOf,
  parseIsoDate, sumLines,
} from '../mission-display';
import { NoticeComponent } from '../../../shared/notice.component';
import { EmptyStateComponent } from '../../../shared/empty-state.component';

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
    EmptyStateComponent, NoticeComponent, DafModalComponent, AmountFieldComponent, ButtonComponent, CardComponent, FileUploadComponent,
    FormFieldComponent, MultiDatePickerComponent, SelectComponent, TranslatePipe,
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
            <rh-notice tone="warning" icon="hourglass_top">{{ 'MISSIONS.EXPENSES.PENDING_FINANCE_BANNER' | translate }}</rh-notice>
          }
          @if (m.expenseStatus === 'FINANCE_VALIDATED') {
            <rh-notice tone="success" icon="verified">{{ 'MISSIONS.EXPENSES.VALIDATED_BANNER' | translate }}</rh-notice>
          }
          @if (m.lastFinanceRefusal && m.expenseStatus === 'DRAFT') {
            <rh-notice tone="danger" icon="report">{{ 'MISSIONS.EXPENSES.LAST_REFUSAL' | translate:{ reason: m.lastFinanceRefusal } }}</rh-notice>
          }
        }

        @if (error()) {
          <rh-notice tone="danger">{{ error() }}</rh-notice>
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
            <daf-card [options]="{ variant: 'outlined', padding: 'md', radius: 'xl' }">
            <div class="flex flex-col gap-3">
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
                  [options]="optionsFor(line.category)"
                  [config]="{ label: ('MISSIONS.EXPENSES.COL_CATEGORY' | translate), required: true, disabled: readOnly() }"
                  [selected]="[line.category]"
                  (selectedChange)="onCategory(line, $any($event[0]))" />
                <!-- Sub-expense (V157): only the chosen type's, optional; disabled when the type has none. -->
                <daf-select
                  [options]="subOptionsFor(line.category, line.subcategoryId ?? null)"
                  [config]="{ label: ('MISSIONS.EXPENSES.COL_SUBCATEGORY' | translate),
                              placeholder: ('MISSIONS.EXPENSES.SUBCATEGORY_NONE' | translate),
                              disabled: readOnly() || subOptionsFor(line.category, line.subcategoryId ?? null).length <= 1 }"
                  [selected]="line.subcategoryId ? ['' + line.subcategoryId] : []"
                  (selectedChange)="patchLine(line.key, { subcategoryId: asId($event[0]) })" />
                @if (readOnly()) {
                  <daf-amount-field
                    [options]="{ value: line.amount, label: ('MISSIONS.EXPENSES.COL_AMOUNT' | translate),
                                 currency: currency() ?? undefined, currencyPosition: 'end', locale: locale(),
                                 minimumFractionDigits: 2, maximumFractionDigits: 3, placeholder: '—' }" />
                } @else {
                  <daf-form-field
                    [value]="line.amount || null"
                    [options]="{ type: 'number', align: 'end', label: amountLabel(), required: true, fullWidth: true }"
                    (valueChange)="patchLine(line.key, { amount: asNumber($event) })" />
                }
                <daf-multi-date-picker
                  [value]="toDate(line.expenseDate)"
                  [config]="{ label: ('MISSIONS.EXPENSES.COL_DATE' | translate), required: true, selectionMode: 'single', disabled: readOnly() }"
                  (valueChange)="patchLine(line.key, { expenseDate: dateToIso($event) })" />
              </div>
              <div class="grid grid-cols-1 gap-4 sm:grid-cols-4">
                <daf-form-field class="sm:col-span-2"
                  [value]="line.description"
                  [options]="{ label: ('MISSIONS.EXPENSES.COL_DESCRIPTION' | translate), maxLength: 500, fullWidth: true, disabled: readOnly() }"
                  (valueChange)="patchLine(line.key, { description: asText($event) })" />
                <daf-form-field
                  [value]="line.comment"
                  [options]="{ label: ('MISSIONS.EXPENSES.COL_COMMENT' | translate), maxLength: 1000, fullWidth: true, disabled: readOnly() }"
                  (valueChange)="patchLine(line.key, { comment: asText($event) })" />
                <div class="flex flex-col gap-1">
                  <span class="text-body-sm font-medium text-on-surface-variant">{{ 'MISSIONS.EXPENSES.COL_RECEIPT' | translate }}</span>
                  @if (line.hasAttachment) {
                    <daf-button
                      [options]="{
                        variant: 'ghost', size: 'sm', iconStart: 'attach_file',
                        label: line.attachmentName || ('MISSIONS.EXPENSES.RECEIPT' | translate),
                        title: line.attachmentName || ('MISSIONS.EXPENSES.RECEIPT' | translate)
                      }"
                      (onClick)="openAttachment(line)" />
                  }
                  @if (!readOnly()) {
                    @if (line.id) {
                      <!-- The drop zone opens on demand: one per line would make the editor very long. -->
                      <daf-button
                        [options]="{
                          variant: 'secondary', size: 'sm',
                          iconStart: dropZoneKey() === line.key ? 'close' : 'upload_file',
                          label: ((dropZoneKey() === line.key ? 'MISSIONS.COMMON.CANCEL'
                                  : (line.hasAttachment ? 'MISSIONS.EXPENSES.REPLACE_RECEIPT' : 'MISSIONS.EXPENSES.ATTACH')) | translate),
                          loading: uploadingKey() === line.key, disabled: !!uploadingKey()
                        }"
                        (onClick)="toggleDropZone(line.key)" />
                    } @else {
                      <span class="text-body-sm italic text-outline">{{ 'MISSIONS.EXPENSES.ATTACH_AFTER_SAVE' | translate }}</span>
                    }
                  } @else if (!line.hasAttachment) {
                    <span class="text-body-sm text-outline">—</span>
                  }
                </div>
              </div>
              @if (dropZoneKey() === line.key && !readOnly()) {
                <daf-file-upload
                  [files]="[]"
                  [config]="{ accept: '.pdf,.jpg,.jpeg,.png', maxSizeMb: 10, locale: locale(),
                              disabled: uploadingKey() === line.key }"
                  (filesChange)="onReceiptFiles(line, $event)" />
              }
            </div>
            </daf-card>
          } @empty {
            <rh-empty-state compact icon="receipt_long" [message]="'MISSIONS.EXPENSES.NO_LINES' | translate" />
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

        <daf-card [options]="{ variant: 'flat', padding: 'sm', radius: 'xl', accent: 'teal' }">
          <div class="flex items-center justify-between gap-4">
            <span class="text-label-caps text-outline">{{ 'MISSIONS.EXPENSES.TOTAL' | translate }}</span>
            <span class="text-title-md font-semibold text-teal">{{ formatAmount(total(), currency()) }}</span>
          </div>
        </daf-card>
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
  private refData = inject(RefDataService);

  /**
   * Every expense type, deactivated ones included (an older line may use one). Loaded when the
   * editor opens, so a type added in Admin › Listes de référence shows up without a reload.
   */
  private readonly categories = signal<MissionExpenseType[]>([]);
  private readonly loadCategories = effect(() => {
    if (!this.mission()) return;
    untracked(() => this.refData.getMissionExpenseCategories(true)
      .subscribe(list => this.categories.set(list ?? [])));
  });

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
  /** The line whose receipt drop zone is open (one at a time). */
  protected readonly dropZoneKey = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);

  constructor() {
    effect(() => {
      const m = this.mission();
      untracked(() => {
        this.error.set(null);
        this.busy.set(null);
        this.uploadingKey.set(null);
        this.dropZoneKey.set(null);
        this.current.set(m);
        if (m) this.seed(m);
      });
    });
  }

  protected readonly locale = computed(() => localeOf(this.translate.currentLang()));
  protected readonly destination = destination;
  protected readonly dateToIso = dateToIso;
  protected readonly localeDate = (iso: string | null) => localeDate(iso, this.locale());
  protected readonly formatAmount = (v: number | null | undefined, c: string | null) => formatAmount(v, c, this.locale());
  protected readonly toDate = (iso: string) => parseIsoDate(iso) ?? null;

  protected readonly currencyOptions: SelectOption[] = MISSION_CURRENCIES.map(c => ({ value: c, label: c }));

  /** The active types: the choice of a new line. */
  protected readonly categoryOptions = computed<SelectOption[]>(() => {
    const lang = this.translate.currentLang();
    return this.categories().filter(c => c.isActive && c.code)
      .map(c => ({ value: c.code!, label: categoryLabel(c.code, c, lang) }));
  });

  /**
   * A line whose type was deactivated keeps it in its own list (marked), so it still shows
   * and saves; it can switch to an active type but not come back. One array per such type,
   * built once, so the select does not see a new list on every check.
   */
  private readonly inactiveOptions = computed(() => {
    const lang = this.translate.currentLang();
    const active = this.categoryOptions();
    const suffix = this.translate.instant('MISSIONS.EXPENSES.CATEGORY_INACTIVE');
    const out = new Map<string, SelectOption[]>();
    for (const c of this.categories()) {
      if (c.isActive || !c.code) continue;
      out.set(c.code, [...active, { value: c.code, label: `${categoryLabel(c.code, c, lang)} (${suffix})` }]);
    }
    return out;
  });

  protected optionsFor(code: MissionExpenseCategory): SelectOption[] {
    return this.inactiveOptions().get(code) ?? this.categoryOptions();
  }

  /**
   * Sub-expense choice per type: « Aucune » then the type's active sub-expenses. A line whose
   * sub-expense was deactivated gets it appended (marked), like the types. Built once per
   * type (and per such line), so the select keeps the same array between checks.
   */
  private readonly subOptions = computed(() => {
    const lang = this.translate.currentLang();
    const none: SelectOption = { value: '', label: this.translate.instant('MISSIONS.EXPENSES.SUBCATEGORY_NONE') };
    const suffix = this.translate.instant('MISSIONS.EXPENSES.CATEGORY_INACTIVE');
    const byType = new Map<string, SelectOption[]>();
    const inactive = new Map<number, SelectOption[]>();
    for (const t of this.categories()) {
      if (!t.code) continue;
      const active = [none, ...(t.subcategories ?? []).filter(s => s.isActive)
        .map(s => ({ value: String(s.id), label: categoryLabel(s.code, s, lang) }))];
      byType.set(t.code, active);
      for (const s of t.subcategories ?? []) {
        if (!s.isActive) inactive.set(s.id, [...active, { value: String(s.id), label: `${categoryLabel(s.code, s, lang)} (${suffix})` }]);
      }
    }
    return { byType, inactive, empty: [none] };
  });

  protected subOptionsFor(code: MissionExpenseCategory, subId: number | null): SelectOption[] {
    const o = this.subOptions();
    return (subId != null ? o.inactive.get(subId) : undefined) ?? o.byType.get(code) ?? o.empty;
  }

  /** A new type empties the sub-expense: those of the previous type do not apply. */
  protected onCategory(line: EditLine, code: MissionExpenseCategory | undefined): void {
    const next = code || line.category;
    this.patchLine(line.key, { category: next, subcategoryId: next === line.category ? line.subcategoryId ?? null : null });
  }

  protected asId(v: unknown): number | null {
    const n = Number(v);
    return v === '' || v === null || v === undefined || !Number.isFinite(n) || n <= 0 ? null : n;
  }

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
      key: nextKey(), id: l.id, category: l.category, subcategoryId: l.subcategoryId ?? null, description: l.description, amount: Number(l.amount),
      expenseDate: l.expenseDate, comment: l.comment, attachmentName: l.attachmentName, hasAttachment: l.hasAttachment,
    })));
  }

  protected addLine(): void {
    const m = this.mission();
    this.lines.update(list => [...list, {
      key: nextKey(), id: null, category: (this.categoryOptions()[0]?.value as MissionExpenseCategory) ?? '', subcategoryId: null, description: null, amount: 0,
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
        id: l.id, category: l.category, subcategoryId: l.subcategoryId ?? null, description: l.description, amount: l.amount,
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

  protected toggleDropZone(key: string): void {
    this.dropZoneKey.set(this.dropZoneKey() === key ? null : key);
  }

  /** daf-file-upload emits its whole list; the first dropped / picked file is the receipt. */
  protected onReceiptFiles(line: EditLine, files: UploadedFile[]): void {
    const file = files[0]?.file;
    if (file) this.uploadReceipt(line, file);
  }

  private uploadReceipt(line: EditLine, file: File): void {
    const m = this.mission();
    if (!m || !line.id) return;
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
        this.dropZoneKey.set(null);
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
