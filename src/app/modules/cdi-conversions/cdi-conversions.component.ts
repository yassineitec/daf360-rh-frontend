import { Component, computed, effect, inject, OnInit, signal, untracked } from '@angular/core';
import { injectHeaderPays } from '../../core/header-pays';
import { ActivatedRoute } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';
import {
  BadgeCell, ButtonComponent, DataTableComponent, FormFieldComponent, MetricCardComponent,
  PageComponent, PageHeaderComponent, TabItem, TableColumn, TableConfig, TableRow,
  TabsComponent, tabParam, BadgeVariant, BreadcrumbItem,
} from '@khalilrebhiitec/daf360';
import { LifecycleHistoryTableComponent } from '../../shared/history/lifecycle-history-table.component';
import { HistoryEntry, HistoryLabels } from '../../shared/history/history.model';
import { employeeAvatar } from '../../shared/utils/avatar.utils';

import { DafModalComponent } from '../../shared/daf-modal.component';
import { errorMessage, formatAmount, initialsOf, localeDate, localeOf } from '../missions/mission-display';
import { CdiConversionService } from './cdi-conversion.service';
import { CdiConversion, CdiDecisionAction, CdiDecisionPayload, isAwaitingConversion } from './cdi-conversion.model';
import { cdiStatusKey, cdiStatusVariant } from './cdi-conversion-display';
import { CDI_CONVERSION_ACCESS } from './cdi-conversion-access';
import { UserStore } from '../../core/user.store';
import { CdiConversionDetailDrawerComponent, CdiDrawerAction } from './cdi-conversion-detail-drawer.component';
import { CdiConversionDecisionModalComponent } from './cdi-conversion-decision-modal.component';

type TabKey = 'todo' | 'all' | 'history';

/** Steps of the page guide, started from « Aide & guides »; `target` = a `data-guide` anchor. */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'waving_hand', titleKey: 'CDI_GUIDE.WELCOME.TITLE', textKey: 'CDI_GUIDE.WELCOME.TEXT' },
  { icon: 'monitoring', titleKey: 'CDI_GUIDE.KPIS.TITLE', textKey: 'CDI_GUIDE.KPIS.TEXT', target: 'kpis' },
  { icon: 'tab', titleKey: 'CDI_GUIDE.TABS.TITLE', textKey: 'CDI_GUIDE.TABS.TEXT', target: 'tabs' },
  { icon: 'workspace_premium', titleKey: 'CDI_GUIDE.TABLE.TITLE', textKey: 'CDI_GUIDE.TABLE.TEXT', target: 'table' },
  { icon: 'visibility', titleKey: 'CDI_GUIDE.DRAWER.TITLE', textKey: 'CDI_GUIDE.DRAWER.TEXT' },
  { icon: 'help', titleKey: 'CDI_GUIDE.END.TITLE', textKey: 'CDI_GUIDE.END.TEXT' },
];

/**
 * `/rh/cdi-conversions` — CIVP → CDI requests, canonical page shape (§1).
 *
 * « À traiter » is what waits for the caller, computed by the backend from their
 * permissions: SUBMITTED for the technical & salary validator, ESCALATED for the arbiter,
 * APPROVED-not-converted for RH. « Toutes » is every request of the caller's pays scope
 * (a pure requester sees only their own). Requests are filed from the profile's contract
 * card, never from here — the contract is the context the requester needs.
 */
@Component({
  selector: 'rh-cdi-conversions',
  standalone: true,
  imports: [
    PageComponent, PageHeaderComponent, MetricCardComponent, TabsComponent, DataTableComponent,
    ButtonComponent, FormFieldComponent, DafModalComponent,
    CdiConversionDetailDrawerComponent, CdiConversionDecisionModalComponent, LifecycleHistoryTableComponent, TranslatePipe,
    PageGuideComponent,
  ],
  templateUrl: './cdi-conversions.component.html',
})
export class CdiConversionsComponent implements OnInit {
  readonly guideSteps = GUIDE_STEPS;

  private svc = inject(CdiConversionService);
  private translate = inject(TranslateService);
  private route = inject(ActivatedRoute);
  private userStore = inject(UserStore);

  /**
   * « À traiter par moi » KPI and « À traiter » tab — review RH-025: only for the codes the
   * server ever sets canDecide / canConvert for. A requester or a reader alone (always 0 there)
   * opens the page on « Toutes les demandes ».
   */
  readonly canTreat = CDI_CONVERSION_ACCESS.TODO.some(p => this.userStore.hasPermission(p));

  readonly todo = signal<CdiConversion[]>([]);
  readonly all = signal<CdiConversion[]>([]);
  readonly firstLoad = signal(true);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  readonly activeTab = this.canTreat
    ? tabParam<TabKey>(['todo', 'all', 'history'], 'todo')
    : tabParam<TabKey>(['all', 'history'], 'all');

