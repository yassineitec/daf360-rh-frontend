import { Component, Injector, Input, OnInit, TemplateRef, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { rememberPageState } from '../../core/page-state';
import { injectHeaderPays } from '../../core/header-pays';
import { ActivatedRoute } from '@angular/router';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { Observable } from 'rxjs';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  AvatarComponent, DafCellDirective, DataTableComponent, FilterField, FilterResult,
  FormFieldComponent, MetricCardComponent, ModalService, ModalRef, PageComponent,
  PageHeaderComponent, PaginationComponent, SearchToolbarComponent, SearchToolbarFilterConfig,
  SortDirection, StatusBadgeComponent, TableAction, TableColumn, TableConfig, TableRow,
} from '@khalilrebhiitec/daf360';
import { AbsenceTabsComponent, absenceBreadcrumbs, absencePageMotion } from '../../shared/absence-tabs/absence-tabs';

import { NotificationService } from '../../core/notification.service';
import { UserStore } from '../../core/user.store';
import { saveBlob } from '../../shared/utils/file-download.utils';
import { errorMessage, etatVariant } from '../autorisations/autorisation-display';
import { TeletravailService } from './teletravail.service';
import {
  TeletravailCounts, TeletravailEtat, TeletravailFilter, TeletravailPage, TeletravailRow,
} from './models/teletravail.model';
import { categoryIcon, categoryVariant, formatJours } from './teletravail-display';
import { RequestHistoryComponent } from '../../shared/history/request-history.component';
import { ExcelExportButtonComponent } from '../../shared/excel-export-button.component';
import { RowActionsMenuComponent, rowMenuColumn } from '../../shared/row-actions-menu.component';

/** A multi-select value as a clean array — also reads a single string (older saved state). */
function many(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string' && x !== '');
  return typeof v === 'string' && v !== '' ? [v] : [];
}

/** Which queue this page is showing. */
export type TeletravailScope = 'queue' | 'mine' | 'team' | 'global';

/**
 * The four télétravail screens — `/rh/teletravail/{queue,mine,team,global}`.
 *
 * ONE COMPONENT, FOUR ROUTES, exactly as AutorisationListComponent: the scope decides which
 * endpoint is called, which title is shown, whether the decision actions appear, and whether
 * archiving is offered — nothing else.
 *
 * WHAT IS DIFFERENT FROM AN AUTORISATION
 * -----------------------------------------------------------------------------
 * The duration is a DAY or a HALF day, not a slot of minutes, and approving one DEBITS
 * soldeTeletravail. So the summary shows the half of the day, the approve modal says how
 * much the balance moves, and the archive modal says whether it moves back — the timesheet's
 * archive confirmation promised a refund even for requests that had never been debited.
 */
