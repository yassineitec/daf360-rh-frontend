import {
  ChangeDetectionStrategy, Component, computed, inject, input, output, signal,
} from '@angular/core';
import { Observable } from 'rxjs';
import { TranslateService } from '@ngx-translate/core';
import {
  DafCellDirective, DataTableComponent, PaginationComponent, SearchToolbarComponent, ButtonComponent,
} from '@khalilrebhiitec/daf360';
import type {
  BadgeCell, BadgeVariant, FilterField, FilterResult, SearchToolbarFilterConfig,
  SortDirection, TableAction, TableColumn, TableConfig, TableRow,
} from '@khalilrebhiitec/daf360';

import { DafModalComponent } from '../daf-modal.component';
import { RowActionsMenuComponent, rowMenuColumn } from '../row-actions-menu.component';
import { TableSort, searchRows, sortByColumn, toTableSort } from '../table-sort.utils';
import { saveBlob } from '../utils/file-download.utils';
import { NotificationService } from '../../core/notification.service';

/** One history line as the `…/historique` endpoints return it. */
export interface HistoryEntry {
  id:          string;
  category:    string;
  eventType:   string;
  performedAt: string;
  userId:      number | null;
  userName:    string | null;
  reference:   string | null;
  comment:     string | null;
  changes:     { field: string; before: string | null; after: string | null }[];
  /** Objet ouvrable depuis le fil et son id — absent si la ligne n'en cite pas. */
  linkType?:   string | null;
  linkId?:     number | null;
}

/** One line of the Excel export: labels already translated, in screen order. */
export interface HistoryExportRow {
  id: string; date: string; category: string; event: string; user: string; details: string;
}

/** Shared labels; a page adds its own (CATEGORIES, EVENTS, FIELDS, SEARCH…) under `i18n`. */
const COMMON_PREFIX = 'HISTORY_TABLE';

/** Events that remove or end something: red badge. */
const DANGER_ACTIONS = /(DELETE|REMOVE|CANCEL|REJECT|ARCHIVE|OFFBOARDING|TERMINAT|DEACTIVATE|REVOKE)/;

const MASK = '•••';

