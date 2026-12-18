import {
  ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ButtonComponent } from '@khalilrebhiitec/daf360';

import { DafModalComponent } from '../../../shared/daf-modal.component';
import { InternshipService } from '../internship.service';
import { InternDossier, InternIdentityPayload } from '../internship.model';
import { errorMessage, translateErrors } from '../internship-display';
import {
  cleanIdentity, emptyIdentity, identityErrors, InternIdentityFieldsComponent,
} from './intern-identity-fields.component';

/**
 * « Modifier le dossier » — blocks A + B of an existing intern (`PUT /interns/{id}`). The
 * country stays locked (design decision 5). Owns its request; emits the server's dossier.
 */
@Component({
  selector: 'rh-intern-edit-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DafModalComponent, ButtonComponent, InternIdentityFieldsComponent, TranslatePipe],
  template: `
    <app-daf-modal
      [title]="'INTERNSHIPS.EDIT.TITLE' | translate"
      [visible]="!!dossier()"
      size="lg"
      [hasFooter]="true"
      (closed)="closed.emit()">
      <div class="flex flex-col gap-5">
        @if (shownErrors().length) {
          <ul class="ml-1 flex list-inside list-disc flex-col gap-1 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
            @for (e of shownErrors(); track $index) { <li>{{ e }}</li> }
          </ul>
        }
        @if (error()) {
          <div class="flex items-center gap-2 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
            <span class="material-symbols-outlined text-[18px]">error</span>{{ error() }}
          </div>
        }
        @if (dossier()) {
        <rh-intern-identity-fields block="AB"
          [value]="form()" [paysLocked]="true" [paysLabel]="dossier()?.paysName ?? null"
          [currentSchoolName]="dossier()?.schoolName ?? null"
          [currentStudyLevelLabel]="dossier()?.studyLevelLabel ?? null"
          (valueChange)="form.set($event)" />
        }
      </div>
      <div slot="footer">
        <daf-button [options]="{ variant: 'secondary', label: ('INTERNSHIPS.COMMON.CANCEL' | translate) }" (onClick)="closed.emit()" />
        <daf-button
          [options]="{ variant: 'teal', iconStart: 'save', label: ('INTERNSHIPS.COMMON.SAVE' | translate),
                       loading: submitting(), disabled: submitting() }"
          (onClick)="submit()" />
      </div>
    </app-daf-modal>
  `,
})
export class InternEditModalComponent {
  private svc = inject(InternshipService);
  private translate = inject(TranslateService);

  /** The dossier edited; null = closed. */
  readonly dossier = input<InternDossier | null>(null);
  readonly closed = output<void>();
  readonly saved = output<InternDossier>();

  protected readonly form = signal<InternIdentityPayload>(emptyIdentity());
  protected readonly submitting = signal(false);
  protected readonly error = signal<string | null>(null);
  private readonly tried = signal(false);

  constructor() {
    effect(() => {
      const d = this.dossier();
      untracked(() => {
        this.error.set(null);
        this.tried.set(false);
        this.submitting.set(false);
        if (d) {
          this.form.set({
            paysId: d.paysId, lastName: d.lastName, firstName: d.firstName, phone: d.phone, email: d.email,
            idNumber: d.idNumber, birthDate: d.birthDate, address: d.address, schoolValueId: d.schoolValueId,
            schoolLabel: d.schoolLabel, specialty: d.specialty, studyLevelId: d.studyLevelId, academicYear: d.academicYear,
          });
        }
      });
    });
  }

  private readonly errors = computed(() => identityErrors(this.form(), false));
  protected readonly shownErrors = computed(() => {
    this.translate.currentLang();
    return this.tried() ? translateErrors(this.errors(), (k, p) => this.translate.instant(k, p)) : [];
  });

  protected submit(): void {
    const d = this.dossier();
    this.tried.set(true);
    if (!d || this.errors().length || this.submitting()) return;
    this.submitting.set(true);
    this.error.set(null);
    this.svc.updateIntern(d.id, cleanIdentity(this.form())).subscribe({
      next: saved => { this.submitting.set(false); this.saved.emit(saved); },
      error: err => { this.submitting.set(false); this.error.set(errorMessage(err, this.translate)); },
    });
  }
}
