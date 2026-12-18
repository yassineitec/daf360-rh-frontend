import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ActionMenuComponent, ButtonComponent, FormFieldComponent } from '@khalilrebhiitec/daf360';
import type { ActionMenuItem } from '@khalilrebhiitec/daf360';

import { DafModalComponent } from '../../shared/daf-modal.component';
import { NoticeComponent } from '../../shared/notice.component';
import { EmptyStateComponent } from '../../shared/empty-state.component';
import { RefDataService } from '../../core/ref/ref-data.service';
import { MissionExpenseType } from '../../core/ref/ref-data.model';

/** One editable sub-expense row; `id` null = added in this form. */
interface SubRow {
  key: number;
  id: number | null;
  labelFr: string;
  labelEn: string;
}

let rowSeq = 0;

/**
 * Add / edit a mission expense type WITH its sub-expenses (Admin › Listes de référence ›
 * Types de dépense mission, V157): labels, order, then the sub-expense list — add, rename,
 * reorder and remove from the row's ⋮ menu (Monter / Descendre / Supprimer). Saved in one call; a removed sub-expense is deactivated server-side,
 * the expense lines that use it keep it.
 *
 * `type` undefined = closed, null = new type, a type = edit it.
 */
@Component({
  selector: 'app-mission-expense-type-form',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionMenuComponent, DafModalComponent, ButtonComponent, FormFieldComponent, NoticeComponent, EmptyStateComponent, TranslatePipe],
  template: `
    <app-daf-modal
      [title]="(isNew() ? 'ADMIN.data.refData.missionTypes.ADD_TITLE' : 'ADMIN.data.refData.missionTypes.EDIT_TITLE') | translate"
      [visible]="type() !== undefined"
      [hasFooter]="true"
      size="lg"
      (closed)="closed.emit()">

      <div class="flex flex-col gap-5">
        @if (error()) {
          <rh-notice tone="danger">{{ error() }}</rh-notice>
        }

        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <daf-form-field
            [value]="labelFr()"
            [options]="{ label: ('ADMIN.data.refData.COL_LABEL_FR' | translate), required: true, maxLength: 100, fullWidth: true }"
            (valueChange)="labelFr.set(text($event))" />
          <daf-form-field
            [value]="labelEn()"
            [options]="{ label: ('ADMIN.data.refData.COL_LABEL_EN' | translate), maxLength: 100, fullWidth: true,
                         placeholder: labelFr() }"
            (valueChange)="labelEn.set(text($event))" />
          <daf-form-field
            [value]="code()"
            [options]="{ label: ('ADMIN.data.refData.COL_CODE' | translate), maxLength: 20, fullWidth: true,
                         disabled: !isNew(),
                         placeholder: ('ADMIN.data.refData.missionTypes.CODE_AUTO' | translate) }"
            (valueChange)="code.set(text($event))" />
          <daf-form-field
            [value]="sortOrder()"
            [options]="{ type: 'number', label: ('ADMIN.data.refData.COL_ORDER' | translate), fullWidth: true }"
            (valueChange)="sortOrder.set(num($event))" />
        </div>

        <section class="flex flex-col gap-3">
          <div class="flex items-center justify-between gap-2">
            <div class="flex flex-col">
              <span class="text-title-sm font-semibold text-on-surface">{{ 'ADMIN.data.refData.missionTypes.SUBS' | translate }}</span>
              <span class="text-body-sm text-on-surface-variant">{{ 'ADMIN.data.refData.missionTypes.SUBS_HINT' | translate }}</span>
            </div>
            <daf-button
              [options]="{ variant: 'secondary', size: 'sm', iconStart: 'add', label: ('ADMIN.data.refData.missionTypes.ADD_SUB' | translate) }"
              (onClick)="addSub()" />
          </div>

          @for (row of subs(); track row.key; let i = $index) {
            <div class="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
              <daf-form-field
                [value]="row.labelFr"
                [options]="{ label: ('ADMIN.data.refData.COL_LABEL_FR' | translate), required: true, maxLength: 100, fullWidth: true }"
                (valueChange)="patchSub(row.key, { labelFr: text($event) })" />
              <daf-form-field
                [value]="row.labelEn"
                [options]="{ label: ('ADMIN.data.refData.COL_LABEL_EN' | translate), maxLength: 100, fullWidth: true, placeholder: row.labelFr }"
                (valueChange)="patchSub(row.key, { labelEn: text($event) })" />
              <!-- On the input line (items-end + the char counter below the fields = pb-7). -->
              <div class="flex items-center pb-7">
                <daf-action-menu [items]="subMenus()[i]"
                  [config]="{ label: ('ADMIN.data.refData.missionTypes.SUB_ACTIONS' | translate) }"
                  (itemClick)="onSubMenu(i, row.key, $event.id)" />
              </div>
            </div>
          } @empty {
            <rh-empty-state compact icon="account_tree" [message]="'ADMIN.data.refData.missionTypes.NO_SUBS' | translate" />
          }
        </section>
      </div>

      <div slot="footer">
        <daf-button
          [options]="{ variant: 'secondary', label: ('ADMIN.data.refData.CANCEL' | translate) }"
          (onClick)="closed.emit()" />
        <daf-button
          [options]="{ variant: 'teal', iconStart: 'save', label: ('ADMIN.data.refData.missionTypes.SAVE' | translate),
                       loading: saving(), disabled: saving() || !canSave() }"
          (onClick)="save()" />
      </div>
    </app-daf-modal>
  `,
})
export class MissionExpenseTypeFormComponent {
  private refData = inject(RefDataService);
  private translate = inject(TranslateService);

