import {
  ChangeDetectionStrategy, Component, computed, inject, input, output, signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, of } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FormFieldComponent, MultiDatePickerComponent, SelectComponent } from '@khalilrebhiitec/daf360';
import type { SelectOption } from '@khalilrebhiitec/daf360';

import { ConfigurableListService } from '../../../core/lists/configurable-list.service';
import { ListValue } from '../../../core/lists/configurable-list.model';
import { dateToIso } from '../../../shared/date-picker.utils';
import { InternIdentityPayload, PaysOption } from '../internship.model';
import {
  academicYearOptions, currentAcademicYear, EMAIL_PATTERN, FormError, parseIsoDate, todayIso, validAcademicYear,
} from '../internship-display';

/** Select value of « Autre (saisie libre) » in the school picker. */
const OTHER_SCHOOL = '__OTHER__';

export function emptyIdentity(paysId: number | null = null): InternIdentityPayload {
  return {
    paysId, lastName: '', firstName: '', phone: '', email: '', idNumber: null, birthDate: null, address: null,
    schoolValueId: null, schoolLabel: null, specialty: '', studyLevelId: null, academicYear: currentAcademicYear(),
  };
}

/** Trims the texts; empty optional texts become null (what the server stores). */
export function cleanIdentity(v: InternIdentityPayload): InternIdentityPayload {
  const opt = (s: string | null) => (s ?? '').trim() || null;
  return {
    ...v,
    lastName: v.lastName.trim(), firstName: v.firstName.trim(), phone: v.phone.trim(), email: v.email.trim(),
    idNumber: opt(v.idNumber), address: opt(v.address), specialty: v.specialty.trim(),
    schoolLabel: v.schoolValueId ? null : opt(v.schoolLabel), academicYear: v.academicYear.trim(),
  };
}

/**
 * Screen-side checks of blocks A + B (§4.2), as i18n keys with params — the same rules and
 * wording as rh-service InternRules, so the button never sends what the server refuses.
 */
export function identityErrors(v: InternIdentityPayload, requirePays: boolean): FormError[] {
  const out: FormError[] = [];
  const req = (value: string | number | null | undefined, field: string) => {
    if (value === null || value === undefined || String(value).trim() === '') {
      out.push({ key: 'INTERNSHIPS.FORM.ERR.REQUIRED', params: { field } });
    }
  };
  if (requirePays) req(v.paysId, 'PAYS');
  req(v.lastName, 'LAST_NAME');
  req(v.firstName, 'FIRST_NAME');
  req(v.phone, 'PHONE');
  req(v.email, 'EMAIL');
  if (v.email.trim() && !EMAIL_PATTERN.test(v.email.trim())) out.push({ key: 'INTERNSHIPS.FORM.ERR.EMAIL' });
  if (v.birthDate && v.birthDate >= todayIso()) out.push({ key: 'INTERNSHIPS.FORM.ERR.BIRTH_DATE' });
  if (!v.schoolValueId && !(v.schoolLabel ?? '').trim()) out.push({ key: 'INTERNSHIPS.FORM.ERR.REQUIRED', params: { field: 'SCHOOL' } });
  req(v.specialty, 'SPECIALTY');
  req(v.studyLevelId, 'STUDY_LEVEL');
  if (!v.academicYear.trim()) out.push({ key: 'INTERNSHIPS.FORM.ERR.REQUIRED', params: { field: 'ACADEMIC_YEAR' } });
  else if (!validAcademicYear(v.academicYear)) out.push({ key: 'INTERNSHIPS.FORM.ERR.ACADEMIC_YEAR' });
  return out;
}

/**
 * Blocks A (personal) and B (academic) of the intern dossier (§4.2). Stateless: the value
 * comes in, every change goes out whole through `valueChange`.
 *
 * - Établissement = the SCHOOL list or « Autre (saisie libre) » with a free text.
 * - Pays de rattachement: chosen at creation (`paysOptions`), locked afterwards — the
 *   departments belong to a country (design decision 5).
 */
