import { Component, TemplateRef, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { catchError, of, tap } from 'rxjs';
import { AdminService }     from './admin.service';
import { injectAdminViewPays, loadPerPays } from './admin-view-pays';
import { DEFAULT_HOLIDAY_CALENDAR_CONFIG, Holiday, HolidayCalendarConfig } from './models/admin.model';
import { HolidayPaysOption, HolidayScopeService } from './holiday-scope.service';
import { FLAG_SVGS, flagDataUri } from './flag-svgs';
import { SpinnerComponent } from '../../shared/spinner.component';
import { HolidayCalendarComponent } from './holiday-calendar.component';
import { RefDataService } from '../../core/ref/ref-data.service';
import { PaysTimezone } from '../../core/ref/ref-data.model';
import { UserStore } from '../../core/user.store';
import {
  MultiDatePickerComponent,
  FormFieldComponent,
  ToggleComponent,
  ButtonComponent,
  SelectComponent, SelectOption,
  DataTableComponent, DafCellDirective, SortDirection, TableAction, TableColumn, TableConfig, TableRow,
  PaginationComponent, PaginationConfig,
  SearchToolbarComponent, ToolbarToggleOption,
  ModalService, ModalRef,
  FilterField, FilterResult, SearchToolbarFilterConfig,
} from '@khalilrebhiitec/daf360';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { TableSort, searchRows, sortByColumn, toTableSort } from '../../shared/table-sort.utils';
import { RowActionsMenuComponent, rowMenuColumn } from '../../shared/row-actions-menu.component';
import { rememberAdminState } from './admin-section-state';
import { adminFilterConfig, filterValue, filterValues, matchesBool, seedSelect, yesNoOptions } from './admin-filters';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';

const PAGE_SIZE = 10;

/**
 * Guide of the « Jours fériés » card, started from « Aide & guides ». `tab` = the view
 * ('table' | 'calendar') the step needs — see `onGuideTab`.
 */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'event', titleKey: 'ADMIN_HOLIDAYS_GUIDE.WELCOME.TITLE', textKey: 'ADMIN_HOLIDAYS_GUIDE.WELCOME.TEXT' },
  { icon: 'search', titleKey: 'ADMIN_HOLIDAYS_GUIDE.TOOLBAR.TITLE', textKey: 'ADMIN_HOLIDAYS_GUIDE.TOOLBAR.TEXT', target: 'holidays-toolbar' },
  { icon: 'add', titleKey: 'ADMIN_HOLIDAYS_GUIDE.ADD.TITLE', textKey: 'ADMIN_HOLIDAYS_GUIDE.ADD.TEXT', target: 'holidays-add' },
  { icon: 'table_rows', titleKey: 'ADMIN_HOLIDAYS_GUIDE.TABLE.TITLE', textKey: 'ADMIN_HOLIDAYS_GUIDE.TABLE.TEXT', target: 'holidays-table', tab: 'table' },
  { icon: 'calendar_month', titleKey: 'ADMIN_HOLIDAYS_GUIDE.CALENDAR.TITLE', textKey: 'ADMIN_HOLIDAYS_GUIDE.CALENDAR.TEXT', target: 'holidays-calendar', tab: 'calendar' },
  { icon: 'help', titleKey: 'ADMIN_HOLIDAYS_GUIDE.END.TITLE', textKey: 'ADMIN_HOLIDAYS_GUIDE.END.TEXT' },
];

/**
 * What each holiday column sorts on. "Pays" is added in the component (it needs the
 * country names); no sort = the loaded order (pays des drapeaux, puis date).
 */
const HOLIDAY_SORT: Record<string, (h: Holiday) => string | number | null> = {
  dateHoliday: h => h.dateHoliday?.slice(0, 10) || null, // ISO: string order = date order
  frenchLabel: h => h.frenchLabel || null,
  isRecurring: h => (h.isRecurring ? 1 : 0),
};

/** Badge colour when none is configured — must match holiday-calendar.component.ts. */
const DEFAULT_BADGE_COLOR = '#b45309';
/** daf-select option standing for `flagIsoCode: null` (ISO codes are always 2 letters). */

