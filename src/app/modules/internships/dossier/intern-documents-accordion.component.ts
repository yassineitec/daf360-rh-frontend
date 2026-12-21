import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AccordionCardComponent, ButtonComponent, StatusBadgeComponent } from '@khalilrebhiitec/daf360';

import { NotificationService } from '../../../core/notification.service';
import { ConfirmService } from '../../../core/confirm.service';
import { SectionCardComponent } from '../../../shared/detail/section-card.component';
import { InternshipService, openBlob } from '../internship.service';
import { InternDocument } from '../internship.model';
import { blobErrorMessage, errorMessage, formatSize, localeDateTime, localeOf } from '../internship-display';

/** One expected piece of the dossier (an active `INTERN_DOCUMENT_TYPE`). */
export interface InternDocType { typeId: number; label: string; }

/**
 * « Documents » tab of the intern dossier — same shape as the employee profile's Documents
 * tab (`rh-documents-section`): one accordion section per document TYPE, exclusive, with the
 * count (or « Manquante ») in the header so nothing has to be opened to see what is missing.
 * Inside: « Déposer » (the upload modal, type preset) and the files of that type — name,
 * internship (or « Dossier »), date, author, size; Consulter / Télécharger / Supprimer.
 *
 * Replaces the « Pièces du dossier » tiles + the documents table: the checklist IS the list of
 * sections. Documents of a type no longer active still get their section (never hidden).
 */
@Component({
  selector: 'rh-intern-documents-accordion',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SectionCardComponent, AccordionCardComponent, ButtonComponent, StatusBadgeComponent, TranslatePipe],
  host: { class: 'contents' },
  template: `
    <rh-section-card data-guide="documents"
      [title]="'INTERNSHIPS.DOSSIER.DOCUMENTS' | translate" icon="folder_open"
      tone="text-tertiary" accent="tertiary">

      <div sectionAction class="flex items-center gap-3">
        <span class="text-[11px] font-semibold" [class]="missing() ? 'text-warning' : 'text-success'">
          {{ 'INTERNSHIPS.DOSSIER.CHECKLIST_COUNT' | translate:{ done: done(), total: expectedCount() } }}
        </span>
      </div>

      <div class="flex flex-col gap-2">
        @for (t of sections(); track t.typeId) {
          <daf-accordion-card
            [options]="{ title: t.label, icon: rowsFor(t.typeId).length ? 'folder' : 'folder_off', variant: 'outlined', radius: 'lg' }"
            [open]="openType() === t.typeId"
            (openChange)="onToggle(t.typeId, $event)">

            <span headerAction class="flex items-center gap-2">
              @if (rowsFor(t.typeId).length) {
                <daf-badge [label]="rowsFor(t.typeId).length + ''"
                           [options]="{ variant: 'neutral', pill: true, size: 'sm' }" />
              } @else {
                <daf-badge [label]="'INTERNSHIPS.DOSSIER.PIECE_MISSING' | translate"
                           [options]="{ variant: 'warning', pill: true, size: 'sm' }" />
              }
            </span>

            <div class="flex flex-col gap-3">
              @if (manageable()) {
                <div>
                  <daf-button
                    [options]="{ variant: 'secondary', size: 'sm', iconStart: 'upload_file',
                                 label: ('INTERNSHIPS.DOSSIER.PIECE_UPLOAD' | translate) }"
                    (onClick)="upload.emit(t.typeId)" />
                </div>
              }

              @if (rowsFor(t.typeId).length) {
                <ul class="m-0 flex list-none flex-col gap-2 p-0">
                  @for (doc of rowsFor(t.typeId); track doc.id) {
                    <li class="flex flex-wrap items-center gap-3 rounded-lg border border-outline-variant px-3 py-2.5">
                      <span class="material-symbols-outlined shrink-0 text-[20px] text-on-surface-variant" aria-hidden="true">
                        {{ fileIcon(doc) }}
                      </span>

                      <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                        <div class="flex min-w-0 flex-wrap items-center gap-2">
                          <span class="truncate text-[13px] font-semibold text-on-surface" [attr.title]="doc.fileName">
                            {{ doc.fileName }}
                          </span>
                          <daf-badge
                            [label]="doc.internshipReference ?? ('INTERNSHIPS.DOCUMENTS.DOSSIER_LEVEL' | translate)"
                            [options]="{ variant: doc.internshipReference ? 'teal' : 'neutral', pill: true, size: 'sm' }" />
                        </div>
                        <div class="flex flex-wrap gap-3 text-[11px] text-outline">
                          @if (doc.uploadedAt) { <span>{{ dateTime(doc.uploadedAt) }}</span> }
                          @if (doc.uploadedByName) { <span>{{ doc.uploadedByName }}</span> }
                          <span>{{ size(doc.sizeBytes) }}</span>
                        </div>
                      </div>

                      <div class="flex shrink-0 items-center gap-1">
                        <daf-button
                          [options]="{ variant: 'ghost', size: 'sm', iconStart: 'open_in_new',
                                       title: ('INTERNSHIPS.DOCUMENTS.VIEW' | translate) }"
                          (onClick)="open(doc, false)" />
                        <daf-button
                          [options]="{ variant: 'ghost', size: 'sm', iconStart: 'download',
                                       title: ('INTERNSHIPS.DOCUMENTS.DOWNLOAD' | translate) }"
                          (onClick)="open(doc, true)" />
                        @if (canDelete()) {
                          <daf-button
                            [options]="{ variant: 'ghost', size: 'sm', iconStart: 'delete',
                                         title: ('INTERNSHIPS.DOCUMENTS.DELETE' | translate),
                                         disabled: busyId() === doc.id }"
                            (onClick)="remove(doc)" />
                        }
                      </div>
                    </li>
                  }
                </ul>
              } @else {
                <div class="flex flex-col items-center gap-2 py-4 text-center">
                  <span class="material-symbols-outlined text-[24px] text-outline">folder_off</span>
                  <p class="m-0 text-[12px] text-on-surface-variant">{{ 'INTERNSHIPS.DOCUMENTS.EMPTY' | translate }}</p>
                </div>
              }
            </div>
          </daf-accordion-card>
        }
      </div>
    </rh-section-card>
  `,
})
export class InternDocumentsAccordionComponent {
  private svc = inject(InternshipService);
  private translate = inject(TranslateService);
  private notify = inject(NotificationService);
  private confirm = inject(ConfirmService);