@Component({
  selector: 'app-teletravail-list',
  standalone: true,
  imports: [RequestHistoryComponent, ExcelExportButtonComponent,
    PageComponent, PageHeaderComponent, MetricCardComponent, SearchToolbarComponent,
    PaginationComponent, DataTableComponent, DafCellDirective, StatusBadgeComponent,
    AvatarComponent, FormFieldComponent, TranslatePipe, DatePipe, NgTemplateOutlet,
    AbsenceTabsComponent, RowActionsMenuComponent,
  ],
  template: `
    <daf-page [loading]="firstLoad() && pageMotion() === 'slide'" [kpis]="4" [breadcrumbs]="true" [motion]="pageMotion()">

      <!-- No icon on the page header: platform convention. Title = the family, the scope is the tab. -->
      <daf-page-header
        [title]="'NAV.TELETRAVAIL' | translate"
        [subtitle]="subtitleKey() | translate"
        [breadcrumbs]="breadcrumbs()">
      </daf-page-header>

      <!-- Counted over the whole scope by its own endpoint, never over the current page. -->
      <section class="grid grid-cols-4 gap-2 sm:gap-6">
        <daf-metric-card
          [label]="'TELETRAVAIL.KPI.TOTAL' | translate" [value]="kpi()['TOTAL']"
          [options]="{ icon: 'home_work', iconColor: 'text-primary', iconBg: 'bg-primary/10' }" />
        <daf-metric-card
          [label]="'TELETRAVAIL.KPI.PENDING' | translate" [value]="kpi()['EN_ATTENTE']"
          [options]="{ icon: 'hourglass_top', iconColor: 'text-warning', iconBg: 'bg-warning/10' }" />
        <daf-metric-card
          [label]="'TELETRAVAIL.KPI.APPROVED' | translate" [value]="kpi()['VALIDE']"
          [options]="{ icon: 'check_circle', iconColor: 'text-success', iconBg: 'bg-success/10' }" />
        <daf-metric-card
          [label]="'TELETRAVAIL.KPI.REFUSED' | translate" [value]="kpi()['REFUSE']"
          [options]="{ icon: 'cancel', iconColor: 'text-danger', iconBg: 'bg-danger/10' }" />
      </section>

      <!-- Les onglets de la page, sous les KPI de l'onglet ouvert. -->
      <rh-absence-tabs />

      <daf-search-toolbar
        [placeholder]="'TELETRAVAIL.SEARCH' | translate"
        [value]="search()"
        [debounce]="300"
        (valueChange)="onSearch($event)"
        [filterFields]="filterFields()"
        [filterConfig]="filterConfig()"
        (filterApply)="applyFilters($event)"
        [table]="ttTable">
        <!-- Country-wide view only, projected just left of « Filtres »: the export replaces
             the timesheet's, same filters as the list. -->
        @if (scope === 'global') {
          <app-excel-export-button
            [title]="'COMMON.exportExcel' | translate"
            [loading]="exporting()"
            (pressed)="exportExcel()" />
        }
      </daf-search-toolbar>

      @if (error()) {
        <div class="flex items-center gap-2 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
          <span class="material-symbols-outlined text-[18px]">error</span>{{ error() }}
        </div>
      }

      <daf-data-table #ttTable [columns]="columns()" [rows]="tableRows()" [config]="tableConfig()"
                      (sortChange)="onSort($event)" class="block min-w-0">

        <ng-template dafCell="collaborateur" let-row>
          <div class="flex min-w-0 items-center gap-2">
            <daf-avatar [data]="{ name: row['_s'].collaborateurNom ?? '—',
                                  avatarUrl: row['_s'].collaborateurAvatarUrl }" size="sm" />
            <span class="truncate">{{ row['_s'].collaborateurNom ?? '—' }}</span>
          </div>
        </ng-template>

        <!-- The half of the day, and what it costs — a morning and a full day must not look alike. -->
        <ng-template dafCell="duree" let-row>
          <div class="flex min-w-0 items-center gap-1.5">
            <span class="material-symbols-outlined text-[16px] text-on-surface-variant">{{ icon(row['_s'].category) }}</span>
            <daf-badge [label]="row['_s'].categoryLabel ?? row['_s'].category"
                       [options]="{ variant: catVariant(row['_s'].category), size: 'sm' }" />
          </div>
        </ng-template>

        <ng-template dafCell="etat" let-row>
          <div class="flex items-center gap-1.5">
            <daf-badge [label]="row['_s'].etatLabel"
                       [options]="{ variant: variant(row['_s'].etatDemande), size: 'sm', dot: true }" />
            @if (row['_s'].settled) {
              <daf-badge [label]="'TELETRAVAIL.SETTLED' | translate"
                         [options]="{ variant: 'info', size: 'sm' }" />
            }
          </div>
        </ng-template>

        <ng-template dafCell="_actions" let-row>
          <rh-row-actions [actions]="rowActions()" [row]="row" />
        </ng-template>
      </daf-data-table>

      @if (totalPages() > 0) {
        <daf-pagination
          [currentPage]="currentPage()" [totalPages]="totalPages()"
          [totalElements]="totalElements()" [pageSize]="pageSize()"
          [pageSizeOptions]="pageSizeOptions"
          [perPageLabel]="'PROFILES.LIST.PER_PAGE' | translate"
          [summaryLabel]="'PROFILES.LIST.RANGE_SUMMARY' | translate"
          (pageChange)="onPageChange($event)" (pageSizeChange)="onPageSizeChange($event)" />
      }

      <!-- ── Modal bodies ─────────────────────────────────────────────────────
           Every action restates WHICH request it acts on — who, which day, which half —
           before saying what the action does, and what happens to the balance. -->

      <ng-template #summaryTpl>
        @if (detailRow(); as r) {
          <div class="flex flex-col gap-3 rounded-xl bg-surface-container-low p-3">
            <div class="flex items-center justify-between gap-3">
              <div class="flex min-w-0 items-center gap-3">
                <daf-avatar [data]="{ name: r.collaborateurNom ?? '—',
                                      avatarUrl: r.collaborateurAvatarUrl }" size="md" />
                <div class="flex min-w-0 flex-col">
                  <span class="truncate font-semibold">{{ r.collaborateurNom ?? '—' }}</span>
                  @if (r.responsableNom) {
                    <span class="truncate text-body-sm text-on-surface-variant">
                      {{ 'TELETRAVAIL.APPROVER' | translate }} : {{ r.responsableNom }}
                    </span>
                  }
                </div>
              </div>
              <daf-badge [label]="r.etatLabel"
                         [options]="{ variant: variant(r.etatDemande), size: 'sm', dot: true }" />
            </div>
            <div class="grid grid-cols-3 gap-2">
              <div class="flex flex-col gap-0.5">
                <span class="text-label-sm text-on-surface-variant">{{ 'TELETRAVAIL.COL.DATE' | translate }}</span>
                <span class="text-body-md font-medium">{{ r.dateTeletravail | date: 'EEE dd/MM/yyyy' }}</span>
              </div>
              <div class="flex flex-col gap-0.5">
                <span class="text-label-sm text-on-surface-variant">{{ 'TELETRAVAIL.COL.DURATION' | translate }}</span>
                <span class="flex items-center gap-1 text-body-md font-medium">
                  <span class="material-symbols-outlined text-[16px] text-tertiary">{{ icon(r.category) }}</span>
                  {{ r.categoryLabel ?? r.category }}
                </span>
              </div>
              <div class="flex flex-col gap-0.5">
                <span class="text-label-sm text-on-surface-variant">{{ 'TELETRAVAIL.DAYS' | translate }}</span>
                <span class="text-body-md font-semibold">{{ jours(r.jours) }}</span>
              </div>
            </div>
            @if (r.reason) {
              <div class="flex flex-col gap-0.5">
                <span class="text-label-sm text-on-surface-variant">{{ 'TELETRAVAIL.REASON' | translate }}</span>
                <p class="text-body-md whitespace-pre-line">{{ r.reason }}</p>
              </div>
            }
          </div>
        }
      </ng-template>

      <ng-template #detailTpl>
        @if (detailRow(); as r) {
          <div class="flex flex-col gap-4">
            <ng-container [ngTemplateOutlet]="summaryTpl" />

            @if (r.motifRefus) {
              <div class="flex flex-col gap-1 rounded-xl bg-danger/10 p-3">
                <span class="text-label-sm text-danger">{{ 'TELETRAVAIL.MOTIF_REFUS' | translate }}</span>
                <p class="text-body-md whitespace-pre-line">{{ r.motifRefus }}</p>
              </div>
            }
            @if (r.motifAnnulation) {
              <div class="flex flex-col gap-1 rounded-xl bg-surface-container-low p-3">
                <span class="text-label-sm text-on-surface-variant">{{ 'TELETRAVAIL.MOTIF_ANNULATION' | translate }}</span>
                <p class="text-body-md whitespace-pre-line">{{ r.motifAnnulation }}</p>
              </div>
            }

            @if (r.balanceDebited) {
              <p class="m-0 flex items-center gap-2 text-body-sm text-on-surface-variant">
                <span class="material-symbols-outlined text-[16px]">account_balance_wallet</span>
                {{ 'TELETRAVAIL.DEBITED_HINT' | translate: { days: jours(r.jours) } }}
              </p>
            }

            <!-- Every step of the request, oldest first (RequestHistoryService): who filed it,
                 edits, the decision and its motive, withdrawal or archive. -->
            <rh-request-history kind="teletravail" [requestId]="r.id" [etat]="r.etatDemande" />
          </div>
        }
      </ng-template>

      <ng-template #approveTpl>
        @if (detailRow(); as r) {
          <div class="flex flex-col gap-3">
            <ng-container [ngTemplateOutlet]="summaryTpl" />
            <p class="flex items-start gap-2 text-body-md">
              <span class="material-symbols-outlined text-[18px] text-success">check_circle</span>
              {{ 'TELETRAVAIL.APPROVE_INTRO' | translate: { days: jours(r.jours) } }}
            </p>
          </div>
        }
      </ng-template>

      <ng-template #refuseTpl>
        <div class="flex flex-col gap-3">
          <ng-container [ngTemplateOutlet]="summaryTpl" />
          <p class="flex items-start gap-2 text-body-md">
            <span class="material-symbols-outlined text-[18px] text-tertiary">info</span>
            {{ 'TELETRAVAIL.REFUSE_INTRO' | translate }}
          </p>
          <daf-form-field
            [options]="{ label: ('TELETRAVAIL.MOTIF_REFUS' | translate), type: 'textarea',
                         required: true, fullWidth: true, rows: 3,
                         placeholder: ('TELETRAVAIL.MOTIF_PH' | translate) }"
            [value]="motif()"
            (valueChange)="motif.set($any($event) ?? '')" />
        </div>
      </ng-template>

      <ng-template #withdrawTpl>
        <div class="flex flex-col gap-3">
          <ng-container [ngTemplateOutlet]="summaryTpl" />
          <p class="flex items-start gap-2 text-body-md">
            <span class="material-symbols-outlined text-[18px] text-tertiary">info</span>
            {{ 'TELETRAVAIL.WITHDRAW_INTRO' | translate }}
          </p>
          <daf-form-field
            [options]="{ label: ('TELETRAVAIL.MOTIF_ANNULATION' | translate), type: 'textarea',
                         required: true, fullWidth: true, rows: 3,
                         placeholder: ('TELETRAVAIL.MOTIF_PH' | translate) }"
            [value]="motif()"
            (valueChange)="motif.set($any($event) ?? '')" />
        </div>
      </ng-template>

      <ng-template #archiveTpl>
        @if (detailRow(); as r) {
          <div class="flex flex-col gap-3">
            <ng-container [ngTemplateOutlet]="summaryTpl" />
            <p class="flex items-start gap-2 text-body-md">
              <span class="material-symbols-outlined text-[18px] text-tertiary">info</span>
              {{ (r.balanceDebited ? 'TELETRAVAIL.ARCHIVE_INTRO_REFUND' : 'TELETRAVAIL.ARCHIVE_INTRO')
                 | translate: { days: jours(r.jours) } }}
            </p>
          </div>
        }
      </ng-template>

    </daf-page>
  `,
})
export class TeletravailListComponent implements OnInit {
  /** « Télétravail › onglet actif » — the screens of the family are tabs of one page. */
  readonly breadcrumbs = absenceBreadcrumbs();
  readonly pageMotion = absencePageMotion();

