import {
  Component, DestroyRef, computed, effect, inject, input, output, signal, untracked,
} from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { HttpErrorResponse } from '@angular/common/http';
import { Subscription, catchError, of } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  ButtonComponent, FileUploadComponent, FormFieldComponent, SelectComponent,
  type FormFieldOptions, type SelectOption, type UploadedFile,
} from '@khalilrebhiitec/daf360';

import { DafModalComponent } from '../../shared/daf-modal.component';
import { NotificationService } from '../../core/notification.service';
import { RefDataService } from '../../core/ref/ref-data.service';
import { UserStore } from '../../core/user.store';
import { RequestsService } from './requests.service';
import {
  EmployeeRequest, GeneratedDocument, RequestDecision, RequestFieldValue, employeeMessageOf, requestTypeName,
} from './models/request.model';
import { REQUESTS_ACCESS } from './requests-access';

export type DecisionMode = 'accept' | 'refuse';

const MAX_PDF_MB = 10;
const MAX_COMMENT = 500;

/**
 * Accept or refuse a request (V167) — opened by /rh/requests and by the request page.
 *
 * Accepting DOES the work: the profile is updated, the PDF generated or filed, the answer sent.
 * The window shows what will happen for this request, and stays open with the server's reason
 * when it could not be done (the request then stays open too).
 */