  /** The dossier's documents. */
  readonly documents = input<InternDocument[]>([]);
  /** Expected pieces, in order (active INTERN_DOCUMENT_TYPE values). */
  readonly types = input<InternDocType[]>([]);
  /** Upload allowed (manager, dossier not archived). */
  readonly manageable = input(false);
  /** Delete allowed (RH_DELETE_INTERN_DOCUMENTS, dossier not archived). */
  readonly canDelete = input(false);

  /** « Déposer » in a section: the host opens the upload modal with this type. */
  readonly upload = output<number>();
  /** A document was deleted (the host reloads). */
  readonly changed = output<InternDocument>();

  protected readonly busyId = signal<number | null>(null);
  private readonly openedType = signal<number | null>(null);
  private readonly touched = signal(false);
  private readonly locale = computed(() => localeOf(this.translate.currentLang()));

  /** Expected types, then any type only present on a document (inactive since) — never hidden. */
  protected readonly sections = computed<InternDocType[]>(() => {
    const out = [...this.types()];
    const known = new Set(out.map(t => t.typeId));
    for (const d of this.documents()) {
      if (known.has(d.typeId)) continue;
      known.add(d.typeId);
      out.push({ typeId: d.typeId, label: d.typeLabel ?? `#${d.typeId}` });
    }
    return out;
  });

  protected readonly expectedCount = computed(() => this.types().length);
  protected readonly done = computed(() => this.types().filter(t => this.rowsFor(t.typeId).length > 0).length);
  protected readonly missing = computed(() => this.expectedCount() - this.done());

  /** User's pick, else the first section with documents (an empty first type would hide them). */
  protected readonly openType = computed<number | null>(() => {
    if (this.touched()) return this.openedType();
    return this.sections().find(t => this.rowsFor(t.typeId).length > 0)?.typeId ?? null;
  });

  protected onToggle(typeId: number, open: boolean): void {
    this.touched.set(true);
    this.openedType.set(open ? typeId : null);
  }

  /** Newest first. */
  protected rowsFor(typeId: number): InternDocument[] {
    return this.documents()
      .filter(d => d.typeId === typeId)
      .sort((a, b) => (b.uploadedAt ?? '').localeCompare(a.uploadedAt ?? ''));
  }

  protected dateTime(iso: string): string {
    return localeDateTime(iso, this.locale());
  }

  protected size(bytes: number): string {
    return formatSize(bytes, this.locale());
  }

  protected fileIcon(d: InternDocument): string {
    const type = (d.contentType ?? '').toLowerCase();
    const name = d.fileName.toLowerCase();
    if (type.includes('pdf') || name.endsWith('.pdf')) return 'picture_as_pdf';
    if (type.startsWith('image/') || /\.(png|jpe?g)$/.test(name)) return 'image';
    return 'description';
  }

  protected open(d: InternDocument, download: boolean): void {
    const tab = download ? null : window.open('', '_blank');
    this.svc.documentBlob(d.id, download).subscribe({
      next: blob => openBlob(blob, d.fileName, tab, download),
      error: err => {
        tab?.close();
        void blobErrorMessage(err, this.translate).then(msg => this.notify.error(msg));
      },
    });
  }

  protected async remove(d: InternDocument): Promise<void> {
    if (this.busyId()) return;
    const t = (k: string) => this.translate.instant(k);
    const ok = await this.confirm.ask({
      title: t('INTERNSHIPS.DOCUMENTS.DELETE'),
      message: `${d.fileName}. ${t('INTERNSHIPS.DOCUMENTS.CONFIRM_DELETE')}`,
      confirmLabel: t('INTERNSHIPS.COMMON.YES'),
      cancelLabel: t('INTERNSHIPS.COMMON.NO'),
      icon: 'delete',
    });
    if (!ok || this.busyId()) return;
    this.busyId.set(d.id);
    this.svc.deleteDocument(d.id).subscribe({
      next: () => {
        this.busyId.set(null);
        this.notify.success(t('INTERNSHIPS.TOAST.DOC_DELETED'));
        this.changed.emit(d);
      },
      error: err => {
        this.busyId.set(null);
        this.notify.error(errorMessage(err, this.translate));
      },
    });
  }
}
