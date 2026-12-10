import { Component, OnInit, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { forkJoin, of, switchMap } from 'rxjs';
import { ButtonComponent, SearchToolbarComponent, StatusBadgeComponent, ToggleComponent } from '@khalilrebhiitec/daf360';
import { RoleManagementService } from '../role-management.service';
import { PermissionCodeItem, PermissionGroup, RoleListItem } from '../role.model';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { roleLabel } from '../../../../shared/utils/admin-label.utils';
import { UserStore } from '../../../../core/user.store';
import { ADMIN_WRITE } from '../../admin-access';

/** Which permissions the list shows: every one, only the granted ones, or only the others. */
type GrantFilter = 'all' | 'granted' | 'missing';

/** A section of the catalog with its filtered rows and counters, as the template renders it. */
interface SectionView {
  key: string;
  name: string;
  icon: string;
  /** Rows after the search and the granted filter. */
  rows: PermissionCodeItem[];
  total: number;
  granted: number;
  /** Rows of this section whose state differs from what is saved. */
  changed: number;
}

/** Leading icon of each catalog section (group names come from PermissionCatalog.java). */
const SECTION_ICONS: Record<string, string> = {
  'Consultation': 'visibility',
  'Événements': 'event',
  'Utilisateurs': 'group',
  'Pays': 'public',
  'Jours fériés': 'beach_access',
  'Rôles & Permissions': 'admin_panel_settings',
  'Congés': 'flight_takeoff',
  'Modifications de congé': 'edit_calendar',
  'Catégories': 'category',
  'Timesheets': 'schedule',
  'Timesheet — pilotage': 'monitoring',
  'Dossier salarié (lecture)': 'badge',
  'Dossier salarié (documents)': 'folder_shared',
  'Module RH': 'diversity_3',
  'Cycle de vie': 'autorenew',
  'Entretiens': 'record_voice_over',
  'Missions': 'luggage',
  'Temps de travail': 'timer',
  'Module IT': 'devices',
  'Administration': 'settings',
  'Module Payroll': 'payments',
};
const EXTERNAL_KEY = '__external__';

/**
 * « Permissions » tab of a role: a section list on the left, the section's permissions on
 * the right (label + description, never the technical code), a search across every section
 * and a granted / not granted filter. Changes are a draft: nothing is written until
 * « Enregistrer », and « Annuler » puts the saved state back.
 */
@Component({
  selector: 'app-role-permissions-tab',
  standalone: true,
  imports: [ButtonComponent, SearchToolbarComponent, StatusBadgeComponent, ToggleComponent, TranslatePipe],
  templateUrl: './role-permissions-tab.component.html',
  styleUrl: './role-permissions-tab.component.scss',
})
export class RolePermissionsTabComponent implements OnInit {
  role = input.required<RoleListItem>();
  permissionsUpdated = output<RoleListItem>();

  private svc = inject(RoleManagementService);
  private translate = inject(TranslateService);
  private userStore = inject(UserStore);

  /**
   * Toggles, « Tout accorder / Tout retirer » and the save bar: POST / DELETE
   * /roles/{id}/permissions/{code} check ADMIN_ROLES | HR_ADMIN_ROLES (review RH-050). A
   * GET_ROLES reader sees the same tab read-only.
   */
  readonly canManage = computed(() => ADMIN_WRITE.ROLES.some(p => this.userStore.hasPermission(p)));

  catalog        = signal<PermissionGroup[]>([]);
  loadingCatalog = signal(true);
  /** What the server holds for this role. */
  savedSet       = signal<Set<string>>(new Set());
  /** What the screen shows (saved state + unsaved changes). */
  checkedSet     = signal<Set<string>>(new Set());
  saving         = signal(false);
  error          = signal<string | null>(null);
  success        = signal<string | null>(null);

  search         = signal('');
  grantFilter    = signal<GrantFilter>('all');
  /** Section shown on the right when no search is typed. */
  activeKey      = signal<string | null>(null);

  /** The role's name in the UI language (tab title). */
  roleName(): string {
    return roleLabel(this.role(), this.translate);
  }

  /** Every code the RH catalog knows about. */
  private catalogCodes = computed(
    () => new Set(this.catalog().flatMap(g => g.permissions.map(p => p.code))),
  );

  /**
   * Codes the role holds that the RH catalog does not serve (FACT_* from facturation,
   * POINTAGE_* from pointage): valid grants stored in the same RolePermissions table, shown
   * in their own section so the role's real permissions are all on screen.
   */
  private extraGroup = computed<PermissionGroup | null>(() => {
    const known = this.catalogCodes();
    if (known.size === 0) return null; // catalog still loading — do not flag everything
    const extras = [...new Set([...this.savedSet(), ...this.checkedSet()])]
      .filter(code => !known.has(code))
      .sort();
    if (extras.length === 0) return null;
    return {
      groupName: this.translate.instant('ADMIN.roles.permissions.OTHER_MODULES_GROUP'),
      permissions: extras.map(code => ({ code, label: this.describeExternal(code) })),
    };
  });

  /**
   * Sections in alphabetical order, and the permissions of each section by name (UI language,
   * accents and case ignored). The other modules' section stays last.
   */
  private allGroups = computed<{ key: string; group: PermissionGroup }[]>(() => {
    const collator = new Intl.Collator(this.translate.currentLang() || 'fr', { sensitivity: 'base', numeric: true });
    const sorted = (group: PermissionGroup): PermissionGroup => ({
      ...group,
      permissions: [...group.permissions].sort((a, b) => collator.compare(a.label, b.label)),
    });
    const list = this.catalog()
      .map(group => ({ key: group.groupName, group: sorted(group) }))
      .sort((a, b) => collator.compare(a.group.groupName, b.group.groupName));
    const extra = this.extraGroup();
    return extra ? [...list, { key: EXTERNAL_KEY, group: sorted(extra) }] : list;
  });

  totalPermissions = computed(() =>
    this.allGroups().reduce((acc, g) => acc + g.group.permissions.length, 0),
  );
  checkedCount = computed(() => this.checkedSet().size);

  /** Codes whose screen state differs from the saved one. */
  changedCodes = computed(() => {
    const saved = this.savedSet(), now = this.checkedSet();
    return [...new Set([...saved, ...now])].filter(c => saved.has(c) !== now.has(c));
  });
  dirty = computed(() => this.changedCodes().length > 0);

  searching = computed(() => this.search().trim().length > 0);

  /** Every section with its filtered rows and counters. */
  sections = computed<SectionView[]>(() => {
    const q = this.normalize(this.search().trim());
    const filter = this.grantFilter();
    const checked = this.checkedSet();
    const changed = new Set(this.changedCodes());
    return this.allGroups().map(({ key, group }) => {
      const rows = group.permissions.filter(p => {
        if (filter === 'granted' && !checked.has(p.code)) return false;
        if (filter === 'missing' && checked.has(p.code)) return false;
        if (!q) return true;
        // The code is not displayed, but still found: an administrator may know it.
        return this.normalize(`${p.label} ${p.description ?? ''} ${p.code}`).includes(q);
      });
      return {
        key,
        name: group.groupName,
        icon: key === EXTERNAL_KEY ? 'extension' : (SECTION_ICONS[group.groupName] ?? 'shield'),
        rows,
        total: group.permissions.length,
        granted: group.permissions.filter(p => checked.has(p.code)).length,
        changed: group.permissions.filter(p => changed.has(p.code)).length,
      };
    });
  });

  /** Left list: while searching (or filtering), only the sections that still have rows. */
  navSections = computed(() =>
    this.searching() || this.grantFilter() !== 'all'
      ? this.sections().filter(s => s.rows.length > 0)
      : this.sections(),
  );

  activeSection = computed<SectionView | null>(() => {
    const list = this.navSections();
    return list.find(s => s.key === this.activeKey()) ?? list[0] ?? null;
  });

  /** Right pane: every matching section while searching, otherwise the selected one. */
  shownSections = computed<SectionView[]>(() => {
    if (this.searching()) return this.navSections();
    const active = this.activeSection();
    return active ? [active] : [];
  });

  matchCount = computed(() => this.navSections().reduce((n, s) => n + s.rows.length, 0));

  filterViews = computed(() => [
    { id: 'all',     icon: 'list',             label: this.translate.instant('ADMIN.roles.permissions.FILTER_ALL') },
    { id: 'granted', icon: 'check_circle',     label: this.translate.instant('ADMIN.roles.permissions.FILTER_GRANTED') },
    { id: 'missing', icon: 'do_not_disturb_on', label: this.translate.instant('ADMIN.roles.permissions.FILTER_MISSING') },
  ]);

  // Track role ID so the state is re-initialised only when switching roles.
  private readonly _roleId = computed(() => this.role().id);

  constructor() {
    // Load permission catalog once (cached in the service)
    this.svc.getPermissionCatalog().subscribe(groups => {
      this.catalog.set(groups);
      this.loadingCatalog.set(false);
    });

    effect(() => {
      this._roleId(); // tracked — fires only when role ID changes
      untracked(() => this.resetFromRole());
    });
  }

  ngOnInit(): void {
    // Synchronous init so the toggles are never empty on first render.
    this.resetFromRole();
  }

  private resetFromRole(): void {
    const saved = new Set(this.role().permissions);
    this.savedSet.set(saved);
    this.checkedSet.set(new Set(saved));
    this.error.set(null);
    this.success.set(null);
  }

  /** No label is available for another module's code, so name the owning module instead. */
  private describeExternal(code: string): string {
    const key = code.startsWith('FACT_')     ? 'OTHER_MODULES_FACT'
              : code.startsWith('POINTAGE_') ? 'OTHER_MODULES_POINTAGE'
              : code.startsWith('PAYROLL_')  ? 'OTHER_MODULES_PAYROLL'
              :                                'OTHER_MODULES_UNKNOWN';
    return this.translate.instant(`ADMIN.roles.permissions.${key}`);
  }

  /** Case- and accent-insensitive search. */
  private normalize(s: string): string {
    return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }

  isChecked(code: string): boolean { return this.checkedSet().has(code); }
  isChanged(code: string): boolean { return this.savedSet().has(code) !== this.checkedSet().has(code); }

  selectSection(key: string): void { this.activeKey.set(key); }

  setGrantFilter(id: string): void { this.grantFilter.set(id as GrantFilter); }

  setChecked(code: string, value: boolean): void {
    const next = new Set(this.checkedSet());
    if (value) next.add(code); else next.delete(code);
    this.checkedSet.set(next);
    this.success.set(null);
  }

  /** Grants or removes every permission of a section (all of it, not only the filtered rows). */
  setSection(section: SectionView, value: boolean): void {
    const group = this.allGroups().find(g => g.key === section.key)?.group;
    if (!group) return;
    const next = new Set(this.checkedSet());
    for (const p of group.permissions) { if (value) next.add(p.code); else next.delete(p.code); }
    this.checkedSet.set(next);
    this.success.set(null);
  }

  cancel(): void {
    this.checkedSet.set(new Set(this.savedSet()));
    this.error.set(null);
  }

  /**
   * PATCH /permissions replaces this module's codes and keeps the other modules' grants, so
   * an external code (FACT_*, POINTAGE_*) changed here is written with its own add / remove
   * call after it.
   */
  save(): void {
    const codes = [...this.checkedSet()];
    const saved = this.savedSet();
    const roleId = this.role().id;
    const externalCalls = this.changedCodes()
      .filter(code => !this.catalogCodes().has(code))
      .map(code => saved.has(code) ? this.svc.removePermission(roleId, code) : this.svc.addPermission(roleId, code));

    this.saving.set(true);
    this.error.set(null);
    this.svc.updateAllPermissions(roleId, codes).pipe(
      switchMap(() => externalCalls.length ? forkJoin(externalCalls) : of(null)),
    ).subscribe({
      next: () => {
        this.saving.set(false);
        this.savedSet.set(new Set(codes));
        this.success.set(this.translate.instant('ADMIN.roles.permissions.SAVE_SUCCESS'));
        // Emit the local codes, not the server response: the parent hands the role back
        // and must not reset the screen.
        this.permissionsUpdated.emit({ ...this.role(), permissions: codes, permissionCount: codes.length });
        setTimeout(() => this.success.set(null), 3000);
      },
      error: (err) => {
        this.saving.set(false);
        // ProblemDetail puts the message in `detail`; `message` is always undefined here.
        this.error.set(
          err?.error?.detail
            ?? err?.error?.message
            ?? this.translate.instant('ADMIN.roles.permissions.SAVE_ERROR'),
        );
      },
    });
  }
}