@Component({
  selector: 'app-request-decision-modal',
  standalone: true,
  imports: [
    DafModalComponent, ButtonComponent, FileUploadComponent, FormFieldComponent, SelectComponent, TranslatePipe,
  ],
  template: `
    <app-daf-modal
      [title]="(mode() === 'accept' ? 'REQUESTS.DECISION.ACCEPT_TITLE' : 'REQUESTS.DECISION.REFUSE_TITLE') | translate"
      [visible]="requestId() !== null"
      [hasFooter]="true"
      size="lg"
      (closed)="closed.emit()">

      @if (loading()) {
        <p class="m-0 py-8 text-center text-[13px] text-on-surface-variant">{{ 'REQUESTS.DECISION.LOADING' | translate }}</p>
      } @else if (req(); as r) {
        <div class="flex flex-col gap-5">

          <!-- Who asks for what: from the list, nothing else on screen says it. -->
          <div class="flex flex-col gap-1 rounded-xl bg-surface-container-low px-4 py-3">
            <span class="text-[14px] font-semibold text-on-surface">{{ r.employeeName }} · {{ typeLabel() }}</span>
            <p class="m-0 whitespace-pre-wrap text-[13px] text-on-surface-variant">{{ message() || ('REQUESTS.DETAIL.NO_COMMENT' | translate) }}</p>
          </div>

          @if (mode() === 'accept') {
            @if (stepNoteKey(); as key) {
              <div class="flex items-start gap-2 rounded-xl bg-info/10 px-4 py-3 text-[13px] text-on-surface">
                <span class="material-symbols-outlined text-[18px] text-info">how_to_reg</span>
                {{ key | translate }}
              </div>
            }

            @switch (r.acceptanceAction) {
              @case ('UPDATE_PROFILE') {
                @if (isPhoto()) {
                  <div class="flex flex-wrap items-center justify-center gap-8">
                    <div class="flex flex-col items-center gap-2">
                      <img [src]="'/api/hr/profiles/' + r.employeeProfileId + '/photo'" alt=""
                           class="h-32 w-32 rounded-full bg-surface-container object-cover object-top" />
                      <span class="text-[12px] font-semibold text-on-surface-variant">{{ 'REQUESTS.PHOTO.CURRENT' | translate }}</span>
                    </div>
                    <span class="material-symbols-outlined text-[28px] text-outline">arrow_forward</span>
                    <div class="flex flex-col items-center gap-2">
                      @if (photoUrl(); as url) {
                        <img [src]="url" alt="" class="h-32 w-32 rounded-full bg-surface-container object-cover object-top" />
                      } @else {
                        <span class="flex h-32 w-32 items-center justify-center rounded-full border-2 border-dashed border-outline-variant
                                     px-4 text-center text-[12px] text-outline">{{ 'REQUESTS.PHOTO.MISSING' | translate }}</span>
                      }
                      <span class="text-[12px] font-semibold text-on-surface-variant">{{ 'REQUESTS.PHOTO.PROPOSED' | translate }}</span>
                    </div>
                  </div>
                } @else {
                  @if (masked()) {
                    <div class="rounded-xl bg-danger/10 px-4 py-3 text-[13px] text-danger">{{ 'REQUESTS.DECISION.MASKED' | translate }}</div>
                  } @else if (!confirmOnly()) {
                    <p class="m-0 text-[13px] text-on-surface-variant">{{ 'REQUESTS.DECISION.FIELDS_HELP' | translate }}</p>
                  }
                  <div class="flex flex-col gap-4">
                    @for (f of fields(); track f.field) {
                      <div class="grid gap-3 rounded-xl border border-outline-variant/40 p-4 sm:grid-cols-2">
                        <div class="min-w-0">
                          <p class="m-0 text-[12px] font-semibold text-on-surface-variant">{{ 'REQUESTS.FIELDS.' + f.field | translate }}</p>
                          <p class="m-0 mt-1 text-[11px] text-outline">{{ 'REQUESTS.VALUES.CURRENT' | translate }}</p>
                          <p class="m-0 break-words text-[14px] text-on-surface">{{ f.current || '—' }}</p>
                          @if (f.requested) {
                            <p class="m-0 mt-2 text-[11px] text-outline">{{ 'REQUESTS.VALUES.REQUESTED' | translate }}</p>
                            <p class="m-0 break-words text-[14px] font-medium text-on-surface">{{ f.requested }}</p>
                          }
                        </div>
                        <div class="min-w-0">
                          @if (confirmOnly()) {
                            <p class="m-0 text-[11px] text-outline">{{ 'REQUESTS.VALUES.TO_APPLY' | translate }}</p>
                            <p class="m-0 break-words text-[14px] font-semibold text-teal">{{ f.applied || ('REQUESTS.VALUES.UNCHANGED' | translate) }}</p>
                          } @else if (!f.masked) {
                            @if (f.field === 'bank') {
                              <daf-select
                                [options]="bankOptions()"
                                [selected]="values()[f.field] ? [values()[f.field]] : []"
                                [config]="{ label: ('REQUESTS.VALUES.NEW' | translate), searchable: true, fullWidth: true,
                                            hint: (bankOptions().length ? 'REQUESTS.DECISION.BLANK_HINT' : 'REQUESTS.DECISION.NO_BANK') | translate }"
                                (selectedChange)="setValue(f.field, $event[0])" />
                            } @else {
                              <daf-form-field
                                [options]="fieldOptions(f)"
                                [value]="values()[f.field] || ''"
                                (valueChange)="setValue(f.field, $event)" />
                            }
                          }
                        </div>
                      </div>
                    }
                  </div>
                }
              }

              @case ('PROVIDE_DOCUMENT') {
                @if (!last()) {
                  <p class="m-0 text-[13px] text-on-surface-variant">{{ 'REQUESTS.DECISION.DOC_AT_SECOND' | translate }}</p>
                } @else {
                  @if (canUseApp()) {
                    <daf-select
                      [options]="docModeOptions()"
                      [selected]="[docMode()]"
                      [config]="{ label: ('REQUESTS.DECISION.DOC_MODE' | translate), fullWidth: true }"
                      (selectedChange)="docMode.set($event[0] === 'upload' ? 'upload' : 'app')" />
                  } @else {
                    <p class="m-0 text-[13px] text-on-surface-variant">{{ 'REQUESTS.DECISION.DOC_UPLOAD_ONLY' | translate }}</p>
                  }
                  @if (docMode() === 'app' && canUseApp()) {
                    <div class="flex flex-wrap items-end gap-3">
                      @if (!existingDoc() && langOptions().length > 1) {
                        <div class="min-w-[180px] flex-1">
                          <daf-select
                            [options]="langOptions()"
                            [selected]="[lang()]"
                            [config]="{ label: ('REQUESTS.DECISION.DOC_LANG' | translate), fullWidth: true }"
                            (selectedChange)="setLang($event[0])" />
                        </div>
                      }
                      @if (existingDoc() || hasDesk()) {
                        <daf-button
                          [options]="{ variant: 'secondary', iconStart: 'visibility', loading: previewing(), disabled: previewing(),
                                       label: ('REQUESTS.DECISION.PREVIEW' | translate) }"
                          (onClick)="preview()" />
                      }
                    </div>
                    @if (previewUrl(); as src) {
                      <iframe class="h-[55vh] w-full rounded-xl border border-outline-variant/40" [src]="src"
                              [title]="'REQUESTS.DECISION.PREVIEW' | translate"></iframe>
                    }
                  } @else {
                    <daf-file-upload [files]="files()" (filesChange)="files.set($event)" [config]="uploadConfig(true)" />
                  }
                }
              }

              @default {
                <p class="m-0 text-[13px] text-on-surface-variant">{{ 'REQUESTS.DECISION.REPLY_HELP' | translate }}</p>
                @if (last()) {
                  <daf-file-upload [files]="files()" (filesChange)="files.set($event)" [config]="uploadConfig(false)" />
                }
              }
            }
          } @else {
            <p class="m-0 text-[13px] text-on-surface-variant">{{ 'REQUESTS.DECISION.REFUSE_HELP' | translate }}</p>
          }

          <daf-form-field
            [options]="commentOptions()"
            [value]="comment()"
            (valueChange)="comment.set(text($event))" />
        </div>
      }

      @if (error()) {
        <div class="mt-4 flex items-center gap-2 rounded-xl bg-danger/10 px-4 py-3 text-[13px] text-danger" role="alert">
          <span class="material-symbols-outlined text-[18px]">error</span>
          {{ error() }}
        </div>
      }

      <div slot="footer">
        <daf-button
          [options]="{ variant: 'secondary', label: ('REQUESTS.DECISION.CANCEL' | translate) }"
          (onClick)="closed.emit()" />
        <daf-button
          [options]="{
            variant: mode() === 'accept' ? 'teal' : 'danger',
            iconStart: mode() === 'accept' ? 'check_circle' : 'cancel',
            label: (submitKey() | translate),
            loading: saving(), disabled: saving() || !canSubmit()
          }"
          (onClick)="submit()" />
      </div>
    </app-daf-modal>
  `,
})
export class RequestDecisionModalComponent {
  /** The request to decide on; null = closed. */
  readonly requestId = input<number | null>(null);
  readonly mode      = input<DecisionMode>('accept');

