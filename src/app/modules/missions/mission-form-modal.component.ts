import {
  ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  ButtonComponent, FormFieldComponent, MultiDatePickerComponent, SelectComponent,
} from '@khalilrebhiitec/daf360';
import type { SelectOption } from '@khalilrebhiitec/daf360';

import { DafModalComponent } from '../../shared/daf-modal.component';
import { CityAutocompleteComponent } from './city-autocomplete.component';
import { dateToIso } from '../../shared/date-picker.utils';
import {
  Mission, MissionEligibleEmployee, MissionPayload, MissionPaysOption, MissionScope, MISSION_SCOPES,
} from './mission.model';
import { durationDays, parseIsoDate } from './mission-display';
import { NoticeComponent } from '../../shared/notice.component';

/** Select value of the « other country » choice (free text `countryLabel`). */
const OTHER_COUNTRY = '__OTHER__';

/**
 * Create or edit a mission (§3.2). Fields, in the specification's order: collaborateur,
 * pays de rattachement (read-only, the employee's), type, pays de destination, ville,
 * départ, retour, objet, commentaire.
 *
 * - National: the destination country is the employee's own pays, not editable.
 * - International: one of the group's pays, or « Autre pays » with a free-text label.
 * - Editing a VALIDATED mission: the employee and the dates are locked — the server refuses
 *   them; a date change goes through « Reporter ».
 *
 * Owns the form only: the page keeps the request, the in-flight flag and the error, so a
 * 409 on an overlapping period leaves everything typed on the screen.
 */
