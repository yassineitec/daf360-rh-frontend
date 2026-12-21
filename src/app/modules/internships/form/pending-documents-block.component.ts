import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { catchError, of } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ButtonComponent, FileUploadComponent, SelectComponent } from '@khalilrebhiitec/daf360';
import type { SelectOption, UploadedFile } from '@khalilrebhiitec/daf360';

import { ConfigurableListService } from '../../../core/lists/configurable-list.service';
import { ListValue } from '../../../core/lists/configurable-list.model';
import { DOCUMENT_ACCEPT, DOCUMENT_MAX_BYTES, formatSize, localeOf } from '../internship-display';
import { PendingDocument } from './pending-documents';

let nextKey = 1;

/**
 * « Documents » block of the creation form (design V1.1 §2): several files, a type per file
 * (`INTERN_DOCUMENT_TYPE`), nothing sent here — the page uploads them one by one right after
 * the dossier is created. Same look as the dossier's documents table.
 *
 * The drop zone is the lib's `daf-file-upload`, used as a picker only: its own list is emptied
 * after each pick (`dropped`), the files land in the table below where each one gets its type.
 */
@Component({
  selector: 'rh-pending-documents-block',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonComponent, FileUploadComponent, SelectComponent, TranslatePipe],
  template: `
    <div class="flex flex-col gap-4">
      <daf-file-upload
        [files]="dropped()"
        [config]="{ accept: accept, multiple: true, maxSizeMb: maxMb, locale: locale(),
                    label: ('INTERNSHIPS.NEW.DOCS_ADD' | translate), hint: ('INTERNSHIPS.NEW.DOCS_HINT' | translate) }"
        (filesChange)="onPicked($event)" />

      @if (!value().length) {
        <div class="flex flex-col items-center gap-2 rounded-xl border border-dashed border-outline-variant/50 px-6 py-8
                    text-center text-on-surface-variant">
          <span class="material-symbols-outlined text-[32px] text-outline-variant">folder_open</span>
          <p class="text-body-md">{{ 'INTERNSHIPS.NEW.DOCS_EMPTY' | translate }}</p>
        </div>
      } @else {
        <div class="overflow-x-auto rounded-xl border border-outline-variant/40">
          <table class="w-full min-w-[620px] text-left text-body-sm">
            <thead class="bg-surface-container-low text-label-caps text-outline">
              <tr>
                <th class="px-3 py-2">{{ 'INTERNSHIPS.DOCUMENTS.COL_FILE' | translate }}</th>
                <th class="px-3 py-2 text-right">{{ 'INTERNSHIPS.DOCUMENTS.COL_SIZE' | translate }}</th>
                <th class="px-3 py-2 w-[280px]">{{ 'INTERNSHIPS.DOCUMENTS.COL_TYPE' | translate }} *</th>
                <th class="px-3 py-2 text-right">{{ 'INTERNSHIPS.COMMON.ACTIONS' | translate }}</th>
              </tr>
            </thead>
            <tbody>
              @for (d of value(); track d.key) {
                <tr class="border-t border-outline-variant/30 align-middle">
                  <td class="max-w-[260px] truncate px-3 py-2 text-on-surface" [attr.title]="d.file.name">
                    <span class="material-symbols-outlined mr-1 align-middle text-[16px] text-outline">description</span>{{ d.file.name }}
                  </td>
                  <td class="px-3 py-2 text-right text-on-surface-variant">{{ size(d.file.size) }}</td>
                  <td class="px-3 py-2">
                    <daf-select
                      [options]="typeOptions()" [ariaLabel]="('INTERNSHIPS.DOCUMENTS.COL_TYPE' | translate) + ' — ' + d.file.name"
                      [config]="{ placeholder: ('INTERNSHIPS.COMMON.SELECT' | translate), required: true }"
                      [selected]="d.typeId ? ['' + d.typeId] : []"
                      (selectedChange)="setType(d.key, $event[0] ? +$event[0] : null)" />
                  </td>
                  <td class="px-3 py-2 text-right">
                    <daf-button [options]="{ variant: 'ghost', size: 'xs', iconStart: 'delete', title: ('INTERNSHIPS.NEW.DOCS_REMOVE' | translate),
                                             ariaLabel: ('INTERNSHIPS.NEW.DOCS_REMOVE' | translate) }"
                      class="text-danger" (onClick)="remove(d.key)" />
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </div>
  `,
})
export class PendingDocumentsBlockComponent {
  private lists = inject(ConfigurableListService);
  private translate = inject(TranslateService);

  readonly value = input<PendingDocument[]>([]);
  readonly valueChange = output<PendingDocument[]>();

  protected readonly accept = DOCUMENT_ACCEPT;
  protected readonly maxMb = DOCUMENT_MAX_BYTES / (1024 * 1024);
  /** Always empty: the lib's list is reset after each pick, the table below is the list. */
  protected readonly dropped = signal<UploadedFile[]>([]);
  private readonly types = signal<ListValue[]>([]);
  protected readonly locale = computed(() => localeOf(this.translate.currentLang()));

  constructor() {
    this.lists.getListValues('INTERN_DOCUMENT_TYPE').pipe(catchError(() => of([] as ListValue[])))
      .subscribe(v => this.types.set(v));
  }

  protected readonly typeOptions = computed<SelectOption[]>(() => {
    const en = this.translate.currentLang() === 'en';
    return this.types().map(v => ({ value: String(v.id), label: en ? (v.labelEn || v.labelFr) : (v.labelFr || v.labelEn) }));
  });

  protected size(bytes: number): string { return formatSize(bytes, this.locale()); }

  /**
   * Files dropped or browsed in the lib's zone. A refused file (format, size) is kept too:
   * the table and `pendingDocErrors` say what is wrong with it, as before.
   */
  protected onPicked(files: UploadedFile[]): void {
    const picked = files.map(f => ({ key: nextKey++, file: f.file, typeId: null }));
    this.dropped.set([]);   // a new array: the zone empties, the same file can be picked again
    if (picked.length) this.valueChange.emit([...this.value(), ...picked]);
  }

  protected setType(key: number, typeId: number | null): void {
    this.valueChange.emit(this.value().map(d => d.key === key ? { ...d, typeId } : d));
  }

  protected remove(key: number): void {
    this.valueChange.emit(this.value().filter(d => d.key !== key));
  }
}