  readonly closed  = output<void>();
  /** The decision is saved; the request as it is now. */
  readonly decided = output<EmployeeRequest>();

  private readonly svc       = inject(RequestsService);
  private readonly refData   = inject(RefDataService);
  private readonly userStore = inject(UserStore);
  private readonly notify    = inject(NotificationService);
  private readonly translate = inject(TranslateService);
  private readonly sanitizer = inject(DomSanitizer);

  readonly req     = signal<EmployeeRequest | null>(null);
  readonly loading = signal(false);
  readonly saving  = signal(false);
  readonly error   = signal<string | null>(null);

  readonly comment = signal('');
  /** Typed values by field code; the bank by its id. */
  readonly values  = signal<Record<string, string>>({});
  readonly files   = signal<UploadedFile[]>([]);
  readonly docMode = signal<'app' | 'upload'>('app');
  readonly lang    = signal<'fr' | 'en'>('fr');
  readonly previewing  = signal(false);
  readonly existingDoc = signal<GeneratedDocument | null>(null);
  readonly bankOptions = signal<SelectOption[]>([]);
  readonly photoUrl    = signal<string | null>(null);
  private readonly pdfUrl = signal<string | null>(null);
  readonly previewUrl = computed<SafeResourceUrl | null>(() => {
    const url = this.pdfUrl();
    return url ? this.sanitizer.bypassSecurityTrustResourceUrl(url + '#view=FitH') : null;
  });

  /** Bumped at each opening: an answer meant for a previous request is dropped. */
  private seq = 0;
  private previewSub?: Subscription;

  constructor() {
    effect(() => {
      const id = this.requestId();
      this.mode();
      untracked(() => (id === null ? this.release() : this.open(id)));
    });
    inject(DestroyRef).onDestroy(() => { this.seq++; this.release(); });
  }

  // ── What this request needs ────────────────────────────────────────────────

  readonly fields = computed(() => this.req()?.fields ?? []);
  /** Not the first of two approvals: accepting closes the request. */
  readonly last = computed(() => {
    const r = this.req();
    return r?.approvalLevel !== 'L2' || r.status === 'PENDING_L2';
  });
  /** Second approval of values the first one checked: read, not retyped. */
  readonly confirmOnly = computed(() =>
    this.req()?.status === 'PENDING_L2' && this.fields().some(f => f.applied !== null && f.applied !== undefined));
  readonly masked  = computed(() => this.fields().some(f => f.masked));
  readonly isPhoto = computed(() => !!this.req()?.attachmentUrl?.startsWith('pending-photo:'));
  /** The application has the document already, or can produce it. */
  readonly canUseApp = computed(() => !!this.existingDoc() || !!this.req()?.canGenerateDocument);
  readonly hasDesk   = computed(() => this.userStore.hasPermission(REQUESTS_ACCESS.HR_DESK));
  private readonly file = computed(() => this.files().find(f => !f.error)?.file ?? null);

  readonly message = computed(() => {
    const r = this.req();
    return r ? employeeMessageOf(r) : null;
  });

  readonly typeLabel = computed(() => {
    const r = this.req();
    return r ? requestTypeName(r, this.translate.currentLang()) ?? '' : '';
  });