@Component({
  selector: 'app-holidays-admin',
  standalone: true,
  imports: [
    SpinnerComponent, MultiDatePickerComponent, HolidayCalendarComponent,
    FormFieldComponent, ToggleComponent, ButtonComponent, SelectComponent,
    DataTableComponent, DafCellDirective, PaginationComponent, SearchToolbarComponent,
    TranslatePipe, PageGuideComponent, RowActionsMenuComponent,
  ],
  template: `
    <rh-page-guide storageKey="admin-holidays" [steps]="guideSteps" (tabChange)="onGuideTab($event)" />

    <div class="section-header">
      <div>
        <h3 class="col-title">{{ 'ADMIN.catalog.holidays.title' | translate }}</h3>
        <p class="col-sub">{{ 'ADMIN.catalog.holidays.subtitle' | translate }}</p>
      </div>
      <!-- Pays affichés = drapeaux de la barre (voir injectAdminViewPays) : plusieurs pays →
           liste fusionnée avec la colonne Pays, et un pays choisi pour le calendrier. -->
    </div>

    <!-- Same bar as the other lists (daf-search-toolbar): search, the Table / Calendar view
         toggle, « Ajouter », and [table] puts reset + column picker on the right. The bar
         handles its own mobile layout — no separate search toggle any more. The search filters
         the table only; the calendar always shows the whole year. -->
    <daf-search-toolbar class="mb-4 block" data-guide="holidays-toolbar"
      [placeholder]="'ADMIN.catalog.holidays.searchPlaceholder' | translate"
      [value]="searchQuery()"
      [debounce]="200"
      (valueChange)="onSearch($event)"
      [filterFields]="filterFields()"
      [filterConfig]="filterConfig()"
      (filterApply)="applyFilters($event)"
      [views]="viewOptions()"
      [view]="viewMode()"
      (viewChange)="viewMode.set($any($event))"
      [table]="table() ?? null">
      @if (canCreate()) {
        <daf-button data-guide="holidays-add"
          [label]="'ADMIN.catalog.holidays.add' | translate"
          variant="teal"
          [options]="{ iconStart: 'add' }"
          (onClick)="openAdd()" />
      }
    </daf-search-toolbar>

    @if (error()) { <div class="error-banner list-error" role="alert">{{ error() }}</div> }

    @if (loading()) { <div class="center"><app-spinner /></div> }
    @else if (viewMode() === 'calendar') {
      <!-- Un jour n'a qu'un férié par calendrier : en multi-pays on en montre un pays à la
           fois (celui choisi ici) ; un ajout depuis le calendrier va à ce pays. -->
      @if (multiPays()) {
        <div class="calendar-pays-pick">
          <daf-select
            [options]="viewPaysOptions()"
            [selected]="calendarPaysId() != null ? [calendarPaysId() + ''] : []"
            [config]="{ label: ('ADMIN.multiPays.colPays' | translate), searchable: true, fullWidth: true }"
            (selectedChange)="onCalendarPaysPick($event[0])" />
        </div>
      }
      <!-- Calendar view — month-grid, same visual language as the portal's /home calendar.
           Clicking an empty date opens "Ajouter" prefilled with that date; clicking an
           already-marked day opens it directly for editing. -->
      <div class="calendar-wrap" data-guide="holidays-calendar">
        <app-holiday-calendar
          [holidays]="calendarHolidays()"
          [paysIsoCode]="calendarIsoCode()"
          [config]="calendarConfig()"
          (dayClick)="onCalendarDayClick($event)"
          (holidayClick)="openEdit($event)"
        />
      </div>
    } @else {
      <!-- List -->
      @if (holidays().length === 0) {
        <div class="empty-state"><p>{{ 'ADMIN.catalog.holidays.empty' | translate:{ year: selectedYear } }}</p></div>
      } @else {
        <!-- Real daf-data-table, same convention as the other admin catalog pages. -->
        <div class="table-scroll" data-guide="holidays-table">
        <daf-data-table [columns]="columns()" [rows]="rows()" [config]="tableConfig()"
                        (sortChange)="onSortChange($event.key, $event.dir)"
                        (resetClick)="onSortChange('', null)">
          <ng-template dafCell="dateHoliday" let-row>
            <span class="date-td">{{ fmtDate(row['_source'].dateHoliday) }}</span>
          </ng-template>

          <ng-template dafCell="pays" let-row>
            <span class="pays-cell">
              @if (paysFlag(row['_source'].paysId); as flag) { <span [class]="flag"></span> }
              @else if (flagUri(row['_source'].paysId); as uri) { <img class="pays-img" [src]="uri" alt="" /> }
              {{ row['pays'] }}
            </span>
          </ng-template>

          <ng-template dafCell="isRecurring" let-row>
            <span class="recur-badge" [class.yes]="row['_source'].isRecurring">
              {{ (row['_source'].isRecurring ? 'ADMIN.catalog.holidays.recurringYes' : 'ADMIN.catalog.holidays.recurringNo') | translate }}
            </span>
          </ng-template>

          <ng-template dafCell="_actions" let-row>
            <rh-row-actions [actions]="rowActions()" [row]="row" />
          </ng-template>

        </daf-data-table>
        </div>

        @if (totalPages() > 1) {
          <div class="pagination-row">
            <daf-pagination
              [currentPage]="currentPage()"
              [totalPages]="totalPages()"
              [totalElements]="filteredHolidays().length"
              [config]="paginationConfig"
              (pageChange)="onPageChange($event)" />
          </div>
        }
      }
    }

    <!-- Add/Edit Modal body — projected into the real daf-modal-host via ModalService.
         Footer lives in here too since ModalConfig.buttons can't react to saving() / form. -->
    <ng-template #bodyTpl>
      <div class="modal-form">
        @if (showPaysPick()) {
          <!-- Pays du jour férié : le super admin peut viser tout pays de son périmètre ; en
               multi-pays, à la création, on choisit parmi les pays affichés. -->
          <div class="field-row">
            <daf-select
              [selected]="selectedPaysSelected()"
              [options]="paysOptions()"
              [config]="{ label: ('ADMIN.multiPays.paysLabel' | translate), fullWidth: true, searchable: true }"
              (selectedChange)="onPaysChange($event)"
            />
          </div>
        }
        <div class="field-row">
          <daf-multi-date-picker
            [value]="holidayPickerValue"
            [config]="{ label: ('ADMIN.catalog.holidays.fieldDate' | translate), selectionMode: 'single', required: true, placeholder: ('ADMIN.catalog.holidays.datePlaceholder' | translate) }"
            (valueChange)="onHolidayDateChange($event)"
          />
        </div>
        <div class="field-row">
          <daf-form-field
            [options]="{ label: ('ADMIN.catalog.holidays.fieldLabelFr' | translate), required: true, fullWidth: true }"
            [value]="form.frenchLabel"
            (valueChange)="form.frenchLabel = $any($event)"
          />
        </div>
        <div class="field-row">
          <daf-form-field
            [options]="{ label: ('ADMIN.catalog.holidays.fieldLabelEn' | translate), required: true, fullWidth: true }"
            [value]="form.englishLabel"
            (valueChange)="form.englishLabel = $any($event)"
          />
        </div>
        <daf-toggle
          [options]="{ label: ('ADMIN.catalog.holidays.toggleRecurring' | translate) }"
          [checked]="form.isRecurring"
          (checkedChange)="form.isRecurring = $event"
        />
      </div>
      @if (modalError()) { <div class="error-banner" role="alert">{{ modalError() }}</div> }
      <div class="modal-footer">
        <daf-button [label]="'ADMIN.catalog.holidays.cancel' | translate" variant="secondary" (onClick)="cancel()" />
        <daf-button
          [label]="(editTarget() ? 'ADMIN.catalog.holidays.save' : 'ADMIN.catalog.holidays.create') | translate"
          variant="teal"
          [options]="{ disabled: !form.dateHoliday || !form.frenchLabel || saving() || (showPaysPick() && !selectedPaysId()), loading: saving() }"
          (onClick)="save()"
        />
      </div>
    </ng-template>
  `,
  styles: [`
    .section-header { display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:16px }
    .col-title { font-size:13px;font-weight:700;margin:0 }
    .col-sub   { font-size:12px;color:var(--color-text-muted);margin:2px 0 0 }
    .header-actions { display:flex;flex-wrap:wrap;gap:8px;align-items:center }
    .center         { display:flex;justify-content:center;padding:24px }
    .calendar-wrap  { width:100%;padding:8px 0 }

    .table-scroll   { overflow-x:auto }
    .date-td   { font-weight:600;color:var(--color-primary);white-space:nowrap }
    .recur-badge { padding:2px 8px;border-radius:999px;font-size:10px;font-weight:600;background:var(--color-bg-secondary);color:var(--color-text-muted) }
    .recur-badge.yes { background:#dcfce7;color:var(--color-success) }
    .empty-state { text-align:center;padding:36px;color:var(--color-text-muted) }
    .empty-state p { margin:0;font-size:13px }
    .modal-form { display:flex;flex-direction:column;gap:12px }
    .pagination-row { display:flex;justify-content:flex-end;padding:10px 0 }
    .field-row  { display:flex;flex-direction:column;gap:4px }
    .error-banner { margin-top:8px;padding:8px 12px;border-radius:8px;background:var(--color-error-container);color:var(--color-on-error-container);font-size:12px }
    .modal-footer { display:flex;justify-content:flex-end;gap:12px;margin-top:16px;padding-top:16px;border-top:1px solid var(--color-outline-variant) }
    .footer-left  { margin-right:auto }
    .list-error     { margin:0 0 12px }
    .calendar-pays-pick { max-width:320px;margin:0 0 8px }
    .pays-cell      { display:inline-flex;align-items:center;gap:6px;white-space:nowrap }
    .pays-img       { width:16px;height:12px;border-radius:2px;object-fit:cover }

    .color-row      { display:flex;align-items:center;gap:10px }
    .color-input    { width:44px;height:32px;padding:2px;border:1px solid var(--color-border);border-radius:8px;background:var(--color-surface);cursor:pointer }
    .warning-banner { padding:8px 12px;border-radius:8px;background:rgba(217,119,6,.12);color:#92400e;font-size:12px;line-height:1.45 }
  `],
})
export class HolidaysAdminComponent {
  private svc      = inject(AdminService);
  private modal    = inject(ModalService);
  private translate = inject(TranslateService);
  private refData  = inject(RefDataService);
  private userStore = inject(UserStore);
  /** Scoped entity list — see the constructor. */
  private holidayScopeSvc = inject(HolidayScopeService);

