import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  ActionMenuComponent, ActionMenuItem, DafCellDirective, DataTableComponent, SortDirection, TableColumn, TableConfig, TableRow,
} from '@khalilrebhiitec/daf360';
import { SortValueFn, TableSort, sortByColumn, toTableSort } from '../../../shared/table-sort.utils';

import { UserStore } from '../../../core/user.store';
import { NotificationService } from '../../../core/notification.service';
import { ConfirmService } from '../../../core/confirm.service';
import { InternshipService, openBlob } from '../internship.service';
import { InternDocument } from '../internship.model';
import { INTERN_PERMS } from '../internship-access';
import {
  blobErrorMessage, dossierLink, errorMessage, formatSize, initialsOf, localeDateTime, localeOf,
} from '../internship-display';

/**
 * Documents table shared by the dossier (« Documents » section) and the « Documents et
 * conventions » screen — the lib `daf-data-table`: (stagiaire), type, file, internship (or
 * « Dossier »), size, added by / on, all sortable. A row click opens the document (new tab).
 * Actions in the lib ⋮ menu (daf-action-menu, last column): Consulter, Télécharger, Supprimer — the latter only with RH_DELETE_INTERN_DOCUMENTS
 * and never on an archived dossier, after the lib modal’s confirmation (ConfirmService).
 * Files are fetched through HttpClient (the token travels with them).
 *
 * Paging (« Documents et conventions »): the host hands the WHOLE filtered list plus `page` /
 * `pageSize`; the panel sorts every document, then shows the requested page (`manualSort`), so a
 * header click orders all pages, not the 20 rows on screen. Without `pageSize` (the dossier) it
 * shows the whole list. `sortChanged` tells the host to go back to page 1.
 *
 * `table()` is exposed so a host with a `daf-search-toolbar` can carry the column picker.
 */
@Component({
  selector: 'rh-intern-documents-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionMenuComponent, DataTableComponent, DafCellDirective, TranslatePipe],
  template: `
    <daf-data-table
      [columns]="columns()"
      [rows]="rows()"
      [config]="config()"
      (sortChange)="onSortChange($event.key, $event.dir)"
      (resetClick)="onSortChange('', null)"
      (rowClick)="open($any($event)['_source'], false)">

      <ng-template dafCell="file" let-row>
        <span class="inline-flex max-w-[280px] items-center gap-1.5" [attr.title]="row['file']">
          <span class="material-symbols-outlined shrink-0 text-[18px] text-outline" aria-hidden="true">{{ row['fileIcon'] }}</span>
          <span class="truncate">{{ row['file'] }}</span>
        </span>
      </ng-template>

      <ng-template dafCell="internship" let-row>
        @if (row['_source'].internshipReference) {
          <span>{{ row['_source'].internshipReference }}</span>
        } @else {
          <span class="text-on-surface-variant">{{ 'INTERNSHIPS.DOCUMENTS.DOSSIER_LEVEL' | translate }}</span>
        }
      </ng-template>

      <ng-template dafCell="uploaded" let-row>
        <div class="flex flex-col">
          <span>{{ row['_source'].uploadedByName ?? '—' }}</span>
          <span class="text-body-sm text-outline">{{ row['uploadedAt'] }}</span>
        </div>
      </ng-template>

      <ng-template dafCell="_actions" let-row>
        <daf-action-menu [items]="row['_menu']" [config]="{ label: ('INTERNSHIPS.COMMON.ACTIONS' | translate) }"
          (itemClick)="onMenu(row['_source'], $event.id)" />
      </ng-template>
    </daf-data-table>
  `,
})
export class InternDocumentsPanelComponent {
  private svc = inject(InternshipService);
  private userStore = inject(UserStore);
  private translate = inject(TranslateService);
  private notify = inject(NotificationService);
  private confirm = inject(ConfirmService);
  private router = inject(Router);

  readonly table = viewChild(DataTableComponent);

  readonly documents = input<InternDocument[]>([]);
  readonly loading = input(false);
  readonly emptyMessage = input('');
  /** « Documents et conventions »: first column = the intern, linked to the dossier. */
  readonly showIntern = input(false);
  /** Interns whose dossier is archived: their documents are read-only. */
  readonly archivedInternIds = input<ReadonlySet<number>>(new Set());
  /** Skeleton rows while loading (the host's page size). */
  readonly skeletonRows = input(5);

  /** Page shown (0-based) when the host pages the list; ignored without `pageSize`. */
  readonly page = input(0);
  /** Rows per page; null = the whole list (dossier). */
  readonly pageSize = input<number | null>(null);

  /** A document was deleted (the host reloads). */
  readonly changed = output<InternDocument>();
  /** A header sort changed: the order spans every page, the host goes back to page 1. */
  readonly sortChanged = output<TableSort | null>();

  /** Header sort, applied to the whole list before the page is cut. */
  private readonly sort = signal<TableSort | null>(null);
  private readonly sortAccessors: Record<string, SortValueFn<InternDocument>> = {
    intern:     d => d.internName,
    type:       d => d.typeLabel,
    file:       d => d.fileName,
    internship: d => d.internshipReference,
    size:       d => d.sizeBytes,
    uploaded:   d => d.uploadedAt,
  };

  /** Every document sorted, then the requested page (or all of them without paging). */
  private readonly shown = computed(() => {
    const sorted = sortByColumn(this.documents(), this.sort(), this.sortAccessors);
    const size = this.pageSize();
    if (!size) return sorted;
    const start = this.page() * size;
    return sorted.slice(start, start + size);
  });

  protected onSortChange(key: string, dir: SortDirection): void {
    const next = toTableSort(key, dir);
    this.sort.set(next);
    this.sortChanged.emit(next);
  }