@Component({
  selector: 'rh-mission-form-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NoticeComponent, DafModalComponent, ButtonComponent, FormFieldComponent, MultiDatePickerComponent,
    SelectComponent, TranslatePipe, CityAutocompleteComponent,
  ],
  template: `
    <app-daf-modal
      [title]="(mission() ? 'MISSIONS.FORM.TITLE_EDIT' : 'MISSIONS.FORM.TITLE_NEW') | translate"
      [visible]="visible()"
      [hasFooter]="true"
      (closed)="closed.emit()">

      <div class="flex flex-col gap-5">

        @if (error()) {
          <rh-notice tone="danger">{{ error() }}</rh-notice>
        }

        @if (locked()) {
          <rh-notice tone="info">{{ 'MISSIONS.FORM.LOCKED_HINT' | translate }}</rh-notice>
        } @else if (employeeLocked()) {
          <rh-notice tone="info">{{ 'MISSIONS.FORM.EMPLOYEE_LOCKED_EXPENSES' | translate }}</rh-notice>
        }

        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <daf-select
            [options]="employeeOptions()"
            [config]="{
              label: ('MISSIONS.FORM.EMPLOYEE' | translate),
              placeholder: ('MISSIONS.FORM.EMPLOYEE_PLACEHOLDER' | translate),
              searchable: true, required: true, disabled: employeeLocked()
            }"
            [selected]="selectedEmployee()"
            (selectedChange)="onEmployeeChange($event)" />
          <daf-form-field
            [value]="homePaysName()"
            [options]="{
              label: ('MISSIONS.FORM.HOME_PAYS' | translate),
              placeholder: '—', disabled: true, fullWidth: true
            }" />
        </div>

        <daf-select
          [options]="scopeOptions()"
          [config]="{
            label: ('MISSIONS.FORM.SCOPE' | translate),
            placeholder: ('MISSIONS.COMMON.SELECT' | translate),
            required: true
          }"
          [selected]="[form().scope]"
          (selectedChange)="onScopeChange($event)" />

        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          @if (form().scope === 'NATIONAL') {
            <daf-form-field
              [value]="homePaysName()"
              [options]="{
                label: ('MISSIONS.FORM.COUNTRY' | translate),
                hint: ('MISSIONS.FORM.COUNTRY_NATIONAL_HINT' | translate),
                placeholder: '—', disabled: true, fullWidth: true
              }" />
          } @else {
            <daf-select
              [options]="countryOptions()"
              [config]="{
                label: ('MISSIONS.FORM.COUNTRY' | translate),
                placeholder: ('MISSIONS.COMMON.SELECT' | translate),
                searchable: true, required: true
              }"
              [selected]="selectedCountry()"
              (selectedChange)="onCountryChange($event)" />
          }
          <!-- Suggestions of the destination country's cities; free text stays allowed. -->
          <rh-city-autocomplete
            [value]="form().city"
            [country]="cityCountry()"
            [label]="'MISSIONS.FORM.CITY' | translate"
            [placeholder]="'MISSIONS.FORM.CITY_PLACEHOLDER' | translate"
            (valueChange)="patch({ city: asText($event) ?? '' })" />
        </div>

        @if (form().scope === 'INTERNATIONAL' && otherCountry()) {
          <daf-form-field
            [value]="form().countryLabel"
            [options]="{
              label: ('MISSIONS.FORM.COUNTRY_OTHER' | translate),
              placeholder: ('MISSIONS.FORM.COUNTRY_PLACEHOLDER' | translate),
              required: true, maxLength: 120, fullWidth: true
            }"
            (valueChange)="patch({ countryLabel: asText($event) })" />
        }

        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <daf-multi-date-picker
            [value]="startDate()"
            [config]="{
              label: ('MISSIONS.FORM.START_DATE' | translate),
              placeholder: ('MISSIONS.COMMON.SELECT' | translate),
              required: true, selectionMode: 'single', disabled: locked()
            }"
            (valueChange)="patch({ startDate: dateToIso($event) })" />
          <daf-multi-date-picker
            [value]="endDate()"
            [config]="{
              label: ('MISSIONS.FORM.END_DATE' | translate),
              placeholder: ('MISSIONS.COMMON.SELECT' | translate),
              required: true, selectionMode: 'single', disabled: locked()
            }"
            (valueChange)="patch({ endDate: dateToIso($event) })" />
        </div>

        @if (datesInvalid()) {
          <p class="-mt-3 text-body-sm text-danger">{{ 'MISSIONS.FORM.END_BEFORE_START' | translate }}</p>
        } @else if (duration() > 0) {
          <p class="-mt-3 text-body-sm text-on-surface-variant">
            {{ 'MISSIONS.FORM.DURATION' | translate:{ days: duration() } }}
          </p>
        }

        <daf-form-field
          [value]="form().title"
          [options]="{
            label: ('MISSIONS.FORM.SUBJECT' | translate),
            placeholder: ('MISSIONS.FORM.SUBJECT_PLACEHOLDER' | translate),
            required: true, maxLength: 255, fullWidth: true
          }"
          (valueChange)="patch({ title: asText($event) ?? '' })" />

        <daf-form-field
          [value]="form().details"
          [options]="{
            type: 'textarea', rows: 4, fullWidth: true, maxLength: 2000,
            label: ('MISSIONS.FORM.DETAILS' | translate),
            placeholder: ('MISSIONS.FORM.DETAILS_PLACEHOLDER' | translate)
          }"
          (valueChange)="patch({ details: asText($event) })" />
      </div>

      <div slot="footer">
        <daf-button
          [options]="{ variant: 'secondary', label: ('MISSIONS.COMMON.CANCEL' | translate) }"
          (onClick)="closed.emit()" />
        <daf-button
          [options]="{
            variant: 'teal', iconStart: mission() ? 'save' : 'flight_takeoff',
            label: ((mission() ? 'MISSIONS.FORM.SAVE' : 'MISSIONS.FORM.SUBMIT') | translate),
            loading: submitting(), disabled: submitting() || !isComplete()
          }"
          (onClick)="submit.emit(form())" />
      </div>
    </app-daf-modal>
  `,
})
export class MissionFormModalComponent {
  private translate = inject(TranslateService);

  readonly visible    = input(false);
  readonly employees  = input<MissionEligibleEmployee[]>([]);
  readonly pays       = input<MissionPaysOption[]>([]);
  /** Set to edit an existing mission; null to create one. */
  readonly mission    = input<Mission | null>(null);
  readonly submitting = input(false);
  readonly error      = input<string | null>(null);

  readonly closed = output<void>();
  readonly submit = output<MissionPayload>();

