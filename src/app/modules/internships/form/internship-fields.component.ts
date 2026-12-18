import {
  ChangeDetectionStrategy, Component, computed, inject, input, output, signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { catchError, forkJoin, of, switchMap } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FormFieldComponent, MultiDatePickerComponent, SelectComponent } from '@khalilrebhiitec/daf360';
import type { SelectOption } from '@khalilrebhiitec/daf360';

import { ConfigurableListService } from '../../../core/lists/configurable-list.service';
import { ListValue } from '../../../core/lists/configurable-list.model';
import { RefDataService } from '../../../core/ref/ref-data.service';
import { RefDataItem } from '../../../core/ref/ref-data.model';
import { dateToIso } from '../../../shared/date-picker.utils';
import { Internship, InternshipPayload, SupervisorOption } from '../internship.model';
import { InternshipService } from '../internship.service';
import { FormError, parseIsoDate } from '../internship-display';

export function emptyInternship(): InternshipPayload {
  return {
    typeId: null, subject: '', departmentId: null, supervisorUserId: null,
    startDate: null, endDate: null, stipendAmount: null, comment: null,
  };
}

export function fromInternship(s: Internship): InternshipPayload {
  return {
    typeId: s.typeId, subject: s.subject, departmentId: s.departmentId, supervisorUserId: s.supervisorUserId,
    startDate: s.startDate, endDate: s.endDate, stipendAmount: s.stipendAmount, comment: s.comment,
  };
}

export function cleanInternship(v: InternshipPayload): InternshipPayload {
  return { ...v, subject: v.subject.trim(), comment: (v.comment ?? '').trim() || null };
}

/** Screen-side checks of block C (§4.2) — same rules and wording as rh-service InternRules. */
export function internshipErrors(v: InternshipPayload): FormError[] {
  const out: FormError[] = [];
  if (!v.typeId) out.push({ key: 'INTERNSHIPS.FORM.ERR.REQUIRED', params: { field: 'TYPE' } });
  if (!v.subject.trim()) out.push({ key: 'INTERNSHIPS.FORM.ERR.REQUIRED', params: { field: 'SUBJECT' } });
  if (!v.departmentId) out.push({ key: 'INTERNSHIPS.FORM.ERR.REQUIRED', params: { field: 'DEPARTMENT' } });
  if (!v.supervisorUserId) out.push({ key: 'INTERNSHIPS.FORM.ERR.REQUIRED', params: { field: 'SUPERVISOR' } });
  if (!v.startDate || !v.endDate) out.push({ key: 'INTERNSHIPS.FORM.ERR.PERIOD_REQUIRED' });
  else if (v.endDate <= v.startDate) out.push({ key: 'INTERNSHIPS.FORM.ERR.END_AFTER_START' });
  if (v.stipendAmount !== null && v.stipendAmount < 0) out.push({ key: 'INTERNSHIPS.FORM.ERR.STIPEND_NEGATIVE' });
  return out;
}

/**
 * Block C of the dossier — one internship (§4.2): type, sujet, département (of the
 * intern's country), encadrant (active employees), dates, gratification (in the country's
 * currency), commentaire. Stateless: value in, `valueChange` out.
 */
