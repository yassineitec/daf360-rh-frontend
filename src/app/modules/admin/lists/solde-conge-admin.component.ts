import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  ActionMenuItem, ButtonComponent, DafCellDirective, DataTableComponent, FormFieldComponent,
  SelectComponent, StatusBadgeComponent, TableColumn, TableConfig, TableRow, TimePickerComponent,
  type SelectOption, type TimePickerValue,
} from '@khalilrebhiitec/daf360';
import { CountryPickerService } from '../../../core/country-picker.service';

import { environment } from '../../../../environments/environment';
import { inHeaderPays, injectHeaderPays } from '../../../core/header-pays';
import { NotificationService } from '../../../core/notification.service';
import { ModalComponent } from '../../../shared/modal.component';
import { RowActionsMenuComponent, rowMenuColumn } from '../../../shared/row-actions-menu.component';
import { formatMinutes } from '../../autorisations/autorisation-display';
import { ConfirmService } from '../../../core/confirm.service';

/** One entity, as GET /api/hr/admin/solde-conge returns it (V166). null = not configured. */
interface SoldeRow {
  paysId: number;
  frenchLabel: string | null;
  englishLabel: string | null;
  isoCode: string | null;
  employees: number;
  congeJoursParMois: number | null;
  maladieJoursParMois: number | null;
  autorisationMinutesParMois: number | null;
}

/**
 * /rh/admin › Listes configurables › « Solde congé » : ce qu'un collaborateur acquiert
 * CHAQUE MOIS dans son entité — jours de congé, jours de maladie, heures d'autorisation.
 * Une ligne par pays (drapeaux de la barre, périmètre du rôle côté serveur). Un champ vide
 * = « non configuré ».
 */