  protected readonly form = signal<MissionPayload>(emptyForm());
  /** International destination outside the group's pays (free text). */
  protected readonly otherCountry = signal(false);

  constructor() {
    // Reseeded on every open — from the mission when editing, empty when creating.
    effect(() => {
      this.visible();
      const existing = this.mission();
      untracked(() => {
        this.form.set(existing ? fromMission(existing) : emptyForm());
        this.otherCountry.set(!!existing && existing.scope === 'INTERNATIONAL'
          && !existing.destinationPaysId && !!existing.countryLabel);
      });
    });
  }

  protected readonly dateToIso = dateToIso;

  /** A validated mission keeps its employee and dates (« Reporter » changes the dates). */
  protected readonly locked = computed(() => this.mission()?.status === 'VALIDATED');
  /** The employee is also locked once expenses exist (the server refuses the change). */
  protected readonly employeeLocked = computed(() => {
    const m = this.mission();
    return !!m && (m.status === 'VALIDATED' || m.expenseStatus != null);
  });

  protected readonly startDate = computed(() => parseIsoDate(this.form().startDate) ?? null);
  protected readonly endDate   = computed(() => parseIsoDate(this.form().endDate) ?? null);
  protected readonly datesInvalid = computed(() => {
    const { startDate, endDate } = this.form();
    return !!startDate && !!endDate && endDate < startDate;
  });
  protected readonly duration = computed(() => {
    const { startDate, endDate } = this.form();
    return startDate && endDate ? durationDays(startDate, endDate) : 0;
  });

  private readonly selectedEmployeeRow = computed(() =>
    this.employees().find(e => e.id === this.form().employeeUserId) ?? null);

  /** Pays de rattachement: the chosen employee's pays, by label. */
  private readonly homePaysId = computed<number | null>(() => {
    const row = this.selectedEmployeeRow();
    if (row) return row.paysId;
    const m = this.mission();
    return m && m.employeeUserId === this.form().employeeUserId ? m.paysId : null;
  });

  protected readonly homePaysName = computed(() => {
    const id = this.homePaysId();
    const fromRef = id ? this.pays().find(p => p.id === id)?.frenchLabel : null;
    if (fromRef) return fromRef;
    const m = this.mission();
    return m && m.employeeUserId === this.form().employeeUserId ? m.employeePaysName ?? '' : '';
  });

  protected readonly employeeOptions = computed<SelectOption[]>(() => {
    const options: SelectOption[] = this.employees().map(e => ({
      value: String(e.id),
      label: e.roleName ? `${e.fullName} — ${e.roleName}` : e.fullName,
    }));
    // Editing a mission whose employee is not in the caller's list: keep them selectable.
    const m = this.mission();
    if (m && !options.some(o => o.value === String(m.employeeUserId))) {
      options.unshift({ value: String(m.employeeUserId), label: m.employeeName ?? `#${m.employeeUserId}` });
    }
    return options;
  });

