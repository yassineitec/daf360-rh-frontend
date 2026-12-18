import {
  ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, input, output, signal, untracked, viewChild,
} from '@angular/core';
import { catchError, of, Subscription } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ButtonComponent, SelectComponent } from '@khalilrebhiitec/daf360';
import type { SelectOption } from '@khalilrebhiitec/daf360';

import { DafModalComponent } from '../../../shared/daf-modal.component';
import { ConfigurableListService } from '../../../core/lists/configurable-list.service';
import { ListValue } from '../../../core/lists/configurable-list.model';
import { InternshipService } from '../internship.service';
import { InternDocument, InternListRow, Internship } from '../internship.model';
import {
  acceptedDocument, DOCUMENT_ACCEPT, DOCUMENT_MAX_BYTES, errorMessage, formatSize, fullName, localeOf,
} from '../internship-display';

/**
 * « Ajouter un document » (§4.3, RG7: always attached to a dossier). With `intern` set the
 * dossier is fixed (dossier page); without it the intern is chosen among the non-archived
 * ones (« Documents et conventions »). Optional internship, mandatory type and file
 * (pdf/jpg/png/doc/docx, 10 Mo — refused here with the server's own wording).
 */
@Component({
  selector: 'rh-document-upload-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DafModalComponent, ButtonComponent, SelectComponent, TranslatePipe],
  template: `
    <app-daf-modal
      [title]="'INTERNSHIPS.DOCUMENTS.UPLOAD_TITLE' | translate"
      [visible]="open()"
      [hasFooter]="true"
      (closed)="closed.emit()">
      <div class="flex flex-col gap-5">
        @if (error()) {
          <div class="flex items-center gap-2 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
            <span class="material-symbols-outlined text-[18px]">error</span>{{ error() }}
          </div>
        }

        @if (intern(); as fixed) {
          <div class="flex flex-col gap-1 rounded-xl bg-surface-container-low px-4 py-3">
            <span class="text-label-caps text-outline">{{ 'INTERNSHIPS.DOCUMENTS.INTERN' | translate }}</span>
            <span class="text-body-md font-semibold text-on-surface">{{ fixed.label }}</span>
          </div>
        } @else {
          <daf-select
            [options]="internOptions()"
            [config]="{ label: ('INTERNSHIPS.DOCUMENTS.INTERN' | translate), placeholder: ('INTERNSHIPS.COMMON.SELECT' | translate),
                        searchable: true, required: true }"
            [selected]="internId() ? ['' + internId()] : []"
            (selectedChange)="onIntern($event)" />
        }

        <daf-select
          [options]="internshipOptions()"
          [config]="{ label: ('INTERNSHIPS.DOCUMENTS.INTERNSHIP' | translate), placeholder: ('INTERNSHIPS.DOCUMENTS.INTERNSHIP_NONE' | translate),
                      disabled: !internId() }"
          [selected]="[internshipId() ? '' + internshipId() : '']"
          (selectedChange)="internshipId.set($event[0] ? +$event[0] : null)" />

        <daf-select
          [options]="typeOptions()"
          [config]="{ label: ('INTERNSHIPS.DOCUMENTS.TYPE' | translate), placeholder: ('INTERNSHIPS.COMMON.SELECT' | translate), required: true }"
          [selected]="typeId() ? ['' + typeId()] : []"
          (selectedChange)="typeId.set($event[0] ? +$event[0] : null)" />

        <div class="flex flex-col gap-2">
          <span class="text-label-md font-semibold text-on-surface">{{ 'INTERNSHIPS.DOCUMENTS.FILE' | translate }} *</span>
          <input #fileInput type="file" class="hidden" [accept]="accept" [attr.aria-label]="'INTERNSHIPS.DOCUMENTS.FILE' | translate"
                 (change)="onFile($event)" />
          <div class="flex flex-wrap items-center gap-3">
            <daf-button [options]="{ variant: 'secondary', size: 'sm', iconStart: 'attach_file', label: ('INTERNSHIPS.DOCUMENTS.CHOOSE_FILE' | translate) }"
              (onClick)="fileInput.click()" />
            @if (file(); as f) {
              <span class="text-body-sm text-on-surface">{{ f.name }} · {{ size(f.size) }}</span>
            }
          </div>
          <span class="text-body-sm" [class.text-danger]="!!fileError()" [class.text-on-surface-variant]="!fileError()">
            {{ fileError() || ('INTERNSHIPS.DOCUMENTS.FILE_HINT' | translate) }}
          </span>
        </div>
      </div>

      <div slot="footer">
        <daf-button [options]="{ variant: 'secondary', label: ('INTERNSHIPS.COMMON.CANCEL' | translate) }" (onClick)="closed.emit()" />
        <daf-button
          [options]="{ variant: 'teal', iconStart: 'upload_file', label: ('INTERNSHIPS.DOCUMENTS.UPLOAD' | translate),
                       loading: submitting(), disabled: submitting() || !canSubmit() }"
          (onClick)="submit()" />
      </div>
    </app-daf-modal>
  `,
})
export class DocumentUploadModalComponent {
  private svc = inject(InternshipService);
  private lists = inject(ConfigurableListService);
  private translate = inject(TranslateService);