  /** L'entité que passe /rh/admin (repli quand aucun pays n'est connu). */
  paysId    = input<number | null>(179);
  /** Nom / ISO de cette entité : repli quand le sélecteur ne connaît pas le pays. */
  paysLabel = input('—');
  paysIsoCode = input('');

  availablePays = signal<HolidayPaysOption[]>([]);
  /** Ajouter / Modifier / Suppr. = what HolidayController checks (review RH-050). */
  readonly canCreate = computed(() => this.userStore.hasPermission('CREATE_HOLIDAY'));
  readonly canUpdate = computed(() => this.userStore.hasPermission('UPDATE_HOLIDAY'));
  readonly canDelete = computed(() => this.userStore.hasPermission('DELETE_HOLIDAY'));

  /** Périmètre reçu (même vide) : le premier chargement l'attend. */
  private readonly scopeLoaded = signal(false);
  selectedPaysId = signal<number | null>(null);

  /** Pays affichés : drapeaux cochés, sinon tous ceux du sélecteur (voir `injectAdminViewPays`). */
  private readonly view = injectAdminViewPays(() => this.paysId());
  readonly paysFlag = this.view.flag;

  /**
   * Pays réellement listés : ceux affichés qui sont dans le périmètre des jours fériés.
   * Aucun dans le périmètre → la première entité permise (comme avant).
   */
  readonly listPaysIds = computed<number[]>(() => {
    const ids = this.view.ids();
    const scoped = this.availablePays();
    if (!scoped.length) return ids;
    const inScope = ids.filter(id => scoped.some(p => p.id === id));
    return inScope.length ? inScope : [scoped[0].id];
  });

