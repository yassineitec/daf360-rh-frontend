import { BodyPortalDirective } from '../../../shared/body-portal.directive';
import { Component, OnInit, computed, effect, inject, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  StatusBadgeComponent, PaginationComponent, SearchToolbarComponent,
  DataTableComponent, DafCellDirective, SortDirection, TableColumn, TableConfig, TableRow,
  PageComponent, PageHeaderComponent, BreadcrumbItem,
  ButtonComponent, DrawerComponent, type DrawerConfig,
} from '@khalilrebhiitec/daf360';
import { ActivityFeedComponent } from '../../../shared/history/activity-feed.component';
import { NotificationEventTypeWithRule } from './notification-routing.model';
import { NotificationRoutingService } from './notification-routing.service';
import { RoutingRuleEditorComponent } from './routing-rule-editor.component';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { TableSort, searchRows, sortByColumn, toTableSort } from '../../../shared/table-sort.utils';
import { adminLabel } from '../../../shared/utils/admin-label.utils';
import { rememberAdminState } from '../admin-section-state';
import { PageGuideComponent } from '../../../shared/guide/page-guide.component';
import { GuideStep } from '../../../shared/guide/page-guide.types';

/**
 * Guide of the « Notifications & Emails » card, started from « Aide & guides ». Two sets:
 * the event list, or — when an event is open — its routing rule (anchors in the rule editor).
 */
const LIST_STEPS: GuideStep[] = [
  { icon: 'notifications', titleKey: 'ADMIN_NOTIFICATIONS_GUIDE.WELCOME.TITLE', textKey: 'ADMIN_NOTIFICATIONS_GUIDE.WELCOME.TEXT' },
  { icon: 'search', titleKey: 'ADMIN_NOTIFICATIONS_GUIDE.TOOLBAR.TITLE', textKey: 'ADMIN_NOTIFICATIONS_GUIDE.TOOLBAR.TEXT', target: 'notifications-toolbar' },
  { icon: 'table_rows', titleKey: 'ADMIN_NOTIFICATIONS_GUIDE.TABLE.TITLE', textKey: 'ADMIN_NOTIFICATIONS_GUIDE.TABLE.TEXT', target: 'notifications-table' },
  { icon: 'help', titleKey: 'ADMIN_NOTIFICATIONS_GUIDE.END.TITLE', textKey: 'ADMIN_NOTIFICATIONS_GUIDE.END_LIST.TEXT' },
];
const RULE_STEPS: GuideStep[] = [
  { icon: 'notifications', titleKey: 'ADMIN_NOTIFICATIONS_GUIDE.RULE.TITLE', textKey: 'ADMIN_NOTIFICATIONS_GUIDE.RULE.TEXT' },
  { icon: 'tune', titleKey: 'ADMIN_NOTIFICATIONS_GUIDE.GENERAL.TITLE', textKey: 'ADMIN_NOTIFICATIONS_GUIDE.GENERAL.TEXT', target: 'notifications-general' },
  { icon: 'edit_note', titleKey: 'ADMIN_NOTIFICATIONS_GUIDE.TEMPLATES.TITLE', textKey: 'ADMIN_NOTIFICATIONS_GUIDE.TEMPLATES.TEXT', target: 'notifications-templates' },
  { icon: 'group', titleKey: 'ADMIN_NOTIFICATIONS_GUIDE.RECIPIENTS.TITLE', textKey: 'ADMIN_NOTIFICATIONS_GUIDE.RECIPIENTS.TEXT', target: 'notifications-recipients' },
  { icon: 'science', titleKey: 'ADMIN_NOTIFICATIONS_GUIDE.TEST.TITLE', textKey: 'ADMIN_NOTIFICATIONS_GUIDE.TEST.TEXT', target: 'notifications-test' },
  { icon: 'help', titleKey: 'ADMIN_NOTIFICATIONS_GUIDE.END.TITLE', textKey: 'ADMIN_NOTIFICATIONS_GUIDE.END.TEXT' },
];

/** What each event-type column sorts on. "Canaux" sorts on how many channels are on.
 *  The event label sorts on the label shown — see `sortAccessors`. */