  readonly stepNoteKey = computed(() => {
    if (this.req()?.approvalLevel !== 'L2') return null;
    return this.last() ? 'REQUESTS.DECISION.SECOND_STEP' : 'REQUESTS.DECISION.FIRST_STEP';
  });

  readonly submitKey = computed(() => {
    if (this.mode() === 'refuse') return 'REQUESTS.DECISION.SUBMIT_REFUSE';
    if (!this.last()) return 'REQUESTS.DECISION.SUBMIT_FIRST';
    return this.req()?.acceptanceAction === 'UPDATE_PROFILE'
      ? 'REQUESTS.DECISION.SUBMIT_APPLY' : 'REQUESTS.DECISION.SUBMIT_ACCEPT';
  });

  /** A refusal needs its reason; an answered request, its answer. */
  private readonly commentRequired = computed(() =>
    this.mode() === 'refuse' || (this.req()?.acceptanceAction ?? 'REPLY') === 'REPLY');

  readonly commentOptions = computed<FormFieldOptions>(() => {
    this.translate.currentLang();
    const kind = this.mode() === 'refuse' ? 'REASON' : this.commentRequired() ? 'ANSWER' : 'COMMENT';
    return {
      type: 'textarea', rows: 3, fullWidth: true, maxLength: MAX_COMMENT, required: this.commentRequired(),
      label:       this.translate.instant(`REQUESTS.DECISION.${kind}`),
      placeholder: this.translate.instant(`REQUESTS.DECISION.${kind}_PH`),
    };
  });