  /** Plusieurs pays listés → colonne Pays renseignée par ligne, choix du pays à la création. */
  readonly multiPays = computed(() => this.listPaysIds().length > 1);

  /** Pays par défaut : l'entité si elle est listée, sinon le premier listé. */
  private readonly mainPaysId = computed<number | null>(() => {
    const ids = this.listPaysIds();
    const main = this.view.main();
    return main != null && ids.includes(main) ? main : (ids[0] ?? main);
  });

  paysName(id: number | null | undefined): string {
    if (id == null) return '';
    if (!this.multiPays() && id === this.paysId() && this.paysLabel() && this.paysLabel() !== '—') return this.paysLabel();
    return this.availablePays().find(p => p.id === id)?.frenchLabel || this.view.label(id);
  }

  paysIso(id: number | null | undefined): string {
    if (id == null) return '';
    return this.availablePays().find(p => p.id === id)?.isoCode
      ?? (id === this.paysId() ? this.paysIsoCode() : '');
  }

  /** Drapeau image (flag-svgs) quand le sélecteur ne donne pas de classe CSS. */
  flagUri(id: number | null | undefined): string {
    return flagDataUri(this.paysIso(id));
  }

  // imageUrl draws the country's flag on the option row AND on the trigger's selected
  // value — daf-select renders it at 20x15, the 4x3 ratio flag-svgs.ts is cut to.
  private toOption = (id: number): SelectOption => ({
    value: String(id), label: this.paysName(id), imageUrl: flagDataUri(this.paysIso(id)),
  });

