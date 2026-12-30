import { ChangeDetectionStrategy, Component, computed, inject, input, output, untracked, viewChild } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import {
  BadgeCell, DafCellDirective, DataTableComponent, StatusBadgeComponent,
  ActionMenuItem, TableColumn, TableConfig, TableRow,
} from '@khalilrebhiitec/daf360';
import { RowActionsMenuComponent, rowMenuColumn } from '../../../shared/row-actions-menu.component';

import { Mission, MissionStatus } from '../mission.model';
import { MissionActions, NO_MISSION_ACTIONS } from '../mission-access';
import {
  destination, initialsOf, missionPhoto, localeDate, localeOf, scopeKey, statusKey, statusVariant,
} from '../mission-display';
import { actionButtons, MissionCardAction } from './missions-cards-section.component';

/** Header sort as the page holds it — `null` = the list's natural order. */
export interface MissionSort {
  key: string;
  dir: 'asc' | 'desc';
}

const STATUS_ORDER: MissionStatus[] = ['PENDING_VALIDATION', 'VALIDATED', 'COMPLETED', 'REFUSED'];

/** What each table column sorts on — keyed by the table's column keys. */
const SORT_VALUE: Record<string, (m: Mission) => string | number | null> = {
  employee:    m => m.employeeName || null,
  homePays:    m => m.employeePaysName || null,
  scope:       m => m.scope,
  destination: m => destination(m) || null,
  start:       m => m.startDate?.slice(0, 10) || null,
  end:         m => m.endDate?.slice(0, 10) || null,
  title:       m => m.title || null,
  createdBy:   m => m.createdByName || null,
  decidedBy:   m => m.decidedByName || null,
  status:      m => STATUS_ORDER.indexOf(m.status),
};

/** Sorts the whole filtered list before paging (the table is `manualSort`). Missing values last. */
export function sortMissions(items: Mission[], sort: MissionSort | null): Mission[] {
  const value = sort && SORT_VALUE[sort.key];
  if (!sort || !value) return items;
  const sign = sort.dir === 'asc' ? 1 : -1;
  return [...items].sort((a, b) => {
    const va = value(a), vb = value(b);
    if (va === null || vb === null) return va === vb ? 0 : va === null ? 1 : -1;
    const cmp = typeof va === 'number' && typeof vb === 'number'
      ? va - vb
      : String(va).localeCompare(String(vb), undefined, { sensitivity: 'base', numeric: true });
    return cmp * sign;
  });
}

/**
 * List view of « Gestion des missions » (§3.1 columns: collaborateur, pays, type,
 * destination, départ, retour, objet, créée par, statut, actions) and of « Historique des
 * missions » (`variant="history"`: + décidée par, no actions).
 *
 * Row actions come from `actionsFor` (rights × status): in « Gestion » they sit in one ⋮
 * menu (daf-action-menu, last column) — Voir, then Valider / Refuser / Reporter / Modifier as
 * offered; « Valider » is confirmed by the page (ConfirmService). The history uses the same
 * ⋮ menu (offered actions, then Voir).
 */
@Component({
  selector: 'rh-missions-table-section',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RowActionsMenuComponent, DataTableComponent, DafCellDirective, StatusBadgeComponent],
  host: { class: 'block' },
  template: `
    <daf-data-table
      [columns]="columns()"
      [rows]="rows()"
      [config]="config()"
      (rowClick)="open.emit($any($event)['_source'].id)"
      (sortChange)="sortChange.emit($event.dir ? { key: $event.key, dir: $event.dir } : null)"
      (resetClick)="sortChange.emit(null)">

      <ng-template dafCell="status" let-row>
        <daf-badge [label]="row['status'].label" [options]="row['status'].options" />
      </ng-template>

      <ng-template dafCell="_actions" let-row>
        <rh-row-actions [items]="row['_menu']" [label]="menuLabel()"
          (itemClick)="onMenu(row, $event.id)" />
      </ng-template>

    </daf-data-table>
  `,
})
export class MissionsTableSectionComponent {
  private translate = inject(TranslateService);

  readonly table = viewChild(DataTableComponent);

  readonly items        = input.required<Mission[]>();
  readonly loading      = input(false);
  readonly skeletonRows = input(10);
  readonly emptyMessage = input('');
  readonly sort         = input<MissionSort | null>(null);
  readonly variant      = input<'manage' | 'history'>('manage');
  readonly actionsFor   = input<(m: Mission) => MissionActions>(() => NO_MISSION_ACTIONS);

  readonly open       = output<number>();
  readonly act        = output<{ mission: Mission; action: MissionCardAction }>();
  readonly sortChange = output<MissionSort | null>();