const EVENT_TYPE_SORT: Record<string, (t: NotificationEventTypeWithRule) => string | number | null> = {
  module:  t => t.module || null,
  badges:  t => (t.sendInapp ? 1 : 0) + (t.sendEmail ? 1 : 0),
};

@Component({
  selector: 'app-notification-routing',
  standalone: true,
  imports: [
    BodyPortalDirective,
    FormsModule, RoutingRuleEditorComponent,
    StatusBadgeComponent, PaginationComponent, PageComponent, PageHeaderComponent,
    DataTableComponent, DafCellDirective, SearchToolbarComponent,
    TranslatePipe, PageGuideComponent, ButtonComponent, DrawerComponent, ActivityFeedComponent,
  ],
  templateUrl: './notification-routing.component.html',
  styleUrl: './notification-routing.component.scss',
})
export class NotificationRoutingComponent implements OnInit {
  private svc = inject(NotificationRoutingService);
  private translate = inject(TranslateService);

  // Lets the admin shell's own "Administration" breadcrumb crumb jump back to its module grid.
  backToAdmin = output<void>();

  // Tells the admin shell to hide its own "Administration › Notifications & Emails" breadcrumb
  // while a rule is open — our own 3-level breadcrumb already includes both those crumbs.
  detailOpen = output<boolean>();

  eventTypes = signal<NotificationEventTypeWithRule[]>([]);
  selectedType = signal<NotificationEventTypeWithRule | null>(null);

  /** Panneau « Activité » : de tous les réglages (liste) ou de l'événement ouvert (détail). */
  readonly activityLogOpen = signal(false);
  readonly activityLogConfig = computed<DrawerConfig>(() => {
    this.translate.currentLang();
    const t = this.selectedType();
    return {
      title:      t ? this.translate.instant('ADMIN.notifications.ACTIVITY.EVENT_TITLE', { event: this.label(t) })
                    : this.translate.instant('ADMIN.notifications.ACTIVITY.TITLE'),
      icon:       'history',
      side:       'right',
      width:      '760px',
      closeLabel: this.translate.instant('ADMIN.notifications.ACTIVITY.BUTTON'),
      showToggle: false,
    };
  });
  readonly activityBadges = { REGLE: 'primary', DESTINATAIRES: 'teal', EVENEMENT: 'warning' } as const;
  readonly activityOrder  = ['REGLE', 'DESTINATAIRES', 'EVENEMENT'];
  readonly loadActivity = () => this.svc.activity(this.selectedType()?.id ?? null);
  loadingTypes = signal(true);
  error = signal<string | null>(null);
  searchQuery = signal('');

  currentPage = signal(0);
  pageSize = signal(10);
  /** Table header sort — applied to the whole list, before paging (`manualSort`). */
  readonly sort = signal<TableSort | null>(null);

  // ── Mémoire de la section ──────────────────────────────────────────────────
  /** Recherche, tri, page et taille de page gardés tant qu'on reste dans /rh/admin (voir
   *  `rememberAdminState`). Jamais la règle ouverte (`selectedType`). */
  private readonly memory = rememberAdminState('notifications', {
    searchQuery: this.searchQuery, currentPage: this.currentPage, pageSize: this.pageSize, sort: this.sort,
  });

  readonly pageSizeOptions = [10, 20, 50];

  /** The event list's guide, or the open rule's. */
  readonly guideSteps = computed(() => (this.selectedType() ? RULE_STEPS : LIST_STEPS));

  /** An event's label in the UI language (English when the UI is English and one exists). */
  label(t: NotificationEventTypeWithRule): string {
    return adminLabel(t, this.translate);
  }

  private readonly sortAccessors: typeof EVENT_TYPE_SORT = {
    ...EVENT_TYPE_SORT,
    labelFr: t => this.label(t) || null,
  };

  constructor() {
    effect(() => this.detailOpen.emit(!!this.selectedType()));
  }

  /** Searches what the row shows: module, event label and the translated channel badges. */
  filteredTypes = computed(() => {
    this.translate.currentLang();
    const tr = (k: string) => this.translate.instant(k);
    return searchRows(this.eventTypes(), this.searchQuery(), t => [
      t.module, this.label(t),
      t.sendInapp ? tr('ADMIN.notifications.badgeInapp') : null,
      t.sendEmail ? tr('ADMIN.notifications.badgeEmail') : null,
      t.isSystem  ? tr('ADMIN.notifications.badgeSystem') : null,
    ]);
  });