  protected readonly scopeOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    return MISSION_SCOPES.map(s => ({ value: s, label: this.translate.instant(`MISSIONS.SCOPE.${s}`) }));
  });

  protected readonly countryOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    const home = this.homePaysId();
    return [
      ...this.pays()
        .filter(p => p.id !== home && !!p.frenchLabel)
        .map(p => ({ value: String(p.id), label: p.frenchLabel as string }))
        .sort((a, b) => a.label.localeCompare(b.label)),
      { value: OTHER_COUNTRY, label: this.translate.instant('MISSIONS.FORM.COUNTRY_OTHER_OPTION') },
    ];
  });

  /**
   * ISO code the city suggestions are restricted to: the employee's pays for a national
   * mission, the chosen pays for an international one, none for « Autre pays » (free text).
   */
  protected readonly cityCountry = computed<string | null>(() => {
    const f = this.form();
    if (f.scope === 'INTERNATIONAL' && this.otherCountry()) return null;
    const id = f.scope === 'NATIONAL' ? this.homePaysId() : f.destinationPaysId;
    const iso = id ? this.pays().find(p => p.id === id)?.isoCode : null;
    return iso && /^[A-Za-z]{2}$/.test(iso) ? iso.toUpperCase() : null;
  });

  protected readonly selectedEmployee = computed(() =>
    this.form().employeeUserId ? [String(this.form().employeeUserId)] : []);

  protected readonly selectedCountry = computed(() => {
    if (this.otherCountry()) return [OTHER_COUNTRY];
    const id = this.form().destinationPaysId;
    return id ? [String(id)] : [];
  });

  /** Mirrors what the backend refuses, so the button never sends a request that comes back 400. */
  protected readonly isComplete = computed(() => {
    const f = this.form();
    const hasCountry = f.scope !== 'INTERNATIONAL'
      || (this.otherCountry() ? !!f.countryLabel?.trim() : !!f.destinationPaysId);
    return !!f.employeeUserId && !!f.title.trim() && !!f.startDate && !!f.endDate
        && !!f.city.trim() && hasCountry && f.endDate >= f.startDate;
  });

  protected patch(change: Partial<MissionPayload>): void {
    this.form.update(f => ({ ...f, ...change }));
  }

  /** National: the destination country is the employee's pays; the free text is dropped. */
  protected onScopeChange(values: string[]): void {
    const scope = (values[0] as MissionScope) ?? 'NATIONAL';
    if (scope === this.form().scope) return;
    this.otherCountry.set(false);
    // The city belonged to the previous destination: it is dropped with it.
    this.patch(scope === 'NATIONAL'
      ? { scope, countryLabel: null, destinationPaysId: this.homePaysIdFor(this.form().employeeUserId), city: '' }
      : { scope, countryLabel: null, destinationPaysId: null, city: '' });
  }

  protected onCountryChange(values: string[]): void {
    const raw = values[0] ?? '';
    // Only a REAL change of country empties the city (a re-emitted selection keeps it).
    const changed = raw === OTHER_COUNTRY
      ? !this.otherCountry()
      : this.otherCountry() || (raw ? Number(raw) : null) !== this.form().destinationPaysId;
    const city = changed ? { city: '' } : {};
    if (raw === OTHER_COUNTRY) {
      this.otherCountry.set(true);
      this.patch({ destinationPaysId: null, ...city });
    } else {
      this.otherCountry.set(false);
      this.patch({ destinationPaysId: raw ? Number(raw) : null, countryLabel: null, ...city });
    }
  }

  /**
   * 0 and not null when the selection is cleared: `employeeUserId` is non-nullable on the
   * payload, and 0 is the "nothing chosen" value `isComplete` rejects. A national mission
   * follows the employee's pays.
   */
  protected onEmployeeChange(values: string[]): void {
    const id = values[0] ? Number(values[0]) : 0;
    if (id === this.form().employeeUserId) return;
    if (this.form().scope !== 'NATIONAL') {
      this.patch({ employeeUserId: id });
      return;
    }
    // National: the destination follows the employee's pays; a city of another pays is dropped.
    const paysId = this.homePaysIdFor(id);
    const city = paysId !== this.form().destinationPaysId && this.form().destinationPaysId != null ? { city: '' } : {};
    this.patch({ employeeUserId: id, destinationPaysId: paysId, ...city });
  }

  private homePaysIdFor(employeeId: number): number | null {
    const row = this.employees().find(e => e.id === employeeId);
    if (row) return row.paysId;
    const m = this.mission();
    return m && m.employeeUserId === employeeId ? m.paysId : null;
  }

  protected asText(value: unknown): string | null {
    const text = typeof value === 'string' ? value.trim() : '';
    return text.length ? text : null;
  }
}

function emptyForm(): MissionPayload {
  return {
    employeeUserId: 0,
    title: '',
    details: null,
    startDate: '',
    endDate: '',
    scope: 'NATIONAL',
    destinationPaysId: null,
    countryLabel: null,
    city: '',
  };
}

function fromMission(m: Mission): MissionPayload {
  return {
    employeeUserId: m.employeeUserId,
    title: m.title,
    details: m.details,
    startDate: m.startDate,
    endDate: m.endDate,
    scope: m.scope,
    destinationPaysId: m.destinationPaysId,
    countryLabel: m.countryLabel,
    city: m.city,
  };
}
