import { Component, TemplateRef, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { tap } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { injectAdminViewPays, loadPerPays } from '../admin-view-pays';
import {
  ButtonComponent, DafCellDirective, DataTableComponent, FormFieldComponent, FormFieldOptions,
  ModalRef, ModalService, SelectComponent, StatusBadgeComponent, TableAction, TableColumn, TableConfig, TableRow,
  ToggleComponent, type SelectOption,
} from '@khalilrebhiitec/daf360';
import { RowActionsMenuComponent, rowMenuColumn } from '../../../shared/row-actions-menu.component';
import {
  CandidateEmailCode, CandidateEmailDefault, CandidateEmailTemplate, CandidateEmailTemplateService,
} from './candidate-email-template.service';

const CODES: CandidateEmailCode[] = ['OFFER', 'OFFER_REVISED'];

/**
 * « Modèles d'emails candidats » (V134) — the text of the emails sent to a candidate, per
 * entity. Same idea as the finance WIP email templates: plain-text subject and body with
 * {{tokens}}; RH sees the rendered email before sending and may edit that one send.
 *
 * One template per email and entity. Without one, the built-in default is sent — and
 * « Nouveau modèle » opens on that default, so an admin starts from the real text.
 */
@Component({
  selector: 'app-candidate-email-templates-admin',
  standalone: true,
  imports: [
    TranslatePipe, ButtonComponent, DataTableComponent, DafCellDirective, FormFieldComponent,
    SelectComponent, ToggleComponent, StatusBadgeComponent, RowActionsMenuComponent,
  ],
  template: `
    <div class="cet">
      <div class="cet-header">
        <div>
          <h2 class="cet-title">{{ 'ADMIN.CANDIDATE_EMAILS.TITLE' | translate }}</h2>
          <p class="cet-sub">{{ 'ADMIN.CANDIDATE_EMAILS.INTRO' | translate }}</p>
          @if (multiPays()) {
            <p class="cet-sub">{{ 'ADMIN.multiPays.subtitle' | translate:{ pays: paysNames() } }}</p>
          }
        </div>
        <daf-button
          [label]="'ADMIN.CANDIDATE_EMAILS.ADD' | translate"
          variant="teal"
          [options]="{ iconStart: 'add', disabled: !freeByPays().length }"
          (onClick)="openCreate()" />
      </div>

      @if (error()) {
        <div class="cet-error">{{ error() }}</div>
      }

      <daf-data-table [columns]="columns()" [rows]="rows()" [config]="config()">
        <ng-template dafCell="paysId" let-row>
          <span class="cet-pays">
            @if (paysFlag(row['paysId']); as flag) { <span [class]="flag"></span> }
            {{ paysLabel(row['paysId']) }}
          </span>
        </ng-template>
        <ng-template dafCell="state" let-row>
          <daf-badge
            [label]="(row['active'] ? 'ADMIN.CANDIDATE_EMAILS.ACTIVE' : 'ADMIN.CANDIDATE_EMAILS.INACTIVE') | translate"
            [options]="{ variant: row['active'] ? 'success' : 'neutral', size: 'sm' }" />
        </ng-template>
        <ng-template dafCell="_actions" let-row>
          <rh-row-actions [actions]="rowActions()" [row]="row" />
        </ng-template>
      </daf-data-table>

      <!-- Emails with no template of this entity: the default text is what goes out.
           Plusieurs pays affichés : une ligne par pays concerné. -->
      @for (f of freeByPays(); track f.paysId) {
        <p class="cet-note">
          @if (multiPays()) {
            <span class="cet-pays">
              @if (paysFlag(f.paysId); as flag) { <span [class]="flag"></span> }
              <strong>{{ paysLabel(f.paysId) }}</strong>
            </span> —
          }
          {{ 'ADMIN.CANDIDATE_EMAILS.DEFAULT_USED' | translate }}
          @for (c of f.codes; track c; let last = $last) {
            <strong>{{ ('ADMIN.CANDIDATE_EMAILS.CODE_' + c) | translate }}</strong>@if (!last) {, }
          }
        </p>
      }
    </div>

    <ng-template #formTpl>
      <div class="cet-form">
        @if (formError()) {
          <div class="cet-error">{{ formError() }}</div>
        }

        <!-- Plusieurs pays affichés : on choisit le pays du nouveau modèle (parmi ceux qui ont un e-mail sans modèle). -->
        @if (multiPays() && editing() === null) {
          <daf-select
            [options]="createPaysOptions()"
            [selected]="formPaysId() != null ? [formPaysId() + ''] : []"
            [config]="{ label: ('ADMIN.multiPays.paysLabel' | translate), hint: ('ADMIN.multiPays.paysHint' | translate), searchable: true, fullWidth: true }"
            (selectedChange)="onFormPaysChange($event[0])" />
        }

        <daf-select
          [options]="codeOptions()"
          [selected]="[code()]"
          [config]="{ label: ('ADMIN.CANDIDATE_EMAILS.FIELD_CODE' | translate), required: true, fullWidth: true,
                      disabled: editing() !== null }"
          (selectedChange)="onCodeChange($any($event[0]))" />

        <daf-form-field
          [value]="subject()"
          (valueChange)="subject.set($any($event) ?? '')"
          [options]="subjectOpts()" />

        <daf-form-field
          [value]="body()"
          (valueChange)="body.set($any($event) ?? '')"
          [options]="bodyOpts()" />

        <div class="cet-tokens">
          <span class="cet-label">{{ 'ADMIN.CANDIDATE_EMAILS.TOKENS' | translate }}</span>
          <div class="cet-token-list">
            @for (t of tokens(); track t) {
              <button type="button" class="cet-token" (click)="insertToken(t)">{{ t }}</button>
            }
          </div>
        </div>

        <daf-toggle
          [checked]="active()"
          [options]="{ label: ('ADMIN.CANDIDATE_EMAILS.FIELD_ACTIVE' | translate) }"
          (checkedChange)="active.set($event)" />
        <p class="cet-hint">{{ 'ADMIN.CANDIDATE_EMAILS.ACTIVE_HINT' | translate }}</p>

        <div class="cet-actions">
          @if (editing() === null) {
            <span></span>
          } @else {
            <daf-button
              [label]="'ADMIN.CANDIDATE_EMAILS.RESET_DEFAULT' | translate"
              variant="secondary"
              [options]="{ iconStart: 'restart_alt', disabled: saving() }"
              (onClick)="resetToDefault()" />
          }
          <div class="cet-actions-right">
            <daf-button [label]="'ADMIN.CANDIDATE_EMAILS.CANCEL' | translate" variant="secondary"
              [options]="{ disabled: saving() }" (onClick)="close()" />
            <daf-button [label]="'ADMIN.CANDIDATE_EMAILS.SAVE' | translate" variant="teal"
              [options]="{ iconStart: 'save', loading: saving(), disabled: saving() || !canSave() }"
              (onClick)="save()" />
          </div>
        </div>
      </div>
    </ng-template>
  `,
  styles: [`
    .cet        { width:100%; display:flex; flex-direction:column; gap:16px; }
    .cet-header { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; flex-wrap:wrap; }
    .cet-title  { margin:0; font-size:var(--text-headline-md); font-weight:600; color:var(--color-on-surface); }
    .cet-sub    { margin:3px 0 0; max-width:720px; font-size:var(--text-body-sm); color:var(--color-on-surface-variant); }
    .cet-note   { margin:0; font-size:var(--text-body-sm); color:var(--color-on-surface-variant); }
    .cet-pays   { display:inline-flex; align-items:center; gap:6px; white-space:nowrap; }
    .cet-error  { padding:10px 14px; border-radius:8px; font-size:var(--text-body-sm); color:var(--color-danger);
                  background:color-mix(in srgb, var(--color-danger) 10%, transparent); }
    .cet-form   { display:flex; flex-direction:column; gap:16px; padding:4px; }
    .cet-label  { font-size:11px; font-weight:700; letter-spacing:.08em; text-transform:uppercase;
                  color:var(--color-on-surface-variant); }
    .cet-tokens { display:flex; flex-direction:column; gap:6px; }
    .cet-token-list { display:flex; flex-wrap:wrap; gap:4px; }
    .cet-token  { border:0; cursor:pointer; padding:2px 8px; border-radius:999px; font-family:monospace; font-size:11px;
                  font-weight:700; color:var(--color-on-surface-variant); background:var(--color-surface-container); }
    .cet-token:hover { color:var(--color-primary); background:color-mix(in srgb, var(--color-primary) 10%, transparent); }
    .cet-hint   { margin:-8px 0 0; font-size:var(--text-body-sm); color:var(--color-on-surface-variant); }
    .cet-actions { display:flex; justify-content:space-between; align-items:center; gap:10px; padding-top:12px;
                   border-top:1px solid var(--color-outline-variant); }
    .cet-actions-right { display:flex; gap:10px; }
  `],
})
export class CandidateEmailTemplatesAdminComponent {
  /** L'entité que passe /rh/admin (repli quand aucun pays n'est connu) — un modèle est propre à un pays. */
  readonly paysId = input<number | null>(null);

  /** Pays affichés : drapeaux cochés, sinon tous ceux du sélecteur (voir `injectAdminViewPays`). */
  private readonly view = injectAdminViewPays(() => this.paysId());
  /** Plusieurs pays affichés → colonne Pays + choix du pays à la création. */
  readonly multiPays = this.view.multi;
  readonly paysLabel = this.view.label;
  readonly paysFlag  = this.view.flag;
  readonly paysNames = computed(() => this.view.ids().map(id => this.view.label(id)).join(', '));

  /** Recharge à chaque VRAI changement de pays affichés (drapeaux ou entité). */
  private loadedKey: string | null = null;
  private readonly followPays = effect(() => {
    const key = this.view.key();
    untracked(() => {
      if (key === this.loadedKey) return;
      this.loadedKey = key;
      this.load();
      if (!this.defaults().length) {
        this.svc.defaults().subscribe({ next: d => this.defaults.set(d), error: () => this.defaults.set([]) });
      }
    });
  });

  private readonly svc       = inject(CandidateEmailTemplateService);
  private readonly translate = inject(TranslateService);
  private readonly modal     = inject(ModalService);
  private modalRef?: ModalRef;
  private readonly formTpl = viewChild.required<TemplateRef<unknown>>('formTpl');

  readonly templates = signal<CandidateEmailTemplate[]>([]);
  readonly defaults  = signal<CandidateEmailDefault[]>([]);
  readonly loading   = signal(false);
  readonly error     = signal<string | null>(null);

  readonly editing   = signal<CandidateEmailTemplate | null>(null);
  readonly saving    = signal(false);
  readonly formError = signal<string | null>(null);
  readonly code      = signal<CandidateEmailCode>('OFFER');
  readonly subject   = signal('');
  readonly body      = signal('');
  readonly active    = signal(true);

  /** Pays dont la liste a bien été lue (un pays en échec n'a pas « tous ses e-mails sans modèle »). */
  private readonly loadedPays = signal<number[]>([]);
  /** Pays du nouveau modèle (multi-pays) ; en modification, c'est celui de la ligne. */
  readonly formPaysId = signal<number | null>(null);

  /** Emails of a country without a template — the only codes « Nouveau modèle » offers there. */
  private freeCodesOf(paysId: number | null): CandidateEmailCode[] {
    const used = new Set(this.templates().filter(t => t.paysId === paysId).map(t => t.code));
    return CODES.filter(c => !used.has(c));
  }

  /** Par pays lu, les e-mails sans modèle (texte par défaut envoyé). */
  readonly freeByPays = computed(() =>
    this.loadedPays()
      .map(paysId => ({ paysId, codes: this.freeCodesOf(paysId) }))
      .filter(f => f.codes.length));

  /** À la création : seulement les pays qui ont encore un e-mail sans modèle. */
  readonly createPaysOptions = computed<SelectOption[]>(() => {
    const free = new Set(this.freeByPays().map(f => f.paysId));
    return this.view.options().filter(o => free.has(Number(o.value)));
  });

  readonly codeOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    const allowed = this.editing() ? CODES : this.freeCodesOf(this.formPaysId());
    return allowed.map(c => ({ value: c, label: this.translate.instant('ADMIN.CANDIDATE_EMAILS.CODE_' + c) }));
  });

  readonly tokens = computed(() => this.defaults()[0]?.tokens ?? []);
  readonly canSave = computed(() => !!this.subject().trim() && !!this.body().trim()
    && (!!this.editing() || this.freeCodesOf(this.formPaysId()).includes(this.code())));

  readonly subjectOpts = computed<FormFieldOptions>(() => {
    this.translate.currentLang();
    return { label: this.translate.instant('ADMIN.CANDIDATE_EMAILS.FIELD_SUBJECT'), maxLength: 500, required: true, fullWidth: true };
  });
  readonly bodyOpts = computed<FormFieldOptions>(() => {
    this.translate.currentLang();
    return { label: this.translate.instant('ADMIN.CANDIDATE_EMAILS.FIELD_BODY'), type: 'textarea', rows: 14, required: true, fullWidth: true };
  });

  readonly columns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return [
      ...(this.multiPays()
        ? [{ key: 'paysId', label: t('ADMIN.multiPays.colPays'), width: '150px', sortable: true,
             sortAccessor: (row: TableRow) => this.paysLabel(row['paysId'] as number) || null } as TableColumn]
        : []),
      { key: 'codeLabel', label: t('ADMIN.CANDIDATE_EMAILS.COL_CODE') },
      { key: 'subject',   label: t('ADMIN.CANDIDATE_EMAILS.COL_SUBJECT') },
      { key: 'state',     label: t('ADMIN.CANDIDATE_EMAILS.COL_STATE'), align: 'center', width: '120px' },
      rowMenuColumn(),
    ];
  });

  readonly rows = computed<TableRow[]>(() => {
    this.translate.currentLang();
    return this.templates().map(tpl => ({
      paysId:    tpl.paysId,
      codeLabel: this.translate.instant('ADMIN.CANDIDATE_EMAILS.CODE_' + tpl.code),
      subject:   tpl.subject,
      active:    tpl.active,
      _source:   tpl,
    }));
  });

  readonly config = computed<TableConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return {
      showHeader: false,
      hoverable: true,
      loading: this.loading(),
      emptyMessage: t('ADMIN.CANDIDATE_EMAILS.EMPTY'),
      rowId: (row: TableRow) => (row['_source'] as CandidateEmailTemplate).id,
    };
  });

  /** Actions de ligne, regroupées dans le menu ⋮ de la colonne `_actions`. */
  readonly rowActions = computed<TableAction[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return [
      { id: 'edit', icon: 'edit', tooltip: t('ADMIN.CANDIDATE_EMAILS.EDIT'),
        onClick: (row: TableRow) => this.openEdit(row['_source'] as CandidateEmailTemplate) },
      { id: 'delete', icon: 'delete', variant: 'danger', tooltip: t('ADMIN.CANDIDATE_EMAILS.DELETE'),
        onClick: (row: TableRow) => this.remove(row['_source'] as CandidateEmailTemplate) },
    ];
  });

  /** Jeton du dernier chargement : une réponse d'une ancienne sélection de pays est ignorée. */
  private loadSeq = 0;

  /**
   * Un appel par pays affiché, fusionnés et rangés par pays (ordre des drapeaux), ordre du
   * back gardé dans chaque pays. Un pays en échec ne bloque pas les autres.
   */
  private load(): void {
    const ids = this.view.ids();
    if (!ids.length) return;
    const seq = ++this.loadSeq;
    const failed: number[] = [];
    let detail: string | undefined;
    this.loading.set(true);
    this.error.set(null);
    loadPerPays(ids, p => this.svc.list(p).pipe(
      tap({ error: err => { failed.push(p); detail ??= err?.error?.detail; } }),
    )).subscribe(({ items, allFailed }) => {
      if (seq !== this.loadSeq) return;
      this.templates.set([...items].sort((a, b) => this.view.rank(a.paysId) - this.view.rank(b.paysId)));
      this.loadedPays.set(ids.filter(p => !failed.includes(p)));
      this.loading.set(false);
      if (allFailed) {
        this.error.set(detail ?? this.translate.instant('ADMIN.CANDIDATE_EMAILS.ERROR_LOAD'));
      } else if (failed.length) {
        this.error.set(this.translate.instant('ADMIN.multiPays.loadErrorPays',
          { pays: failed.map(p => this.paysLabel(p)).join(', ') }));
      }
    });
  }

  openCreate(): void {
    // Pays par défaut : l'entité si elle a encore un e-mail sans modèle, sinon le premier qui en a.
    const free = this.freeByPays();
    const main = this.view.main();
    const target = free.find(f => f.paysId === main) ?? free[0];
    if (!target) return;
    this.editing.set(null);
    this.formPaysId.set(target.paysId);
    this.active.set(true);
    this.applyDefault(target.codes[0]);
    this.openModal('ADMIN.CANDIDATE_EMAILS.NEW_TITLE');
  }

  /** Autre pays choisi à la création : l'e-mail proposé doit être libre dans ce pays. */
  onFormPaysChange(value: string | undefined): void {
    const id = Number(value);
    if (!Number.isInteger(id) || id <= 0) return;
    this.formPaysId.set(id);
    const free = this.freeCodesOf(id);
    if (free.length && !free.includes(this.code())) this.applyDefault(free[0]);
  }

  openEdit(tpl: CandidateEmailTemplate): void {
    this.editing.set(tpl);
    this.formPaysId.set(tpl.paysId);
    this.code.set(tpl.code);
    this.subject.set(tpl.subject);
    this.body.set(tpl.body);
    this.active.set(tpl.active);
    this.openModal('ADMIN.CANDIDATE_EMAILS.EDIT_TITLE');
  }

  /** Creating: switching the email reloads its default text. Editing: the code is fixed. */
  onCodeChange(code: CandidateEmailCode | undefined): void {
    if (!code || this.editing()) return;
    this.applyDefault(code);
  }

  resetToDefault(): void {
    const d = this.defaults().find(x => x.code === this.code());
    if (d) { this.subject.set(d.subject); this.body.set(d.body); }
  }

  private applyDefault(code: CandidateEmailCode): void {
    this.code.set(code);
    const d = this.defaults().find(x => x.code === code);
    this.subject.set(d?.subject ?? '');
    this.body.set(d?.body ?? '');
  }

  private openModal(titleKey: string): void {
    this.formError.set(null);
    this.modalRef = this.modal.open({
      title: this.translate.instant(titleKey),
      icon: 'mail_outline',
      body: this.formTpl(),
      size: 'lg',
      closeOnBackdrop: false,
      minWidth: '420px',
      minHeight: '360px',
      resizable: true,
      maximizable: true,
    });
  }

  close(): void {
    this.modalRef?.close();
  }

  insertToken(token: string): void {
    this.body.update(b => b ? b + token : token);
  }

  save(): void {
    if (this.saving() || !this.canSave()) return;
    const editing = this.editing();
    // Modification : le pays DE LA LIGNE ; création : le pays choisi.
    const paysId = editing?.paysId ?? this.formPaysId();
    if (paysId == null) return;
    this.saving.set(true);
    this.formError.set(null);
    const dto = {
      code: this.code(), paysId,
      subject: this.subject().trim(), body: this.body(), active: this.active(),
    };
    (editing ? this.svc.update(editing.id, dto) : this.svc.create(dto)).subscribe({
      next: () => { this.saving.set(false); this.modalRef?.close(); this.load(); },
      error: err => {
        this.saving.set(false);
        this.formError.set(err?.error?.detail ?? this.translate.instant('ADMIN.CANDIDATE_EMAILS.ERROR_SAVE'));
      },
    });
  }

  remove(tpl: CandidateEmailTemplate): void {
    this.error.set(null);
    this.svc.delete(tpl.id).subscribe({
      next: () => this.load(),
      error: err => this.error.set(err?.error?.detail ?? this.translate.instant('ADMIN.CANDIDATE_EMAILS.ERROR_DELETE')),
    });
  }
}