  // ── Historique tab ───────────────────────────────────────────────────────
  readonly historySource = (from: string | null, to: string | null) => this.svc.history(from, to);

  readonly historyAvatar = (e: HistoryEntry) =>
    employeeAvatar(e.subjectProfileId ?? null, e.subjectPhotoUrl ?? null, e.subjectGender ?? null);

  readonly historyLabels: HistoryLabels = {
    subject:  () => this.translate.instant('HISTORY.COL_EMPLOYEE'),
    action:   e => this.tr('CDI_CONVERSION.STEP.' + e.action, e.action),
    category: c => this.tr('HISTORY.CATEGORY.' + c, c),
    status:   c => this.tr('CDI_CONVERSION.STATUS.' + c, c),
    // The page's own colours (cdiStatusVariant), plus CONVERTED, which is a step, not a status.
    statusVariant: c => ({ SUBMITTED: 'warning', ESCALATED: 'danger', APPROVED: 'success', CONVERTED: 'success',
                           REJECTED: 'neutral', CANCELLED: 'neutral' } as Record<string, BadgeVariant>)[c] ?? 'neutral',
    categoryVariant: () => 'primary',
  };

  /** A history line opens its request in the drawer, like a row of the other tabs. */
  openHistory(e: HistoryEntry): void {
    if (e.subjectId == null) return;
    this.svc.get(e.subjectId).subscribe({
      next: r => this.selected.set(r),
      error: err => this.error.set(errorMessage(err, this.translate)),
    });
  }

  private tr(key: string, fallback: string): string {
    const v = this.translate.instant(key);
    return v && v !== key ? v : fallback;
  }

  readonly selected = signal<CdiConversion | null>(null);
  readonly deciding = signal<CdiDecisionAction | null>(null);
  readonly cancelling = signal(false);
  readonly cancelComment = signal('');
  /** Cancelling an approved request (RH only) goes back on a decision: the reason is required. */
  readonly cancelNeedsReason = computed(() => this.selected()?.status === 'APPROVED');
  readonly submitting = signal(false);
  readonly modalError = signal<string | null>(null);

  // ── Pays : les drapeaux cochés dans la navbar du shell ─────────────────────
  /** `179,64` ; undefined = « Tous les pays » (tout le périmètre du rôle). */
  readonly pays = injectHeaderPays();
  /** Pays des données affichées — ne recharger que sur un VRAI changement de drapeaux. */
  private loadedPays: string | undefined;
  /** Incrémenté à chaque chargement : une réponse lente d'une sélection précédente est ignorée. */
  private loadSeq = 0;

  /** Changement de drapeaux = demandes (et onglet « À traiter ») rechargées. */
  private readonly followHeaderPays = effect(() => {
    const pays = this.pays();
    untracked(() => {
      if (pays === this.loadedPays) return;
      this.loadedPays = pays;
      this.load();
    });
  });

  ngOnInit(): void {
    this.loadedPays = this.pays();
    this.load();
    const id = Number(this.route.snapshot.paramMap.get('id'));
    if (id) {
      this.svc.get(id).subscribe({
        next: r => this.selected.set(r),
        error: err => this.error.set(errorMessage(err, this.translate)),
      });
    }
  }

  load(): void {
    if (!this.firstLoad()) this.loading.set(true);
    this.error.set(null);
    const seq = ++this.loadSeq;
    this.svc.list(false, this.pays()).subscribe({
      next: list => {
        if (seq !== this.loadSeq) return;
        this.all.set(list);
        this.todo.set(list.filter(r => r.canDecide || r.canConvert));
        this.loading.set(false);
        this.firstLoad.set(false);
        // Keep an open drawer in step with the refreshed row.
        const open = this.selected();
        if (open) this.selected.set(list.find(r => r.id === open.id) ?? open);
      },
      error: err => {
        this.error.set(errorMessage(err, this.translate));
        this.loading.set(false);
        this.firstLoad.set(false);
      },
    });
  }

  // ── Header / KPIs / tabs ─────────────────────────────────────────────────

  readonly stats = computed(() => {
    const list = this.all();
    return {
      todo: this.todo().length,
      pending: list.filter(r => r.status === 'SUBMITTED' || r.status === 'ESCALATED').length,
      toConvert: list.filter(isAwaitingConversion).length,
      converted: list.filter(r => r.convertedContractId != null).length,
    };
  });