  /** undefined = closed, null = new type, a type = edit it. */
  readonly type = input<MissionExpenseType | null | undefined>(undefined);

  readonly closed = output<void>();
  readonly saved = output<MissionExpenseType>();

  protected readonly labelFr = signal('');
  protected readonly labelEn = signal('');
  protected readonly code = signal('');
  protected readonly sortOrder = signal<number | null>(null);
  protected readonly subs = signal<SubRow[]>([]);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly isNew = computed(() => this.type() === null);

  /** The French label of the type and of every sub-expense is required. */
  protected readonly canSave = computed(() =>
    !!this.labelFr().trim() && this.subs().every(s => !!s.labelFr.trim()));

  private readonly seed = effect(() => {
    const t = this.type();
    if (t === undefined) return;
    untracked(() => {
      this.error.set(null);
      this.saving.set(false);
      this.labelFr.set(t?.labelFr ?? '');
      this.labelEn.set(t && t.labelEn !== t.labelFr ? t.labelEn : '');
      this.code.set(t?.code ?? '');
      this.sortOrder.set(t?.sortOrder ?? null);
      this.subs.set((t?.subcategories ?? []).filter(s => s.isActive).map(s => ({
        key: ++rowSeq, id: s.id, labelFr: s.labelFr, labelEn: s.labelEn !== s.labelFr ? s.labelEn : '',
      })));
    });
  });

  protected text(v: unknown): string {
    return v == null ? '' : String(v);
  }

  protected num(v: unknown): number | null {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? Math.trunc(n) : null;
  }

  protected addSub(): void {
    this.subs.update(list => [...list, { key: ++rowSeq, id: null, labelFr: '', labelEn: '' }]);
  }

  protected patchSub(key: number, patch: Partial<SubRow>): void {
    this.subs.update(list => list.map(s => (s.key === key ? { ...s, ...patch } : s)));
  }

  protected removeSub(key: number): void {
    this.subs.update(list => list.filter(s => s.key !== key));
  }

  /** ⋮ entries per sub-type row: Monter (not the first), Descendre (not the last), Supprimer. */
  protected readonly subMenus = computed<ActionMenuItem[][]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const list = this.subs();
    return list.map((_, i) => [
      { id: 'up', icon: 'arrow_upward', label: t('ADMIN.data.refData.missionTypes.MOVE_UP'), disabled: i === 0 },
      { id: 'down', icon: 'arrow_downward', label: t('ADMIN.data.refData.missionTypes.MOVE_DOWN'), disabled: i === list.length - 1 },
      { id: 'delete', icon: 'delete', label: t('ADMIN.data.refData.DELETE'), variant: 'danger' },
    ]);
  });

  protected onSubMenu(index: number, key: number, id: string): void {
    if (id === 'up') this.move(index, -1);
    else if (id === 'down') this.move(index, 1);
    else if (id === 'delete') this.removeSub(key);
  }

  protected move(index: number, delta: number): void {
    this.subs.update(list => {
      const to = index + delta;
      if (to < 0 || to >= list.length) return list;
      const next = [...list];
      [next[index], next[to]] = [next[to], next[index]];
      return next;
    });
  }

  protected save(): void {
    if (!this.canSave() || this.saving()) return;
    const t = this.type();
    this.saving.set(true);
    this.error.set(null);
    this.refData.saveMissionExpenseType(t?.id ?? null, {
      code: this.isNew() ? (this.code().trim() || null) : undefined,
      labelFr: this.labelFr().trim(),
      labelEn: this.labelEn().trim() || null,
      sortOrder: this.sortOrder(),
      subcategories: this.subs().map(s => ({ id: s.id, labelFr: s.labelFr.trim(), labelEn: s.labelEn.trim() || null })),
    }).subscribe({
      next: saved => { this.saving.set(false); this.saved.emit(saved); },
      error: (err: HttpErrorResponse) => {
        this.saving.set(false);
        const msg = typeof err?.error?.message === 'string' ? err.error.message : null;
        this.error.set(err?.status === 409
          ? this.translate.instant('ADMIN.data.refData.missionTypes.ERR_EXISTS')
          : msg ?? this.translate.instant('ADMIN.data.refData.missionTypes.ERR_SAVE'));
      },
    });
  }
}
