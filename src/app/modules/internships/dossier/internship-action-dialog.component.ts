import {
  ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ButtonComponent, FormFieldComponent, MultiDatePickerComponent } from '@khalilrebhiitec/daf360';

import { DafModalComponent } from '../../../shared/daf-modal.component';
import { dateToIso } from '../../../shared/date-picker.utils';
import { InternshipService } from '../internship.service';
import { InternDossier, Internship } from '../internship.model';
import {
  APPRAISAL_MAX, errorMessage, localeDate, localeOf, parseIsoDate, REASON_MAX, statusKey,
} from '../internship-display';

export type InternshipDialogMode = 'suspend' | 'cancel' | 'endDate' | 'hrAppraisal';

/**
 * The internship actions that need input:
 * - « Suspendre » / « Annuler le stage »: mandatory reason (≤ 900) — the manual status then
 *   wins over the dates until « Reprendre » (§5);
 * - « Date effective de fin » (RH_SET_INTERNSHIP_END_DATE): a date ≥ start, or « Effacer »
 *   to go back to the planned end (§4.5);
 * - « Appréciation RH »: free text (≤ 4000), distinct from the supervisor's.
 * Owns its request; server errors (409 overlap, 422 transition…) stay in the modal.
 */
@Component({
  selector: 'rh-internship-action-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DafModalComponent, ButtonComponent, FormFieldComponent, MultiDatePickerComponent, TranslatePipe],
  template: `
    <app-daf-modal
      [title]="titleKey() | translate"
      [visible]="!!internship()"
      [hasFooter]="true"
      (closed)="closed.emit()">
      <div class="flex flex-col gap-5">
        @if (internship(); as s) {
          <div class="flex flex-col gap-1 rounded-xl bg-surface-container-low px-4 py-3">
            <span class="text-label-caps text-outline">{{ s.reference }} · {{ statusKey(s.status) | translate }}</span>
            <span class="text-body-md font-semibold text-on-surface">{{ s.subject }}</span>
            <span class="text-body-sm text-on-surface-variant">{{ date(s.startDate) }} → {{ date(s.endDate) }}</span>
          </div>
        }
        @if (hintKey()) {
          <div class="flex items-start gap-2 rounded-xl bg-primary/5 px-4 py-3 text-sm text-on-surface-variant">
            <span class="material-symbols-outlined text-[18px] text-primary">info</span>{{ hintKey() | translate }}
          </div>
        }
        @if (error()) {
          <div class="flex items-center gap-2 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
            <span class="material-symbols-outlined text-[18px]">error</span>{{ error() }}
          </div>
        }

        @switch (mode()) {
          @case ('endDate') {
            <daf-multi-date-picker
              [value]="dateValue()"
              [config]="{ label: ('INTERNSHIPS.DIALOG.END_DATE' | translate), placeholder: ('INTERNSHIPS.COMMON.SELECT' | translate),
                          selectionMode: 'single', minDate: minDate() ?? undefined,
                          error: dateInvalid() ? ('INTERNSHIPS.DIALOG.END_BEFORE_START' | translate:{ date: date(internship()?.startDate ?? null) }) : '' }"
              (valueChange)="dateIso.set(dateToIso($event) || null)" />
          }
          @case ('hrAppraisal') {
            <daf-form-field
              [value]="text()"
              [options]="{ type: 'textarea', rows: 8, fullWidth: true, maxLength: appraisalMax,
                           label: ('INTERNSHIPS.DIALOG.APPRAISAL' | translate), placeholder: ('INTERNSHIPS.DIALOG.APPRAISAL_PLACEHOLDER' | translate) }"
              (valueChange)="text.set(asText($event))" />
          }
          @default {
            <daf-form-field
              [value]="text()"
              [options]="{ type: 'textarea', rows: 3, fullWidth: true, maxLength: reasonMax, required: true,
                           label: ('INTERNSHIPS.DIALOG.REASON' | translate), placeholder: ('INTERNSHIPS.DIALOG.REASON_PLACEHOLDER' | translate) }"
              (valueChange)="text.set(asText($event))" />
          }
        }
      </div>

      <div slot="footer">
        <daf-button [options]="{ variant: 'secondary', label: ('INTERNSHIPS.COMMON.CANCEL' | translate) }" (onClick)="closed.emit()" />
        @if (mode() === 'endDate' && internship()?.actualEndDate) {
          <daf-button [options]="{ variant: 'ghost', iconStart: 'backspace', label: ('INTERNSHIPS.DIALOG.CLEAR' | translate), disabled: submitting() }"
            (onClick)="submit(true)" />
        }
        <daf-button
          [options]="{ variant: mode() === 'cancel' ? 'danger' : 'teal', iconStart: 'check', label: (submitKey() | translate),
                       loading: submitting(), disabled: submitting() || !canSubmit() }"
          (onClick)="submit(false)" />
      </div>
    </app-daf-modal>
  `,
})
export class InternshipActionDialogComponent {
  private svc = inject(InternshipService);
  private translate = inject(TranslateService);