  /** Read from the route's data.scope — rh-frontend has no withComponentInputBinding(). */
  @Input() scope: TeletravailScope = 'queue';

  private readonly route = inject(ActivatedRoute);
  private readonly svc = inject(TeletravailService);
  private readonly modal = inject(ModalService);
  private readonly notify = inject(NotificationService);
  private readonly translate = inject(TranslateService);
  private readonly userStore = inject(UserStore);

  private readonly injector = inject(Injector);
  readonly firstLoad = signal(true);
  readonly loading = signal(false);
  readonly working = signal(false);
  readonly error = signal<string | null>(null);

  readonly rows = signal<TeletravailRow[]>([]);
  readonly kpi = signal<TeletravailCounts>({});

  readonly search = signal('');
  readonly etatFilter = signal<TeletravailEtat[]>([]);   // multi-sélection (2026-12-29) ; vide = tous
  readonly fromFilter = signal<string | null>(null);
  readonly toFilter = signal<string | null>(null);

  readonly currentPage = signal(0);
  readonly pageSize = signal(10);
  readonly totalPages = signal(0);
  readonly totalElements = signal(0);
  readonly pageSizeOptions = [10, 25, 50];

  readonly sortKey = signal('dateTeletravail');
  readonly sortDir = signal<'asc' | 'desc'>('desc');