@Component({
  selector: 'rh-intern-identity-fields',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormFieldComponent, MultiDatePickerComponent, SelectComponent, TranslatePipe],
  template: `
    <div class="flex flex-col gap-5">
      @if (block() !== 'B') {
        @if (paysLocked()) {
          <daf-form-field
            [value]="paysLabel()"
            [options]="{ label: ('INTERNSHIPS.FORM.PAYS' | translate), hint: ('INTERNSHIPS.FORM.PAYS_LOCKED_HINT' | translate),
                         placeholder: '—', disabled: true, fullWidth: true }" />
        } @else {
          <daf-select
            [options]="paysSelectOptions()"
            [config]="{ label: ('INTERNSHIPS.FORM.PAYS' | translate), hint: ('INTERNSHIPS.FORM.PAYS_HINT' | translate),
                        placeholder: ('INTERNSHIPS.COMMON.SELECT' | translate), required: true }"
            [selected]="value().paysId ? ['' + value().paysId] : []"
            (selectedChange)="patch({ paysId: $event[0] ? +$event[0] : null })" />
        }
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <daf-form-field [value]="value().lastName"
            [options]="{ label: ('INTERNSHIPS.FORM.LAST_NAME' | translate), required: true, maxLength: 100, fullWidth: true }"
            (valueChange)="patch({ lastName: text($event) })" />
          <daf-form-field [value]="value().firstName"
            [options]="{ label: ('INTERNSHIPS.FORM.FIRST_NAME' | translate), required: true, maxLength: 100, fullWidth: true }"
            (valueChange)="patch({ firstName: text($event) })" />
          <daf-form-field [value]="value().phone"
            [options]="{ label: ('INTERNSHIPS.FORM.PHONE' | translate), required: true, maxLength: 30, fullWidth: true, prefixIcon: 'call' }"
            (valueChange)="patch({ phone: text($event) })" />
          <daf-form-field [value]="value().email"
            [options]="{ label: ('INTERNSHIPS.FORM.EMAIL' | translate), type: 'email', required: true, maxLength: 255, fullWidth: true,
                         prefixIcon: 'mail', error: emailError() }"
            (valueChange)="patch({ email: text($event) })" />
          <daf-form-field [value]="value().idNumber"
            [options]="{ label: ('INTERNSHIPS.FORM.ID_NUMBER' | translate), maxLength: 50, fullWidth: true }"
            (valueChange)="patch({ idNumber: text($event) })" />
          <daf-multi-date-picker
            [value]="birthDate()"
            [config]="{ label: ('INTERNSHIPS.FORM.BIRTH_DATE' | translate), placeholder: ('INTERNSHIPS.COMMON.SELECT' | translate),
                        selectionMode: 'single', maxDate: today }"
            (valueChange)="patch({ birthDate: dateToIso($event) || null })" />
        </div>
        <daf-form-field [value]="value().address"
          [options]="{ label: ('INTERNSHIPS.FORM.ADDRESS' | translate), type: 'textarea', rows: 2, maxLength: 500, fullWidth: true }"
          (valueChange)="patch({ address: text($event) })" />
      }

      @if (block() !== 'A') {
        @if (block() === 'AB') {
          <h3 class="mt-2 text-label-caps text-outline">{{ 'INTERNSHIPS.FORM.BLOCK_B' | translate }}</h3>
        }
        <daf-select
          [options]="schoolOptions()"
          [config]="{ label: ('INTERNSHIPS.FORM.SCHOOL' | translate), placeholder: ('INTERNSHIPS.COMMON.SELECT' | translate),
                      hint: ('INTERNSHIPS.FORM.SCHOOL_HINT' | translate), searchable: true, required: true }"
          [selected]="selectedSchool()"
          (selectedChange)="onSchool($event)" />
        @if (otherSchool()) {
          <daf-form-field [value]="value().schoolLabel"
            [options]="{ label: ('INTERNSHIPS.FORM.SCHOOL_LABEL' | translate), required: true, maxLength: 255, fullWidth: true }"
            (valueChange)="patch({ schoolLabel: text($event) })" />
        }
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <daf-form-field [value]="value().specialty"
            [options]="{ label: ('INTERNSHIPS.FORM.SPECIALTY' | translate), required: true, maxLength: 255, fullWidth: true }"
            (valueChange)="patch({ specialty: text($event) })" />
          <daf-select
            [options]="studyLevelOptions()"
            [config]="{ label: ('INTERNSHIPS.FORM.STUDY_LEVEL' | translate), placeholder: ('INTERNSHIPS.COMMON.SELECT' | translate), required: true }"
            [selected]="value().studyLevelId ? ['' + value().studyLevelId] : []"
            (selectedChange)="patch({ studyLevelId: $event[0] ? +$event[0] : null })" />
          <daf-select
            [options]="yearOptions()"
            [config]="{ label: ('INTERNSHIPS.FORM.ACADEMIC_YEAR' | translate), placeholder: ('INTERNSHIPS.COMMON.SELECT' | translate), required: true }"
            [selected]="value().academicYear ? [value().academicYear] : []"
            (selectedChange)="patch({ academicYear: $event.length ? $event[0] : '' })" />
        </div>
      }
    </div>
  `,
})
export class InternIdentityFieldsComponent {
  private lists = inject(ConfigurableListService);
  private translate = inject(TranslateService);