  readonly mode = input<InternshipDialogMode>('suspend');
  /** The internship acted on; null = closed. */
  readonly internship = input<Internship | null>(null);

  readonly closed = output<void>();
  readonly done = output<InternDossier>();

  protected readonly text = signal('');
  protected readonly dateIso = signal<string | null>(null);
  protected readonly submitting = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly reasonMax = REASON_MAX;
  protected readonly appraisalMax = APPRAISAL_MAX;
  protected readonly statusKey = statusKey;
  protected readonly dateToIso = dateToIso;

  constructor() {
    effect(() => {
      const s = this.internship();
      const mode = this.mode();
      untracked(() => {
        this.error.set(null);
        this.submitting.set(false);
        this.text.set(mode === 'hrAppraisal' ? s?.hrAppraisal ?? '' : '');
        this.dateIso.set(s?.actualEndDate ?? null);
      });
    });
  }

  private readonly locale = computed(() => localeOf(this.translate.currentLang()));
  protected date(iso: string | null): string { return localeDate(iso, this.locale()); }

  protected readonly titleKey = computed(() => ({
    suspend: 'INTERNSHIPS.DIALOG.SUSPEND_TITLE', cancel: 'INTERNSHIPS.DIALOG.CANCEL_TITLE',
    endDate: 'INTERNSHIPS.DIALOG.END_DATE_TITLE', hrAppraisal: 'INTERNSHIPS.DIALOG.HR_APPRAISAL_TITLE',
  })[this.mode()]);
  protected readonly hintKey = computed(() => ({
    suspend: 'INTERNSHIPS.DIALOG.SUSPEND_HINT', cancel: 'INTERNSHIPS.DIALOG.CANCEL_HINT',
    endDate: 'INTERNSHIPS.DIALOG.END_DATE_HINT', hrAppraisal: 'INTERNSHIPS.DIALOG.HR_APPRAISAL_HINT',
  })[this.mode()]);
  protected readonly submitKey = computed(() => ({
    suspend: 'INTERNSHIPS.ACTIONS.SUSPEND', cancel: 'INTERNSHIPS.ACTIONS.CANCEL',
    endDate: 'INTERNSHIPS.COMMON.SAVE', hrAppraisal: 'INTERNSHIPS.COMMON.SAVE',
  })[this.mode()]);

  protected readonly dateValue = computed(() => parseIsoDate(this.dateIso()) ?? null);
  protected readonly minDate = computed(() => parseIsoDate(this.internship()?.startDate ?? null));
  protected readonly dateInvalid = computed(() => {
    const d = this.dateIso();
    const s = this.internship()?.startDate;
    return !!d && !!s && d < s;
  });

  protected readonly canSubmit = computed(() => {
    switch (this.mode()) {
      case 'endDate': return !!this.dateIso() && !this.dateInvalid();
      case 'hrAppraisal': return this.text().length <= APPRAISAL_MAX;
      default: {
        const r = this.text().trim();
        return r.length > 0 && r.length <= REASON_MAX;
      }
    }
  });

  protected asText(value: unknown): string {
    return typeof value === 'string' ? value : '';
  }

  protected submit(clear: boolean): void {
    const s = this.internship();
    if (!s || this.submitting() || (!clear && !this.canSubmit())) return;
    const text = this.text().trim();
    const call = (() => {
      switch (this.mode()) {
        case 'suspend': return this.svc.suspend(s.id, text);
        case 'cancel': return this.svc.cancel(s.id, text);
        case 'endDate': return this.svc.setActualEndDate(s.id, clear ? null : this.dateIso());
        default: return this.svc.setHrAppraisal(s.id, text || null);
      }
    })();
    this.submitting.set(true);
    this.error.set(null);
    call.subscribe({
      next: saved => { this.submitting.set(false); this.done.emit(saved); },
      error: err => { this.submitting.set(false); this.error.set(errorMessage(err, this.translate)); },
    });
  }
}