  /** Pays listés, pour le choix du calendrier. */
  readonly viewPaysOptions = computed<SelectOption[]>(() => this.listPaysIds().map(this.toOption));

  /**
   * Périmètre sur plusieurs entités (liste GET /admin/holidays/pays, déjà bornée au périmètre) —
   * remplace le test super admin (review RH-050 : le serveur ignore RH_SUPER_ADMIN).
   */
  readonly widePerimeter = computed(() => this.availablePays().length > 1);

  /** Pays de la fenêtre : tout le périmètre s'il couvre plusieurs entités, sinon les pays listés. */
  readonly paysOptions = computed<SelectOption[]>(() =>
    this.widePerimeter()
      ? this.availablePays().map(p => this.toOption(p.id))
      : this.viewPaysOptions());

  /** Champ Pays de la fenêtre : périmètre multi-entités, ou création en multi-pays. */
  readonly showPaysPick = computed(() => this.widePerimeter() || (this.multiPays() && !this.editTarget()));

  selectedPaysSelected(): string[] {
    return this.selectedPaysId() ? [String(this.selectedPaysId())] : [];
  }

  onPaysChange(value: string[]): void {
    this.selectedPaysId.set(value[0] ? Number(value[0]) : null);
  }

  loading    = signal(false);
  saving     = signal(false);
  /** Bandeau d'erreur de chargement (tous les pays en échec, ou certains nommés). */
  error      = signal<string | null>(null);
  holidays   = signal<Holiday[]>([]);
  editTarget = signal<Holiday | null>(null);
  modalError = signal<string | null>(null);

  /**
   * The calendar badge, no longer configurable.
   *
   * Every field is null but showFlag: the calendar component already falls back to the
   * entity's own ISO code for the flag, the translated abbreviation for the text, and the
   * default amber for the colour. A settings modal existed to override those three — it wrote
   * a JSON blob into `parameter_sets`, and it decided nothing the country could not.
   */
  readonly calendarConfig = signal<HolidayCalendarConfig>(DEFAULT_HOLIDAY_CALENDAR_CONFIG);

  private modalRef?: ModalRef;
  bodyTpl = viewChild.required<TemplateRef<unknown>>('bodyTpl');
  searchQuery = signal('');
  /** « Filtrer » panel (table only, like the search): '' / [] = no filter (années en multi-sélection). */
  recurringFilter = signal('');   // 'true' / 'false'
  yearFilter      = signal<string[]>([]);   // ['YYYY', …]
  selectedYear = new Date().getFullYear();
  viewMode = signal<'table' | 'calendar'>('table');

  /** Pays choisi pour le calendrier en multi-pays. */
  readonly pickedCalendarPaysId = signal<number | null>(null);

  /** Pays montré par le calendrier : le choix s'il est listé, sinon le pays par défaut. */
  readonly calendarPaysId = computed<number | null>(() => {
    const picked = this.pickedCalendarPaysId();
    return picked != null && this.listPaysIds().includes(picked) ? picked : this.mainPaysId();
  });

  readonly calendarHolidays = computed(() => {
    if (!this.multiPays()) return this.holidays();
    const pays = this.calendarPaysId();
    return this.holidays().filter(h => h.paysId === pays);
  });

  readonly calendarIsoCode = computed(() => this.paysIso(this.calendarPaysId()) || this.paysIsoCode());

  onCalendarPaysPick(value: string | undefined): void {
    const id = Number(value);
    if (Number.isInteger(id) && id > 0) this.pickedCalendarPaysId.set(id);
  }

  /** Steps of the card's page guide. */
  readonly guideSteps = GUIDE_STEPS;

  /** A guide step asks for a view (its `tab`): switch to it before the target is measured. */
  onGuideTab(id: string): void {
    if (id === 'table' || id === 'calendar') this.viewMode.set(id);
  }

  /** The table (absent while loading, empty or in calendar view) — fed to the toolbar's `[table]`. */
  readonly table = viewChild(DataTableComponent);

  readonly viewOptions = computed<ToolbarToggleOption[]>(() => {
    this.translate.currentLang();
    return [
      { id: 'table',    icon: 'table_rows',     tooltip: this.translate.instant('ADMIN.catalog.holidays.viewTable') },
      { id: 'calendar', icon: 'calendar_month', tooltip: this.translate.instant('ADMIN.catalog.holidays.viewCalendar') },
    ];
  });

  /** New search → back to the first page (else one can sit on an empty page). */
  onSearch(value: string): void {
    if (value === this.searchQuery()) return;
    this.searchQuery.set(value);
    this.currentPage.set(0);
  }