  readonly value = input.required<InternIdentityPayload>();
  readonly paysOptions = input<PaysOption[]>([]);
  readonly paysLocked = input(false);
  /** Shown when the country is locked (the dossier's `paysName`). */
  readonly paysLabel = input<string | null>(null);
  /** Which block(s) to draw: the creation page puts A and B in two cards. */
  readonly block = input<'A' | 'B' | 'AB'>('AB');
  /** Labels of the dossier's current values, kept when they are deactivated in the lists. */
  readonly currentSchoolName = input<string | null>(null);
  readonly currentStudyLevelLabel = input<string | null>(null);

  readonly valueChange = output<InternIdentityPayload>();

  protected readonly dateToIso = dateToIso;
  protected readonly today = new Date();

  private readonly schools = toSignal(
    this.lists.getListValues('SCHOOL').pipe(catchError(() => of([] as ListValue[]))), { initialValue: null });
  private readonly studyLevels = toSignal(
    this.lists.getListValues('STUDY_LEVEL').pipe(catchError(() => of([] as ListValue[]))), { initialValue: [] as ListValue[] });

  /** « Autre » picked explicitly (the free text may still be empty). */
  private readonly otherPicked = signal(false);

  protected readonly otherSchool = computed(() =>
    this.otherPicked() || (!this.value().schoolValueId && !!this.value().schoolLabel)
    || (this.schools() !== null && this.schools()!.length === 0));

  protected readonly birthDate = computed(() => parseIsoDate(this.value().birthDate) ?? null);

  protected readonly emailError = computed(() => {
    this.translate.currentLang();
    const e = this.value().email.trim();
    return e && !EMAIL_PATTERN.test(e) ? this.translate.instant('INTERNSHIPS.FORM.ERR.EMAIL') : '';
  });

  private label(v: ListValue): string {
    return this.translate.currentLang() === 'en' ? (v.labelEn || v.labelFr) : (v.labelFr || v.labelEn);
  }

  protected readonly paysSelectOptions = computed<SelectOption[]>(() =>
    this.paysOptions().map(p => ({ value: String(p.id), label: p.currency ? `${p.label} (${p.currency})` : p.label })));

  protected readonly schoolOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    const options: SelectOption[] = (this.schools() ?? []).map(v => ({ value: String(v.id), label: this.label(v) }));
    const id = this.value().schoolValueId;
    if (id && !options.some(o => o.value === String(id))) {
      options.unshift({ value: String(id), label: this.currentSchoolName() ?? `#${id}` });
    }
    options.push({ value: OTHER_SCHOOL, label: this.translate.instant('INTERNSHIPS.FORM.SCHOOL_OTHER_OPTION') });
    return options;
  });

  protected readonly selectedSchool = computed(() => {
    if (this.otherSchool()) return [OTHER_SCHOOL];
    const id = this.value().schoolValueId;
    return id ? [String(id)] : [];
  });

  protected readonly studyLevelOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    const options: SelectOption[] = this.studyLevels().map(v => ({ value: String(v.id), label: this.label(v) }));
    const id = this.value().studyLevelId;
    if (id && !options.some(o => o.value === String(id))) {
      options.unshift({ value: String(id), label: this.currentStudyLevelLabel() ?? `#${id}` });
    }
    return options;
  });

  protected readonly yearOptions = computed<SelectOption[]>(() => {
    const years = academicYearOptions();
    const current = this.value().academicYear;
    if (current && !years.includes(current)) years.unshift(current);
    return years.map(y => ({ value: y, label: y }));
  });

  protected onSchool(values: string[]): void {
    const raw = values[0] ?? '';
    if (raw === OTHER_SCHOOL) {
      this.otherPicked.set(true);
      this.patch({ schoolValueId: null });
    } else {
      this.otherPicked.set(false);
      this.patch({ schoolValueId: raw ? Number(raw) : null, schoolLabel: null });
    }
  }

  protected patch(change: Partial<InternIdentityPayload>): void {
    this.valueChange.emit({ ...this.value(), ...change });
  }

  /** Raw text (trimmed only when sending, so typing a space is not eaten). */
  protected text(value: unknown): string {
    return typeof value === 'string' ? value : value == null ? '' : String(value);
  }
}
