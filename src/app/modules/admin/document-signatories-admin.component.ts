import { Component, OnChanges, SimpleChanges, computed, inject, input, signal } from '@angular/core';
import { Observable, concatMap, from, map, toArray } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ButtonComponent, FormFieldComponent } from '@khalilrebhiitec/daf360';
import { AdminService } from './admin.service';
import { ADMIN_WRITE } from './admin-access';
import { ParameterSet } from './models/admin.model';
import { UserStore } from '../../core/user.store';
import { NotificationService } from '../../core/notification.service';
import { SpinnerComponent } from '../../shared/spinner.component';

/**
 * The parameter_sets keys printed on the HR PDFs (DocumentTemplateService, DG_CTX_SQL):
 * the attestation signatory (DG_*), the gérant who signs the certificat de travail
 * (GERANT_*, each key falling back to its DG_* twin server-side) and the company name.
 */
export const SIGNATORY_BLOCKS = [
  { id: 'company', keys: ['COMPANY_NAME'] },
  { id: 'dg',      keys: ['DG_NAME', 'DG_CIN', 'DG_CIN_CITY', 'DG_CIN_DATE', 'DG_TITLE'] },
  { id: 'gerant',  keys: ['GERANT_NAME', 'GERANT_CIN', 'GERANT_CIN_CITY', 'GERANT_CIN_DATE', 'GERANT_TITLE'] },
] as const;

export const SIGNATORY_KEYS: readonly string[] = SIGNATORY_BLOCKS.flatMap(b => [...b.keys]);

export type SignatoryChange =
  | { kind: 'create'; cle: string; valeur: string }
  | { kind: 'patch';  id: number; cle: string; valeur: string }
  | { kind: 'delete'; id: number; cle: string };

/**
 * What « Enregistrer » sends: a missing key with a value → POST, an existing key whose value
 * changed → PATCH, an existing key cleared → DELETE (the server's ParameterDto has `valeur`
 * @NotBlank, so a row cannot hold an empty value — and an absent key is what makes the PDF
 * fall back: GERANT_* → DG_*, DG_* → « ________ »). Unchanged keys are skipped.
 */
export function planSignatoryChanges(rows: readonly ParameterSet[], values: Record<string, string>): SignatoryChange[] {
  const changes: SignatoryChange[] = [];
  for (const cle of SIGNATORY_KEYS) {
    const row = rows.find(r => r.cle?.toUpperCase() === cle);
    const next = (values[cle] ?? '').trim();
    if (row) {
      if (!next) changes.push({ kind: 'delete', id: row.id, cle });
      else if (next !== (row.valeur ?? '')) changes.push({ kind: 'patch', id: row.id, cle, valeur: next });
    } else if (next) {
      changes.push({ kind: 'create', cle, valeur: next });
    }
  }
  return changes;
}

/** Current value of each signatory key, '' when the pays has no row for it. */
function valuesOf(rows: readonly ParameterSet[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const cle of SIGNATORY_KEYS) out[cle] = rows.find(r => r.cle?.toUpperCase() === cle)?.valeur ?? '';
  return out;
}

@Component({
  selector: 'app-document-signatories-admin',
  standalone: true,
  imports: [FormFieldComponent, ButtonComponent, SpinnerComponent, TranslatePipe],
  template: `
    <div class="section-header">
      <div>
        <h3 class="col-title">{{ 'ADMIN.signatories.TITLE' | translate }}</h3>
        <p class="col-sub">{{ 'ADMIN.signatories.SUBTITLE' | translate }}</p>
      </div>
      @if (canEdit()) {
        <div class="header-actions">
          <daf-button [label]="'ADMIN.signatories.CANCEL' | translate" variant="secondary"
            [options]="{ disabled: !dirty() || saving() }" (onClick)="reset()" />
          <daf-button [label]="'ADMIN.signatories.SAVE' | translate" variant="teal"
            [options]="{ iconStart: 'save', disabled: !dirty() || saving() || loading(), loading: saving() }"
            (onClick)="save()" />
        </div>
      }
    </div>

    @if (!canEdit()) {
      <p class="readonly-note">{{ 'ADMIN.signatories.READONLY' | translate }}</p>
    }

    @if (loading()) {
      <div class="center"><app-spinner /></div>
    } @else {
      @for (block of blocks; track block.id) {
        <section class="sig-block" [attr.data-block]="block.id">
          <h4 class="block-title">{{ 'ADMIN.signatories.blocks.' + block.id + '.TITLE' | translate }}</h4>
          <p class="block-sub">{{ 'ADMIN.signatories.blocks.' + block.id + '.HINT' | translate }}</p>
          <div class="fields">
            @for (cle of block.keys; track cle) {
              <daf-form-field
                [attr.data-key]="cle"
                [options]="{
                  label: ('ADMIN.signatories.fields.' + cle + '.LABEL' | translate),
                  placeholder: ('ADMIN.signatories.fields.' + cle + '.PLACEHOLDER' | translate),
                  hint: cle,
                  fullWidth: true,
                  maxLength: 500,
                  disabled: !canEdit() || saving()
                }"
                [value]="values()[cle]"
                (valueChange)="setValue(cle, $any($event))" />
            }
          </div>
          @if (block.id !== 'company') {
            <p class="preview">
              <span class="preview-label">{{ 'ADMIN.signatories.PREVIEW' | translate }}</span>
              {{ 'ADMIN.signatories.PREVIEW_TEXT' | translate: preview(block.id) }}
            </p>
          }
        </section>
      }
    }
  `,
  styles: [`
    .section-header { display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:16px }
    .col-title      { font-size:13px;font-weight:700;margin:0 }
    .col-sub        { font-size:12px;color:var(--color-text-muted);margin:2px 0 0;max-width:720px }
    .header-actions { display:flex;flex-wrap:wrap;gap:8px }
    .center         { display:flex;justify-content:center;padding:24px }
    .readonly-note  { margin:0 0 12px;font-size:12px;color:var(--color-text-muted) }
    .sig-block      { border:1px solid var(--color-outline-variant);border-radius:12px;padding:16px;margin-bottom:16px;background:var(--color-surface, #fff) }
    .block-title    { font-size:13px;font-weight:700;margin:0 }
    .block-sub      { font-size:12px;color:var(--color-text-muted);margin:2px 0 12px }
    .fields         { display:grid;grid-template-columns:repeat(auto-fill, minmax(240px, 1fr));gap:12px }
    .preview        { margin:14px 0 0;padding:10px 12px;border-radius:8px;background:var(--color-surface-container, #f5f6f8);font-size:12px;font-style:italic;line-height:1.5 }
    .preview-label  { font-style:normal;font-weight:600;margin-right:4px;color:var(--color-text-muted) }
  `],
})
export class DocumentSignatoriesAdminComponent implements OnChanges {
  private svc       = inject(AdminService);
  private t         = inject(TranslateService);
  private notify    = inject(NotificationService);
  private userStore = inject(UserStore);