@Component({
  selector: 'rh-internship-fields',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormFieldComponent, MultiDatePickerComponent, SelectComponent, TranslatePipe],
  template: `
    <div class="flex flex-col gap-5">
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <daf-select
          [options]="typeOptions()"
          [config]="{ label: ('INTERNSHIPS.FORM.TYPE' | translate), placeholder: ('INTERNSHIPS.COMMON.SELECT' | translate), required: true }"
          [selected]="value().typeId ? ['' + value().typeId] : []"
          (selectedChange)="patch({ typeId: $event[0] ? +$event[0] : null })" />
        <daf-select
          [options]="departmentOptions()"
          [config]="{ label: ('INTERNSHIPS.FORM.DEPARTMENT' | translate), placeholder: ('INTERNSHIPS.COMMON.SELECT' | translate),
                      searchable: true, required: true, disabled: !paysId(),
                      hint: paysId() ? '' : ('INTERNSHIPS.FORM.DEPARTMENT_NEEDS_PAYS' | translate) }"
          [selected]="value().departmentId ? ['' + value().departmentId] : []"
          (selectedChange)="patch({ departmentId: $event[0] ? +$event[0] : null })" />
      </div>

      <daf-form-field [value]="value().subject"
        [options]="{ label: ('INTERNSHIPS.FORM.SUBJECT' | translate), required: true, maxLength: 500, fullWidth: true }"
        (valueChange)="patch({ subject: text($event) })" />

      <daf-select
        [options]="supervisorOptions()"
        [config]="{ label: ('INTERNSHIPS.FORM.SUPERVISOR' | translate), placeholder: ('INTERNSHIPS.COMMON.SELECT' | translate),
                    hint: ('INTERNSHIPS.FORM.SUPERVISOR_HINT' | translate), searchable: true, required: true, disabled: !paysId() }"
        [selected]="value().supervisorUserId ? ['' + value().supervisorUserId] : []"
        (selectedChange)="patch({ supervisorUserId: $event[0] ? +$event[0] : null })" />

      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <daf-multi-date-picker
          [value]="startDate()"
          [config]="{ label: ('INTERNSHIPS.FORM.START_DATE' | translate), placeholder: ('INTERNSHIPS.COMMON.SELECT' | translate),
                      required: true, selectionMode: 'single' }"
          (valueChange)="patch({ startDate: dateToIso($event) || null })" />
        <daf-multi-date-picker
          [value]="endDate()"
          [config]="{ label: ('INTERNSHIPS.FORM.END_DATE' | translate), placeholder: ('INTERNSHIPS.COMMON.SELECT' | translate),
                      required: true, selectionMode: 'single', hint: ('INTERNSHIPS.FORM.END_HINT' | translate),
                      error: periodInvalid() ? ('INTERNSHIPS.FORM.ERR.END_AFTER_START' | translate) : '' }"
          (valueChange)="patch({ endDate: dateToIso($event) || null })" />
      </div>
      @if (hasActualEnd()) {
        <p class="-mt-3 text-body-sm text-on-surface-variant">{{ 'INTERNSHIPS.FORM.ACTUAL_END_KEPT' | translate }}</p>
      }

      <daf-form-field
        [value]="value().stipendAmount"
        [options]="{ label: ('INTERNSHIPS.FORM.STIPEND' | translate), type: 'number', align: 'end', fullWidth: true,
                     suffixText: currency() ?? '', disabled: !currency() && value().stipendAmount === null,
                     hint: currency() ? ('INTERNSHIPS.FORM.STIPEND_HINT' | translate:{ currency: currency() })
                                      : ('INTERNSHIPS.FORM.STIPEND_NO_CURRENCY' | translate),
                     error: value().stipendAmount !== null && value().stipendAmount! < 0 ? ('INTERNSHIPS.FORM.ERR.STIPEND_NEGATIVE' | translate) : '' }"
        (valueChange)="onStipend($event)" />

      <daf-form-field [value]="value().comment"
        [options]="{ label: ('INTERNSHIPS.FORM.COMMENT' | translate), type: 'textarea', rows: 3, maxLength: 2000, fullWidth: true }"
        (valueChange)="patch({ comment: text($event) })" />
    </div>
  `,
})
export class InternshipFieldsComponent {
  private lists = inject(ConfigurableListService);
  private ref = inject(RefDataService);
  private svc = inject(InternshipService);
  private translate = inject(TranslateService);

  readonly value = input.required<InternshipPayload>();
  /** The intern's country: its departments are offered. */
  readonly paysId = input<number | null>(null);
  /** Stipend currency of that country (null = not configured: amount disabled). */
  readonly currency = input<string | null>(null);
  /** The internship being edited — keeps its deactivated type / inactive supervisor selectable. */
  readonly current = input<Internship | null>(null);

  readonly valueChange = output<InternshipPayload>();

  protected readonly dateToIso = dateToIso;