  readonly open = input(false);
  /** Fixed dossier; null = the intern is chosen in the modal. */
  readonly intern = input<{ id: number; label: string } | null>(null);
  /** Internships of the fixed dossier (avoids a refetch). */
  readonly internships = input<Internship[]>([]);

  readonly closed = output<void>();
  readonly done = output<InternDocument>();

  private readonly fileInput = viewChild<ElementRef<HTMLInputElement>>('fileInput');
  protected readonly accept = DOCUMENT_ACCEPT;

  protected readonly interns = signal<InternListRow[]>([]);
  protected readonly types = signal<ListValue[]>([]);
  private readonly chosenInternships = signal<Internship[]>([]);
  protected readonly internId = signal<number | null>(null);
  protected readonly internshipId = signal<number | null>(null);
  protected readonly typeId = signal<number | null>(null);
  protected readonly file = signal<File | null>(null);
  protected readonly fileError = signal('');
  protected readonly submitting = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    effect(() => {
      const open = this.open();
      const fixed = this.intern();
      untracked(() => {
        if (!open) return;
        this.error.set(null);
        this.submitting.set(false);
        this.file.set(null);
        this.fileError.set('');
        this.typeId.set(null);
        this.internshipId.set(null);
        this.internId.set(fixed?.id ?? null);
        this.chosenInternships.set([]);
        const input = this.fileInput()?.nativeElement;
        if (input) input.value = '';
        if (!this.types().length) {
          this.lists.getListValues('INTERN_DOCUMENT_TYPE').pipe(catchError(() => of([] as ListValue[])))
            .subscribe(v => this.types.set(v));
        }
        if (!fixed) {
          this.svc.list({ archived: false }).pipe(catchError(() => of([] as InternListRow[])))
            .subscribe(v => this.interns.set(v));
        }
      });
    });
  }

  private readonly locale = computed(() => localeOf(this.translate.currentLang()));
  protected size(bytes: number): string { return formatSize(bytes, this.locale()); }

  protected readonly internOptions = computed<SelectOption[]>(() =>
    this.interns().map(r => ({ value: String(r.internId), label: `${r.matricule} — ${fullName(r.firstName, r.lastName)}` })));

  protected readonly internshipOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    const list = this.intern() ? this.internships() : this.chosenInternships();
    return [
      { value: '', label: this.translate.instant('INTERNSHIPS.DOCUMENTS.INTERNSHIP_NONE') },
      ...list.map(s => ({ value: String(s.id), label: `${s.reference} — ${s.typeLabel ?? ''} ${s.subject}`.trim() })),
    ];
  });

  protected readonly typeOptions = computed<SelectOption[]>(() => {
    const en = this.translate.currentLang() === 'en';
    return this.types().map(v => ({ value: String(v.id), label: en ? (v.labelEn || v.labelFr) : (v.labelFr || v.labelEn) }));
  });

  protected readonly canSubmit = computed(() => !!this.internId() && !!this.typeId() && !!this.file() && !this.fileError());

  private internSub?: Subscription;

  /** A newer pick cancels the previous intern's request (its internships never land late). */
  protected onIntern(values: string[]): void {
    const id = values[0] ? Number(values[0]) : null;
    this.internId.set(id);
    this.internshipId.set(null);
    this.chosenInternships.set([]);
    this.internSub?.unsubscribe();
    if (id) {
      this.internSub = this.svc.get(id).subscribe({
        next: d => this.chosenInternships.set(d.internships),
        error: err => this.error.set(errorMessage(err, this.translate)),
      });
    }
  }

  protected onFile(event: Event): void {
    const f = (event.target as HTMLInputElement).files?.[0] ?? null;
    this.file.set(f);
    if (!f) { this.fileError.set(''); return; }
    if (f.size > DOCUMENT_MAX_BYTES) this.fileError.set(this.translate.instant('INTERNSHIPS.DOCUMENTS.TOO_BIG'));
    else if (!acceptedDocument(f.name)) this.fileError.set(this.translate.instant('INTERNSHIPS.DOCUMENTS.BAD_TYPE'));
    else this.fileError.set('');
  }

  protected submit(): void {
    const internId = this.internId();
    const typeId = this.typeId();
    const file = this.file();
    if (!internId || !typeId || !file || this.submitting() || this.fileError()) return;
    this.submitting.set(true);
    this.error.set(null);
    this.svc.upload(internId, file, typeId, this.internshipId()).subscribe({
      next: doc => { this.submitting.set(false); this.done.emit(doc); },
      error: err => { this.submitting.set(false); this.error.set(errorMessage(err, this.translate)); },
    });
  }
}