  paysId = input(179);

  readonly blocks = SIGNATORY_BLOCKS;

  /** ParameterSetController writes: HR_ADMIN_ROLES — same code as the card itself. */
  readonly canEdit = computed(() => ADMIN_WRITE.PARAMETERS.some(p => this.userStore.hasPermission(p)));

  loading = signal(false);
  saving  = signal(false);
  /** The pays' parameter rows as last loaded. */
  rows    = signal<ParameterSet[]>([]);
  /** The form, one entry per SIGNATORY_KEYS. */
  values  = signal<Record<string, string>>(valuesOf([]));

  readonly changes = computed(() => planSignatoryChanges(this.rows(), this.values()));
  readonly dirty   = computed(() => this.changes().length > 0);

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['paysId']) this.load();
  }

  /** `keepEdits`: after a failed save, re-read the rows but leave what the user typed. */
  load(keepEdits = false): void {
    this.loading.set(true);
    this.svc.listParameters(this.paysId()).subscribe({
      next: rows => {
        this.rows.set(rows);
        if (!keepEdits) this.values.set(valuesOf(rows));
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
        this.notify.error(this.t.instant('ADMIN.signatories.ERR_LOAD'));
      },
    });
  }

  setValue(cle: string, value: string | null): void {
    this.values.update(v => ({ ...v, [cle]: value ?? '' }));
  }

  reset(): void {
    this.values.set(valuesOf(this.rows()));
  }

  /** Preview of the « Je soussigné(e) » line, empty fields shown as on the PDF (« ________ »). */
  preview(block: string): Record<string, string> {
    const v = this.values();
    const blank = '________';
    const pick = (suffix: string) => {
      const own = (v[`${block === 'gerant' ? 'GERANT' : 'DG'}_${suffix}`] ?? '').trim();
      // The certificat de travail falls back on the attestation signatory, key by key.
      if (own || block !== 'gerant') return own || blank;
      if (suffix === 'TITLE') return this.t.instant('ADMIN.signatories.GERANT_DEFAULT_TITLE');
      return (v[`DG_${suffix}`] ?? '').trim() || blank;
    };
    return { name: pick('NAME'), cin: pick('CIN'), city: pick('CIN_CITY'), date: pick('CIN_DATE'), title: pick('TITLE') };
  }

  save(): void {
    const ops = this.changes();
    if (!ops.length || !this.canEdit()) return;
    const paysId = this.paysId();
    this.saving.set(true);
    from(ops).pipe(
      concatMap((op): Observable<unknown> => {
        switch (op.kind) {
          case 'create': return this.svc.createParameter({ paysId, cle: op.cle, valeur: op.valeur, description: this.describe(op.cle) });
          case 'patch':  return this.svc.updateParameter(op.id, { paysId, cle: op.cle, valeur: op.valeur });
          case 'delete': return this.svc.deleteParameter(op.id);
        }
      }),
      toArray(),
      map(() => ops.length),
    ).subscribe({
      next: count => {
        this.saving.set(false);
        this.notify.success(this.t.instant('ADMIN.signatories.SAVED', { count }));
        this.load();
      },
      error: err => {
        this.saving.set(false);
        this.notify.error(err?.error?.message ?? this.t.instant('ADMIN.signatories.ERR_SAVE'));
        // Some calls may have gone through before the failure: re-read the server's state,
        // keeping the form so only what is still different gets sent on the next try.
        this.load(true);
      },
    });
  }

  /** Stored description of a created row, so the generic « Paramètres » screen stays readable. */
  private describe(cle: string): string {
    const block = SIGNATORY_BLOCKS.find(b => (b.keys as readonly string[]).includes(cle))!;
    return `${this.t.instant(`ADMIN.signatories.blocks.${block.id}.TITLE`)} — ${this.t.instant(`ADMIN.signatories.fields.${cle}.LABEL`)}`;
  }
}