  protected readonly columns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const col = (key: string, label: string, extra: Partial<TableColumn> = {}): TableColumn =>
      ({ key, label: t(label), sortable: true, ...extra });
    if (this.variant() === 'history') {
      return [
        col('employee', 'MISSIONS.LIST.COL_EMPLOYEE', { type: 'avatar' }),
        col('destination', 'MISSIONS.LIST.COL_DESTINATION'),
        col('scope', 'MISSIONS.LIST.COL_SCOPE'),
        col('start', 'MISSIONS.LIST.COL_START'),
        col('end', 'MISSIONS.LIST.COL_END'),
        col('title', 'MISSIONS.LIST.COL_SUBJECT'),
        col('status', 'MISSIONS.LIST.COL_STATUS', { type: 'badge' }),
        col('createdBy', 'MISSIONS.LIST.COL_CREATED_BY'),
        col('decidedBy', 'MISSIONS.LIST.COL_DECIDED_BY'),
        rowMenuColumn(),
      ];
    }
    return [
      col('employee', 'MISSIONS.LIST.COL_EMPLOYEE', { type: 'avatar' }),
      col('homePays', 'MISSIONS.LIST.COL_HOME_PAYS'),
      col('scope', 'MISSIONS.LIST.COL_SCOPE'),
      col('destination', 'MISSIONS.LIST.COL_DESTINATION'),
      col('start', 'MISSIONS.LIST.COL_START'),
      col('end', 'MISSIONS.LIST.COL_END'),
      col('title', 'MISSIONS.LIST.COL_SUBJECT'),
      col('createdBy', 'MISSIONS.LIST.COL_CREATED_BY'),
      col('status', 'MISSIONS.LIST.COL_STATUS', { type: 'badge' }),
      rowMenuColumn(),
    ];
  });

  private readonly locale = computed(() => localeOf(this.translate.currentLang()));

  protected readonly rows = computed<TableRow[]>(() => {
    this.translate.currentLang();
    const loc = this.locale();
    return this.items().map(m => ({
      employee: { name: m.employeeName ?? this.translate.instant('MISSIONS.LIST.EMPLOYEE_UNKNOWN'), initials: initialsOf(m.employeeName), avatar: missionPhoto(m), subtitle: m.employeeRoleName ?? '' },
      homePays: m.employeePaysName ?? '—',
      scope: this.translate.instant(scopeKey(m.scope)),
      destination: destination(m),
      start: localeDate(m.startDate, loc),
      end: localeDate(m.endDate, loc),
      title: m.title,
      createdBy: m.createdByName ?? '—',
      decidedBy: m.decidedByName ?? '—',
      status: {
        label: this.translate.instant(statusKey(m.status)),
        options: { variant: statusVariant(m.status), size: 'sm', dot: true },
      } satisfies BadgeCell,
      _menu: this.menuOf(m),
      _source: m,
    }));
  });

  protected readonly menuLabel = computed(() => {
    this.translate.currentLang();
    return this.translate.instant('MISSIONS.LIST.COL_ACTIONS');
  });

  /**
   * The ⋮ entries of a mission: « Gestion » = Voir, then what its status and the caller's
   * rights offer; history = what is offered, then Voir (the order of its former icons).
   */
  private menuOf(m: Mission): ActionMenuItem[] {
    const t = (k: string) => this.translate.instant(k);
    const view: ActionMenuItem = { id: 'view', icon: 'visibility', label: t('MISSIONS.ACTIONS.VIEW') };
    const offered = actionButtons(this.actionsFor()(m)).map<ActionMenuItem>(b => ({
      id: b.id, icon: b.icon, label: t(b.key), variant: b.danger ? 'danger' : 'default',
    }));
    return this.variant() === 'manage' ? [view, ...offered] : [...offered, view];
  }

  protected onMenu(row: TableRow, id: string): void {
    const mission = row['_source'] as Mission;
    if (id === 'view') this.open.emit(mission.id);
    else this.act.emit({ mission, action: id as MissionCardAction });
  }

  protected readonly config = computed<TableConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const mission = (row: TableRow) => row['_source'] as Mission;
    const sort = untracked(this.sort);
    return {
      showHeader: false,
      hoverable: true,
      loading: this.loading(),
      skeletonRows: Math.min(this.skeletonRows(), 20),
      emptyMessage: this.emptyMessage(),
      rowId: (row) => mission(row).id,
      resizableColumns:  true,
      resizableRows:     true,
      columnPicker:      true,
      columnPickerLabel: t('REQUESTS.TABLE.COLUMN_PICKER'),
      showReset:         true,
      resetLabel:        t('REQUESTS.TABLE.RESET'),
      sortLabel:         t('REQUESTS.TABLE.SORT_BY'),
      manualSort:        true,
      ...(sort ? { defaultSort: sort } : {}),
    };
  });
}