  readonly totalElements = computed(() => this.filteredTypes().length);
  readonly totalPages    = computed(() => Math.ceil(this.totalElements() / this.pageSize()));

  readonly pagedTypes = computed(() => {
    const start = this.currentPage() * this.pageSize();
    return sortByColumn(this.filteredTypes(), this.sort(), this.sortAccessors)
      .slice(start, start + this.pageSize());
  });

  readonly columns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    return [
      { key: 'module',  label: this.translate.instant('ADMIN.notifications.colModule'), sortable: true },
      { key: 'labelFr', label: this.translate.instant('ADMIN.notifications.colEvent'), sortable: true },
      { key: 'badges',  label: this.translate.instant('ADMIN.notifications.colChannels'), sortable: true },
    ];
  });

  readonly rows = computed<TableRow[]>(() =>
    this.pagedTypes().map((t) => ({
      module:  t.module,
      labelFr: this.label(t),
      _source: t,
    })),
  );

  readonly tableConfig = computed<TableConfig>(() => {
    this.translate.currentLang();
    const tr = (k: string) => this.translate.instant(k);
    // A seed read once by the table — it re-mounts when the rule editor closes, and this
    // keeps the header arrow. Tracking it would rebuild the config on every header click.
    const sort = untracked(this.sort);
    return {
      showHeader: false,
      hoverable: true,
      loading: this.loadingTypes(),
      emptyMessage: this.translate.instant('ADMIN.notifications.emptyMessage'),
      // Stable row identity: row heights are keyed by it, not by render index.
      rowId: (row: TableRow) => (row['_source'] as NotificationEventTypeWithRule).id,
      resizableColumns:  true,
      resizableRows:     true,
      columnPicker:      true,
      columnPickerLabel: tr('REQUESTS.TABLE.COLUMN_PICKER'),
      showReset:         true,
      resetLabel:        tr('REQUESTS.TABLE.RESET'),
      sortLabel:         tr('REQUESTS.TABLE.SORT_BY'),
      // Rows are one client-side page; this component sorts the whole list (sortByColumn).
      manualSort:        true,
      ...(sort ? { defaultSort: sort } : {}),
    };
  });

  ngOnInit(): void {
    this.svc.getEventTypes().subscribe({
      next: (types) => {
        this.eventTypes.set(types);
        // Page restaurée (ou liste raccourcie) : on retombe sur la dernière page existante.
        this.currentPage.update(p => Math.min(p, Math.max(0, this.totalPages() - 1)));
        this.loadingTypes.set(false);
      },
      error: (err) => {
        this.error.set(err?.message ?? this.translate.instant('ADMIN.notifications.loadError'));
        this.loadingTypes.set(false);
      },
    });
  }

  /** New search → back to the first page (else one can sit on an empty page). */
  onSearch(value: string): void {
    if (value === this.searchQuery()) return;   // daf-search-toolbar re-emits on blur
    this.searchQuery.set(value);
    this.currentPage.set(0);
  }

  onPageChange(page: number): void {
    this.currentPage.set(page);
  }

  /** Header click (or the reset icon): a new order makes the current page meaningless. */
  onSortChange(key: string, dir: SortDirection): void {
    this.sort.set(toTableSort(key, dir));
    this.currentPage.set(0);
  }

  /** `pageSizeChange` fires alone — go back to page 0 with the new size (same as /rh/profiles). */
  onPageSizeChange(size: number): void {
    this.pageSize.set(size);
    this.currentPage.set(0);
  }

  selectType(type: NotificationEventTypeWithRule): void {
    this.selectedType.set(type);
  }

  /** The "Notifications & Emails" crumb goes back to the list; "Administration" goes up to the module grid. */
  onBreadcrumbNavigate(crumb: BreadcrumbItem): void {
    if (crumb.label === this.translate.instant('ADMIN.shell.tabs.notifications')) {
      this.selectedType.set(null);
    } else {
      this.backToAdmin.emit();
    }
  }
}
