import { ChangeDetectionStrategy, Component, computed, inject, input, output, untracked, viewChild } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  BadgeCell, ButtonComponent, DafCellDirective, DataTableComponent, StatusBadgeComponent,
  TableAction, TableColumn, TableConfig, TableRow,
} from '@khalilrebhiitec/daf360';

import { Mission, MissionStatus } from '../mission.model';
import { MissionActions, NO_MISSION_ACTIONS } from '../mission-access';
import {
  destination, initialsOf, localeDate, localeOf, scopeKey, statusKey, statusVariant,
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
 * Row actions come from `actionsFor` (rights × status). « Valider » turns the row into an
 * inline confirmation: the status cell reads « Confirmer la validation ? » with Oui / Non,
 * no browser `confirm()`.
 */
@Component({
  selector: 'rh-missions-table-section',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DataTableComponent, DafCellDirective, StatusBadgeComponent, ButtonComponent, TranslatePipe],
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
        @if (confirmingId() === row['_source'].id) {
          <div class="flex flex-wrap items-center gap-2" (click)="$event.stopPropagation()">
            <span class="text-body-sm font-semibold text-on-surface">{{ 'MISSIONS.ACTIONS.CONFIRM_VALIDATE' | translate }}</span>
            <daf-button
              [options]="{ variant: 'teal', size: 'xs', label: ('MISSIONS.ACTIONS.YES' | translate), loading: busyId() === row['_source'].id }"
              (onClick)="act.emit({ mission: row['_source'], action: 'confirm-validate' })" />
            <daf-button
              [options]="{ variant: 'secondary', size: 'xs', label: ('MISSIONS.ACTIONS.NO' | translate), disabled: busyId() === row['_source'].id }"
              (onClick)="act.emit({ mission: row['_source'], action: 'cancel-validate' })" />
          </div>
        } @else {
          <daf-badge [label]="row['status'].label" [options]="row['status'].options" />
        }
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
  readonly confirmingId = input<number | null>(null);
  readonly busyId       = input<number | null>(null);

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
    ];
  });

  private readonly locale = computed(() => localeOf(this.translate.currentLang()));

  protected readonly rows = computed<TableRow[]>(() => {
    this.translate.currentLang();
    const loc = this.locale();
    this.busyId();
    return this.items().map(m => ({
      employee: { name: m.employeeName ?? '—', initials: initialsOf(m.employeeName), subtitle: m.employeeRoleName ?? '' },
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
      _source: m,
    }));
  });

  protected readonly config = computed<TableConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const mission = (row: TableRow) => row['_source'] as Mission;
    const actionsFor = this.actionsFor();
    const sort = untracked(this.sort);
    // Tracked: a row under confirmation hides its action icons.
    const confirming = this.confirmingId();
    const emit = (action: MissionCardAction) => (row: TableRow) => this.act.emit({ mission: mission(row), action });
    // Every possible button, each hidden when the mission does not offer it.
    const actionDefs: TableAction[] = actionButtons({ validate: true, refuse: true, postpone: true, edit: true })
      .map(b => ({
        id: b.id, icon: b.icon, tooltip: t(b.key), variant: b.danger ? 'danger' : 'default',
        hidden: (row: TableRow) => {
          const a = actionsFor(mission(row));
          return !(a as unknown as Record<string, boolean>)[b.id] || confirming === mission(row).id;
        },
        onClick: emit(b.id),
      }));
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
      actions: [
        ...actionDefs,
        { id: 'view', icon: 'visibility', tooltip: t('MISSIONS.ACTIONS.VIEW'),
          onClick: (row) => this.open.emit(mission(row).id) },
      ],
    };
  });
}