  private readonly types = toSignal(
    this.lists.getListValues('INTERNSHIP_TYPE').pipe(catchError(() => of([] as ListValue[]))), { initialValue: [] as ListValue[] });
  private readonly departments = signal<RefDataItem[]>([]);
  /** Active employees OF the intern's country (`/supervisors?paysId=`). */
  protected readonly supervisors = signal<SupervisorOption[]>([]);

  constructor() {
    // Departments and supervisors of the intern's country; a department or a supervisor of
    // another country is dropped (the unchanged supervisor of an edited internship is kept:
    // the server accepts it even if it became inactive).
    // switchMap: a country change cancels the requests of the previous one, so the
    // clear-incompatible check always runs on the latest country's lists.
    toObservable(this.paysId).pipe(
      switchMap(paysId => paysId
        ? forkJoin([
            this.svc.supervisors(paysId).pipe(catchError(() => of([] as SupervisorOption[]))),
            this.ref.getDepartments(paysId).pipe(catchError(() => of([] as RefDataItem[]))),
          ])
        : of([[], []] as [SupervisorOption[], RefDataItem[]])),
      takeUntilDestroyed(),
    ).subscribe(([supervisors, departments]) => {
      this.supervisors.set(supervisors);
      this.departments.set(departments);
      const v = this.value();
      const cur = this.current();
      const change: Partial<InternshipPayload> = {};
      if (v.supervisorUserId && !supervisors.some(x => x.id === v.supervisorUserId) && v.supervisorUserId !== cur?.supervisorUserId) {
        change.supervisorUserId = null;
      }
      if (v.departmentId && !departments.some(d => d.id === v.departmentId) && v.departmentId !== cur?.departmentId) {
        change.departmentId = null;
      }
      if (Object.keys(change).length) this.patch(change);
    });
  }

  protected readonly startDate = computed(() => parseIsoDate(this.value().startDate) ?? null);
  protected readonly endDate = computed(() => parseIsoDate(this.value().endDate) ?? null);
  protected readonly periodInvalid = computed(() => {
    const { startDate, endDate } = this.value();
    return !!startDate && !!endDate && endDate <= startDate;
  });
  protected readonly hasActualEnd = computed(() => !!this.current()?.actualEndDate);

  private label(v: { labelFr: string; labelEn: string }): string {
    return this.translate.currentLang() === 'en' ? (v.labelEn || v.labelFr) : (v.labelFr || v.labelEn);
  }

  protected readonly typeOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    const options: SelectOption[] = this.types().map(v => ({ value: String(v.id), label: this.label(v) }));
    const cur = this.current();
    if (cur && !options.some(o => o.value === String(cur.typeId))) {
      options.unshift({ value: String(cur.typeId), label: cur.typeLabel ?? `#${cur.typeId}` });
    }
    return options;
  });

  protected readonly departmentOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    const cur = this.current();
    const options: SelectOption[] = this.departments()
      .filter(d => d.isActive !== false || d.id === cur?.departmentId)
      .map(d => ({ value: String(d.id), label: this.label(d) }));
    if (cur && !options.some(o => o.value === String(cur.departmentId))) {
      options.unshift({ value: String(cur.departmentId), label: cur.departmentLabel ?? `#${cur.departmentId}` });
    }
    return options;
  });

  protected readonly supervisorOptions = computed<SelectOption[]>(() => {
    const options: SelectOption[] = this.supervisors().map(s => ({
      value: String(s.id), label: s.email ? `${s.fullName} — ${s.email}` : s.fullName,
    }));
    const cur = this.current();
    if (cur && !options.some(o => o.value === String(cur.supervisorUserId))) {
      options.unshift({ value: String(cur.supervisorUserId), label: cur.supervisorName ?? `#${cur.supervisorUserId}` });
    }
    return options;
  });

  protected onStipend(raw: unknown): void {
    const text = String(raw ?? '').replace(',', '.').trim();
    const n = text === '' ? null : Number(text);
    this.patch({ stipendAmount: n === null || Number.isNaN(n) ? null : n });
  }

  protected patch(change: Partial<InternshipPayload>): void {
    this.valueChange.emit({ ...this.value(), ...change });
  }

  protected text(value: unknown): string {
    return typeof value === 'string' ? value : value == null ? '' : String(value);
  }
}
