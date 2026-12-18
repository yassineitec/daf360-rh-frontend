import {
  ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ButtonComponent } from '@khalilrebhiitec/daf360';

import { DafModalComponent } from '../../../shared/daf-modal.component';
import { InternshipService } from '../internship.service';
import { InternDossier, Internship, InternshipPayload } from '../internship.model';
import { errorMessage, translateErrors } from '../internship-display';
import {
  cleanInternship, emptyInternship, fromInternship, internshipErrors, InternshipFieldsComponent,
} from './internship-fields.component';

/**
 * Block C in a modal: « Nouveau stage » for an existing intern (RG1, `POST
 * /interns/{id}/internships`) or « Modifier le stage » (`PUT /internships/{id}`). An
 * overlap with another internship of the intern comes back as a 409 shown here, with
 * what was typed kept. Emits the server's dossier.
 */
@Component({
  selector: 'rh-internship-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DafModalComponent, ButtonComponent, InternshipFieldsComponent, TranslatePipe],
  template: `
    <app-daf-modal
      [title]="(mode() === 'new' ? 'INTERNSHIPS.INTERNSHIP_MODAL.TITLE_NEW' : 'INTERNSHIPS.INTERNSHIP_MODAL.TITLE_EDIT') | translate:{ ref: internship()?.reference ?? '' }"
      [visible]="open()"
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
        <!-- Rendered only while open: its lists / supervisors are fetched for a real edit only. -->
        @if (open()) {
        <rh-internship-fields
          [value]="form()" [paysId]="dossier()?.paysId ?? null" [currency]="dossier()?.paysCurrency ?? null"
          [current]="mode() === 'edit' ? internship() : null"
          (valueChange)="form.set($event)" />
        }
      </div>
      <div slot="footer">
        <daf-button [options]="{ variant: 'secondary', label: ('INTERNSHIPS.COMMON.CANCEL' | translate) }" (onClick)="closed.emit()" />
        <daf-button
          [options]="{ variant: 'teal', iconStart: mode() === 'new' ? 'add' : 'save',
                       label: ((mode() === 'new' ? 'INTERNSHIPS.INTERNSHIP_MODAL.SUBMIT_NEW' : 'INTERNSHIPS.COMMON.SAVE') | translate),
                       loading: submitting(), disabled: submitting() }"
          (onClick)="submit()" />
      </div>
    </app-daf-modal>
  `,
})
export class InternshipModalComponent {
  private svc = inject(InternshipService);
  private translate = inject(TranslateService);

  readonly open = input(false);
  readonly mode = input<'new' | 'edit'>('new');
  readonly dossier = input<InternDossier | null>(null);
  /** The internship edited (mode `edit`). */
  readonly internship = input<Internship | null>(null);

  readonly closed = output<void>();
  readonly saved = output<InternDossier>();

  protected readonly form = signal<InternshipPayload>(emptyInternship());
  protected readonly submitting = signal(false);
  protected readonly error = signal<string | null>(null);
  private readonly tried = signal(false);

  constructor() {
    effect(() => {
      this.open();
      const s = this.internship();
      const mode = this.mode();
      untracked(() => {
        this.error.set(null);
        this.tried.set(false);
        this.submitting.set(false);
        this.form.set(mode === 'edit' && s ? fromInternship(s) : emptyInternship());
      });
    });
  }

  private readonly errors = computed(() => internshipErrors(this.form()));
  protected readonly shownErrors = computed(() => {
    this.translate.currentLang();
    return this.tried() ? translateErrors(this.errors(), (k, p) => this.translate.instant(k, p)) : [];
  });

  protected submit(): void {
    const d = this.dossier();
    this.tried.set(true);
    if (!d || this.errors().length || this.submitting()) return;
    const payload = cleanInternship(this.form());
    const s = this.internship();
    const call = this.mode() === 'edit' && s ? this.svc.updateInternship(s.id, payload) : this.svc.addInternship(d.id, payload);
    this.submitting.set(true);
    this.error.set(null);
    call.subscribe({
      next: saved => { this.submitting.set(false); this.saved.emit(saved); },
      error: err => { this.submitting.set(false); this.error.set(errorMessage(err, this.translate)); },
    });
  }
}