@Component({
  selector: 'app-solde-conge-admin',
  standalone: true,
  imports: [
    DataTableComponent, DafCellDirective, StatusBadgeComponent, ButtonComponent, FormFieldComponent,
    TimePickerComponent, ModalComponent, RowActionsMenuComponent, TranslatePipe, SelectComponent,
  ],
  template: `
    <div class="flex min-w-0 flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <p class="text-body-sm text-on-surface-variant">{{ 'ADMIN.soldeConge.intro' | translate }}</p>
        <div class="flex flex-wrap items-center gap-2">
          <!-- Ajoute l'acquisition du mois aux soldes sans attendre le traitement de nuit (V167). -->
          <daf-button [label]="'ADMIN.soldeConge.applyMonth' | translate" variant="secondary"
                      [options]="{ iconStart: 'event_repeat', loading: applying() }" (onClick)="applyMonth()" />
          <daf-button [label]="'ADMIN.soldeConge.addCountry' | translate" variant="teal"
                      [options]="{ iconStart: 'add' }" (onClick)="openAdd()" />
        </div>
      </div>

      @if (error()) {
        <div class="flex items-center gap-2 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
          <span class="material-symbols-outlined text-[18px]">error</span>{{ error() }}
        </div>
      }

      <daf-data-table [columns]="columns()" [rows]="tableRows()" [config]="config()">

        <ng-template dafCell="conge" let-row>
          @if (row['_s'].congeJoursParMois === null) {
            <daf-badge [label]="'ADMIN.soldeConge.notSet' | translate" [options]="{ variant: 'neutral', size: 'sm' }" />
          } @else {
            <div class="flex flex-col">
              <span>{{ days(row['_s'].congeJoursParMois) }}</span>
              <span class="text-body-sm text-on-surface-variant">{{ perYear(row['_s'].congeJoursParMois) }}</span>
            </div>
          }
        </ng-template>

        <ng-template dafCell="maladie" let-row>
          @if (row['_s'].maladieJoursParMois === null) {
            <daf-badge [label]="'ADMIN.soldeConge.notSet' | translate" [options]="{ variant: 'neutral', size: 'sm' }" />
          } @else {
            <div class="flex flex-col">
              <span>{{ days(row['_s'].maladieJoursParMois) }}</span>
              <span class="text-body-sm text-on-surface-variant">{{ perYear(row['_s'].maladieJoursParMois) }}</span>
            </div>
          }
        </ng-template>

        <ng-template dafCell="autorisation" let-row>
          @if (row['_s'].autorisationMinutesParMois === null) {
            <daf-badge [label]="'ADMIN.soldeConge.notSet' | translate" [options]="{ variant: 'neutral', size: 'sm' }" />
          } @else {
            <span>{{ fmt(row['_s'].autorisationMinutesParMois) }}</span>
          }
        </ng-template>

        <ng-template dafCell="_actions" let-row>
          <rh-row-actions [items]="rowMenu()" (itemClick)="open(row['_s'])" />
        </ng-template>
      </daf-data-table>
    </div>

    <app-modal [title]="((adding() ? 'ADMIN.soldeConge.addTitle' : 'ADMIN.soldeConge.modalTitle') | translate)"
               [visible]="showEdit()" size="md" [hasFooter]="true"
               (closed)="showEdit.set(false)">
      @if (adding()) {
        <div class="mb-4">
          <daf-select
            [options]="availableOptions()"
            [selected]="target() ? ['' + target()!.paysId] : []"
            [config]="{ label: ('ADMIN.soldeConge.fieldCountry' | translate), required: true, searchable: true,
                        fullWidth: true, placeholder: ('ADMIN.soldeConge.pickCountry' | translate),
                        hint: (availableLoading() ? ('ADMIN.soldeConge.loadingCountries' | translate)
                               : availableOptions().length ? '' : ('ADMIN.soldeConge.noCountryLeft' | translate)) }"
            (selectedChange)="pickCountry($any($event)[0])" />
        </div>
      }
      @if (target(); as p) {
        <div class="flex flex-col gap-4">
          <div class="flex items-center justify-between gap-3 rounded-xl bg-surface-container-low p-3">
            <div class="flex min-w-0 flex-col">
              <p class="truncate font-semibold">{{ paysName(p) }}</p>
              <p class="text-body-sm text-on-surface-variant">
                {{ 'ADMIN.soldeConge.employees' | translate: { n: p.employees } }}
              </p>
            </div>
            <span class="material-symbols-outlined text-[22px] text-tertiary">event_available</span>
          </div>

          <p class="text-body-sm text-on-surface-variant">{{ 'ADMIN.soldeConge.modalIntro' | translate }}</p>

          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <daf-form-field
              [options]="{ label: ('ADMIN.soldeConge.fieldConge' | translate), type: 'number', fullWidth: true,
                           placeholder: ('ADMIN.soldeConge.notSet' | translate),
                           hint: hintDays(conge()), error: congeInvalid() ? ('ADMIN.soldeConge.errRange' | translate) : undefined }"
              [value]="conge()"
              (valueChange)="conge.set($any($event))" />
            <daf-form-field
              [options]="{ label: ('ADMIN.soldeConge.fieldMaladie' | translate), type: 'number', fullWidth: true,
                           placeholder: ('ADMIN.soldeConge.notSet' | translate),
                           hint: hintDays(maladie()), error: maladieInvalid() ? ('ADMIN.soldeConge.errRange' | translate) : undefined }"
              [value]="maladie()"
              (valueChange)="maladie.set($any($event))" />
          </div>

          <daf-time-picker
            [value]="autorisation()"
            (valueChange)="autorisation.set($event)"
            [config]="{ label: ('ADMIN.soldeConge.fieldAutorisation' | translate),
                        placeholder: ('ADMIN.soldeConge.notSet' | translate),
                        hint: ('ADMIN.soldeConge.hintAutorisation' | translate),
                        fullWidth: true, display: 'both', maxHours: 80, minuteStep: 5,
                        resetLabel: ('ADMIN.soldeConge.clear' | translate),
                        confirmLabel: ('ADMIN.soldeConge.ok' | translate) }" />

          @if (editError()) { <div class="text-[13px] text-danger">{{ editError() }}</div> }
        </div>
      }
      <div slot="footer">
        <daf-button [label]="('ADMIN.soldeConge.cancel' | translate)" variant="secondary"
                    (onClick)="showEdit.set(false)" />
        <daf-button [label]="('ADMIN.soldeConge.save' | translate)" variant="teal"
                    [options]="{ loading: saving(), disabled: !target() || congeInvalid() || maladieInvalid() || (adding() && nothingSet()) }"
                    (onClick)="save()" />
      </div>
    </app-modal>
  `,
})
export class SoldeCongeAdminComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly pays = injectHeaderPays();
  private readonly translate = inject(TranslateService);
  private readonly notify = inject(NotificationService);
  private readonly base = `${environment.hrApiUrl}/api/hr/admin/solde-conge`;
  private readonly confirm = inject(ConfirmService);

  /** « Appliquer le mois » en cours. */
  readonly applying = signal(false);

  readonly rows = signal<SoldeRow[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

  readonly showEdit = signal(false);
  readonly saving = signal(false);
  readonly editError = signal<string | null>(null);
  readonly target = signal<SoldeRow | null>(null);

  /** '' / null = non configuré ; sinon un nombre de jours (2 décimales max). */
  readonly conge = signal<number | string | null>(null);
  readonly maladie = signal<number | string | null>(null);
  readonly autorisation = signal<TimePickerValue | null>(null);

  /** Fenêtre ouverte par « Ajouter un pays » (choix du pays en tête). */
  readonly adding = signal(false);
  /** Pays du périmètre pas encore listés (GET …/available). */
  readonly available = signal<SoldeRow[]>([]);
  readonly availableLoading = signal(false);
  readonly availableOptions = computed<SelectOption[]>(() =>
    this.available().map(r => ({ value: String(r.paysId), label: this.paysName(r) })));

  /** Un pays ajouté sans aucune valeur resterait invisible (rien de configuré) : on l'interdit. */
  readonly nothingSet = computed(() =>
    this.num(this.conge()) === null && this.num(this.maladie()) === null && this.autorisation() === null);

  /** Pays du sélecteur de la barre : seuls eux suivent les drapeaux. */
  private readonly countryPicker = inject(CountryPickerService);

  readonly congeInvalid = computed(() => this.invalidDays(this.conge()));
  readonly maladieInvalid = computed(() => this.invalidDays(this.maladie()));

  protected readonly fmt = formatMinutes;

  /**
   * Ajoute aux soldes l'acquisition du mois en cours (congé, maladie) pour les collaborateurs
   * qui ne l'ont pas encore reçue — le serveur l'historise, un second clic n'ajoute rien.
   */
  async applyMonth(): Promise<void> {
    const month = new Date().toLocaleDateString(this.translate.currentLang() === 'en' ? 'en-GB' : 'fr-FR',
      { month: 'long', year: 'numeric' });
    const ok = await this.confirm.ask({
      title: this.translate.instant('ADMIN.soldeConge.applyTitle'),
      message: this.translate.instant('ADMIN.soldeConge.applyMessage', { month }),
      confirmLabel: this.translate.instant('ADMIN.soldeConge.applyConfirm'),
      cancelLabel: this.translate.instant('ADMIN.soldeConge.cancel'),
      icon: 'event_repeat',
    });
    if (!ok) return;
    this.applying.set(true);
    this.http.post<{ month: string; congeCredited: number; maladieCredited: number }>(`${this.base}/accruals/run`, null)
      .subscribe({
        next: r => {
          this.applying.set(false);
          const key = r.congeCredited || r.maladieCredited ? 'ADMIN.soldeConge.applied' : 'ADMIN.soldeConge.appliedNothing';
          this.notify.success(this.translate.instant(key, { conge: r.congeCredited, maladie: r.maladieCredited, month }));
        },
        error: () => {
          this.applying.set(false);
          this.notify.error(this.translate.instant('ADMIN.soldeConge.applyError'));
        },
      });
  }

  ngOnInit(): void {
    this.countryPicker.load();
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.http.get<SoldeRow[]>(this.base).subscribe({
      next: r => { this.rows.set(r ?? []); this.loading.set(false); },
      error: () => {
        this.rows.set([]);
        this.error.set(this.translate.instant('ADMIN.soldeConge.errLoad'));
        this.loading.set(false);
      },
    });
  }

  columns(): TableColumn[] {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant('ADMIN.soldeConge.' + k);
    return [
      { key: 'pays', label: t('colCountry') },
      { key: 'employees', label: t('colEmployees'), align: 'right', width: '120px' },
      { key: 'conge', label: t('colConge'), width: '180px' },
      { key: 'maladie', label: t('colMaladie'), width: '180px' },
      { key: 'autorisation', label: t('colAutorisation'), width: '180px' },
      rowMenuColumn(),
    ];
  }

  readonly rowMenu = computed<ActionMenuItem[]>(() => {
    this.translate.currentLang();
    return [{ id: 'edit', icon: 'edit', label: this.translate.instant('ADMIN.soldeConge.edit') }];
  });

  tableRows(): TableRow[] {
    // Un pays hors du sélecteur de la barre (aucun collaborateur, ajouté ici) ne peut pas être
    // coché : il reste toujours affiché, sinon il disparaîtrait dès qu'un drapeau est coché.
    const inPicker = new Set(this.countryPicker.countries().map(c => Number(c.id)));
    return this.rows().filter(r => !inPicker.has(r.paysId) || inHeaderPays(this.pays(), r.paysId)).map(r => ({
      id: r.paysId,
      pays: this.paysName(r),
      employees: r.employees,
      _s: r,
    } as unknown as TableRow));
  }

  config(): TableConfig {
    return {
      loading: this.loading(),
      skeletonRows: 5,
      resizableColumns: true,
      emptyMessage: this.translate.instant('ADMIN.soldeConge.empty'),
    } as TableConfig;
  }

  paysName(r: SoldeRow): string {
    const en = (this.translate.currentLang() ?? '').toString().startsWith('en');
    return (en ? r.englishLabel || r.frenchLabel : r.frenchLabel || r.englishLabel) ?? r.isoCode ?? String(r.paysId);
  }

  /** « 2,5 j » dans la langue courante. */
  days(v: number): string {
    return this.translate.instant('ADMIN.soldeConge.days', { n: this.numFmt(v) });
  }

  /** « soit 30 j / an ». */
  perYear(v: number): string {
    return this.translate.instant('ADMIN.soldeConge.perYear', { n: this.numFmt(Math.round(v * 12 * 100) / 100) });
  }

  hintDays(v: number | string | null): string {
    const n = this.num(v);
    return n === null
      ? this.translate.instant('ADMIN.soldeConge.emptyMeansNotSet')
      : this.perYear(n);
  }

  /** « Ajouter un pays » : même fenêtre, pays à choisir d'abord. */
  openAdd(): void {
    this.adding.set(true);
    this.target.set(null);
    this.editError.set(null);
    this.conge.set(null);
    this.maladie.set(null);
    this.autorisation.set(null);
    this.showEdit.set(true);
    this.availableLoading.set(true);
    this.http.get<SoldeRow[]>(`${this.base}/available`).subscribe({
      next: r => { this.available.set(r ?? []); this.availableLoading.set(false); },
      error: () => {
        this.available.set([]);
        this.availableLoading.set(false);
        this.editError.set(this.translate.instant('ADMIN.soldeConge.errLoadCountries'));
      },
    });
  }

  pickCountry(id: string | undefined): void {
    const row = this.available().find(r => String(r.paysId) === id) ?? null;
    this.target.set(row ? { ...row, employees: row.employees ?? 0 } : null);
  }

  open(row: SoldeRow): void {
    this.adding.set(false);
    this.target.set(row);
    this.editError.set(null);
    this.conge.set(row.congeJoursParMois);
    this.maladie.set(row.maladieJoursParMois);
    const m = row.autorisationMinutesParMois;
    this.autorisation.set(m == null ? null : { hours: Math.floor(m / 60), minutes: m % 60, seconds: 0 });
    this.showEdit.set(true);
  }

  save(): void {
    const p = this.target();
    if (!p || this.congeInvalid() || this.maladieInvalid() || (this.adding() && this.nothingSet())) return;
    this.saving.set(true);
    this.editError.set(null);
    const a = this.autorisation();
    this.http.put<SoldeRow>(`${this.base}/${p.paysId}`, {
      congeJoursParMois: this.num(this.conge()),
      maladieJoursParMois: this.num(this.maladie()),
      autorisationMinutesParMois: a ? a.hours * 60 + a.minutes : null,
    }).subscribe({
      next: () => {
        this.saving.set(false);
        this.showEdit.set(false);
        this.notify.success(this.translate.instant('ADMIN.soldeConge.saved'));
        this.load();
      },
      error: e => {
        this.saving.set(false);
        this.editError.set(e?.error?.message ?? e?.error?.detail ?? this.translate.instant('ADMIN.soldeConge.errSave'));
      },
    });
  }

  private numFmt(v: number): string {
    const lang = (this.translate.currentLang() ?? 'fr').toString();
    return new Intl.NumberFormat(lang.startsWith('en') ? 'en-US' : lang.startsWith('ar') ? 'ar' : 'fr-FR',
      { maximumFractionDigits: 2 }).format(v);
  }

  /** '' et null = non configuré (pas 0 : `Number('')` vaut 0). Virgule acceptée. */
  private num(v: number | string | null): number | null {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(String(v).replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }

  /** Hors 0–31 jours, ou plus de 2 décimales : refusé aussi par le serveur. */
  private invalidDays(v: number | string | null): boolean {
    if (v === null || v === undefined || v === '') return false;
    const n = this.num(v);
    return n === null || n < 0 || n > 31 || Math.abs(Math.round(n * 100) - n * 100) > 1e-9;
  }
}