  private readonly detailTpl = viewChild.required<TemplateRef<unknown>>('detailTpl');
  private readonly refuseTpl = viewChild.required<TemplateRef<unknown>>('refuseTpl');
  private readonly approveTpl = viewChild.required<TemplateRef<unknown>>('approveTpl');
  private readonly withdrawTpl = viewChild.required<TemplateRef<unknown>>('withdrawTpl');
  private readonly archiveTpl = viewChild.required<TemplateRef<unknown>>('archiveTpl');
  /** The row every open modal is about — the shared summary block reads it. */
  readonly detailRow = signal<TeletravailRow | null>(null);
  readonly motif = signal('');

  protected readonly variant = etatVariant;
  protected readonly catVariant = categoryVariant;
  protected readonly icon = categoryIcon;

  protected jours(n: number | null | undefined): string {
    return formatJours(n, this.translate.currentLang() ?? 'fr');
  }

  ngOnInit(): void {
    const fromRoute = this.route.snapshot.data['scope'] as TeletravailScope | undefined;
    if (fromRoute) this.scope = fromRoute;
    this.loadedPays = this.pays();
    // Recherche, filtres, tri et page gardés en changeant de page RH (une mémoire par file).
    rememberPageState(`teletravail.${this.scope}`, {
      search: this.search, etatFilter: this.etatFilter, fromFilter: this.fromFilter,
      toFilter: this.toFilter, currentPage: this.currentPage, pageSize: this.pageSize,
      sortKey: this.sortKey, sortDir: this.sortDir,
    }, this.injector);
    // Un état mémorisé avant la multi-sélection porte une chaîne : remis en tableau.
    this.etatFilter.set(many(this.etatFilter()) as TeletravailEtat[]);
    this.refreshAll();
  }