  readonly tabs = computed<TabItem[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const tabs: TabItem[] = [
      { id: 'todo', label: t('CDI_CONVERSION.TABS.TODO'), count: this.firstLoad() ? null : this.stats().todo },
      { id: 'all', label: t('CDI_CONVERSION.TABS.ALL') },
      { id: 'history', label: t('HISTORY.TAB'), icon: 'history' },
    ];
    return this.canTreat ? tabs : tabs.filter(tab => tab.id !== 'todo');
  });

  /** Passages en CDI › onglet actif. The title crumb carries no link: the lib renders it as
   *  a button and onCrumb() goes back to the first tab. */
  readonly breadcrumbs = computed<BreadcrumbItem[]>(() => {
    const tab = this.tabs().find(t => t.id === this.activeTab());
    return [
      { label: this.translate.instant('CDI_CONVERSION.TITLE') },
      ...(tab ? [{ label: tab.label }] : []),
    ];
  });

  onCrumb(crumb: BreadcrumbItem): void {
    if (!crumb.link) this.activeTab.set(this.canTreat ? 'todo' : 'all');
  }

  readonly visible = computed(() => (this.activeTab() === 'todo' ? this.todo() : this.all()));

  // ── Table ────────────────────────────────────────────────────────────────

  private readonly locale = computed(() => localeOf(this.translate.currentLang()));

  readonly columns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const src = (row: TableRow) => row['_source'] as CdiConversion;
    const time = (iso: string | null) => (iso ? new Date(iso).getTime() || null : null);
    return [
      { key: 'employee', label: t('CDI_CONVERSION.COLS.EMPLOYEE'), type: 'avatar', sortable: true },
      { key: 'status',   label: t('CDI_CONVERSION.COLS.STATUS'), type: 'badge', sortable: true },
      { key: 'start',    label: t('CDI_CONVERSION.COLS.START'), sortable: true,
        sortAccessor: row => time(src(row).validatedStartDate ?? src(row).requestedStartDate) },
      { key: 'salary',   label: t('CDI_CONVERSION.COLS.SALARY'), sortable: true, align: 'right',
        sortAccessor: row => src(row).validatedNetSalary ?? src(row).proposedNetSalary },
      { key: 'requester', label: t('CDI_CONVERSION.COLS.REQUESTER'), sortable: true },
      { key: 'requested', label: t('CDI_CONVERSION.COLS.REQUESTED_AT'), sortable: true,
        sortAccessor: row => time(src(row).requestedAt) },
    ];
  });

  readonly rows = computed<TableRow[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    return this.visible().map(r => ({
      employee: { name: r.employeeName ?? '—', initials: initialsOf(r.employeeName), subtitle: 'CIVP → CDI' },
      status: {
        label: t(cdiStatusKey(r)),
        options: { variant: cdiStatusVariant(r), size: 'sm', dot: true },
      } satisfies BadgeCell,
      start: localeDate(r.validatedStartDate ?? r.requestedStartDate, this.locale()),
      salary: formatAmount(r.validatedNetSalary ?? r.proposedNetSalary, null, this.locale()),
      requester: r.requestedByName ?? '—',
      requested: localeDate(r.requestedAt, this.locale()),
      _source: r,
    }));
  });

  readonly config = computed<TableConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const src = (row: TableRow) => row['_source'] as CdiConversion;
    return {
      showHeader: false,
      hoverable: true,
      loading: this.loading(),
      skeletonRows: 5,
      emptyMessage: t(this.activeTab() === 'todo' ? 'CDI_CONVERSION.EMPTY_TODO' : 'CDI_CONVERSION.EMPTY_ALL'),
      rowId: row => src(row).id,
      actions: [
        { id: 'open', icon: 'visibility', tooltip: t('CDI_CONVERSION.ACTIONS.OPEN'),
          onClick: row => this.selected.set(src(row)) },
      ],
    };
  });

  // ── Actions ──────────────────────────────────────────────────────────────

  onRowClick(row: TableRow): void {
    this.selected.set(row['_source'] as CdiConversion);
  }

  onDrawerAction(action: CdiDrawerAction): void {
    this.modalError.set(null);
    if (action === 'CANCEL') {
      this.cancelComment.set('');
      this.cancelling.set(true);
    } else {
      this.deciding.set(action);
    }
  }

  applyDecision(payload: CdiDecisionPayload): void {
    const r = this.selected();
    if (!r || this.submitting()) return;
    this.submitting.set(true);
    this.modalError.set(null);
    this.svc.decide(r.id, payload).subscribe({
      next: updated => {
        this.submitting.set(false);
        this.deciding.set(null);
        this.selected.set(updated);
        this.load();
      },
      error: err => {
        this.submitting.set(false);
        this.modalError.set(errorMessage(err, this.translate));
      },
    });
  }

  confirmCancel(): void {
    const r = this.selected();
    if (!r || this.submitting()) return;
    this.submitting.set(true);
    this.modalError.set(null);
    this.svc.cancel(r.id, this.cancelComment().trim() || null).subscribe({
      next: updated => {
        this.submitting.set(false);
        this.cancelling.set(false);
        this.selected.set(updated);
        this.load();
      },
      error: err => {
        this.submitting.set(false);
        this.modalError.set(errorMessage(err, this.translate));
      },
    });
  }

  onCancelComment(v: string | number | null): void {
    this.cancelComment.set(v == null ? '' : String(v));
  }
}
