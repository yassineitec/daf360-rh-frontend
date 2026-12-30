import { Component, Input, OnInit, TemplateRef, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { injectHeaderPays } from '../../core/header-pays';
import { ActivatedRoute } from '@angular/router';
import { Observable } from 'rxjs';
import { TranslatePipe } from '@ngx-translate/core';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';
import {
  MetricCardComponent, ModalService, PageComponent, PageHeaderComponent,
  PaginationComponent, SearchToolbarComponent,
} from '@khalilrebhiitec/daf360';
import { AbsenceTabsComponent, absenceBreadcrumbs, absencePageMotion } from '../../shared/absence-tabs/absence-tabs';

import { NotificationService } from '../../core/notification.service';
import { UserStore } from '../../core/user.store';
import { LEAVE_ACCESS } from './conge-access';
import { CongeListBase } from './conge-list-base';
import { CongeCounts, CongeFilter, CongePage, CongeRow } from './models/conge.model';
import { errorMessage } from './conge-display';
import { saveBlob } from '../../shared/utils/file-download.utils';
import { CongeRowAction, CongesTableSectionComponent } from './sections/conges-table-section.component';
import { CongesCardsSectionComponent } from './sections/conges-cards-section.component';
import { CongeDetailComponent } from './sections/conge-detail.component';
import { ExcelExportButtonComponent } from '../../shared/excel-export-button.component';

/** Which history this page is showing. The two differ only in scope and permission. */
export type HistoryScope = 'team' | 'global';

/** Steps of the page guides (« Mon équipe », « Historique »); `target` = a `data-guide` anchor. */
const GUIDE_STEPS_TEAM: GuideStep[] = [
  { icon: 'waving_hand', titleKey: 'CONGES_GUIDE.TEAM.WELCOME.TITLE', textKey: 'CONGES_GUIDE.TEAM.WELCOME.TEXT' },
  { icon: 'monitoring', titleKey: 'CONGES_GUIDE.TEAM.KPIS.TITLE', textKey: 'CONGES_GUIDE.TEAM.KPIS.TEXT', target: 'kpis' },
  { icon: 'search', titleKey: 'CONGES_GUIDE.TEAM.TOOLBAR.TITLE', textKey: 'CONGES_GUIDE.TEAM.TOOLBAR.TEXT', target: 'toolbar' },
  { icon: 'event_available', titleKey: 'CONGES_GUIDE.TEAM.ITEMS.TITLE', textKey: 'CONGES_GUIDE.TEAM.ITEMS.TEXT', target: 'items' },
  { icon: 'help', titleKey: 'CONGES_GUIDE.TEAM.END.TITLE', textKey: 'CONGES_GUIDE.TEAM.END.TEXT' },
];
const GUIDE_STEPS_GLOBAL: GuideStep[] = [
  { icon: 'waving_hand', titleKey: 'CONGES_GUIDE.GLOBAL.WELCOME.TITLE', textKey: 'CONGES_GUIDE.GLOBAL.WELCOME.TEXT' },
  { icon: 'monitoring', titleKey: 'CONGES_GUIDE.GLOBAL.KPIS.TITLE', textKey: 'CONGES_GUIDE.GLOBAL.KPIS.TEXT', target: 'kpis' },
  { icon: 'search', titleKey: 'CONGES_GUIDE.GLOBAL.TOOLBAR.TITLE', textKey: 'CONGES_GUIDE.GLOBAL.TOOLBAR.TEXT', target: 'toolbar' },
  { icon: 'event_available', titleKey: 'CONGES_GUIDE.GLOBAL.ITEMS.TITLE', textKey: 'CONGES_GUIDE.GLOBAL.ITEMS.TEXT', target: 'items' },
  { icon: 'help', titleKey: 'CONGES_GUIDE.GLOBAL.END.TITLE', textKey: 'CONGES_GUIDE.GLOBAL.END.TEXT' },
];

/**
 * `/rh/conges/team` and `/rh/conges/global` — the two read-only histories.
 *
 * ONE COMPONENT, TWO ROUTES. The timesheet had these as separate pages
 * (`employees-leaves-history` and a country-wide one) showing the same columns with the same
 * filters against two endpoints of different scope. They are one component with a `scope`
 * here, so a change to the filter grammar cannot land in one and miss the other.
 *
 * THE SCOPE DECIDES THREE THINGS AND NOTHING ELSE: which endpoint is called, which title is
 * shown, and — on the country-wide view only — whether archiving is offered.
 *
 * WHAT EACH ONE ACTUALLY COVERS
 * -----------------------------------------------------------------------------
 *   team   — everyone below the caller in the role hierarchy AND in the caller's own country,
 *            resolved server-side (LeaveApproverService.subordinateUserIds filters
 *            Users.pays_id = the manager's). The navbar flags are not sent and change nothing
 *            here. Kept on purpose (review RH-036): a manager with reports in two countries sees
 *            those of his own country only.
 *   global — bounded by the CALLER'S ROLE PAYS SCOPE (V74), read from the token. The country
 *            filter in the panel narrows within that ceiling and can never widen it.
 */
@Component({
  selector: 'app-conge-history',
  standalone: true,
  imports: [
    PageComponent, PageHeaderComponent, MetricCardComponent, SearchToolbarComponent,
    PaginationComponent, CongesTableSectionComponent, CongesCardsSectionComponent,
    CongeDetailComponent, TranslatePipe,
    PageGuideComponent, ExcelExportButtonComponent, AbsenceTabsComponent,
  ],
  template: `
    <daf-page [loading]="firstLoad() && pageMotion() === 'slide'" [kpis]="4" [breadcrumbs]="true" [motion]="pageMotion()">

      <!-- No icon on the page header: platform convention. Title = the family, the scope is the tab. -->
      <daf-page-header
        [title]="'NAV.CONGES' | translate"
        [subtitle]="(scope === 'global' ? 'CONGES.HISTORY.SUB_GLOBAL' : 'CONGES.HISTORY.SUB_TEAM') | translate"
        [breadcrumbs]="breadcrumbs()">
      </daf-page-header>

      <!-- Counted over the whole scope by its own endpoint, never over the current page. -->
      <section data-guide="kpis" class="grid grid-cols-4 gap-2 sm:gap-6">
        <daf-metric-card
          [label]="'CONGES.KPI.TOTAL' | translate" [value]="kpi().total"
          [options]="{ icon: 'beach_access', iconColor: 'text-primary', iconBg: 'bg-primary/10',
                       help: ('CONGES.KPI.SCOPE_HELP' | translate) }" />
        <daf-metric-card
          [label]="'CONGES.KPI.PENDING' | translate" [value]="kpi().pending"
          [options]="{ icon: 'hourglass_top', iconColor: 'text-warning', iconBg: 'bg-warning/10' }" />
        <daf-metric-card
          [label]="'CONGES.KPI.APPROVED' | translate" [value]="kpi().approved"
          [options]="{ icon: 'check_circle', iconColor: 'text-success', iconBg: 'bg-success/10' }" />
        <daf-metric-card
          [label]="'CONGES.KPI.ARCHIVED' | translate" [value]="kpi().archived"
          [options]="{ icon: 'archive', iconColor: 'text-outline', iconBg: 'bg-surface-container' }" />
      </section>

      <!-- Les onglets de la page, sous les KPI de l'onglet ouvert. -->
      <rh-absence-tabs />

      <div data-guide="toolbar">
      <daf-search-toolbar
        [placeholder]="'CONGES.SEARCH_PLACEHOLDER' | translate"
        [value]="search()"
        [debounce]="300"
        (valueChange)="onSearch($event)"
        [filterFields]="filterFields()"
        [filterConfig]="filterConfig()"
        (filterApply)="applyFilters($event)"
        [views]="viewOptions()"
        [view]="viewMode()"
        (viewChange)="setView($event)"
        [table]="tableSection()?.table() ?? null">
        <!-- Country-wide view only, projected just left of « Filtres »: the export replaces
             the timesheet's, same filters as the list. -->
        @if (scope === 'global') {
          <app-excel-export-button
            [title]="'COMMON.exportExcel' | translate"
            [loading]="exporting()"
            (pressed)="exportExcel()" />
        }
      </daf-search-toolbar>
      </div>

      @if (error()) {
        <div class="flex items-center gap-2 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
          <span class="material-symbols-outlined text-[18px]">error</span>
          {{ error() }}
        </div>
      }

      @if (viewMode() === 'grid') {
        <rh-conges-cards-section data-guide="items"
          [items]="rows()" [loading]="loading()" [skeletonCount]="pageSize()"
          [emptyMessage]="emptyMessage()" [allowArchive]="canArchive" [busy]="working()"
          (open)="openDetail($event)" (act)="onRowAction($event)" />
      } @else {
        <rh-conges-table-section data-guide="items"
          [items]="rows()" [loading]="loading()" [skeletonRows]="pageSize()"
          [emptyMessage]="emptyMessage()" [allowArchive]="canArchive" [busy]="working()"
          [sortKey]="sortKey()" [sortDir]="sortDir()"
          (open)="openDetail($event)" (act)="onRowAction($event)" (sortChange)="onSort($event)" />
      }

      @if (totalPages() > 0) {
        <daf-pagination
          [currentPage]="currentPage()" [totalPages]="totalPages()"
          [totalElements]="totalElements()" [pageSize]="pageSize()"
          [pageSizeOptions]="pageSizeOptions"
          [perPageLabel]="'PROFILES.LIST.PER_PAGE' | translate"
          [summaryLabel]="'PROFILES.LIST.RANGE_SUMMARY' | translate"
          (pageChange)="onPageChange($event)" (pageSizeChange)="onPageSizeChange($event)" />
      }

      <!-- Same body as the queue's consult modal: a history row answers the same questions. -->
      <ng-template #detailTpl>
        <rh-conge-detail [row]="detailRow()" />
      </ng-template>

    </daf-page>

    <!-- One component, two pages: the guide (and its steps) follow the scope. -->
    <rh-page-guide [storageKey]="scope === 'global' ? 'conges-global' : 'conges-team'"
                   [steps]="scope === 'global' ? guideStepsGlobal : guideStepsTeam" />
  `,
})
export class CongeHistoryComponent extends CongeListBase implements OnInit {
  /** « Congés › onglet actif » — the screens of the family are tabs of one page. */
  readonly breadcrumbs = absenceBreadcrumbs();
  readonly pageMotion = absencePageMotion();

  readonly guideStepsTeam = GUIDE_STEPS_TEAM;
  readonly guideStepsGlobal = GUIDE_STEPS_GLOBAL;

  /** Table view only (undefined in cards view) — its `daf-data-table` goes to the toolbar's `[table]`. */
  readonly tableSection = viewChild(CongesTableSectionComponent);

  /**
   * Which history this is. Read from the route's `data.scope` rather than bound as an input:
   * rh-frontend calls provideRouter(routes) WITHOUT withComponentInputBinding(), so a
   * route-data-to-@Input binding would silently never arrive and every page would render as
   * the default.
   */
  @Input() scope: HistoryScope = 'team';

  private readonly route = inject(ActivatedRoute);
  private readonly modal = inject(ModalService);
  private readonly notify = inject(NotificationService);

  /**
   * Archiving is HR's act on the country-wide view, not a manager's on their team list — and
   * only for DELETE_LEAVE, the code of PUT /{id}/archive (review RH-037: the button followed
   * the page's GET_GLOBAL_LEAVES and ended in a 403).
   */
  protected canArchive = false;
  private readonly userStore = inject(UserStore);

  private readonly detailTpl = viewChild.required<TemplateRef<unknown>>('detailTpl');
  /** The row the open modal is about — see CongeInboxComponent for why it is a signal. */
  readonly detailRow = signal<CongeRow | null>(null);

  readonly exporting = signal(false);

  /** The country-wide list, with the filters on screen, as an Excel file. */
  exportExcel(): void {
    this.exporting.set(true);
    this.svc.exportGlobal(this.currentFilter(), this.translate.currentLang() ?? 'fr').subscribe({
      next: (blob) => { saveBlob(blob, 'conges.xlsx'); this.exporting.set(false); },
      error: (e) => {
        this.exporting.set(false);
        this.notify.error(errorMessage(e, this.translate.instant('COMMON.exportError')));
      },
    });
  }

  protected fetch(filter: CongeFilter): Observable<CongePage> {
    const lang = this.translate.currentLang() ?? 'fr';
    return this.scope === 'global' ? this.svc.global(filter, lang) : this.svc.team(filter, lang);
  }

  protected fetchCounts(): Observable<CongeCounts> {
    return this.scope === 'global' ? this.svc.globalCounts(this.pays()) : this.svc.teamCounts();
  }

  // ── Pays : les drapeaux cochés dans la navbar (vue « global » seulement) ───
  /**
   * `179,64` ; undefined = « Tous les pays » (tout le périmètre du rôle). La vue « équipe »
   * n'en dépend pas : elle est bornée par la hiérarchie et par le pays du manager (serveur).
   */
  readonly pays = injectHeaderPays();
  /** Pays des données affichées — ne recharger que sur un VRAI changement de drapeaux. */
  private loadedPays: string | undefined;

  /** Liste, export et compteurs de la vue globale suivent les drapeaux. */
  protected override currentFilter(): CongeFilter {
    const f = super.currentFilter();
    return this.scope === 'global' ? { ...f, paysId: this.pays() ?? null } : f;
  }

  /** Changement de drapeaux = page 1, liste et compteurs rechargés. */
  private readonly followHeaderPays = effect(() => {
    const pays = this.pays();
    untracked(() => {
      if (pays === this.loadedPays || this.scope !== 'global') return;
      this.loadedPays = pays;
      this.currentPage.set(0);
      this.refreshAll();
    });
  });

  protected scopeKey(): string {
    return this.scope === 'global' ? 'CONGES.HISTORY.GLOBAL' : 'CONGES.HISTORY.TEAM';
  }

  /** Both histories read by when the person was away, not by when they asked. */
  protected override defaultSortKey(): string { return 'dateDebut'; }

  ngOnInit(): void {
    const fromRoute = this.route.snapshot.data['scope'] as HistoryScope | undefined;
    if (fromRoute) this.scope = fromRoute;
    this.canArchive = this.scope === 'global' && this.userStore.hasPermission(LEAVE_ACCESS.ARCHIVE);
    this.loadedPays = this.pays();

    this.sortKey.set('dateDebut');
    this.rememberFilters(`conges.history.${this.scope}`);
    this.loadTypes();
    this.refreshAll();
  }

  openDetail(row: CongeRow): void {
    this.detailRow.set(row);
    this.modal.open({
      minWidth:    '360px',
      minHeight:   '260px',
      resizable:   true,
      maximizable: true,
      title: this.translate.instant('CONGES.DETAIL.TITLE'),
      subtitle: this.translate.instant('CONGES.DETAIL.SUBTITLE'),
      icon: 'beach_access',
      body: this.detailTpl(),
      size: 'md',
      buttons: [{
        label: this.translate.instant('CONGES.CLOSE'), variant: 'secondary',
        action: (r) => r.close(),
      }],
    });
  }

  onRowAction(e: { row: CongeRow; action: CongeRowAction }): void {
    if (e.action === 'archive') this.confirmArchive(e.row);
  }

  /**
   * Archiving names what it costs: an APPROVED congé has already been debited, and archiving
   * refunds those days. Doing that silently would move a balance nobody asked to move.
   */
  private confirmArchive(row: CongeRow): void {
    const refunds = row.etatDemande === 'VALIDE';
    this.modal.open({
      title: this.translate.instant('CONGES.ARCHIVE_TITLE'),
      subtitle: this.translate.instant(
        refunds ? 'CONGES.ARCHIVE_SUB_REFUND' : 'CONGES.ARCHIVE_SUB',
        { employee: row.collaborateurName ?? '', days: row.totalJours }),
      size: 'sm',
      buttons: [
        { label: this.translate.instant('CONGES.CANCEL'), variant: 'secondary', action: (r) => r.close() },
        {
          label: this.translate.instant('CONGES.ARCHIVE'),
          variant: 'primary',
          action: (r) => { r.close(); this.archive(row); },
        },
      ],
    });
  }

  private archive(row: CongeRow): void {
    this.working.set(true);
    this.svc.archive(row.id, this.translate.currentLang() ?? 'fr').subscribe({
      next: () => {
        this.working.set(false);
        this.notify.success(this.translate.instant('CONGES.ARCHIVED_OK'));
        this.refreshAll();
      },
      error: (e) => {
        this.working.set(false);
        this.notify.error(errorMessage(e, this.translate.instant('CONGES.ERR_ARCHIVE')));
      },
    });
  }
}