  // ── Titles ────────────────────────────────────────────────────────────────

  titleKey(): string    { return 'TELETRAVAIL.TITLE_' + this.scope.toUpperCase(); }
  subtitleKey(): string { return 'TELETRAVAIL.SUB_' + this.scope.toUpperCase(); }

  private get canDecide(): boolean { return this.scope === 'queue'; }
  /** Review RH-046: PUT /{id}/archive demands DELETE_LEAVE — GET_GLOBAL_LEAVES alone got a 403. */
  private get canArchive(): boolean { return this.scope === 'global' && this.userStore.hasPermission('DELETE_LEAVE'); }
  /** Review RH-044: PUT /{id}/withdraw demands ADD_LEAVE — a GET_LEAVES-only reader got a 403. */
  private get canWithdraw(): boolean { return this.scope === 'mine' && this.userStore.hasPermission('ADD_LEAVE'); }

  // ── Data ──────────────────────────────────────────────────────────────────

  readonly exporting = signal(false);

  /** The global scope, with the filters on screen, as an Excel file. */
  exportExcel(): void {
    this.exporting.set(true);
    const f: TeletravailFilter = {
      etat: this.etatFilter(), from: this.fromFilter(), to: this.toFilter(), search: this.search(),
      sort: this.sortKey(), dir: this.sortDir(), paysId: this.pays(),
    };
    this.svc.exportGlobal(f, this.translate.currentLang() ?? 'fr').subscribe({
      next: (blob) => { saveBlob(blob, 'teletravail.xlsx'); this.exporting.set(false); },
      error: (e) => {
        this.exporting.set(false);
        this.notify.error(errorMessage(e, this.translate.instant('COMMON.exportError')));
      },
    });
  }

  private fetch(): Observable<TeletravailPage> {
    const lang = this.translate.currentLang() ?? 'fr';
    const f: TeletravailFilter = {
      etat: this.etatFilter(), from: this.fromFilter(), to: this.toFilter(), search: this.search(),
      page: this.currentPage(), size: this.pageSize(),
      sort: this.sortKey(), dir: this.sortDir(),
      // Les drapeaux de la navbar ne bornent que la vue globale.
      paysId: this.scope === 'global' ? this.pays() : undefined,
    };
    switch (this.scope) {
      case 'mine':   return this.svc.mine(f, lang);
      case 'team':   return this.svc.team(f, lang);
      case 'global': return this.svc.global(f, lang);
      default:       return this.svc.queue(f, lang);
    }
  }

  // ── Pays : les drapeaux cochés dans la navbar (vue « global » seulement) ───
  /** `179,64` ; undefined = « Tous les pays » (tout le périmètre du rôle). */
  readonly pays = injectHeaderPays();
  /** Pays des données affichées — ne recharger que sur un VRAI changement de drapeaux. */
  private loadedPays: string | undefined;
  /** Incrémenté à chaque chargement : une réponse lente d'une requête précédente est ignorée. */
  private loadSeq = 0;

  /** Changement de drapeaux = page 1, liste et compteurs de la vue globale rechargés. */
  private readonly followHeaderPays = effect(() => {
    const pays = this.pays();
    untracked(() => {
      if (pays === this.loadedPays || this.scope !== 'global') return;
      this.loadedPays = pays;
      this.currentPage.set(0);
      this.refreshAll();
    });
  });