  readonly docModeOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    return [
      { value: 'app', label: this.translate.instant(
        this.existingDoc() ? 'REQUESTS.DECISION.DOC_EXISTING' : 'REQUESTS.DECISION.DOC_GENERATE') },
      { value: 'upload', label: this.translate.instant('REQUESTS.DECISION.DOC_UPLOAD') },
    ];
  });

  /** English is offered only when the country has an English template: otherwise the PDF comes out in French. */
  readonly langOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    return (this.req()?.documentLanguages ?? ['fr']).map(l => ({ value: l, label: this.translate.instant('REQUESTS.DECISION.LANG_' + l) }));
  });

  readonly canSubmit = computed(() => {
    const r = this.req();
    if (!r || this.loading()) return false;
    if (this.commentRequired() && !this.comment().trim()) return false;
    if (this.mode() === 'refuse') return true;
    if (r.acceptanceAction === 'UPDATE_PROFILE') {
      if (this.isPhoto()) return !!this.photoUrl();
      if (this.confirmOnly()) return true;
      return !this.masked() && Object.values(this.values()).some(v => v.trim());
    }
    if (r.acceptanceAction === 'PROVIDE_DOCUMENT' && this.last()) {
      return (this.docMode() === 'app' && this.canUseApp()) || !!this.file();
    }
    return true;
  });

  fieldOptions(f: RequestFieldValue): FormFieldOptions {
    this.translate.currentLang();
    return {
      type: f.field === 'personalAddress' ? 'textarea' : 'text',
      rows: 3, fullWidth: true, maxLength: f.maxLength,
      label: this.translate.instant('REQUESTS.VALUES.NEW'),
      hint:  this.translate.instant('REQUESTS.DECISION.BLANK_HINT'),
    };
  }

  uploadConfig(required: boolean) {
    this.translate.currentLang();
    return {
      label: this.translate.instant(required ? 'REQUESTS.DECISION.FILE' : 'REQUESTS.DECISION.FILE_OPTIONAL'),
      accept: '.pdf', maxSizeMb: MAX_PDF_MB, required,
      locale: this.translate.currentLang() === 'en' ? 'en-US' : 'fr-FR',
    };
  }

  setValue(field: string, value: string | number | null | undefined): void {
    this.values.update(v => ({ ...v, [field]: this.text(value) }));
  }

  setLang(value: string | undefined): void {
    this.lang.set(value === 'en' ? 'en' : 'fr');
    this.clearPreview();
  }

  protected text(v: string | number | null | undefined): string {
    return v == null ? '' : String(v);
  }

  // ── Opening ────────────────────────────────────────────────────────────────

  private open(id: number): void {
    const seq = ++this.seq;
    this.release();
    this.req.set(null);
    this.error.set(null);
    this.saving.set(false);
    this.comment.set('');
    this.values.set({});
    this.files.set([]);
    this.docMode.set('app');
    this.lang.set('fr');
    this.existingDoc.set(null);
    this.bankOptions.set([]);
    this.loading.set(true);
    // Always read again: the list carries no values, and a colleague may have decided meanwhile.
    this.svc.getRequest(id).subscribe({
      next: r => {
        if (seq !== this.seq) return;
        this.req.set(r);
        this.loading.set(false);
        if (this.mode() === 'accept') this.prepare(r, seq);
      },
      error: err => {
        if (seq !== this.seq) return;
        this.loading.set(false);
        void this.fail(err, seq);
      },
    });
  }

  private prepare(r: EmployeeRequest, seq: number): void {
    const asked: Record<string, string> = {};
    for (const f of r.fields ?? []) {
      const v = f.field === 'bank' ? f.requestedRef : f.requested;
      if (v && !f.masked) asked[f.field] = v;
    }
    this.values.set(asked);

    if (r.fields?.some(f => f.field === 'bank')) {
      this.refData.getBanks(r.paysId).subscribe(list => {
        if (seq !== this.seq) return;
        const en = this.translate.currentLang() === 'en';
        this.bankOptions.set(list.map(b => ({ value: String(b.id), label: (en && b.labelEn) || b.labelFr })));
      });
    }
    if (this.isPhoto()) {
      this.svc.pendingPhoto(r.id).pipe(catchError(() => of(null))).subscribe(b => {
        if (seq === this.seq && b) this.photoUrl.set(URL.createObjectURL(b));
      });
    }
    if (r.acceptanceAction === 'PROVIDE_DOCUMENT') {
      this.svc.listDocuments(r.id).pipe(catchError(() => of([] as GeneratedDocument[]))).subscribe(docs => {
        if (seq === this.seq) this.existingDoc.set(docs[0] ?? null);
      });
    }
  }

  // ── Document ───────────────────────────────────────────────────────────────

  preview(): void {
    const r = this.req();
    if (!r || this.previewing()) return;
    const seq = this.seq;
    const doc = this.existingDoc();
    this.clearPreview();
    this.error.set(null);
    this.previewing.set(true);
    this.previewSub = (doc ? this.svc.documentFile(r.id, doc.id) : this.svc.previewDocument(r.id, this.lang())).subscribe({
      next: blob => {
        this.previewing.set(false);
        this.pdfUrl.set(URL.createObjectURL(new Blob([blob], { type: 'application/pdf' })));
      },
      error: err => { this.previewing.set(false); void this.fail(err, seq); },
    });
  }

  private clearPreview(): void {
    this.previewSub?.unsubscribe();
    this.previewing.set(false);
    const url = this.pdfUrl();
    if (url) URL.revokeObjectURL(url);
    this.pdfUrl.set(null);
  }

  private release(): void {
    this.clearPreview();
    const url = this.photoUrl();
    if (url) URL.revokeObjectURL(url);
    this.photoUrl.set(null);
  }

  // ── Decision ───────────────────────────────────────────────────────────────

  submit(): void {
    const r = this.req();
    if (!r || this.saving() || !this.canSubmit()) return;
    const seq = this.seq;
    const accept = this.mode() === 'accept';
    const body: RequestDecision = { decision: accept ? 'APPROVED' : 'REJECTED' };
    const comment = this.comment().trim();
    if (comment) body.comment = comment;

    let file: File | null = null;
    if (accept) {
      if (r.acceptanceAction === 'UPDATE_PROFILE') {
        if (!this.isPhoto() && !this.confirmOnly()) {
          body.changes = Object.fromEntries(Object.entries(this.values()).filter(([, v]) => v.trim()));
        }
      } else if (this.last()) {
        const fromApp = r.acceptanceAction === 'PROVIDE_DOCUMENT' && this.docMode() === 'app' && this.canUseApp();
        if (fromApp) body.lang = this.lang();
        else file = this.file();
      }
    }

    this.saving.set(true);
    this.error.set(null);
    this.svc.processRequest(r.id, body, file).subscribe({
      next: updated => {
        this.notify.success(this.translate.instant('REQUESTS.DECISION.DONE_' + updated.status));
        this.decided.emit(updated);
        if (seq !== this.seq) return;
        this.saving.set(false);
        this.closed.emit();
      },
      error: err => {
        if (seq !== this.seq) return;
        this.saving.set(false);
        void this.fail(err, seq);
      },
    });
  }

  /** The server's own reason (ProblemDetail.detail) — inside a Blob when a file was asked for. */
  private async fail(err: HttpErrorResponse, seq: number): Promise<void> {
    let body = err?.error;
    if (body instanceof Blob) {
      try { body = JSON.parse(await body.text()); } catch { body = null; }
    }
    if (seq !== this.seq) return;
    this.error.set(body?.detail ?? this.translate.instant('REQUESTS.DETAIL.ERROR_PROCESSING'));
  }
}