  /** Years present in the loaded holidays, newest first. */
  readonly holidayYears = computed(() =>
    [...new Set(this.holidays().map(h => h.dateHoliday?.slice(0, 4)).filter((y): y is string => !!y))]
      .sort((a, b) => b.localeCompare(a)));

  /** The year filter only exists when the list actually spans several years. */
  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const years = this.holidayYears();
    return [
      { name: 'recurring', label: t('ADMIN.catalog.holidays.colRecurring'), type: 'select',
        placeholder: t('ADMIN.filters.all'), options: yesNoOptions(this.translate) },
      ...(years.length > 1 ? [{
        name: 'year', label: t('ADMIN.filters.holidays.year'), type: 'multiselect' as const,
        placeholder: t('ADMIN.filters.allFem'), options: years.map(y => ({ value: y, label: y })),
      }] : []),
    ];
  });

  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.translate.currentLang();
    return adminFilterConfig(this.translate, {
      recurring: seedSelect(this.recurringFilter()),
      year:      this.yearFilter(),
    });
  });

  applyFilters(r: FilterResult): void {
    this.recurringFilter.set(filterValue(r['recurring']));
    this.yearFilter.set(filterValues(r['year']));
    this.currentPage.set(0);
  }

  /** Panel filters, then the search over what the row shows: the date as displayed, and both labels (fr/en). */
  readonly filteredHolidays = computed(() => {
    const recurring = this.recurringFilter();
    // A year no longer in the data (or a single-year list, field hidden) filters nothing.
    const year = this.holidayYears().length > 1 ? this.yearFilter() : [];
    const list = this.holidays().filter(h =>
      matchesBool(h.isRecurring, recurring) && (!year.length || year.some(y => !!h.dateHoliday?.startsWith(y))));
    return searchRows(list, this.searchQuery(), h => [
      this.fmtDate(h.dateHoliday), h.frenchLabel, h.englishLabel,
      this.multiPays() ? this.paysName(h.paysId) : null,
    ]);
  });

  currentPage = signal(0);
  /** Table header sort — applied to the whole filtered list, before paging (`manualSort`). */
  readonly sort = signal<TableSort | null>(null);

  // ── Mémoire de la section ──────────────────────────────────────────────────
  /** Vue, recherche, tri et page gardés tant qu'on reste dans /rh/admin (voir `rememberAdminState`). */
  private readonly memory = rememberAdminState('holidays', {
    viewMode: this.viewMode, searchQuery: this.searchQuery, sort: this.sort, currentPage: this.currentPage,
    recurringFilter: this.recurringFilter, yearFilter: this.yearFilter,
    pickedCalendarPaysId: this.pickedCalendarPaysId,
  });

  /** Tri des colonnes : celles de `HOLIDAY_SORT` + le pays (par nom). */
  private readonly holidaySort: Record<string, (h: Holiday) => string | number | null> = {
    ...HOLIDAY_SORT,
    pays: h => this.paysName(h.paysId) || null,
  };

  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.filteredHolidays().length / PAGE_SIZE)));

  readonly pagedHolidays = computed(() => {
    const start = this.currentPage() * PAGE_SIZE;
    return sortByColumn(this.filteredHolidays(), this.sort(), this.holidaySort).slice(start, start + PAGE_SIZE);
  });

  readonly paginationConfig: PaginationConfig = {
    showFirstLast: true,
    showPrevNext:  true,
    maxVisible:    5,
    size:          'sm',
  };

  readonly columns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    return [
      { key: 'dateHoliday', label: this.translate.instant('ADMIN.catalog.holidays.colDate'), sortable: true },
      { key: 'frenchLabel', label: this.translate.instant('ADMIN.catalog.holidays.colName'), sortable: true },
      { key: 'pays',        label: this.translate.instant('ADMIN.catalog.holidays.colCountry'), sortable: true },
      { key: 'isRecurring', label: this.translate.instant('ADMIN.catalog.holidays.colRecurring'), sortable: true },
      rowMenuColumn(),
    ];
  });

  readonly rows = computed<TableRow[]>(() =>
    this.pagedHolidays().map(h => ({
      dateHoliday: h.dateHoliday,
      frenchLabel: h.frenchLabel,
      pays:        this.paysName(h.paysId),
      isRecurring: h.isRecurring,
      _source:     h,
    })),
  );

  readonly tableConfig = computed<TableConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    // A seed read once by the table — tracking it would rebuild the config on every header click.
    const sort = untracked(this.sort);
    return {
      showHeader: false,
      hoverable: true,
      emptyMessage: t('ADMIN.catalog.holidays.emptyMessage'),
      // Stable row identity: row heights are keyed by it, not by render index.
      rowId: (row: TableRow) => (row['_source'] as Holiday).id,
      resizableColumns:  true,
      resizableRows:     true,
      columnPicker:      true,
      columnPickerLabel: t('REQUESTS.TABLE.COLUMN_PICKER'),
      showReset:         true,
      resetLabel:        t('REQUESTS.TABLE.RESET'),
      sortLabel:         t('REQUESTS.TABLE.SORT_BY'),
      // Rows are one client-side page; this component sorts the whole list (sortByColumn).
      manualSort:        true,
      ...(sort ? { defaultSort: sort } : {}),
    };
  });

  /** Actions de ligne, regroupées dans le menu ⋮ de la colonne `_actions`. */
  readonly rowActions = computed<TableAction[]>(() => {
    this.translate.currentLang();
    return [
      {
        id: 'edit', icon: 'edit',
        hidden: () => !this.canUpdate(),
        tooltip: this.translate.instant('ADMIN.catalog.holidays.actionEdit'),
        onClick: (row: TableRow) => this.openEdit(row['_source'] as Holiday),
      },
      {
        id: 'delete', icon: 'delete', variant: 'danger',
        hidden: () => !this.canDelete(),
        tooltip: this.translate.instant('ADMIN.catalog.holidays.actionDelete'),
        onClick: (row: TableRow) => this.del(row['_source'] as Holiday),
      },
    ];
  });

  /** Lignes vues au passage précédent (ids) — `null` avant le premier. */
  private lastHolidayIds: string | null = null;

  private resetPageOnFilterChange = effect(() => {
    const ids = this.filteredHolidays().map(h => h.id).join(',');
    const prev = this.lastHolidayIds;
    this.lastHolidayIds = ids;
    if (!ids) return;
    // Arrivée de la liste, ou rechargement identique (le chargement part deux fois à
    // l'ouverture) : garder la page restaurée, ramenée à la dernière page existante.
    // Seul un vrai changement des lignes revient à la page 0.
    if (!prev || prev === ids) {
      this.currentPage.set(Math.max(0, Math.min(untracked(this.currentPage), this.totalPages() - 1)));
      return;
    }
    this.currentPage.set(0);
  });

  /** Recharge à chaque VRAI changement des pays listés, une fois le périmètre reçu. */
  private loadedKey: string | null = null;
  private readonly followPays = effect(() => {
    const key = this.listPaysIds().join(',');
    const ready = this.scopeLoaded();
    untracked(() => {
      if (!ready || key === this.loadedKey) return;
      this.loadedKey = key;
      this.load();
    });
  });

  constructor() {
    // Scoped server-side to the caller's role perimeter, and loaded for EVERYONE rather than
    // only super admins: a regional administrator covering two entities could previously
    // reach only the one on their own profile. The endpoint decides what is offered, so the
    // picker can never show an entity the save would refuse.
    this.holidayScopeSvc.scopedPays().subscribe({
      next: list => { this.availablePays.set(list); this.scopeLoaded.set(true); },
      error: () => { this.availablePays.set([]); this.scopeLoaded.set(true); },
    });
  }

  onPageChange(page: number): void {
    this.currentPage.set(page);
  }

  /** Header click (or the reset icon): a new order makes the current page meaningless. */
  onSortChange(key: string, dir: SortDirection): void {
    this.sort.set(toTableSort(key, dir));
    this.currentPage.set(0);
  }

  readonly String = String;

  form = { dateHoliday: '', frenchLabel: '', englishLabel: '', isRecurring: false };

  /** Jeton du dernier chargement : une réponse d'une ancienne sélection de pays est ignorée. */
  private loadSeq = 0;

  /**
   * Un appel par pays listé, fusionnés et rangés par pays (ordre des drapeaux) puis par date.
   * Un pays refusé ne bloque pas les autres ; il est nommé dans le bandeau d'erreur.
   */
  load() {
    const ids = this.listPaysIds();
    const seq = ++this.loadSeq;
    const failed: number[] = [];
    this.loading.set(true);
    this.error.set(null);
    loadPerPays(ids, p => this.svc.listHolidays(p, this.selectedYear).pipe(tap({ error: () => failed.push(p) })))
      .subscribe(({ items, allFailed }) => {
        if (seq !== this.loadSeq) return;
        const rank = (id: number) => { const i = ids.indexOf(id); return i < 0 ? Number.MAX_SAFE_INTEGER : i; };
        this.holidays.set([...items].sort((a, b) =>
          (rank(a.paysId) - rank(b.paysId)) || (a.dateHoliday ?? '').localeCompare(b.dateHoliday ?? '')));
        if (allFailed && ids.length) {
          this.error.set(this.translate.instant('ADMIN.catalog.holidays.error'));
        } else if (failed.length) {
          this.error.set(this.translate.instant('ADMIN.multiPays.loadErrorPays',
            { pays: failed.map(id => this.paysName(id)).join(', ') }));
        }
        this.loading.set(false);
      });
  }

  fmtDate(iso: string): string {
    try { return new Date(iso).toLocaleDateString('fr-FR'); } catch { return iso; }
  }

  get holidayPickerValue(): Date | null {
    return this.form.dateHoliday ? new Date(this.form.dateHoliday + 'T00:00:00') : null;
  }

  /** `toISOString()` converts to UTC first, which shifts back a day in any timezone ahead
      of UTC (e.g. picking Sept 2 in UTC+1 would save Sept 1) — build the ISO string from
      the Date's own local fields instead. */
  private toLocalIso(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  onHolidayDateChange(v: Date | Date[] | null): void {
    this.form.dateHoliday = v instanceof Date ? this.toLocalIso(v) : '';
  }

  openAdd(prefillDate?: string, paysId?: number | null) {
    this.editTarget.set(null);
    this.form = { dateHoliday: prefillDate ?? '', frenchLabel: '', englishLabel: '', isRecurring: false };
    this.selectedPaysId.set(paysId ?? this.mainPaysId());
    this.modalError.set(null);
    this.openModal(this.translate.instant('ADMIN.catalog.holidays.modalTitleNew'));
  }

  onCalendarDayClick(date: Date): void {
    if (!this.canCreate()) return;   // RH-050: a reader clicks a day without opening the form
    // Le jour cliqué appartient au calendrier du pays montré.
    this.openAdd(this.toLocalIso(date), this.calendarPaysId());
  }

  openEdit(h: Holiday) {
    if (!this.canUpdate()) return;   // RH-050: the calendar opens a holiday for editing
    this.editTarget.set(h);
    this.form = { dateHoliday: h.dateHoliday, frenchLabel: h.frenchLabel, englishLabel: h.englishLabel, isRecurring: h.isRecurring };
    this.selectedPaysId.set(h.paysId);
    this.modalError.set(null);
    this.openModal(this.translate.instant('ADMIN.catalog.holidays.modalTitleEdit'));
  }

  private openModal(title: string): void {
    this.modalRef = this.modal.open({ title, body: this.bodyTpl(), closeOnBackdrop: false, minWidth: '360px', minHeight: '260px', resizable: true, maximizable: true });
  }

  cancel(): void {
    this.modalRef?.close();
  }

  save() {
    this.saving.set(true);
    // Le pays de la fenêtre (celui de la ligne en modification), sinon le pays par défaut.
    const paysId = this.selectedPaysId() ?? this.editTarget()?.paysId ?? this.mainPaysId();
    if (paysId == null) { this.saving.set(false); this.modalError.set(this.translate.instant('ADMIN.catalog.holidays.error')); return; }
    const dto = { paysId, ...this.form };
    const obs = this.editTarget()
      ? this.svc.updateHoliday(this.editTarget()!.id, dto)
      : this.svc.createHoliday(dto);

    obs.pipe(catchError(err => { this.modalError.set(err?.error?.message ?? this.translate.instant('ADMIN.catalog.holidays.error')); this.saving.set(false); return of(null); }))
      .subscribe(result => {
        this.saving.set(false);
        if (result) { this.modalRef?.close(); this.load(); }
      });
  }

  del(h: Holiday) {
    this.modal.open({
      title: this.translate.instant('ADMIN.catalog.holidays.deleteTitle'),
      body: this.translate.instant('ADMIN.catalog.holidays.deleteBody', { name: h.frenchLabel }),
      size: 'sm',
      closeOnBackdrop: false,
      buttons: [
        { label: this.translate.instant('ADMIN.catalog.holidays.cancel'), variant: 'secondary', action: r => r.close() },
        {
          label: this.translate.instant('ADMIN.catalog.holidays.deleteConfirm'), variant: 'primary', icon: 'delete',
          action: r => {
            this.svc.deleteHoliday(h.id).pipe(catchError(() => of(null))).subscribe(() => {
              this.holidays.update(hs => hs.filter(x => x.id !== h.id));
            });
            r.close();
          },
        },
      ],
    });
  }
}