  refreshAll(): void {
    this.load();
    // Review RH-045: « Mon équipe » counts the team (it fell back to "mine", the caller's own).
    const countScope: 'manager' | 'mine' | 'team' | 'global' =
      this.scope === 'queue' ? 'manager' : this.scope;
    this.svc.counts(countScope, countScope === 'global' ? this.pays() : undefined).subscribe({
      next: c => this.kpi.set(c),
      // A failed count costs the four figures and nothing else — the table still renders.
      error: () => { /* keep the last known figures */ },
    });
  }

  private load(): void {
    this.loading.set(true);
    this.error.set(null);
    const seq = ++this.loadSeq;
    this.fetch().subscribe({
      next: p => {
        if (seq !== this.loadSeq) return;
        this.rows.set(p.content ?? []);
        this.totalPages.set(p.totalPages);
        this.totalElements.set(p.totalElements);
        this.loading.set(false);
        this.firstLoad.set(false);
      },
      error: e => {
        this.rows.set([]);
        this.error.set(errorMessage(e, this.translate.instant('TELETRAVAIL.ERR_LOAD')));
        this.loading.set(false);
        this.firstLoad.set(false);
      },
    });
  }

  // ── Table ─────────────────────────────────────────────────────────────────

  columns(): TableColumn[] {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant('TELETRAVAIL.COL.' + k);
    const cols: TableColumn[] = [];
    // The employee column is noise on "mine" — every row is the same person.
    if (this.scope !== 'mine') cols.push({ key: 'collaborateur', label: t('EMPLOYEE') });
    cols.push(
      { key: 'dateTeletravail', label: t('DATE'), sortable: true, width: '130px' },
      { key: 'duree', label: t('DURATION'), width: '200px' },
      { key: 'reason', label: t('REASON') },
      { key: 'etat', label: t('STATE'), sortable: true, width: '190px' },
      { key: 'motifRefus', label: t('MOTIF') },
      rowMenuColumn(),
    );
    return cols;
  }

  /** `_s` carries the typed row through the table's untyped map — the module's convention. */
  tableRows(): TableRow[] {
    return this.rows().map(r => ({
      id: r.id,
      dateTeletravail: r.dateTeletravail,
      reason: r.reason ?? '—',
      motifRefus: r.motifRefus ?? '—',
      etat: r.etatDemande,
      _s: r,
    } as unknown as TableRow));
  }

  tableConfig(): TableConfig {
    return {
      manualSort: true,
      resizableColumns: true,
      columnPicker: true,
      loading: this.loading(),
      skeletonRows: this.pageSize(),
      emptyMessage: this.translate.instant('TELETRAVAIL.EMPTY'),
    } as TableConfig;
  }

  /** Actions de ligne, regroupées dans le menu ⋮ de la colonne `_actions`. */
  protected readonly rowActions = computed(() => this.actions());

  private actions(): TableAction[] {
    this.translate.currentLang();
    const src = (row: TableRow) => row['_s'] as TeletravailRow;
    const pending = (row: TableRow) => src(row).etatDemande === 'EN_ATTENTE';

    return [
      {
        id: 'view', icon: 'visibility',
        tooltip: this.translate.instant('TELETRAVAIL.CONSULT'),
        onClick: (row) => this.openDetail(src(row)),
      },
      {
        id: 'approve', icon: 'check_circle',
        tooltip: this.translate.instant('TELETRAVAIL.APPROVE'),
        hidden: (row) => !this.canDecide || !pending(row),
        disabled: () => this.working(),
        onClick: (row) => this.confirmApprove(src(row)),
      },
      {
        id: 'refuse', icon: 'cancel', variant: 'danger',
        tooltip: this.translate.instant('TELETRAVAIL.REFUSE'),
        hidden: (row) => !this.canDecide || !pending(row),
        disabled: () => this.working(),
        onClick: (row) => this.openRefuse(src(row)),
      },
      {
        id: 'withdraw', icon: 'undo', variant: 'danger',
        tooltip: this.translate.instant('TELETRAVAIL.WITHDRAW'),
        hidden: (row) => !this.canWithdraw || !pending(row),
        disabled: () => this.working(),
        onClick: (row) => this.openWithdraw(src(row)),
      },
      {
        id: 'archive', icon: 'archive',
        tooltip: this.translate.instant('TELETRAVAIL.ARCHIVE'),
        hidden: (row) => !this.canArchive || src(row).etatDemande === 'ARCHIVE',
        disabled: () => this.working(),
        onClick: (row) => this.confirmArchive(src(row)),
      },
    ];
  }