  private readonly busyId = signal<number | null>(null);
  private readonly canDelete = computed(() => this.userStore.permissions().includes(INTERN_PERMS.DELETE_DOCS));
  private readonly locale = computed(() => localeOf(this.translate.currentLang()));

  private deletable(d: InternDocument): boolean {
    return this.canDelete() && !this.archivedInternIds().has(d.internId);
  }

  protected readonly columns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const src = (row: TableRow) => row['_source'] as InternDocument;
    const col = (key: string, label: string, extra: Partial<TableColumn> = {}): TableColumn =>
      ({ key, label: t(label), sortable: true, ...extra });
    // Sorted by the panel over the whole list (sortAccessors, manualSort), not by the table.
    return [
      ...(this.showIntern() ? [col('intern', 'INTERNSHIPS.DOCUMENTS.COL_INTERN', {
        type: 'avatar', clickable: true,
        onClick: (row: TableRow) => void this.router.navigate(dossierLink(src(row).internId)),
      })] : []),
      col('type', 'INTERNSHIPS.DOCUMENTS.COL_TYPE'),
      col('file', 'INTERNSHIPS.DOCUMENTS.COL_FILE', { type: 'custom' }),
      col('internship', 'INTERNSHIPS.DOCUMENTS.COL_INTERNSHIP', { type: 'custom' }),
      col('size', 'INTERNSHIPS.DOCUMENTS.COL_SIZE', { align: 'right' }),
      col('uploaded', 'INTERNSHIPS.DOCUMENTS.COL_BY', { type: 'custom' }),
      { key: '_actions', label: '', type: 'custom', align: 'right', width: '56px', sortable: false },
    ];
  });

  protected readonly rows = computed<TableRow[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const loc = this.locale();
    const busy = this.busyId();
    return this.shown().map(d => ({
      intern: { name: d.internName, initials: initialsOf(d.internName), subtitle: d.internMatricule },
      type: d.typeLabel ?? '—',
      file: d.fileName,
      fileIcon: fileIcon(d),
      size: formatSize(d.sizeBytes, loc),
      uploadedAt: localeDateTime(d.uploadedAt, loc),
      _menu: [
        { id: 'view', icon: 'visibility', label: t('INTERNSHIPS.DOCUMENTS.VIEW') },
        { id: 'download', icon: 'download', label: t('INTERNSHIPS.DOCUMENTS.DOWNLOAD') },
        ...(this.deletable(d)
          ? [{ id: 'delete', icon: 'delete', label: t('INTERNSHIPS.DOCUMENTS.DELETE'), variant: 'danger' as const, disabled: busy === d.id }]
          : []),
      ] satisfies ActionMenuItem[],
      _source: d,
    }));
  });

  protected readonly config = computed<TableConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const src = (row: TableRow) => row['_source'] as InternDocument;
    return {
      showHeader: false,
      hoverable: true,
      loading: this.loading(),
      skeletonRows: Math.min(this.skeletonRows(), 20),
      emptyMessage: this.emptyMessage() || t('INTERNSHIPS.DOCUMENTS.EMPTY'),
      rowId: row => src(row).id,
      resizableColumns: true,
      columnPicker: this.showIntern(),
      columnPickerLabel: t('REQUESTS.TABLE.COLUMN_PICKER'),
      sortLabel: t('REQUESTS.TABLE.SORT_BY'),
      showReset: true,
      resetLabel: t('REQUESTS.TABLE.RESET'),
      manualSort: true,
      ...(untracked(this.sort) ? { defaultSort: untracked(this.sort)! } : {}),
    };
  });

  protected onMenu(d: InternDocument, id: string): void {
    if (id === 'delete') void this.remove(d);
    else this.open(d, id === 'download');
  }

  open(d: InternDocument, download: boolean): void {
    if (!d) return;
    const tab = download ? null : window.open('', '_blank');
    this.svc.documentBlob(d.id, download).subscribe({
      next: blob => openBlob(blob, d.fileName, tab, download),
      error: err => {
        tab?.close();
        void blobErrorMessage(err, this.translate).then(msg => this.notify.error(msg));
      },
    });
  }

  private async remove(d: InternDocument): Promise<void> {
    if (this.busyId()) return;
    const t = (k: string) => this.translate.instant(k);
    const who = this.showIntern() ? ` — ${d.internName} (${d.internMatricule})` : '';
    const ok = await this.confirm.ask({
      title: t('INTERNSHIPS.DOCUMENTS.DELETE'),
      message: `${d.fileName}${who}. ${t('INTERNSHIPS.DOCUMENTS.CONFIRM_DELETE')}`,
      confirmLabel: t('INTERNSHIPS.COMMON.YES'),
      cancelLabel: t('INTERNSHIPS.COMMON.NO'),
      icon: 'delete',
    });
    if (!ok || this.busyId()) return;
    this.busyId.set(d.id);
    this.svc.deleteDocument(d.id).subscribe({
      next: () => {
        this.busyId.set(null);
        this.notify.success(this.translate.instant('INTERNSHIPS.TOAST.DOC_DELETED'));
        this.changed.emit(d);
      },
      error: err => {
        this.busyId.set(null);
        this.notify.error(errorMessage(err, this.translate));
      },
    });
  }
}

/** Material icon matching the file kind. */
function fileIcon(d: InternDocument): string {
  const type = (d.contentType ?? '').toLowerCase();
  const name = d.fileName.toLowerCase();
  if (type.includes('pdf') || name.endsWith('.pdf')) return 'picture_as_pdf';
  if (type.startsWith('image/') || /\.(png|jpe?g)$/.test(name)) return 'image';
  return 'description';
}
