import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ButtonComponent, SkeletonComponent } from '@khalilrebhiitec/daf360';

import { UserStore } from '../../../core/user.store';
import { NotificationService } from '../../../core/notification.service';
import { InternshipService, openBlob } from '../internship.service';
import { InternDocument } from '../internship.model';
import { INTERN_PERMS } from '../internship-access';
import { blobErrorMessage, dossierLink, errorMessage, formatSize, localeDateTime, localeOf } from '../internship-display';

/**
 * Documents table shared by the dossier (« Documents » section) and the « Documents et
 * conventions » screen: type, file, internship (or « Dossier »), size, added by / on.
 * Actions: Consulter (inline, new tab), Télécharger, Supprimer — the latter only with
 * RH_DELETE_INTERN_DOCUMENTS and never on an archived dossier, after an inline
 * confirmation. Files are fetched through HttpClient (the token travels with them).
 */
@Component({
  selector: 'rh-intern-documents-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonComponent, SkeletonComponent, RouterLink, TranslatePipe],
  template: `
    @if (loading()) {
      <daf-skeleton variant="block" radius="xl" width="100%" height="160px" />
    } @else if (!documents().length) {
      <div class="flex flex-col items-center gap-2 rounded-xl border border-dashed border-outline-variant/50 px-6 py-10
                  text-center text-on-surface-variant">
        <span class="material-symbols-outlined text-[36px] text-outline-variant">folder_open</span>
        <p class="text-body-md">{{ emptyMessage() || ('INTERNSHIPS.DOCUMENTS.EMPTY' | translate) }}</p>
      </div>
    } @else {
      <div class="overflow-x-auto rounded-xl border border-outline-variant/40">
        <table class="w-full min-w-[720px] text-left text-body-sm">
          <thead class="bg-surface-container-low text-label-caps text-outline">
            <tr>
              @if (showIntern()) { <th class="px-3 py-2">{{ 'INTERNSHIPS.DOCUMENTS.COL_INTERN' | translate }}</th> }
              <th class="px-3 py-2">{{ 'INTERNSHIPS.DOCUMENTS.COL_TYPE' | translate }}</th>
              <th class="px-3 py-2">{{ 'INTERNSHIPS.DOCUMENTS.COL_FILE' | translate }}</th>
              <th class="px-3 py-2">{{ 'INTERNSHIPS.DOCUMENTS.COL_INTERNSHIP' | translate }}</th>
              <th class="px-3 py-2 text-right">{{ 'INTERNSHIPS.DOCUMENTS.COL_SIZE' | translate }}</th>
              <th class="px-3 py-2">{{ 'INTERNSHIPS.DOCUMENTS.COL_BY' | translate }}</th>
              <th class="px-3 py-2 text-right">{{ 'INTERNSHIPS.COMMON.ACTIONS' | translate }}</th>
            </tr>
          </thead>
          <tbody>
            @for (d of documents(); track d.id) {
              <tr class="border-t border-outline-variant/30 align-middle hover:bg-surface-container-low/60">
                @if (showIntern()) {
                  <td class="px-3 py-2">
                    <a class="font-semibold text-primary hover:underline" [routerLink]="dossierLink(d.internId)">{{ d.internName }}</a>
                    <div class="text-outline">{{ d.internMatricule }}</div>
                  </td>
                }
                <td class="px-3 py-2 text-on-surface">{{ d.typeLabel ?? '—' }}</td>
                <td class="max-w-[260px] truncate px-3 py-2 text-on-surface" [attr.title]="d.fileName">
                  <span class="material-symbols-outlined mr-1 align-middle text-[16px] text-outline">description</span>{{ d.fileName }}
                </td>
                <td class="px-3 py-2 text-on-surface-variant">{{ d.internshipReference ?? ('INTERNSHIPS.DOCUMENTS.DOSSIER_LEVEL' | translate) }}</td>
                <td class="px-3 py-2 text-right text-on-surface-variant">{{ size(d.sizeBytes) }}</td>
                <td class="px-3 py-2 text-on-surface-variant">
                  {{ d.uploadedByName ?? '—' }}<div class="text-outline">{{ dateTime(d.uploadedAt) }}</div>
                </td>
                <td class="px-3 py-2">
                  @if (confirmingId() === d.id) {
                    <div class="flex flex-wrap items-center justify-end gap-2">
                      <span class="font-semibold text-on-surface">{{ 'INTERNSHIPS.DOCUMENTS.CONFIRM_DELETE' | translate }}</span>
                      <daf-button [options]="{ variant: 'danger', size: 'xs', label: ('INTERNSHIPS.COMMON.YES' | translate), loading: busyId() === d.id }"
                        (onClick)="remove(d)" />
                      <daf-button [options]="{ variant: 'secondary', size: 'xs', label: ('INTERNSHIPS.COMMON.NO' | translate), disabled: busyId() === d.id }"
                        (onClick)="confirmingId.set(null)" />
                    </div>
                  } @else {
                    <div class="flex items-center justify-end gap-1">
                      <daf-button [options]="{ variant: 'ghost', size: 'xs', iconStart: 'visibility', title: ('INTERNSHIPS.DOCUMENTS.VIEW' | translate), ariaLabel: ('INTERNSHIPS.DOCUMENTS.VIEW' | translate) }" (onClick)="open(d, false)" />
                      <daf-button [options]="{ variant: 'ghost', size: 'xs', iconStart: 'download', title: ('INTERNSHIPS.DOCUMENTS.DOWNLOAD' | translate), ariaLabel: ('INTERNSHIPS.DOCUMENTS.DOWNLOAD' | translate) }" (onClick)="open(d, true)" />
                      @if (deletable(d)) {
                        <daf-button [options]="{ variant: 'ghost', size: 'xs', iconStart: 'delete', title: ('INTERNSHIPS.DOCUMENTS.DELETE' | translate), ariaLabel: ('INTERNSHIPS.DOCUMENTS.DELETE' | translate) }"
                          class="text-danger" (onClick)="confirmingId.set(d.id)" />
                      }
                    </div>
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
})
export class InternDocumentsPanelComponent {
  private svc = inject(InternshipService);
  private userStore = inject(UserStore);
  private translate = inject(TranslateService);
  private notify = inject(NotificationService);

  readonly documents = input<InternDocument[]>([]);
  readonly loading = input(false);
  readonly emptyMessage = input('');
  /** « Documents et conventions »: first column = the intern, linked to the dossier. */
  readonly showIntern = input(false);
  /** Interns whose dossier is archived: their documents are read-only. */
  readonly archivedInternIds = input<ReadonlySet<number>>(new Set());

  /** A document was deleted (the host reloads). */
  readonly changed = output<InternDocument>();

  protected readonly confirmingId = signal<number | null>(null);
  protected readonly busyId = signal<number | null>(null);
  protected readonly dossierLink = dossierLink;

  private readonly canDelete = computed(() => this.userStore.permissions().includes(INTERN_PERMS.DELETE_DOCS));
  private readonly locale = computed(() => localeOf(this.translate.currentLang()));

  protected deletable(d: InternDocument): boolean {
    return this.canDelete() && !this.archivedInternIds().has(d.internId);
  }

  protected size(bytes: number): string { return formatSize(bytes, this.locale()); }
  protected dateTime(iso: string | null): string { return localeDateTime(iso, this.locale()); }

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

  protected remove(d: InternDocument): void {
    if (this.busyId()) return;
    this.busyId.set(d.id);
    this.svc.deleteDocument(d.id).subscribe({
      next: () => {
        this.busyId.set(null);
        this.confirmingId.set(null);
        this.notify.success(this.translate.instant('INTERNSHIPS.TOAST.DOC_DELETED'));
        this.changed.emit(d);
      },
      error: err => {
        this.busyId.set(null);
        this.confirmingId.set(null);
        this.notify.error(errorMessage(err, this.translate));
      },
    });
  }
}