  onSort(e: { key: string; dir: SortDirection }): void {
    this.sortKey.set(e.key);
    this.sortDir.set(e.dir === 'asc' ? 'asc' : 'desc');
    this.currentPage.set(0);
    this.load();
  }

  onPageChange(p: number): void { this.currentPage.set(p); this.load(); }

  onPageSizeChange(s: number): void {
    this.pageSize.set(s);
    this.currentPage.set(0);
    this.load();
  }

  // ── Search and filters ────────────────────────────────────────────────────

  onSearch(value: string): void {
    this.search.set(value);
    this.currentPage.set(0);
    this.load();
  }

  filterFields(): FilterField[] {
    this.translate.currentLang();
    const fields: FilterField[] = [{
      name: 'etat',
      label: this.translate.instant('TELETRAVAIL.COL.STATE'),
      type: 'multiselect',
      placeholder: this.translate.instant('TELETRAVAIL.FILTER.ALL'),
      options: (['EN_ATTENTE', 'VALIDE', 'REFUSE', 'ARCHIVE'] as TeletravailEtat[])
        .map(e => ({ value: e, label: this.translate.instant('TELETRAVAIL.ETAT.' + e) })),
    }];
    if (this.scope === 'global') {
      fields.push(
        { name: 'from', label: this.translate.instant('TELETRAVAIL.FILTER.FROM'), type: 'date' },
        { name: 'to',   label: this.translate.instant('TELETRAVAIL.FILTER.TO'),   type: 'date' },
      );
    }
    return fields;
  }

  filterConfig(): SearchToolbarFilterConfig {
    this.translate.currentLang();
    return {
      title: this.translate.instant('TELETRAVAIL.FILTER.TITLE'),
      applyLabel: this.translate.instant('TELETRAVAIL.FILTER.APPLY'),
      resetLabel: this.translate.instant('TELETRAVAIL.FILTER.RESET'),
      // Le panneau se remplit UNE fois (seed) : il doit naître avec les filtres restaurés
      // (voir rememberPageState dans ngOnInit). Un `multiselect` attend un `string[]`.
      initialValues: {
        etat: [...this.etatFilter()],
        from: this.dateOf(this.fromFilter()),
        to:   this.dateOf(this.toFilter()),
      },
    } as SearchToolbarFilterConfig;
  }

  /** '2026-12-10' → Date locale, construite par morceaux (pas de décalage UTC). */
  private dateOf(iso: string | null): Date | null {
    if (!iso) return null;
    const [y, m, d] = iso.split('-').map(Number);
    return y && m && d ? new Date(y, m - 1, d) : null;
  }

  applyFilters(result: FilterResult): void {
    const one = (v: unknown) => Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
    this.etatFilter.set(many(result['etat']) as TeletravailEtat[]);
    this.fromFilter.set(this.iso(one(result['from'])));
    this.toFilter.set(this.iso(one(result['to'])));
    this.currentPage.set(0);
    this.load();
  }

  /** Built from parts: toISOString() shifts to UTC and loses a day west of Greenwich. */
  private iso(v: unknown): string | null {
    if (!v) return null;
    const d = v instanceof Date ? v : new Date(String(v));
    if (Number.isNaN(d.getTime())) return null;
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-'
         + String(d.getDate()).padStart(2, '0');
  }

  // ── Actions ───────────────────────────────────────────────────────────────

  openDetail(row: TeletravailRow): void {
    this.detailRow.set(row);
    this.modal.open({
      title: this.translate.instant('TELETRAVAIL.DETAIL_TITLE'),
      subtitle: this.translate.instant('TELETRAVAIL.DETAIL_SUB'),
      icon: 'home_work',
      body: this.detailTpl(),
      size: 'md',
      buttons: [{ label: this.translate.instant('TELETRAVAIL.CLOSE'), variant: 'secondary',
                  action: (r: ModalRef) => r.close() }],
    });
  }

