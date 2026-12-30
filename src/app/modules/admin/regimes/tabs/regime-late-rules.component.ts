import { Component, TemplateRef, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import {
  ButtonComponent, StatusBadgeComponent, CheckboxComponent, DafCellDirective, DataTableComponent, FormFieldComponent,
  ModalRef, ModalService, MultiDatePickerComponent, PermissionService, SelectComponent, SelectOption,
  TableColumn, TableConfig, TableRow,
} from '@khalilrebhiitec/daf360';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { forkJoin } from 'rxjs';
import { adminLabel } from '../../../../shared/utils/admin-label.utils';
import { RegimeService } from '../regime.service';
import { EmployeeRegimeOverview, LateLevel, LateLevelColor, LateRule, WorkingTimeRegime } from '../regime.model';
import { dateToIso, isoToDate } from '../regime-dates';

/** One colour per level, the same six as the pointage « Historique total ». */
export const LATE_COLORS: Record<LateLevelColor, string> = {
  AMBER: '#f0a94a', ORANGE: '#e07b2e', RED: '#d64545', PURPLE: '#7d5bb5', BLUE: '#4a80c4', GREY: '#8a94a0',
};
const MAX_LEVELS = 8;

/** A level being edited; `key` keeps the rows' identity while minutes are typed. */
interface LevelDraft { key: number; from: string; fr: string; en: string; color: LateLevelColor; late: boolean }

/**
 * « Retards »: how each regime of the country names late arrivals, period by period. First the
 * regimes, with who follows them today and what applies; a click opens the rules of one.
 *
 * The pointage's « Historique total » finds the regime of each day (seasonal, then personal, then
 * by role, then the country's default) and reads ITS rule of that date; a day no rule covers uses
 * the built-in levels.
 */
@Component({
  selector: 'app-regime-late-rules',
  standalone: true,
  imports: [
    ButtonComponent, StatusBadgeComponent, CheckboxComponent, DafCellDirective, DataTableComponent, FormFieldComponent,
    MultiDatePickerComponent, SelectComponent, TranslatePipe,
  ],
  templateUrl: './regime-late-rules.component.html',
  styleUrl: './regime-late-rules.component.scss',
})
export class RegimeLateRulesComponent {
  private readonly svc       = inject(RegimeService);
  private readonly translate = inject(TranslateService);
  private readonly modal     = inject(ModalService);
  private readonly perms     = inject(PermissionService);
  private modalRef?: ModalRef;
  private nextKey = 1;

  private readonly editTpl   = viewChild.required<TemplateRef<unknown>>('editTpl');
  private readonly removeTpl = viewChild.required<TemplateRef<unknown>>('removeTpl');

  readonly paysId = input.required<number>();

  readonly regimes  = signal<WorkingTimeRegime[]>([]);
  /** The rules of every regime of the country. */
  readonly allRules = signal<LateRule[]>([]);
  private readonly employees = signal<EmployeeRegimeOverview[]>([]);
  /** The regime whose rules are open; null = the list. */
  readonly picked   = signal<number | null>(null);
  readonly regime   = computed(() => this.regimes().find(r => r.id === this.picked()) ?? null);
  readonly rules    = computed(() => this.allRules().filter(r => r.regimeId === this.picked()));
  readonly defaults = signal<LateLevel[]>([]);
  readonly loading  = signal(true);
  readonly failed   = signal(false);
  readonly saving   = signal(false);
  readonly errorMsg = signal<string | null>(null);

  // ── The rule being edited ─────────────────────────────────────────────────
  readonly editing  = signal<LateRule | null>(null);
  readonly fromDate = signal<Date | null>(null);
  readonly toDate   = signal<Date | null>(null);
  readonly noEnd    = signal(true);
  readonly levels   = signal<LevelDraft[]>([]);
  /** Other regimes that get the same rule. */
  readonly alsoTo   = signal<string[]>([]);

  readonly canEdit = computed(() => this.perms.has('ADMIN_REGIMES'));
  readonly full    = computed(() => this.levels().length >= MAX_LEVELS);

  /** A rule already started has classified past days: changing it changes them. */
  readonly inUse = computed(() => {
    const r = this.editing();
    return !!r && r.effectiveFrom <= dateToIso(new Date());
  });

  readonly valid = computed(() => {
    const mins = this.levels().map(l => Number(l.from));
    return !!this.fromDate()
      && (this.noEnd() || (!!this.toDate() && this.toDate()! >= this.fromDate()!))
      && mins.length > 0
      && mins.every(m => Number.isInteger(m) && m >= 1 && m <= 1439)
      && new Set(mins).size === mins.length
      && this.levels().every(l => l.fr.trim().length > 0);
  });

  readonly colorOptions = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    return (Object.keys(LATE_COLORS) as LateLevelColor[]).map(c => ({ value: c, label: this.t('colors.' + c) }));
  });

  // ── The regimes ───────────────────────────────────────────────────────────
  readonly regimeColumns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    return [
      { key: 'name',  label: this.t('colRegime') },
      { key: 'times', label: this.t('colTimes') },
      { key: 'usage', label: this.t('colUsage') },
      { key: 'levels', label: this.t('colNow') },
      { key: 'next',  label: this.t('colNext') },
    ];
  });

  readonly regimeRows = computed<TableRow[]>(() => {
    this.translate.currentLang();
    const today = dateToIso(new Date());
    return this.regimes().map(r => {
      const rules = this.allRules().filter(x => x.regimeId === r.id);
      const now = rules.find(x => this.isCurrent(x, today));
      // Newest first: the last one still to come is the nearest.
      const next = rules.filter(x => x.effectiveFrom > today).pop();
      return {
        name: this.regimeName(r), times: this.times(r), usage: '', levels: '',
        next: next ? this.day(next.effectiveFrom) : '—',
        _usage: this.usage(r.id), _levels: now?.levels ?? this.defaults(), _own: !!now, _source: r,
      };
    });
  });

  readonly regimeConfig = computed<TableConfig>(() => {
    this.translate.currentLang();
    return {
      showHeader: false, hoverable: true, emptyMessage: this.t('noRegime'),
      rowId: (row: TableRow) => (row['_source'] as WorkingTimeRegime).id,
      actions: [{
        id: 'open', icon: 'chevron_right', tooltip: this.t('open'),
        onClick: (row: TableRow) => this.open(row),
      }],
    };
  });

  open(row: TableRow): void { this.picked.set((row['_source'] as WorkingTimeRegime).id); }

  regimeName(r: WorkingTimeRegime): string { return adminLabel(r, this.translate); }

  /** « 08:00 – 17:45 », or '' : without a start time nobody can be late. */
  times(r: WorkingTimeRegime): string {
    return r.startTime && r.endTime ? r.startTime.slice(0, 5) + ' – ' + r.endTime.slice(0, 5) : '';
  }

  /** Who follows a regime today, and through what — the same resolution as « Vue d'ensemble ». */
  usage(id: number): { total: string; how: string } {
    const people = this.employees().filter(e => e.resolvedRegimeId === id);
    const how = (['EMPLOYEE_OVERRIDE', 'ROLE_ASSIGNMENT', 'DEFAULT', 'SEASONAL'] as const)
      .map(level => ({ level, n: people.filter(e => e.assignmentLevel === level).length }))
      .filter(x => x.n > 0)
      .map(x => this.t('by.' + x.level, { n: x.n })).join(' · ');
    return { total: this.t(people.length > 1 ? 'peopleMany' : 'people', { n: people.length }), how };
  }

  private isCurrent(r: LateRule, today: string): boolean {
    return r.effectiveFrom <= today && (!r.effectiveTo || r.effectiveTo >= today);
  }

  readonly otherRegimes = computed<SelectOption[]>(() => {
    this.translate.currentLang();
    return this.regimes().filter(r => r.id !== this.picked())
      .map(r => ({ value: String(r.id), label: this.regimeName(r) }));
  });

  // ── The rules of one regime ───────────────────────────────────────────────
  readonly columns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    return [
      { key: 'from',   label: this.t('from') },
      { key: 'to',     label: this.t('to') },
      { key: 'levels', label: this.t('levels') },
    ];
  });

  readonly rows = computed<TableRow[]>(() => {
    this.translate.currentLang();
    const today = dateToIso(new Date());
    return this.rules().map(r => ({
      from: this.day(r.effectiveFrom),
      to: r.effectiveTo ? this.day(r.effectiveTo) : this.t('noEnd'),
      levels: '',
      _current: this.isCurrent(r, today),
      _source: r,
    }));
  });

  readonly tableConfig = computed<TableConfig>(() => {
    this.translate.currentLang();
    const editable = this.canEdit();
    return {
      showHeader: false,
      hoverable: true,
      emptyMessage: this.t('empty'),
      rowId: (row: TableRow) => (row['_source'] as LateRule).id!,
      actions: [
        {
          id: 'edit', icon: 'edit', tooltip: this.translate.instant('ADMIN.regimes.common.edit'),
          hidden: () => !editable, onClick: (row: TableRow) => this.openEdit(row['_source'] as LateRule),
        },
        {
          id: 'delete', icon: 'delete', variant: 'danger',
          tooltip: this.translate.instant('ADMIN.regimes.common.delete'),
          hidden: () => !editable, onClick: (row: TableRow) => this.openRemove(row['_source'] as LateRule),
        },
      ],
    };
  });

  constructor() {
    effect(() => {
      this.paysId();
      untracked(() => { this.picked.set(null); this.load(); });
    });
  }

  load(): void {
    const pays = this.paysId();
    this.loading.set(true);
    this.failed.set(false);
    forkJoin({
      late: this.svc.getLateRules(pays),
      regimes: this.svc.getRegimes(pays),
      employees: this.svc.getOverviewEmployees(pays),
    }).subscribe({
      next: res => {
        if (pays !== this.paysId()) return;     // another country was picked meanwhile
        this.allRules.set(res.late.rules);
        this.defaults.set(res.late.defaultLevels);
        // The default first: it is the one most people follow.
        this.regimes.set([...res.regimes].sort((a, b) =>
          Number(b.isDefault) - Number(a.isDefault) || this.regimeName(a).localeCompare(this.regimeName(b))));
        this.employees.set(res.employees);
        this.loading.set(false);
      },
      error: () => {
        if (pays !== this.paysId()) return;
        this.failed.set(true);
        this.loading.set(false);
      },
    });
  }

  // ── Reading a rule ────────────────────────────────────────────────────────
  color(l: LateLevel): string { return LATE_COLORS[l.color] ?? LATE_COLORS.GREY; }

  name(l: LateLevel): string {
    return this.translate.currentLang() === 'fr' ? l.labelFr : l.labelEn || l.labelFr;
  }

  /** « 1 à 14 min », « 15 min et plus ». */
  range(levels: LateLevel[], i: number): string {
    const from = levels[i].fromMinutes, next = levels[i + 1]?.fromMinutes;
    if (next == null) return this.t('andMore', { from });
    return next - 1 === from ? this.t('exactly', { from }) : this.t('range', { from, to: next - 1 });
  }

  // ── Editing ───────────────────────────────────────────────────────────────
  openEdit(rule: LateRule | null): void {
    this.editing.set(rule);
    this.alsoTo.set([]);
    this.fromDate.set(isoToDate(rule?.effectiveFrom) ?? isoToDate(dateToIso(new Date())));
    this.toDate.set(isoToDate(rule?.effectiveTo));
    this.noEnd.set(!rule?.effectiveTo);
    // A new rule starts from what applies now: the newest rule, else the built-in levels.
    const base = rule?.levels ?? this.rules()[0]?.levels ?? this.defaults();
    this.levels.set(base.map(l => ({
      key: this.nextKey++, from: String(l.fromMinutes), fr: l.labelFr, en: l.labelEn ?? '',
      color: l.color, late: l.countsAsLate,
    })));
    this.errorMsg.set(null);
    this.modalRef = this.modal.open({
      minWidth: '360px', minHeight: '320px', width: '860px', resizable: true, maximizable: true,
      title: this.t(rule ? 'editTitle' : 'addTitle'),
      body: this.editTpl(),
      closeOnBackdrop: false,
    });
  }

  onFrom(v: Date | Date[] | null): void { this.fromDate.set(isoToDate(dateToIso(v))); }
  onTo(v: Date | Date[] | null): void   { this.toDate.set(isoToDate(dateToIso(v))); }

  patch(key: number, change: Partial<LevelDraft>): void {
    this.levels.update(ls => ls.map(l => l.key === key ? { ...l, ...change } : l));
  }

  onColor(key: number, value: string | undefined): void {
    if (value) this.patch(key, { color: value as LateLevelColor });
  }

  swatch(l: LevelDraft): string { return LATE_COLORS[l.color]; }

  addLevel(): void {
    const last = Math.max(0, ...this.levels().map(l => Number(l.from) || 0));
    this.levels.update(ls => [...ls, {
      key: this.nextKey++, from: String(Math.min(1439, last + 15)), fr: '', en: '', color: 'RED', late: true,
    }]);
  }

  removeLevel(key: number): void { this.levels.update(ls => ls.filter(l => l.key !== key)); }

  onAlsoTo(value: string[]): void { this.alsoTo.set(value.filter(Boolean)); }

  close(): void { this.modalRef?.close(); }

  save(): void {
    if (!this.valid() || this.saving()) return;
    const rule = this.editing();
    const regimeId = this.picked();
    if (regimeId == null) return;
    const body: LateRule = {
      id: rule?.id ?? null,
      regimeId,
      applyAlsoTo: this.alsoTo().map(Number),
      effectiveFrom: dateToIso(this.fromDate()),
      effectiveTo: this.noEnd() ? null : dateToIso(this.toDate()),
      levels: this.levels().map(l => ({
        fromMinutes: Number(l.from), labelFr: l.fr.trim(), labelEn: l.en.trim() || null,
        color: l.color, countsAsLate: l.late,
      })),
    };
    this.saving.set(true);
    this.errorMsg.set(null);
    this.svc.saveLateRule(body).subscribe({
      next: () => { this.saving.set(false); this.close(); this.load(); },
      error: err => {
        this.saving.set(false);
        this.errorMsg.set(err?.error?.message ?? this.translate.instant('ADMIN.regimes.common.errorUpdate'));
      },
    });
  }

  openRemove(rule: LateRule): void {
    this.editing.set(rule);
    this.errorMsg.set(null);
    this.modalRef = this.modal.open({ title: this.t('removeTitle'), body: this.removeTpl(), closeOnBackdrop: false });
  }

  confirmRemove(): void {
    const id = this.editing()?.id;
    if (id == null || this.saving()) return;
    this.saving.set(true);
    this.svc.deleteLateRule(id).subscribe({
      next: () => { this.saving.set(false); this.close(); this.load(); },
      error: err => {
        this.saving.set(false);
        this.errorMsg.set(err?.error?.message ?? this.translate.instant('ADMIN.regimes.common.errorDelete'));
      },
    });
  }

  day(iso: string): string {
    const d = isoToDate(iso);
    return d ? d.toLocaleDateString(this.translate.currentLang() === 'en' ? 'en-GB' : 'fr-FR',
      { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
  }

  private t(key: string, params?: object): string {
    return this.translate.instant('ADMIN.regimes.late.' + key, params);
  }
}