/** Local 'YYYY-MM-DD' — never `toISOString()`, which shifts a day in UTC. */
function toIsoDay(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** Couleur (jeton de la lib) d'une pastille du fil, par variante de badge. */
const VARIANT_COLOR: Record<string, string> = {
  primary:   'var(--color-primary, #1d2b3e)',
  secondary: 'var(--color-secondary, #4648d4)',
  info:      'var(--color-info, #0284c7)',
  teal:      'var(--color-tertiary, #00c1ad)',
  success:   'var(--color-success, #00c1ad)',
  warning:   'var(--color-warning, #f59e0b)',
  danger:    'var(--color-danger, #dc2626)',
  neutral:   'var(--color-outline, #75777d)',
};

/** Événements affichés par « page » du fil. */
const FEED_PAGE = 30;

/** Initiales d'un nom (« Abdellatif SASSI » → « AS »). */
function initialsOf(name: string): string {
  const parts = name.replace(/^#/, '').trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map(p => p[0]!.toUpperCase()).join('') || '?';
}

interface ChangeView { field: string; before: string; after: string; created: boolean }

interface View {
  entry: HistoryEntry; date: string; category: string; event: string; user: string; changes: ChangeView[];
}

/**
 * History table of a detail page (profile…): search, filters (area, event, period), sort and
 * pagination client-side over every row, Excel export, and « View » for the full detail of a
 * row. Same table as the Finance module's history tabs.
 *
 * Page-specific labels are looked up under `i18n` first, then under `HISTORY_TABLE`.
 * `valueText` lets the page render its own codes (gender, status…); dates and booleans are
 * handled here.
 */
@Component({
  selector: 'rh-history-table',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    SearchToolbarComponent, DataTableComponent, DafCellDirective, PaginationComponent,
    ButtonComponent, DafModalComponent, RowActionsMenuComponent,
  ],
  host: { class: 'block' },
  // Styles du mode « fil » en CSS du composant (pas de classes Tailwind neuves : le CSS
  // servi par un remote ne contient que les classes déjà vues au build).
  styles: [`
    .feed-chip {
      display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px;
      border-radius: 999px; font-size: 13px; font-weight: 600; cursor: pointer;
      background: var(--color-surface-container-lowest, #fff);
      border: 1px solid color-mix(in srgb, var(--color-outline-variant) 70%, transparent);
      color: var(--color-on-surface-variant); transition: border-color .15s, background-color .15s;
    }
    .feed-chip:hover { border-color: var(--color-tertiary, #00c1ad); }
    .feed-chip:focus-visible { outline: 2px solid color-mix(in srgb, var(--color-tertiary, #00c1ad) 50%, transparent); outline-offset: 2px; }
    .feed-chip--on {
      border-color: var(--color-tertiary, #00c1ad); color: var(--color-on-surface);
      background: color-mix(in srgb, var(--color-tertiary, #00c1ad) 10%, var(--color-surface-container-lowest, #fff));
    }
    .feed-chip__dot   { width: 8px; height: 8px; border-radius: 50%; }
    .feed-chip__count { font-size: 11px; font-weight: 700; opacity: .7; font-variant-numeric: tabular-nums; }

    .feed-day {
      position: sticky; top: 0; z-index: 1; margin: 0; padding: 10px 0 8px;
      font-size: 11px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase;
      color: var(--color-on-surface-variant); background: var(--color-surface-container-lowest, #fff);
    }
    .feed-list { list-style: none; margin: 0 0 8px; padding: 0 0 0 6px; }
    .feed-item {
      position: relative; display: grid; grid-template-columns: 12px 1fr; gap: 14px;
      padding: 0 0 18px;
    }
    /* La ligne verticale qui relie les pastilles d'un même jour. */
    .feed-item::before {
      content: ''; position: absolute; left: 5px; top: 14px; bottom: 0; width: 2px;
      background: color-mix(in srgb, var(--color-outline-variant) 60%, transparent);
    }
    .feed-item:last-child::before { display: none; }
    .feed-item__dot {
      position: relative; z-index: 1; width: 12px; height: 12px; margin-top: 5px; border-radius: 50%;
      box-shadow: 0 0 0 3px var(--color-surface-container-lowest, #fff);
    }
    .feed-item__time { font-size: 12px; font-weight: 600; color: var(--color-on-surface-variant); font-variant-numeric: tabular-nums; }
    .feed-item__tag  { flex: none; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; white-space: nowrap; }
    .feed-avatar {
      display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px;
      border-radius: 50%; font-size: 10px; font-weight: 800;
      background: var(--color-primary-container, #dde3ea); color: var(--color-primary, #1d2b3e);
    }
    .feed-ref {
      display: inline-flex; align-items: center; gap: 4px; align-self: flex-start; padding: 0; border: 0;
      background: none; cursor: pointer; font-size: 13px; font-weight: 600; color: var(--color-secondary, #4648d4);
    }
    .feed-ref:hover { text-decoration: underline; }
    .feed-ref .material-symbols-outlined { font-size: 14px; }
    .feed-more {
      align-self: flex-start; padding: 0; border: 0; background: none; cursor: pointer;
      font-size: 12px; font-weight: 600; color: var(--color-tertiary, #00c1ad);
    }
    .feed-more:hover { text-decoration: underline; }
    .feed-show-more {
      align-self: center; padding: 8px 16px; border-radius: 999px; cursor: pointer;
      font-size: 13px; font-weight: 600; color: var(--color-on-surface);
      background: var(--color-surface-container-lowest, #fff);
      border: 1px solid color-mix(in srgb, var(--color-outline-variant) 70%, transparent);
    }
    .feed-show-more:hover { border-color: var(--color-tertiary, #00c1ad); }
  `],
  template: `
    @let l = labels();
    @if (mode() === 'feed') {
    <!-- ══ Mode « fil d'activité » (panneau latéral) : un groupe par jour, une pastille de
         domaine sur la ligne verticale, l'auteur sur chaque événement, l'avant → après sur
         toute la largeur. Mêmes données, recherche, filtres et export que le tableau. -->
    <div class="flex flex-col gap-4">
      <daf-search-toolbar [card]="false"
        [placeholder]="l.search"
        [value]="search()"
        [debounce]="300"
        (valueChange)="onSearch($event)"
        [filterFields]="filterFields()"
        [filterConfig]="filterConfig()"
        (filterApply)="onFilter($event)">
        @if (showExport()) {
          <daf-button
            [options]="{ variant: 'secondary', size: 'sm', iconStart: 'download', label: l.export,
                         disabled: exporting() || sortedViews().length === 0, loading: exporting() }"
            (onClick)="exportExcel()" />
        }
      </daf-search-toolbar>

      <!-- Domaines en un clic (synchronisés avec le filtre « Domaine »). -->
      @if (categoryChips().length > 1) {
        <div class="flex flex-wrap gap-2" role="group" [attr.aria-label]="l.colCategory">
          <button type="button" class="feed-chip" [class.feed-chip--on]="!category().length"
                  [attr.aria-pressed]="!category().length" (click)="setCategory('')">
            {{ l.all }} <span class="feed-chip__count">{{ entries().length }}</span>
          </button>
          @for (c of categoryChips(); track c.value) {
            <button type="button" class="feed-chip" [class.feed-chip--on]="category().includes(c.value)"
                    [attr.aria-pressed]="category().includes(c.value)" (click)="setCategory(c.value)">
              <span class="feed-chip__dot" [style.background]="c.color"></span>
              {{ c.label }} <span class="feed-chip__count">{{ c.count }}</span>
            </button>
          }
        </div>
      }

      @if (error()) {
        <div class="flex items-center gap-2 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
          <span class="material-symbols-outlined text-[18px]">error</span>{{ l.error }}
        </div>
      }

      @if (loading()) {
        <div class="flex flex-col gap-3" aria-busy="true">
          @for (i of [1, 2, 3, 4]; track i) {
            <div class="h-14 animate-pulse rounded-xl bg-surface-container"></div>
          }
        </div>
      } @else if (!feedGroups().length) {
        <div class="flex flex-col items-center gap-2 py-10 text-center text-on-surface-variant">
          <span class="material-symbols-outlined" style="font-size:2rem">history</span>
          <p class="text-body-md">{{ l.empty }}</p>
        </div>
      } @else {
        @for (g of feedGroups(); track g.day) {
          <section class="flex flex-col">
            <h4 class="feed-day">{{ g.label }}</h4>
            <ol class="feed-list">
              @for (it of g.items; track it.v.entry.id) {
                <li class="feed-item">
                  <span class="feed-item__dot" [style.background]="it.color" aria-hidden="true"></span>
                  <div class="flex min-w-0 flex-col gap-1">
                    <div class="flex items-start justify-between gap-3">
                      <div class="flex min-w-0 items-baseline gap-2">
                        <time class="feed-item__time" [attr.datetime]="it.v.entry.performedAt">{{ it.time }}</time>
                        <span class="text-body-md font-semibold text-on-surface">{{ it.v.event }}</span>
                      </div>
                      <div class="flex flex-none items-center gap-2">
                        <span class="feed-item__tag" [style.color]="it.color"
                              [style.background]="'color-mix(in srgb, ' + it.color + ' 12%, transparent)'">{{ it.v.category }}</span>
                        <!-- L'auteur sur CHAQUE événement : initiales, nom complet au survol. -->
                        <span class="feed-avatar" role="img" [title]="it.v.user" [attr.aria-label]="it.v.user">{{ it.initials }}</span>
                      </div>
                    </div>

                    @if (it.v.entry.reference) {
                      @if (it.v.entry.linkType && it.v.entry.linkId != null) {
                        <button type="button" class="feed-ref" [title]="l.open" (click)="openLink.emit(it.v.entry)">
                          {{ it.v.entry.reference }}
                          <span class="material-symbols-outlined" aria-hidden="true">open_in_new</span>
                        </button>
                      } @else {
                        <span class="text-body-sm text-on-surface-variant">{{ it.v.entry.reference }}</span>
                      }
                    }

                    @if (it.v.changes.length) {
                      <ul class="flex flex-col gap-0.5 text-body-sm">
                        @for (c of (isExpanded(it.v.entry.id) ? it.v.changes : it.v.changes.slice(0, 3)); track $index) {
                          <li class="text-on-surface-variant">
                            <span class="font-semibold">{{ c.field }} :</span>
                            @if (!c.created) {
                              <span class="line-through opacity-70">{{ c.before }}</span>
                              <span aria-hidden="true"> → </span>
                            }
                            <span class="font-semibold text-on-surface">{{ c.after }}</span>
                          </li>
                        }
                      </ul>
                    }

                    <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
                      @if (it.v.changes.length > 3) {
                        <button type="button" class="feed-more" (click)="toggleExpanded(it.v.entry.id)">
                          {{ isExpanded(it.v.entry.id) ? l.less : '+' + (it.v.changes.length - 3) + ' ' + l.moreChanges }}
                        </button>
                      }
                      @if (it.v.changes.length || it.v.entry.comment) {
                        <button type="button" class="feed-more" (click)="selected.set(it.v)">{{ l.viewDetail }}</button>
                      }
                    </div>

                    @if (it.v.entry.comment) {
                      <p class="whitespace-pre-line text-body-sm italic text-on-surface-variant">{{ it.v.entry.comment }}</p>
                    }

                    @if (it.showUser) {
                      <div class="mt-0.5 flex items-center gap-2 text-body-sm text-on-surface-variant">
                        <span class="material-symbols-outlined" style="font-size:16px" aria-hidden="true">person</span>{{ it.v.user }}
                      </div>
                    }
                  </div>
                </li>
              }
            </ol>
          </section>
        }

        @if (feedHasMore()) {
          <button type="button" class="feed-show-more" (click)="showMore()">
            {{ l.showMore }} ({{ filtered().length - feedShown() }})
          </button>
        }
      }
    </div>
    } @else {
    <div class="flex flex-col gap-4">
      <daf-search-toolbar
        [placeholder]="l.search"
        [value]="search()"
        [debounce]="300"
        (valueChange)="onSearch($event)"
        [filterFields]="filterFields()"
        [filterConfig]="filterConfig()"
        (filterApply)="onFilter($event)"
        [table]="historyTable">
        <daf-button
          [options]="{ variant: 'secondary', size: 'sm', iconStart: 'download', label: l.export,
                       disabled: exporting() || sortedViews().length === 0, loading: exporting() }"
          (onClick)="exportExcel()" />
      </daf-search-toolbar>

      @if (error()) {
        <div class="flex items-center gap-2 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
          <span class="material-symbols-outlined text-[18px]">error</span>{{ l.error }}
        </div>
      }

      <daf-data-table #historyTable [columns]="columns()" [rows]="rows()" [config]="config()"
                      (sortChange)="onSort($event)" (resetClick)="onSort({ key: '', dir: null })"
                      (rowClick)="openDetail($event)">
        <ng-template dafCell="event" let-row>
          <div class="flex flex-col gap-0.5">
            <span class="text-body-md font-semibold text-on-surface">{{ row['_event'] }}</span>
            @if (row['_comment']) {
              <span class="text-body-sm italic text-on-surface-variant">{{ row['_comment'] }}</span>
            }
          </div>
        </ng-template>

        <ng-template dafCell="details" let-row>
          @let changes = $any(row['_changes']);
          @if (changes.length) {
            <div class="flex flex-col gap-0.5 text-body-sm">
              @for (c of changes.slice(0, 4); track $index) {
                <div class="text-on-surface-variant">
                  <span class="font-semibold">{{ c.field }} :</span>
                  @if (!c.created) {
                    <span class="line-through opacity-70">{{ c.before }}</span> →
                  }
                  <span class="font-semibold text-on-surface">{{ c.after }}</span>
                </div>
              }
              @if (changes.length > 4) {
                <span class="text-on-surface-variant">+{{ changes.length - 4 }} {{ l.more }}</span>
              }
            </div>
          } @else {
            <span class="text-on-surface-variant">—</span>
          }
        </ng-template>

        <ng-template dafCell="_actions" let-row>
          <rh-row-actions [actions]="rowActions()" [row]="row" />
        </ng-template>
      </daf-data-table>

      @if (sortedViews().length > 0) {
        <daf-pagination
          [currentPage]="currentPage()"
          [totalPages]="totalPages()"
          [totalElements]="sortedViews().length"
          [pageSize]="pageSize()"
          [perPageLabel]="l.perPage"
          [summaryLabel]="l.summary"
          (pageChange)="page.set($event)"
          (pageSizeChange)="onPageSize($event)" />
      }
    </div>
    }

    <!-- « View »: every detail of one row, nothing truncated. -->
    @if (selected(); as d) {
      <app-daf-modal [title]="l.detailTitle" [visible]="true" width="min(820px, 90vw)"
                     (closed)="selected.set(null)">
        <div class="flex flex-col gap-5 p-1">
          <dl class="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            <div>
              <dt class="text-body-sm text-on-surface-variant">{{ l.colDate }}</dt>
              <dd class="text-body-md font-semibold text-on-surface">{{ d.date }}</dd>
            </div>
            <div>
              <dt class="text-body-sm text-on-surface-variant">{{ l.colCategory }}</dt>
              <dd class="text-body-md font-semibold text-on-surface">{{ d.category }}</dd>
            </div>
            <div>
              <dt class="text-body-sm text-on-surface-variant">{{ l.colEvent }}</dt>
              <dd class="text-body-md font-semibold text-on-surface">{{ d.event }}</dd>
            </div>
            <div>
              <dt class="text-body-sm text-on-surface-variant">{{ l.colUser }}</dt>
              <dd class="text-body-md font-semibold text-on-surface">{{ d.user }}</dd>
            </div>
            @if (d.entry.comment) {
              <div class="sm:col-span-2">
                <dt class="text-body-sm text-on-surface-variant">{{ l.colComment }}</dt>
                <dd class="whitespace-pre-line text-body-md text-on-surface">{{ d.entry.comment }}</dd>
              </div>
            }
          </dl>

          <div class="flex flex-col gap-2">
            <h4 class="text-title-sm font-semibold text-on-surface">{{ l.changes }}</h4>
            @if (d.changes.length) {
              <div class="overflow-x-auto rounded-xl border border-outline-variant">
                <table class="w-full text-body-md">
                  <thead class="bg-surface-container text-left text-body-sm text-on-surface-variant">
                    <tr>
                      <th class="px-3 py-2 font-semibold">{{ l.colField }}</th>
                      <th class="px-3 py-2 font-semibold">{{ l.colBefore }}</th>
                      <th class="px-3 py-2 font-semibold">{{ l.colAfter }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (c of d.changes; track $index) {
                      <tr class="border-t border-outline-variant align-top">
                        <td class="px-3 py-2 font-semibold text-on-surface">{{ c.field }}</td>
                        <td class="break-words px-3 py-2 text-on-surface-variant">
                          @if (c.created) {
                            <span class="italic">{{ l.created }}</span>
                          } @else {
                            {{ c.before }}
                          }
                        </td>
                        <td class="break-words px-3 py-2 font-semibold text-on-surface">{{ c.after }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              @if (hasMasked(d.changes)) {
                <p class="text-body-sm text-on-surface-variant">{{ l.maskedHint }}</p>
              }
            } @else {
              <p class="text-body-md text-on-surface-variant">{{ l.noChanges }}</p>
            }
          </div>
        </div>
      </app-daf-modal>
    }
  `,
})
export class HistoryTableComponent {
  readonly entries  = input.required<HistoryEntry[]>();
  readonly loading  = input(false);
  readonly error    = input(false);
  /** i18n prefix of the page's own labels (CATEGORIES, EVENTS, FIELDS, SEARCH…). */
  readonly i18n     = input(COMMON_PREFIX);
  readonly categoryBadges = input<Record<string, BadgeVariant>>({});
  /** Order of the areas in the filter; the others follow. */
  readonly categoryOrder  = input<string[]>([]);
  /** Page-specific rendering of a value (gender, status…); `null` = default rendering. */
  readonly valueText = input<(field: string, value: string) => string | null>(() => null);
  /** Export request (POST …/export.xlsx) and the downloaded file's name. */
  readonly exporter       = input.required<(rows: HistoryExportRow[]) => Observable<Blob>>();
  readonly exportFileName = input.required<string>();
  /** `table` : tableau paginé (onglet pleine largeur) ; `feed` : fil d'activité par jour
   *  (panneau latéral). */
  readonly mode           = input<'table' | 'feed'>('table');
  /** Bouton d'export Excel (le fil d'une page peut s'en passer). */
  readonly showExport     = input(true);
  /** Clic sur une référence ouvrable (`linkType` + `linkId`) : la page ouvre l'objet. */
  readonly openLink       = output<HistoryEntry>();

  private readonly translate = inject(TranslateService);
  private readonly notify    = inject(NotificationService);

  readonly search    = signal('');
  /** Domaines / événements cochés (multi-sélection) ; vide = tous. */
  readonly category  = signal<string[]>([]);
  readonly eventType = signal<string[]>([]);
  readonly periode   = signal<Date[] | null>(null);

  // ── Labels ──────────────────────────────────────────────────────────────

  readonly labels = computed(() => {
    this.translate.currentLang();
    this.i18n();
    const h = (k: string) => this.label(k);
    return {
      search: h('SEARCH'), error: h('ERROR'), export: h('EXPORT'), perPage: h('PER_PAGE'),
      summary: h('SUMMARY'), detailTitle: h('DETAIL_TITLE'), colDate: h('COL_DATE'),
      colCategory: h('COL_CATEGORY'), colEvent: h('COL_EVENT'), colUser: h('COL_USER'),
      colComment: h('COL_COMMENT'), changes: h('CHANGES'), colField: h('COL_FIELD'),
      colBefore: h('COL_BEFORE'), colAfter: h('COL_AFTER'), created: h('CREATED'),
      noChanges: h('NO_CHANGES'), more: h('MORE'), maskedHint: h('MASKED_HINT'),
      empty: h('EMPTY'), all: h('ALL'), today: h('TODAY'), yesterday: h('YESTERDAY'),
      showMore: h('SHOW_MORE'), moreChanges: h('MORE_CHANGES'), less: h('LESS'),
      viewDetail: h('VIEW_DETAIL'), open: h('OPEN'),
    };
  });

  /** Under the page's prefix, else the shared one, else `null`. */
  private trHistory(key: string): string | null {
    return this.tr(`${this.i18n()}.${key}`) ?? this.tr(`${COMMON_PREFIX}.${key}`);
  }

  private label(key: string): string {
    return this.trHistory(key) ?? key;
  }

  // ── Filters ─────────────────────────────────────────────────────────────

  private readonly categoryOptions = computed(() => {
    this.labels();
    const order = this.categoryOrder();
    const present = new Set(this.entries().map(e => e.category));
    return order.filter(c => present.has(c))
      .concat([...present].filter(c => !order.includes(c)))
      .map(code => ({ value: code, label: this.categoryText(code) }));
  });

  private readonly eventOptions = computed(() => {
    this.labels();
    return [...new Set(this.entries().map(e => e.eventType))]
      .map(code => ({ value: code, label: this.eventText(code) }))
      .sort((a, b) => a.label.localeCompare(b.label));
  });

  readonly filterFields = computed<FilterField[]>(() => {
    const l = this.labels();
    return [
      { name: 'category',  label: l.colCategory, type: 'multiselect',
        placeholder: this.label('ALL_CATEGORIES'), options: this.categoryOptions() },
      { name: 'eventType', label: l.colEvent, type: 'multiselect',
        placeholder: this.label('ALL_EVENTS'), searchable: true, options: this.eventOptions() },
      { name: 'periode',   label: this.label('FILTER_PERIOD'), type: 'daterange' },
    ];
  });

  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.labels();
    return {
      title:        this.label('FILTERS'),
      applyLabel:   this.label('APPLY'),
      cancelLabel:  this.label('CANCEL'),
      resetLabel:   this.label('RESET'),
      triggerLabel: this.label('FILTERS'),
      initialValues: {
        category:  this.category(),
        eventType: this.eventType(),
        periode:   this.periode(),
      },
    };
  });

  onFilter(r: FilterResult): void {
    this.category.set(this.asFilterValues(r, 'category'));
    this.eventType.set(this.asFilterValues(r, 'eventType'));
    const periode = r['periode'];
    this.periode.set(Array.isArray(periode) && periode.length ? periode as Date[] : null);
    this.page.set(0);
    this.feedShown.set(FEED_PAGE);
  }

  onSearch(value: string): void {
    this.search.set(value);
    this.page.set(0);
    this.feedShown.set(FEED_PAGE);
  }

  /** Un multiselect de `daf-filter` rend un tableau (parfois une chaîne seule) : toujours `string[]`. */
  private asFilterValues(r: FilterResult, key: string): string[] {
    const v = r[key];
    if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string' && x !== '');
    return typeof v === 'string' && v ? [v] : [];
  }

  // ── Sort and pagination (client-side, over ALL filtered rows) ────────────
  // The table only holds one page (`manualSort`): sort the whole list here, then slice.

  private readonly sort = signal<TableSort | null>(null);
  readonly page     = signal(0);
  readonly pageSize = signal(20);

  onSort(e: { key: string; dir: SortDirection }): void {
    this.sort.set(toTableSort(e.key, e.dir));
    this.page.set(0);
  }

  onPageSize(size: number): void {
    this.pageSize.set(size);
    this.page.set(0);
  }

  readonly totalPages = computed(() =>
    Math.max(1, Math.ceil(this.sortedViews().length / this.pageSize())));

  readonly currentPage = computed(() => Math.min(this.page(), this.totalPages() - 1));

  // ── Table ───────────────────────────────────────────────────────────────

  readonly columns = computed<TableColumn[]>(() => {
    const l = this.labels();
    return [
      { key: 'date',     label: l.colDate,     type: 'text', sortable: true },
      { key: 'category', label: l.colCategory, type: 'badge', sortable: true },
      { key: 'event',    label: l.colEvent,    type: 'custom', sortable: true },
      { key: 'user',     label: l.colUser,     type: 'text', sortable: true },
      { key: 'details',  label: this.label('COL_DETAILS'), type: 'custom' },
      rowMenuColumn(),
    ];
  });

  private readonly views = computed<View[]>(() => {
    this.labels();
    this.valueText();
    return this.entries().map(e => ({
      entry:    e,
      date:     this.formatDateTime(e.performedAt),
      category: this.categoryText(e.category),
      event:    this.eventText(e.eventType),
      user:     e.userName ?? (e.userId ? `#${e.userId}` : this.label('SYSTEM')),
      changes:  e.changes.map(c => this.changeView(c)),
    }));
  });

  protected readonly filtered = computed(() => {
    const cat = this.category();
    const ev  = this.eventType();
    const periode = this.periode();
    const from = periode?.length ? toIsoDay(periode[0]) : null;
    const to   = periode?.length ? toIsoDay(periode[1] ?? periode[0]) : null;
    const kept = this.views().filter(v => {
      if (cat.length && !cat.includes(v.entry.category)) return false;
      if (ev.length && !ev.includes(v.entry.eventType)) return false;
      if (from && to) {
        const day = toIsoDay(new Date(v.entry.performedAt));
        if (day < from || day > to) return false;
      }
      return true;
    });
    return searchRows(kept, this.search(), v => [
      v.date, v.category, v.event, v.user, v.entry.comment,
      ...v.changes.flatMap(c => [c.field, c.before, c.after]),
    ]);
  });

  /** Every row found, sorted — what the export writes, in this order. */
  readonly sortedViews = computed(() => sortByColumn(this.filtered(), this.sort(), {
    date:     v => v.entry.performedAt,
    category: v => v.category,
    event:    v => v.event,
    user:     v => v.user,
  }));

  /** The page on screen. */
  readonly rows = computed<TableRow[]>(() => {
    const size = this.pageSize();
    const start = this.currentPage() * size;
    const badges = this.categoryBadges();
    return this.sortedViews().slice(start, start + size).map(v => ({
      id:   v.entry.id,
      date: v.date,
      category: {
        label:   v.category,
        options: {
          variant: DANGER_ACTIONS.test(v.entry.eventType) ? 'danger' : (badges[v.entry.category] ?? 'neutral'),
          dot: true, size: 'sm',
        },
      } satisfies BadgeCell,
      user:     v.user,
      _event:   v.event,
      _comment: v.entry.comment,
      _changes: v.changes,
      _view:    v,
    }));
  });

  readonly config = computed<TableConfig>(() => {
    this.labels();
    return {
      showHeader:   false,
      hoverable:    true,
      loading:      this.loading(),
      emptyMessage: this.label('EMPTY'),
      rowId:        (row: TableRow) => row['id'] as string,
      resizableColumns: true,
      showReset:    true,
      resetLabel:   this.label('RESET'),
      manualSort:   true,
    };
  });

  /** Actions de ligne, regroupées dans le menu ⋮ de la colonne `_actions`. */
  readonly rowActions = computed<TableAction[]>(() => {
    this.labels();
    return [{
        id:      'view',
        icon:    'visibility',
        tooltip: this.label('VIEW'),
        onClick: (row: TableRow) => this.openDetail(row),
      }];
  });

  // ── Fil d'activité (mode `feed`) ─────────────────────────────────────────

  /** Couleur d'une pastille : même logique que le badge du tableau (rouge si l'événement
   *  retire ou termine quelque chose, sinon la couleur du domaine). */
  private dotColor(entry: HistoryEntry): string {
    const variant: BadgeVariant = DANGER_ACTIONS.test(entry.eventType)
      ? 'danger' : (this.categoryBadges()[entry.category] ?? 'neutral');
    return VARIANT_COLOR[variant] ?? VARIANT_COLOR['neutral'];
  }

  /** Domaines présents, avec leur nombre de lignes, pour les pastilles de filtre. */
  readonly categoryChips = computed(() => {
    const counts = new Map<string, number>();
    for (const e of this.entries()) counts.set(e.category, (counts.get(e.category) ?? 0) + 1);
    const badges = this.categoryBadges();
    return this.categoryOptions().map(o => ({
      ...o,
      count: counts.get(o.value) ?? 0,
      color: VARIANT_COLOR[badges[o.value] ?? 'neutral'] ?? VARIANT_COLOR['neutral'],
    }));
  });

  setCategory(code: string): void {
    this.category.set(code ? [code] : []);
    this.feedShown.set(FEED_PAGE);
  }

  private readonly expanded = signal<ReadonlySet<string>>(new Set());
  isExpanded(id: string): boolean { return this.expanded().has(id); }
  toggleExpanded(id: string): void {
    const next = new Set(this.expanded());
    if (next.has(id)) next.delete(id); else next.add(id);
    this.expanded.set(next);
  }

  /** Nombre d'événements affichés ; « Afficher plus » en ajoute une page. */
  readonly feedShown = signal(FEED_PAGE);
  readonly feedHasMore = computed(() => this.filtered().length > this.feedShown());
  showMore(): void { this.feedShown.update(n => n + FEED_PAGE); }

  /** Événements du plus récent au plus ancien, groupés par jour local. Le nom complet de
   *  l'auteur n'est rappelé que lorsqu'il change d'un événement à l'autre dans la journée. */
  readonly feedGroups = computed(() => {
    const l = this.labels();
    const locale = this.locale();
    const list = [...this.filtered()]
      .sort((a, b) => new Date(b.entry.performedAt).getTime() - new Date(a.entry.performedAt).getTime())
      .slice(0, this.feedShown());
    const today = toIsoDay(new Date());
    const y = new Date(); y.setDate(y.getDate() - 1);
    const yesterday = toIsoDay(y);

    const groups: { day: string; label: string; items: {
      v: View; time: string; color: string; showUser: boolean; initials: string;
    }[] }[] = [];
    for (const v of list) {
      const d = new Date(v.entry.performedAt);
      const day = toIsoDay(d);
      let g = groups[groups.length - 1];
      if (!g || g.day !== day) {
        const label = day === today ? l.today : day === yesterday ? l.yesterday
          : d.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
        g = { day, label, items: [] };
        groups.push(g);
      }
      const prev = g.items[g.items.length - 1];
      g.items.push({
        v,
        time:     d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
        color:    this.dotColor(v.entry),
        showUser: !prev || prev.v.user !== v.user,
        initials: initialsOf(v.user),
      });
    }
    return groups;
  });

  private locale(): string {
    const lang = String(this.translate.currentLang() ?? 'fr');
    return lang.startsWith('en') ? 'en-GB' : lang.startsWith('ar') ? 'ar' : 'fr-FR';
  }

  // ── Detail (« View ») ───────────────────────────────────────────────────

  readonly selected = signal<View | null>(null);

  openDetail(row: TableRow): void {
    this.selected.set(row['_view'] as View);
  }

  hasMasked(changes: ChangeView[]): boolean {
    return changes.some(c => c.before === MASK || c.after === MASK);
  }

  // ── Excel export (written by the backend) ───────────────────────────────

  readonly exporting = signal(false);

  /** Rows found, all pages, in screen order; the detail flattened to « Field : before → after ; … ». */
  exportExcel(): void {
    if (this.exporting()) return;
    const rows: HistoryExportRow[] = this.sortedViews().map(v => {
      const parts = v.changes.map(c => c.created ? `${c.field} : ${c.after}` : `${c.field} : ${c.before} → ${c.after}`);
      if (v.entry.comment) parts.push(v.entry.comment);
      return {
        id: v.entry.id, date: v.date, category: v.category, event: v.event, user: v.user,
        details: parts.join(' ; '),
      };
    });
    this.exporting.set(true);
    this.exporter()(rows).subscribe({
      next: blob => { saveBlob(blob, this.exportFileName()); this.exporting.set(false); },
      error: () => {
        this.exporting.set(false);
        this.notify.error(this.label('EXPORT_ERROR'));
      },
    });
  }

  // ── Rendering ───────────────────────────────────────────────────────────

  /** The translation if it exists, else `null` (instant() returns the missing key). */
  private tr(key: string): string | null {
    const label = this.translate.instant(key);
    return label === key ? null : label;
  }

  private humanise(code: string): string {
    const s = code.replace(/[_-]+/g, ' ').toLowerCase().trim();
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  private categoryText(code: string): string {
    return this.trHistory(`CATEGORIES.${code}`) ?? this.humanise(code);
  }

  private eventText(code: string): string {
    return this.trHistory(`EVENTS.${code}`) ?? this.humanise(code);
  }

  private changeView(c: { field: string; before: string | null; after: string | null }): ChangeView {
    return {
      field:   this.trHistory(`FIELDS.${c.field}`) ?? this.humanise(c.field),
      before:  this.renderValue(c.field, c.before),
      after:   this.renderValue(c.field, c.after),
      // No « before »: a creation or a first value — only the new one is shown.
      created: c.before === null,
    };
  }

  /** Readable value: the page's own rendering first, then dates, booleans, `—` when empty. */
  private renderValue(field: string, value: string | null): string {
    if (value === null || value === '' || value === 'null') return '—';
    if (value === MASK) return MASK;
    const own = this.valueText()(field, value);
    if (own !== null) return own;
    if (value === 'true' || value === 'false') return this.label(value === 'true' ? 'YES' : 'NO');
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const [y, m, d] = value.split('-');
      return `${d}/${m}/${y}`;
    }
    return value;
  }

  private formatDateTime(d: string | null): string {
    if (!d) return '—';
    const locale = this.translate.currentLang() === 'en' ? 'en-GB' : this.translate.currentLang() === 'ar' ? 'ar' : 'fr-FR';
    return new Date(d).toLocaleString(locale, {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  }
}