  private confirmApprove(row: TeletravailRow): void {
    this.detailRow.set(row);
    this.modal.open({
      title: this.translate.instant('TELETRAVAIL.APPROVE_TITLE'),
      subtitle: this.translate.instant('TELETRAVAIL.REQUEST_OF', { employee: row.collaborateurNom ?? '' }),
      icon: 'check_circle',
      body: this.approveTpl(),
      size: 'md',
      buttons: [
        { label: this.translate.instant('TELETRAVAIL.CANCEL'), variant: 'secondary',
          action: (r: ModalRef) => r.close() },
        { label: this.translate.instant('TELETRAVAIL.APPROVE'), variant: 'primary', icon: 'check',
          action: (r: ModalRef) => { r.close(); this.decide(row, true); } },
      ],
    });
  }

  private openRefuse(row: TeletravailRow): void {
    this.detailRow.set(row);
    this.motif.set('');
    this.modal.open({
      title: this.translate.instant('TELETRAVAIL.REFUSE_TITLE'),
      subtitle: this.translate.instant('TELETRAVAIL.REQUEST_OF', { employee: row.collaborateurNom ?? '' }),
      icon: 'cancel',
      body: this.refuseTpl(),
      size: 'md',
      buttons: [
        { label: this.translate.instant('TELETRAVAIL.CANCEL'), variant: 'secondary',
          action: (r: ModalRef) => r.close() },
        { label: this.translate.instant('TELETRAVAIL.REFUSE'), variant: 'primary', icon: 'close',
          action: (r: ModalRef) => {
            if (!this.motif().trim()) {
              this.notify.error(this.translate.instant('TELETRAVAIL.MOTIF_REQUIRED'));
              return;
            }
            r.close();
            this.decide(row, false, this.motif().trim());
          } },
      ],
    });
  }

  private openWithdraw(row: TeletravailRow): void {
    this.detailRow.set(row);
    this.motif.set('');
    this.modal.open({
      title: this.translate.instant('TELETRAVAIL.WITHDRAW_TITLE'),
      subtitle: this.translate.instant('TELETRAVAIL.WITHDRAW_SUB'),
      icon: 'undo',
      body: this.withdrawTpl(),
      size: 'md',
      buttons: [
        { label: this.translate.instant('TELETRAVAIL.CANCEL'), variant: 'secondary',
          action: (r: ModalRef) => r.close() },
        { label: this.translate.instant('TELETRAVAIL.WITHDRAW'), variant: 'primary', icon: 'undo',
          action: (r: ModalRef) => {
            if (!this.motif().trim()) {
              this.notify.error(this.translate.instant('TELETRAVAIL.MOTIF_REQUIRED'));
              return;
            }
            r.close();
            this.run(this.svc.withdraw(row.id, this.motif().trim(), this.translate.currentLang() ?? 'fr'),
              'TELETRAVAIL.WITHDRAWN_OK');
          } },
      ],
    });
  }

  private confirmArchive(row: TeletravailRow): void {
    this.detailRow.set(row);
    this.modal.open({
      title: this.translate.instant('TELETRAVAIL.ARCHIVE_TITLE'),
      subtitle: this.translate.instant('TELETRAVAIL.REQUEST_OF', { employee: row.collaborateurNom ?? '' }),
      icon: 'archive',
      body: this.archiveTpl(),
      size: 'md',
      buttons: [
        { label: this.translate.instant('TELETRAVAIL.CANCEL'), variant: 'secondary',
          action: (r: ModalRef) => r.close() },
        { label: this.translate.instant('TELETRAVAIL.ARCHIVE'), variant: 'primary', icon: 'archive',
          action: (r: ModalRef) => {
            r.close();
            this.run(this.svc.archive(row.id, this.translate.currentLang() ?? 'fr'), 'TELETRAVAIL.ARCHIVED_OK');
          } },
      ],
    });
  }

  private decide(row: TeletravailRow, approved: boolean, motifRefus?: string): void {
    this.run(this.svc.decide(row.id, approved, motifRefus, this.translate.currentLang() ?? 'fr'),
      approved ? 'TELETRAVAIL.APPROVED_OK' : 'TELETRAVAIL.REFUSED_OK');
  }

  /** One place for the busy flag, the toast and the refresh — every action ends the same way. */
  private run(call: Observable<unknown>, okKey: string): void {
    this.working.set(true);
    call.subscribe({
      next: () => {
        this.working.set(false);
        this.notify.success(this.translate.instant(okKey));
        this.refreshAll();
      },
      error: e => {
        this.working.set(false);
        this.notify.error(errorMessage(e, this.translate.instant('TELETRAVAIL.ERR_ACTION')));
      },
    });
  }
}
