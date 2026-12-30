import { Component, OnInit, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import {
  ActionMenuComponent, ActionMenuItem, AvatarComponent, AvatarData,
  ButtonComponent, DafCellDirective, DataTableComponent, FilterField, FilterResult,
  FormFieldComponent, MetricCardComponent, PaginationComponent, SearchToolbarComponent,
  SearchToolbarFilterConfig, SelectComponent, SelectOption, StatusBadgeComponent,
  TableColumn, TableConfig, TableRow, ToggleComponent, ToolbarAction, ToolbarToggleOption,
} from '@khalilrebhiitec/daf360';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { environment } from '../../../../environments/environment';
import { injectHeaderPays, paysHttpParam } from '../../../core/header-pays';
import { DafModalComponent } from '../../../shared/daf-modal.component';
import { NotificationService } from '../../../core/notification.service';
import { getAvatarUrl, getInitials } from '../../../shared/utils/avatar.utils';
import { BilingualRoleName, roleLabel } from '../../../shared/utils/admin-label.utils';
import { formatFirstName, formatLastName } from '../../../shared/utils/person-name.utils';
import { flagDataUri } from '../flag-svgs';
import { rememberAdminState } from '../admin-section-state';
import { filterValues } from '../admin-filters';
import { UserStore } from '../../../core/user.store';
import { PageGuideComponent } from '../../../shared/guide/page-guide.component';
import { GuideStep } from '../../../shared/guide/page-guide.types';

/** Guide of the « Utilisateurs » card, started from « Aide & guides ». */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'person', titleKey: 'ADMIN_USERS_GUIDE.WELCOME.TITLE', textKey: 'ADMIN_USERS_GUIDE.WELCOME.TEXT' },
  { icon: 'monitoring', titleKey: 'ADMIN_USERS_GUIDE.STATS.TITLE', textKey: 'ADMIN_USERS_GUIDE.STATS.TEXT', target: 'users-stats' },
  { icon: 'search', titleKey: 'ADMIN_USERS_GUIDE.TOOLBAR.TITLE', textKey: 'ADMIN_USERS_GUIDE.TOOLBAR.TEXT', target: 'users-toolbar' },
  { icon: 'person_add', titleKey: 'ADMIN_USERS_GUIDE.CREATE.TITLE', textKey: 'ADMIN_USERS_GUIDE.CREATE.TEXT', target: 'users-toolbar' },
  { icon: 'edit_calendar', titleKey: 'ADMIN_USERS_GUIDE.BALANCES.TITLE', textKey: 'ADMIN_USERS_GUIDE.BALANCES.TEXT', target: 'users-table' },
  { icon: 'person_remove', titleKey: 'ADMIN_USERS_GUIDE.TYPE.TITLE', textKey: 'ADMIN_USERS_GUIDE.TYPE.TEXT', target: 'users-table' },
  { icon: 'help', titleKey: 'ADMIN_USERS_GUIDE.END.TITLE', textKey: 'ADMIN_USERS_GUIDE.END.TEXT' },
];

interface AdminUserRow {
  id: number;
  fullName: string;
  username: string;
  email: string;
  employeeId: string | null;
  active: boolean;
  // Binary on purpose: the only question is whether this account is a person.
  employee: boolean;
  lastLoginAt: string | null;
  hasAzureIdentity: boolean;
  paysId: number | null;
  paysLabel: string | null;
  roleId: number | null;
  roleLabel: string | null;
  profileId: number | null;
  hasProfile: boolean;
  lifecycleStatus: string | null;
  photoUrl: string | null;
  gender: string | null;
  hireDate: string | null;
  /** Leave allowances, in days. Null means NOT RECORDED, which is not "none remaining". */
  soldeConge: number | null;
  soldeMaladie: number | null;
  soldeTeletravail: number | null;
}

/** The create-user form. Named rather than inlined so `patch` can take a Partial of it. */
interface CreateForm {
  /** Prénom and Nom — the backend joins them into Users.fullName as "Prénom NOM". */
  firstName: string;
  lastName: string;
  email: string;
  roleId: number | null;
  paysId: number | null;
  isEmployee: boolean;
}

/** The balance-edit form. Strings, because an empty field has to mean "not recorded". */
interface BalanceForm {
  soldeConge: string;
  soldeMaladie: string;
  soldeTeletravail: string;
}

/**
 * Resultat par module renvoye par POST /api/hr/admin/users/propagate.
 *
 * `skipped` distingue « module absent de ce deploiement » de « module en panne » — sans
 * cette nuance, un deploiement sans paie afficherait une erreur a chaque synchronisation.
 */
interface ModuleSyncResult {
  module: string;
  ok: boolean;
  skipped: boolean;
  message: string;
  durationMs: number;
}

/** The source account a table row was built from (`_s`, see `load`). */
function userOf(row: TableRow): AdminUserRow {
  return row['_s'] as AdminUserRow;
}

interface AdminUserStats {
  total: number; employees: number; notEmployees: number;
  missingProfile: number; neverLoggedIn: number;
}

const PAGE_SIZE = 10;
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

/**
 * Administration → Utilisateurs: the account register, and where leave balances are set.
 *
 * WHY THIS SCREEN EXISTS
 * -----------------------------------------------------------------------------
 * No other screen can answer "which accounts are there". The employee list is deliberately
 * filtered to real people, so the rows an administrator needs to inspect here — test logins,
 * duplicated imports, service accounts — are precisely the ones it hides.
 *
 * WHY THE BALANCES ARE HERE
 * -----------------------------------------------------------------------------
 * `soldeConge`, `soldeMaladie` and `soldeTeletravail` are columns on `Users`, not on the HR
 * profile, so this register is the one screen that can reach every account that has them —
 * including the accounts with no HR file at all. Every other surface in the platform READS a
 * balance (the self-service modal, the régularisation form, the approval dialog); this is the
 * only one that writes it.
 *
 * NULL IS NOT ZERO, AND THE FORM KEEPS THE DIFFERENCE
 * -----------------------------------------------------------------------------
 * 135 of 260 users have no congé balance recorded. An empty field submits null — "not
 * recorded" — and `0` submits zero — "none left". Collapsing the two would tell half the
 * company they had run out of leave.
 *
 * EVERYTHING IS FILTERED CLIENT-SIDE
 * -----------------------------------------------------------------------------
 * The endpoint returns the whole register in one call — a few hundred rows — so the search,
 * the filters, the sort and the pager all work on the array. The congé screens do the
 * opposite because `/global` spans the company and cannot be held in memory.
 */
@Component({
  selector: 'app-users-admin',
  standalone: true,
  imports: [
    ActionMenuComponent, MetricCardComponent, SearchToolbarComponent, PaginationComponent, DataTableComponent,
    DafCellDirective, StatusBadgeComponent, AvatarComponent, ButtonComponent,
    FormFieldComponent, SelectComponent, ToggleComponent, DafModalComponent,
    TranslatePipe, PageGuideComponent,
  ],
  template: `
    <rh-page-guide storageKey="admin-users" [steps]="guideSteps" />

    <div class="flex min-w-0 flex-col gap-6">

      <!-- Counted over the WHOLE register by its own endpoint, never over the filtered view:
           these four are the shape of the register, not of the current search. -->
      <section class="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-6" data-guide="users-stats">
        <daf-metric-card
          [label]="'ADMIN.users.stats.total' | translate" [value]="stats()?.total ?? '—'"
          [options]="{ icon: 'group', iconColor: 'text-primary', iconBg: 'bg-primary/10',
                       help: 'ADMIN.users.stats.totalHelp' | translate }" />
        <daf-metric-card
          [label]="'ADMIN.users.stats.employees' | translate" [value]="stats()?.employees ?? '—'"
          [options]="{ icon: 'person', iconColor: 'text-secondary', iconBg: 'bg-secondary/10',
                       help: 'ADMIN.users.stats.employeesHelp' | translate }" />
        <daf-metric-card
          [label]="'ADMIN.users.stats.missingProfile' | translate" [value]="stats()?.missingProfile ?? '—'"
          [options]="{ icon: 'folder_off', iconColor: 'text-warning', iconBg: 'bg-warning/10',
                       help: 'ADMIN.users.stats.missingProfileHelp' | translate }" />
        <daf-metric-card
          [label]="'ADMIN.users.stats.neverLoggedIn' | translate" [value]="stats()?.neverLoggedIn ?? '—'"
          [options]="{ icon: 'no_accounts', iconColor: 'text-outline', iconBg: 'bg-surface-container',
                       help: 'ADMIN.users.stats.neverLoggedInHelp' | translate }" />
      </section>

      <daf-search-toolbar data-guide="users-toolbar"
        [placeholder]="'ADMIN.users.searchPlaceholder' | translate"
        [value]="search()"
        [debounce]="200"
        (valueChange)="onSearch($event)"
        [actions]="toolbarActions()"
        (action)="onToolbarAction($event)"
        [filterFields]="filterFields()"
        [filterConfig]="filterConfig()"
        (filterApply)="applyFilters($event)"
        [views]="viewOptions()"
        [view]="viewMode()"
        (viewChange)="viewMode.set($any($event))"
        [table]="table() ?? null" />

      @if (error()) {
        <div class="flex items-center gap-2 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
          <span class="material-symbols-outlined text-[18px]">error</span>{{ error() }}
        </div>
      }

      @if (viewMode() === 'grid') {
        <div class="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 xl:grid-cols-3" data-guide="users-table">
          @for (u of paged(); track u.id) {
            <div class="flex flex-col gap-3 rounded-xl border border-outline-variant/30
                        bg-surface-container-lowest p-4">
              <!-- daf-avatar, not a raw <img>: it falls back to initials when there is no
                   photo AND when the URL 404s, which a plain img renders as the browser's
                   broken-image glyph — indistinguishable from a bug in the page. -->
              <div class="flex items-center gap-3">
                <daf-avatar [data]="avatarData(u)" size="md" />
                <div class="min-w-0 flex-1">
                  <p class="truncate font-semibold">{{ u.fullName }}</p>
                  <p class="truncate text-body-sm text-on-surface-variant">{{ u.email }}</p>
                </div>
              </div>
              <div class="flex flex-wrap gap-1.5">
                <daf-badge [label]="(u.employee ? 'ADMIN.users.badges.person' : 'ADMIN.users.badges.technicalAccount') | translate"
                           [options]="{ variant: u.employee ? 'info' : 'warning', size: 'sm', dot: true }" />
                @if (!u.hasProfile) {
                  <daf-badge [label]="'ADMIN.users.badges.noProfile' | translate" [options]="{ variant: 'warning', size: 'sm', dot: true }" />
                }
                @if (!u.lastLoginAt) {
                  <daf-badge [label]="'ADMIN.users.badges.neverLoggedIn' | translate" [options]="{ variant: 'neutral', size: 'sm', dot: true }" />
                }
                @if (!u.active) {
                  <daf-badge [label]="'ADMIN.users.badges.archived' | translate" [options]="{ variant: 'danger', size: 'sm', dot: true }" />
                }
              </div>
              <dl class="grid grid-cols-3 gap-2 text-center">
                <div><dt class="text-body-sm text-on-surface-variant">{{ 'ADMIN.users.balances.conge' | translate }}</dt>
                     <dd class="m-0 font-semibold tabular-nums">{{ days(u.soldeConge) }}</dd></div>
                <div><dt class="text-body-sm text-on-surface-variant">{{ 'ADMIN.users.balances.maladie' | translate }}</dt>
                     <dd class="m-0 font-semibold tabular-nums">{{ days(u.soldeMaladie) }}</dd></div>
                <div><dt class="text-body-sm text-on-surface-variant">{{ 'ADMIN.users.balances.teletravail' | translate }}</dt>
                     <dd class="m-0 font-semibold tabular-nums">{{ days(u.soldeTeletravail) }}</dd></div>
              </dl>
              @if (canUpdate()) {
                <daf-button [label]="'ADMIN.users.editBalances' | translate" variant="secondary"
                            [options]="{ size: 'sm', iconStart: 'edit_calendar', fullWidth: true }"
                            (onClick)="openBalances(u)" />
                @if (u.id !== myUserId()) {
                  <daf-button [label]="(u.active ? 'ADMIN.users.archive' : 'ADMIN.users.unarchive') | translate"
                              [variant]="u.active ? 'danger' : 'secondary'"
                              [options]="{ size: 'sm', iconStart: u.active ? 'archive' : 'unarchive', fullWidth: true }"
                              (onClick)="askArchive(u)" />
                }
              }
            </div>
          } @empty {
            <div class="col-span-full flex flex-col items-center gap-2 rounded-xl border
                        border-dashed border-outline-variant/50 px-6 py-14 text-center
                        text-on-surface-variant">
              <span class="material-symbols-outlined text-[40px] text-outline-variant">group_off</span>
              <p>{{ 'ADMIN.users.empty' | translate }}</p>
            </div>
          }
        </div>
      } @else {
        <daf-data-table data-guide="users-table" [columns]="columns()" [rows]="tableRows()" [config]="config()"
          (sortChange)="onSortChange($event.key, $event.dir)"
          (resetClick)="onSortChange('', null)">

          <ng-template dafCell="identity" let-row>
            <div class="flex items-center gap-2.5">
              <daf-avatar [data]="row['_avatar']" size="sm" />
              <div class="min-w-0">
                <p class="truncate font-medium text-on-surface">{{ row['_s'].fullName }}</p>
                <p class="truncate text-body-sm text-outline">{{ row['_s'].email }}</p>
              </div>
            </div>
          </ng-template>

          <ng-template dafCell="account" let-row>
            <div class="flex flex-wrap items-center gap-1.5">
              <daf-badge [label]="(row['_s'].employee ? 'ADMIN.users.badges.person' : 'ADMIN.users.badges.technical') | translate"
                         [options]="{ variant: row['_s'].employee ? 'info' : 'warning', size: 'sm', dot: true }" />
              @if (!row['_s'].hasProfile) {
                <daf-badge [label]="'ADMIN.users.badges.noProfileShort' | translate" [options]="{ variant: 'warning', size: 'sm', dot: true }" />
              }
              @if (!row['_s'].active) {
                <daf-badge [label]="'ADMIN.users.badges.archived' | translate" [options]="{ variant: 'danger', size: 'sm', dot: true }" />
              }
            </div>
          </ng-template>

          <ng-template dafCell="_actions" let-row>
            @if (canUpdate()) {
              <!-- Un menu ⋮ par ligne : Modifier les soldes, Reclasser, Archiver / Désarchiver
                   (absent sur sa propre ligne — voir rowMenu). -->
              <div class="flex justify-end">
                <daf-action-menu [items]="row['_menu']" [config]="{ label: ('ADMIN.users.actionsMenu' | translate) }"
                                 (itemClick)="onRowMenu(row['_s'], $event.id)" />
              </div>
            }
          </ng-template>

        </daf-data-table>
      }

      @if (totalPages() > 1) {
        <daf-pagination
          [currentPage]="currentPage()" [totalPages]="totalPages()"
          [totalElements]="filtered().length" [pageSize]="pageSize()"
          [pageSizeOptions]="pageSizeOptions"
          [perPageLabel]="'ADMIN.users.perPage' | translate"
          (pageChange)="currentPage.set($event)"
          (pageSizeChange)="onPageSize($event)" />
      }
    </div>

    <!-- ── Soldes ──────────────────────────────────────────────────────────── -->
    <app-daf-modal [title]="'ADMIN.users.balanceModal.title' | translate" [visible]="showBalances()" size="md"
               [hasFooter]="true" (closed)="showBalances.set(false)">
      @if (balanceTarget(); as u) {
        <div class="flex flex-col gap-4">
          <div class="flex items-center gap-3">
            <daf-avatar [data]="avatarData(u)" size="lg" />
            <div class="min-w-0">
              <p class="truncate font-semibold">{{ u.fullName }}</p>
              <p class="truncate text-body-sm text-on-surface-variant">{{ u.email }}</p>
            </div>
          </div>

          <!-- Said explicitly, because the difference is invisible once saved and it is the
               one thing about this form somebody will get wrong. -->
          <p class="rounded-lg bg-surface-container-low px-3 py-2 text-body-sm text-on-surface-variant"
             [innerHTML]="'ADMIN.users.balanceModal.help' | translate"></p>

          <daf-form-field
            [options]="{ label: 'ADMIN.users.balanceModal.conge' | translate, type: 'number', fullWidth: true }"
            [value]="balanceForm().soldeConge"
            (valueChange)="patchBalance({ soldeConge: $any($event) ?? '' })" />
          <daf-form-field
            [options]="{ label: 'ADMIN.users.balanceModal.maladie' | translate, type: 'number', fullWidth: true }"
            [value]="balanceForm().soldeMaladie"
            (valueChange)="patchBalance({ soldeMaladie: $any($event) ?? '' })" />
          <daf-form-field
            [options]="{ label: 'ADMIN.users.balanceModal.teletravail' | translate, type: 'number', fullWidth: true }"
            [value]="balanceForm().soldeTeletravail"
            (valueChange)="patchBalance({ soldeTeletravail: $any($event) ?? '' })" />

          @if (balanceError()) { <div class="text-[13px] text-danger">{{ balanceError() }}</div> }
        </div>
      }
      <div slot="footer">
        <daf-button [label]="'ADMIN.users.actions.cancel' | translate" variant="secondary" (onClick)="showBalances.set(false)" />
        <daf-button [label]="'ADMIN.users.actions.save' | translate" variant="teal"
                    [options]="{ loading: savingBalances() }"
                    (onClick)="submitBalances()" />
      </div>
    </app-daf-modal>

    <!-- ── Archiver / Désarchiver ─────────────────────────────────────────── -->
    <app-daf-modal [title]="((archiveTarget()?.active ?? true) ? 'ADMIN.users.archiveModal.title' : 'ADMIN.users.archiveModal.unarchiveTitle') | translate"
               [visible]="!!archiveTarget()" size="md" [hasFooter]="true" (closed)="archiveTarget.set(null)">
      @if (archiveTarget(); as u) {
        <div class="flex flex-col gap-4">
          <div class="flex items-center gap-3">
            <daf-avatar [data]="avatarData(u)" size="lg" />
            <div class="min-w-0">
              <p class="truncate font-semibold">{{ u.fullName }}</p>
              <p class="truncate text-body-sm text-on-surface-variant">{{ u.email }}</p>
            </div>
          </div>
          <p class="rounded-lg px-3 py-2 text-body-sm"
             [class]="u.active ? 'bg-danger/10 text-danger' : 'bg-surface-container-low text-on-surface-variant'">
            {{ (u.active ? 'ADMIN.users.archiveModal.archiveHelp' : 'ADMIN.users.archiveModal.unarchiveHelp') | translate }}
          </p>
        </div>
      }
      <div slot="footer">
        <daf-button [label]="'ADMIN.users.actions.cancel' | translate" variant="secondary" (onClick)="archiveTarget.set(null)" />
        <daf-button [label]="((archiveTarget()?.active ?? true) ? 'ADMIN.users.archive' : 'ADMIN.users.unarchive') | translate"
                    [variant]="(archiveTarget()?.active ?? true) ? 'danger' : 'teal'"
                    [options]="{ loading: archiving() }"
                    (onClick)="confirmArchive()" />
      </div>
    </app-daf-modal>

    <!-- hasFooter is opt-in on app-modal: without it the footer slot is never rendered and
         the Créer button silently disappears. -->
    <app-daf-modal [title]="'ADMIN.users.createModal.title' | translate" [visible]="showCreate()" size="md"
               [hasFooter]="true"
               (closed)="showCreate.set(false)">
      <div class="flex flex-col gap-3">
        <!-- Stated up front, because otherwise the first support ticket is
             "I created a user and they cannot log in". -->
        <p class="text-[12px] leading-relaxed text-on-surface-variant">
          {{ 'ADMIN.users.createModal.help' | translate }}
        </p>
        <!-- Prénom / Nom put in form when the field loses focus (daf-form-field has no blur
             output, so the native focusout bubbling from its input is used). -->
        <div class="grid gap-3 sm:grid-cols-2">
          <daf-form-field [options]="{ label: 'ADMIN.users.createModal.firstName' | translate, required: true, fullWidth: true }"
                          [value]="form().firstName"
                          (valueChange)="patch({ firstName: $any($event) ?? '' })"
                          (focusout)="patch({ firstName: formatFirstName(form().firstName) })" />
          <daf-form-field [options]="{ label: 'ADMIN.users.createModal.lastName' | translate, required: true, fullWidth: true }"
                          [value]="form().lastName"
                          (valueChange)="patch({ lastName: $any($event) ?? '' })"
                          (focusout)="patch({ lastName: formatLastName(form().lastName) })" />
        </div>
        <daf-form-field [options]="{ label: 'ADMIN.users.createModal.email' | translate, type: 'email', required: true, fullWidth: true }"
                        [value]="form().email"
                        (valueChange)="patch({ email: $any($event) ?? '' })" />
        <daf-select [selected]="selectedRoleValue()" [options]="roleOptions()"
                    [config]="{ label: 'ADMIN.users.createModal.role' | translate, required: true, searchable: true, fullWidth: true }"
                    (selectedChange)="patch({ roleId: $event[0] ? +$event[0] : null })" />
        <daf-select [selected]="selectedPaysValue()" [options]="paysOptions()"
                    [config]="{ label: 'ADMIN.users.createModal.entity' | translate, required: true, fullWidth: true, searchable: true }"
                    (selectedChange)="patch({ paysId: $event[0] ? +$event[0] : null })" />
        <daf-toggle [checked]="form().isEmployee"
                    [options]="{ label: 'ADMIN.users.createModal.isEmployee' | translate,
                                 hint: 'ADMIN.users.createModal.isEmployeeHint' | translate }"
                    (checkedChange)="patch({ isEmployee: $event })" />
        @if (createError()) { <div class="text-[13px] text-danger">{{ createError() }}</div> }
      </div>
      <div slot="footer">
        <daf-button [label]="'ADMIN.users.actions.cancel' | translate" variant="secondary" (onClick)="showCreate.set(false)" />
        <daf-button [label]="'ADMIN.users.actions.create' | translate" variant="teal"
                    [options]="{ loading: creating(), disabled: !formValid() }"
                    (onClick)="submitCreate()" />
      </div>
    </app-daf-modal>
  `,
})
export class UsersAdminComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly userStore = inject(UserStore);

  /** « Nouveau compte » — AdminUserController#create checks CREATE_USER (review RH-050). */
  readonly canCreate = computed(() => this.userStore.hasPermission('CREATE_USER'));
  /**
   * « Synchroniser », the balances and the person / technical switch — UPDATE_USER, what
   * /propagate, /{id}/balances and /{id}/is-employee check (review RH-050). They were open:
   * a GET_USERS reader saw them and got a 403.
   */
  readonly canUpdate = computed(() => this.userStore.hasPermission('UPDATE_USER'));
  /** Sa propre ligne n'a pas de bouton Archiver (le serveur refuse aussi l'auto-archivage). */
  readonly myUserId = computed(() => this.userStore.currentUser()?.userId ?? null);
  private readonly notify = inject(NotificationService);
  private readonly translate = inject(TranslateService);
  private readonly base = `${environment.hrApiUrl}/api/hr/admin/users`;

  /** Steps of the card's page guide (one view: table and cards share the same anchors). */
  readonly guideSteps = GUIDE_STEPS;

  readonly users = signal<AdminUserRow[]>([]);
  readonly stats = signal<AdminUserStats | null>(null);
  readonly error = signal<string | null>(null);
  readonly loading = signal(true);

  readonly viewMode = signal<'list' | 'grid'>('list');
  readonly search = signal('');
  readonly employeeFilter = signal<string>('');
  /** Rôles cochés dans le panneau (vide = tous). */
  readonly roleFilter = signal<string[]>([]);
  readonly onlyMissing = signal(false);
  /** '' = tous, 'active' = actifs, 'archived' = archivés. */
  readonly statusFilter = signal<string>('');
  readonly currentPage = signal(0);
  readonly pageSize = signal(PAGE_SIZE);
  readonly pageSizeOptions = PAGE_SIZE_OPTIONS;

  // ── Mémoire de la section ──────────────────────────────────────────────────
  /** Vue, recherche, filtres et page gardés tant qu'on reste dans /rh/admin (voir `rememberAdminState`). */
  private readonly memory = rememberAdminState('users', {
    viewMode: this.viewMode, search: this.search, employeeFilter: this.employeeFilter,
    roleFilter: this.roleFilter, onlyMissing: this.onlyMissing, statusFilter: this.statusFilter,
    currentPage: this.currentPage, pageSize: this.pageSize,
  });

  readonly propagating = signal(false);

  /** Compte dont la pop-up Archiver / Désarchiver est ouverte (null = fermée). */
  readonly archiveTarget = signal<AdminUserRow | null>(null);
  readonly archiving = signal(false);

  readonly showCreate = signal(false);
  readonly creating = signal(false);
  readonly createError = signal<string | null>(null);
  readonly form = signal<CreateForm>(
    { firstName: '', lastName: '', email: '', roleId: null, paysId: null, isEmployee: true });

  readonly showBalances = signal(false);
  readonly savingBalances = signal(false);
  readonly balanceError = signal<string | null>(null);
  readonly balanceTarget = signal<AdminUserRow | null>(null);
  readonly balanceForm = signal<BalanceForm>(
    { soldeConge: '', soldeMaladie: '', soldeTeletravail: '' });

  readonly roles = signal<({ id: number } & BilingualRoleName)[]>([]);
  readonly paysList = signal<{ id: number; frenchLabel: string | null; isoCode: string | null }[]>([]);

  // ── Options ───────────────────────────────────────────────────────────────

  readonly roleOptions = computed<SelectOption[]>(() =>
    this.roles().map(r => ({ value: String(r.id), label: roleLabel(r, this.translate) })));

  /** A user's role in the UI language — the row's roleLabel is French, so look it up by id. */
  userRoleName(u: AdminUserRow): string | null {
    const r = u.roleId != null ? this.roles().find(x => x.id === u.roleId) : undefined;
    return r ? roleLabel(r, this.translate) : u.roleLabel;
  }
  readonly paysOptions = computed<SelectOption[]>(() =>
    this.paysList().map(p => ({
      value: String(p.id),
      label: p.frenchLabel ?? p.isoCode ?? String(p.id),
      imageUrl: flagDataUri(p.isoCode),
    })));

  // daf-select takes string[]. Computed here rather than built in the template: a template
  // expression returning a new array each cycle re-renders the select on every tick.
  readonly selectedRoleValue = computed<string[]>(() =>
    this.form().roleId == null ? [] : [String(this.form().roleId)]);
  readonly selectedPaysValue = computed<string[]>(() =>
    this.form().paysId == null ? [] : [String(this.form().paysId)]);

  /** The « Nouveau compte » form is complete (the permission is `canCreate`). */
  readonly formValid = computed(() => {
    const f = this.form();
    return !!f.firstName.trim() && !!f.lastName.trim() && !!f.email.trim()
      && f.roleId != null && f.paysId != null;
  });

  // ── Toolbar ───────────────────────────────────────────────────────────────

  // Every label below goes through `t()`. `instant` is not reactive on its own: reading
  // `currentLang()` first makes each computed re-run when the language changes.
  private t(key: string, params?: Record<string, unknown>): string {
    return this.translate.instant(key, params);
  }

  readonly viewOptions = computed<ToolbarToggleOption[]>(() => {
    this.translate.currentLang();
    return [
      { id: 'list', icon: 'view_list', tooltip: this.t('ADMIN.users.views.list') },
      { id: 'grid', icon: 'grid_view', tooltip: this.t('ADMIN.users.views.grid') },
    ];
  });

  // "Nouveau compte" stays a primary toolbar action (blue), not a teal daf-button: the Filtres
  // trigger right next to it is teal, and two teal buttons side by side read as one.
  readonly toolbarActions = computed<ToolbarAction[]>(() => {
    this.translate.currentLang();
    const actions: ToolbarAction[] = [];
    if (this.canCreate()) {
      actions.push({ id: 'create', label: this.t('ADMIN.users.toolbar.create'), icon: 'person_add', position: 'right', variant: 'primary' });
    }
    if (this.canUpdate()) {
      actions.push({
        id: 'sync', label: this.t('ADMIN.users.toolbar.sync'), icon: 'sync', position: 'right',
        tooltip: this.t('ADMIN.users.toolbar.syncTooltip'),
        disabled: this.propagating(),
      });
    }
    return actions;
  });

  readonly filterFields = computed<FilterField[]>(() => {
    this.translate.currentLang();
    return [
      {
        name: 'employee', label: this.t('ADMIN.users.filters.accountType'), type: 'select',
        placeholder: this.t('ADMIN.users.filters.all'),
        options: [
          { value: 'true', label: this.t('ADMIN.users.filters.realPerson') },
          { value: 'false', label: this.t('ADMIN.users.filters.technicalAccount') },
        ],
      },
      {
        name: 'role', label: this.t('ADMIN.users.filters.role'), type: 'multiselect', searchable: true,
        placeholder: this.t('ADMIN.users.filters.all'),
        options: this.roleOptions().map(o => ({ value: String(o.value), label: o.label })),
      },
      {
        name: 'status', label: this.t('ADMIN.users.filters.status'), type: 'select',
        placeholder: this.t('ADMIN.users.filters.all'),
        options: [
          { value: 'active', label: this.t('ADMIN.users.filters.statusActive') },
          { value: 'archived', label: this.t('ADMIN.users.filters.statusArchived') },
        ],
      },
      { name: 'missing', label: this.t('ADMIN.users.filters.onlyMissing'), type: 'checkbox' },
    ];
  });

  readonly filterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.translate.currentLang();
    return {
      title: this.t('ADMIN.users.filters.title'), applyLabel: this.t('ADMIN.users.filters.apply'),
      cancelLabel: this.t('ADMIN.users.filters.cancel'), resetLabel: this.t('ADMIN.users.filters.reset'),
      triggerLabel: this.t('ADMIN.users.filters.trigger'), align: 'right',
      // Le panneau s'ouvre sur les filtres restaurés ; un `select` attend un `string[]`.
      initialValues: {
        employee: this.employeeFilter() ? [this.employeeFilter()] : [],
        role:     filterValues(this.roleFilter()),
        status:   this.statusFilter()   ? [this.statusFilter()]   : [],
        missing:  this.onlyMissing(),
      },
    };
  });

  // ── Projections ───────────────────────────────────────────────────────────

  readonly filtered = computed<AdminUserRow[]>(() => {
    const term = this.search().trim().toLowerCase();
    const emp = this.employeeFilter();
    // filterValues : l'état mémorisé peut encore être une valeur unique.
    const roles = filterValues(this.roleFilter());
    const missing = this.onlyMissing();
    const status = this.statusFilter();
    return this.users().filter(u => {
      const matchesTerm = !term
        || u.fullName.toLowerCase().includes(term)
        || (u.email ?? '').toLowerCase().includes(term)
        || (u.username ?? '').toLowerCase().includes(term)
        || (u.employeeId ?? '').toLowerCase().includes(term);
      const matchesEmp = !emp || String(u.employee) === emp;
      const matchesRole = !roles.length || roles.includes(String(u.roleId));
      const matchesStatus = !status || (status === 'archived' ? !u.active : u.active);
      return matchesTerm && matchesEmp && matchesRole && matchesStatus
        && (!missing || !u.hasProfile);
    });
  });

  readonly totalPages = computed(() => Math.ceil(this.filtered().length / this.pageSize()));

  /**
   * Tri d'en-tête, appliqué à TOUTE la liste filtrée avant la pagination. Le tableau est en
   * `manualSort` : la lib ne triait que les lignes de la page affichée.
   */
  readonly listSort = signal<{ key: string; dir: 'asc' | 'desc' } | null>(null);

  /** Valeur de tri de chaque colonne triable — mêmes règles que les anciens `sortAccessor`. */
  private readonly sortValue: Record<string, (u: AdminUserRow) => string | number> = {
    identity:         u => String(u.fullName ?? '').toLowerCase(),
    roleLabel:        u => (this.userRoleName(u) ?? '').toLowerCase(),
    paysLabel:        u => (u.paysLabel ?? '').toLowerCase(),
    // `-1` et non `0` : un solde non renseigné ne se mélange pas à ceux qui n'ont plus de jours.
    soldeConge:       u => u.soldeConge ?? -1,
    soldeMaladie:     u => u.soldeMaladie ?? -1,
    soldeTeletravail: u => u.soldeTeletravail ?? -1,
    lastLogin:        u => u.lastLoginAt ?? '',
  };

  readonly sorted = computed<AdminUserRow[]>(() => {
    const sort = this.listSort();
    const value = sort && this.sortValue[sort.key];
    if (!sort || !value) return this.filtered();
    const sign = sort.dir === 'asc' ? 1 : -1;
    return [...this.filtered()].sort((a, b) => {
      const va = value(a), vb = value(b);
      return (va < vb ? -1 : va > vb ? 1 : 0) * sign;
    });
  });

  protected onSortChange(key: string, dir: string | null): void {
    this.listSort.set(key && (dir === 'asc' || dir === 'desc') ? { key, dir } : null);
    this.currentPage.set(0);
  }

  readonly paged = computed<AdminUserRow[]>(() => {
    const start = this.currentPage() * this.pageSize();
    return this.sorted().slice(start, start + this.pageSize());
  });

  readonly columns = computed<TableColumn[]>(() => { this.translate.currentLang(); return [
    { key: 'identity', label: this.t('ADMIN.users.columns.user'), sortable: true,
      sortAccessor: (r) => String((r['_s'] as AdminUserRow).fullName) },
    { key: 'roleLabel', label: this.t('ADMIN.users.columns.role'), sortable: true, width: '150px' },
    { key: 'paysLabel', label: this.t('ADMIN.users.columns.entity'), sortable: true, width: '120px' },
    // One column per balance: they are three independent allowances, each sortable on its
    // own — "who is running out of sick days" is a different question from "who has annual
    // leave left", and a single combined cell could answer neither.
    //
    // `?? -1` in the accessors, not `?? 0`: a null balance is NOT RECORDED and must not sort
    // in among the people who genuinely have none left.
    { key: 'soldeConge', label: this.t('ADMIN.users.balances.conge'), align: 'right', width: '100px',
      sortable: true, sortAccessor: (r) => (r['_s'] as AdminUserRow).soldeConge ?? -1 },
    { key: 'soldeMaladie', label: this.t('ADMIN.users.balances.maladie'), align: 'right', width: '100px',
      sortable: true, sortAccessor: (r) => (r['_s'] as AdminUserRow).soldeMaladie ?? -1 },
    { key: 'soldeTeletravail', label: this.t('ADMIN.users.balances.teletravail'), align: 'right', width: '110px',
      sortable: true, sortAccessor: (r) => (r['_s'] as AdminUserRow).soldeTeletravail ?? -1 },
    { key: 'account', label: this.t('ADMIN.users.columns.account'), width: '190px' },
    { key: 'lastLogin', label: this.t('ADMIN.users.columns.lastLogin'), sortable: true, width: '150px',
      sortAccessor: (r) => (r['_s'] as AdminUserRow).lastLoginAt ?? '' },
    // A real width, not `1%`: `resizableColumns` puts the table in `table-layout: fixed`,
    // where a declared width is honoured literally and 1% would collapse the icons.
    { key: '_actions', label: '', align: 'right', width: '64px' },
  ]; });

  readonly tableRows = computed<TableRow[]>(() => {
    this.translate.currentLang();
    return this.paged().map(u => ({
      id: u.id,
      roleLabel: this.userRoleName(u) ?? '—',
      paysLabel: u.paysLabel ?? '—',
      lastLogin: u.lastLoginAt ? this.formatDate(u.lastLoginAt) : this.t('ADMIN.users.never'),
      // A dash for null, the figure for zero — the column picker can hide any of the three.
      soldeConge: this.days(u.soldeConge),
      soldeMaladie: this.days(u.soldeMaladie),
      soldeTeletravail: this.days(u.soldeTeletravail),
      _avatar: this.avatarData(u),
      _menu: this.rowMenu(u),
      // `_s` keeps the source row reachable from the custom cells.
      _s: u,
    }));
  });

  readonly config = computed<TableConfig>(() => {
    this.translate.currentLang();
    return {
      showHeader: false,
      hoverable: true,
      loading: this.loading(),
      skeletonRows: this.pageSize(),
      emptyMessage: this.t('ADMIN.users.empty'),
      resizableColumns: true,
      resizableRows: true,
      columnPicker: true,
      columnPickerLabel: this.t('ADMIN.users.table.columnPicker'),
      // Le registre entier est chargé, mais affiché page par page : le tri est fait par la
      // page sur toute la liste filtrée (`sorted`), la lib n'affiche que la flèche.
      manualSort: true,
      showReset: true,
      resetLabel: this.t('ADMIN.users.table.reset'),
      sortLabel: this.t('ADMIN.users.table.sortBy'),
      rowId: (row) => String(row['id']),
    };
  });

  /** Table view only (undefined in cards view) — goes to the toolbar's `[table]` so the
   *  reset + column picker sit right of Filtres instead of above the card. */
  readonly table = viewChild(DataTableComponent);

  // ── Loading ───────────────────────────────────────────────────────────────

  /** Drapeaux de la barre (`179,64`), `undefined` = tous. */
  private readonly pays = injectHeaderPays();
  /** Drapeaux du dernier chargement — l'effet ne recharge que sur un vrai changement. */
  private loadedPays: string | undefined | null = null;
  /** Écarte une réponse arrivée après un rechargement plus récent. */
  private loadSeq = 0;

  private readonly followHeaderPays = effect(() => {
    const pays = this.pays();
    if (this.loadedPays === null || pays === this.loadedPays) return;
    this.loadedPays = pays;
    untracked(() => { this.currentPage.set(0); this.load(); });
  });

  ngOnInit(): void {
    this.loadedPays = this.pays();
    this.load();
    // Light list (id + names), readable with GET_USERS / CREATE_USER — the full
    // /api/hr/admin/roles needs a role-administration code (review RH-050).
    this.http.get<({ id: number } & BilingualRoleName)[]>(`${environment.hrApiUrl}/api/hr/admin/roles/options`)
      .subscribe({ next: r => this.roles.set(r ?? []), error: () => this.roles.set([]) });
    this.http.get<{ id: number; frenchLabel: string | null; isoCode: string | null }[]>(
      `${environment.hrApiUrl}/api/hr/ref/pays`)
      .subscribe({ next: p => this.paysList.set(p ?? []), error: () => this.paysList.set([]) });
  }

  /**
   * The whole register in one call — see the class comment on why nothing else is
   * server-filtered. The one exception is the pays: the navbar flags (`paysId=179,64`) go to
   * the server, which bounds them to the role's perimeter (list and counters alike).
   */
  load(): void {
    this.error.set(null);
    this.loading.set(true);
    const seq = ++this.loadSeq;
    const params = paysHttpParam(this.pays());
    this.http.get<AdminUserRow[]>(this.base, { params }).subscribe({
      next: list => {
        if (seq !== this.loadSeq) return;
        this.users.set(list ?? []);
        this.loading.set(false);
        // Page restaurée (ou registre raccourci) : retour à la dernière page existante.
        this.currentPage.update(p => Math.min(p, Math.max(0, this.totalPages() - 1)));
      },
      error: () => {
        if (seq !== this.loadSeq) return;
        this.users.set([]);
        this.loading.set(false);
        this.error.set(this.t('ADMIN.users.messages.loadError'));
      },
    });
    this.http.get<AdminUserStats>(`${this.base}/stats`, { params })
      .subscribe({
        next: s => { if (seq === this.loadSeq) this.stats.set(s); },
        error: () => { if (seq === this.loadSeq) this.stats.set(null); },
      });
  }

  // ── Handlers ──────────────────────────────────────────────────────────────

  onSearch(v: string): void {
    if (v === this.search()) return;   // daf-search-toolbar re-emits on blur
    this.search.set(v ?? '');
    this.currentPage.set(0);
  }

  applyFilters(r: FilterResult): void {
    this.employeeFilter.set(this.scalar(r['employee']) ?? '');
    this.roleFilter.set(filterValues(r['role']));
    this.onlyMissing.set(r['missing'] === true);
    this.statusFilter.set(this.scalar(r['status']) ?? '');
    this.currentPage.set(0);
  }

  /** A `select` emits a scalar, a `multiselect` an array — normalise and treat '' as unset. */
  private scalar(v: unknown): string | null {
    const raw = Array.isArray(v) ? v[0] : v;
    return raw == null || raw === '' ? null : String(raw);
  }

  onToolbarAction(id: string): void {
    if (id === 'create') this.openCreate();
    if (id === 'sync') this.propagate();
  }

  onPageSize(size: number): void {
    this.pageSize.set(size);
    this.currentPage.set(0);
  }

  // ── Display helpers ───────────────────────────────────────────────────────

  /**
   * What `daf-avatar` needs: the photo (resolved by the same helper /rh/profiles uses), the
   * name, and the initials it falls back to when the photo is absent or fails to load.
   */
  avatarData(u: AdminUserRow): AvatarData {
    return {
      name: u.fullName ?? '',
      initials: getInitials(u.fullName ?? ''),
      avatarUrl: getAvatarUrl(u.profileId, u.photoUrl, u.gender),
    };
  }

  /** A dash for null, the figure for zero — "not recorded" is not "none left". */
  days(v: number | null): string {
    return v == null ? '—' : new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(v);
  }

  employeeLabel(isEmployee: boolean): string {
    return this.t(isEmployee ? 'ADMIN.users.employee' : 'ADMIN.users.notEmployee');
  }

  formatDate(iso: string): string {
    return new Date(iso).toLocaleDateString('fr-FR',
      { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  // ── Balances ──────────────────────────────────────────────────────────────

  /** An empty string, not '0', for a null balance — the form's whole distinction. */
  openBalances(u: AdminUserRow): void {
    this.balanceTarget.set(u);
    this.balanceError.set(null);
    this.balanceForm.set({
      soldeConge: u.soldeConge == null ? '' : String(u.soldeConge),
      soldeMaladie: u.soldeMaladie == null ? '' : String(u.soldeMaladie),
      soldeTeletravail: u.soldeTeletravail == null ? '' : String(u.soldeTeletravail),
    });
    this.showBalances.set(true);
  }

  patchBalance(part: Partial<BalanceForm>): void {
    this.balanceForm.update(f => ({ ...f, ...part }));
  }

  submitBalances(): void {
    const u = this.balanceTarget();
    if (!u || this.savingBalances()) return;

    const f = this.balanceForm();
    const parsed: Record<string, number | null> = {};
    for (const key of ['soldeConge', 'soldeMaladie', 'soldeTeletravail'] as const) {
      const raw = (f[key] ?? '').trim();
      if (raw === '') { parsed[key] = null; continue; }   // cleared = not recorded
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) {
        this.balanceError.set(this.t('ADMIN.users.messages.balancesInvalid'));
        return;
      }
      parsed[key] = n;
    }

    this.savingBalances.set(true);
    this.balanceError.set(null);
    this.http.patch<AdminUserRow>(`${this.base}/${u.id}/balances`, parsed).subscribe({
      next: updated => {
        this.savingBalances.set(false);
        this.showBalances.set(false);
        // Patched in place rather than reloading the register: the server returns the saved
        // row, and re-fetching several hundred accounts to move three numbers is waste.
        this.users.update(list => list.map(x => (x.id === updated.id ? updated : x)));
        this.notify.success(this.t('ADMIN.users.messages.balancesSaved', { name: updated.fullName }));
      },
      error: err => {
        this.savingBalances.set(false);
        this.balanceError.set(err?.error?.message ?? this.t('ADMIN.users.messages.balancesError'));
      },
    });
  }

  // ── Account type ──────────────────────────────────────────────────────────

  /**
   * The widest-reaching write in the app: clearing the flag removes the account from every
   * picker and every notification recipient list at once. It does NOT deactivate it — a
   * machine account keeps working and keeps syncing to the other services, it just stops
   * being offered as a human. Reloaded afterwards so the counters move visibly.
   */
  onToggleEmployee(row: AdminUserRow): void {
    const next = !row.employee;
    this.http.patch<void>(`${this.base}/${row.id}/is-employee`, { isEmployee: next }).subscribe({
      next: () => {
        this.notify.success(this.t('ADMIN.users.messages.toggled',
          { name: row.fullName, status: this.employeeLabel(next).toLowerCase() }));
        this.load();
        // Propagé sans le demander, et c'est le point : la copie de finance et de la paie
        // se rafraîchit d'elle-même toutes les 15 minutes, ce qui est bien trop long pour
        // une exclusion. Attendre un clic supplémentaire serait attendre qu'on y pense.
        this.propagate({ silentOnSuccess: true });
      },
      error: () => this.notify.error(this.t('ADMIN.users.messages.toggleError')),
    });
  }

  // ── Row menu ──────────────────────────────────────────────────────────────

  /** Les entrées du menu ⋮ d'une ligne — Archiver n'y est pas pour son propre compte. */
  rowMenu(u: AdminUserRow): ActionMenuItem[] {
    const items: ActionMenuItem[] = [
      { id: 'balances', icon: 'edit_calendar', label: this.t('ADMIN.users.editBalances') },
      { id: 'toggle', icon: u.employee ? 'person_remove' : 'person_add',
        label: this.t(u.employee ? 'ADMIN.users.toTechnical' : 'ADMIN.users.toPerson') },
    ];
    if (u.id !== this.myUserId()) {
      items.push(u.active
        ? { id: 'archive', icon: 'archive', label: this.t('ADMIN.users.archive'), variant: 'danger' }
        : { id: 'archive', icon: 'unarchive', label: this.t('ADMIN.users.unarchive') });
    }
    return items;
  }

  onRowMenu(u: AdminUserRow, id: string): void {
    if (id === 'balances') this.openBalances(u);
    else if (id === 'toggle') this.onToggleEmployee(u);
    else if (id === 'archive') this.askArchive(u);
  }

  // ── Archive ───────────────────────────────────────────────────────────────

  askArchive(u: AdminUserRow): void {
    if (!this.canUpdate() || u.id === this.myUserId()) return;
    this.archiveTarget.set(u);
  }

  /**
   * Archiver = `Users.isActive = 0` : plus de connexion, plus de rafraîchissement de session,
   * plus aucun appel accepté par le portail et le RH. Réversible, la fiche RH n'est pas
   * touchée. Propagé ensuite à finance et à la paie, comme le changement de type de compte.
   */
  confirmArchive(): void {
    const u = this.archiveTarget();
    if (!u || this.archiving()) return;
    const next = !u.active;
    this.archiving.set(true);
    this.http.patch<AdminUserRow>(`${this.base}/${u.id}/active`, { active: next }).subscribe({
      next: updated => {
        this.archiving.set(false);
        this.archiveTarget.set(null);
        this.users.update(list => list.map(x => (x.id === updated.id ? updated : x)));
        this.notify.success(this.t(next ? 'ADMIN.users.messages.unarchived' : 'ADMIN.users.messages.archived',
          { name: updated.fullName }));
        this.propagate({ silentOnSuccess: true });
      },
      error: err => {
        this.archiving.set(false);
        this.notify.error(err?.error?.message ?? this.t('ADMIN.users.messages.archiveError'));
      },
    });
  }

  /**
   * Pousse l'état des comptes vers finance et la paie tout de suite.
   *
   * Un échec n'est PAS présenté comme une perte : la modification RH est enregistrée, et
   * le rapprochement périodique de chaque module la reprendra dans le quart d'heure. Le
   * message le dit, sinon un module momentanément arrêté ferait croire que le changement
   * n'a pas été pris.
   *
   * @param opts.silentOnSuccess après une reclassification — l'utilisateur vient de voir
   *        un message de confirmation, un second n'apporte rien. Les échecs, eux, restent
   *        toujours signalés.
   */
  propagate(opts: { silentOnSuccess?: boolean } = {}): void {
    if (this.propagating()) return;
    this.propagating.set(true);
    this.http.post<ModuleSyncResult[]>(`${this.base}/propagate`, {}).subscribe({
      next: results => {
        this.propagating.set(false);
        const failed = results.filter(r => !r.ok && !r.skipped);
        if (failed.length) {
          this.notify.error(this.t('ADMIN.users.messages.syncFailed',
            { modules: failed.map(r => `${r.module} (${r.message})`).join(', ') }));
          return;
        }
        if (!opts.silentOnSuccess) {
          const done = results.filter(r => r.ok).map(r => r.module);
          this.notify.success(done.length
            ? this.t('ADMIN.users.messages.syncDone', { modules: done.join(', ') })
            : this.t('ADMIN.users.messages.syncNone'));
        }
      },
      error: () => {
        this.propagating.set(false);
        this.notify.error(this.t('ADMIN.users.messages.syncError'));
      },
    });
  }

  // ── Create ────────────────────────────────────────────────────────────────

  openCreate(): void {
    this.form.set({ firstName: '', lastName: '', email: '', roleId: null, paysId: null, isEmployee: true });
    this.createError.set(null);
    this.showCreate.set(true);
  }

  protected readonly formatFirstName = formatFirstName;
  protected readonly formatLastName  = formatLastName;

  patch(part: Partial<CreateForm>): void {
    this.form.update(f => ({ ...f, ...part }));
  }

  submitCreate(): void {
    if (!this.canCreate() || !this.formValid() || this.creating()) return;
    this.creating.set(true);
    this.createError.set(null);
    this.http.post<AdminUserRow>(this.base, this.form()).subscribe({
      next: created => {
        this.creating.set(false);
        this.showCreate.set(false);
        this.notify.success(this.t('ADMIN.users.messages.created', { name: created.fullName }));
        this.load();
      },
      error: err => {
        this.creating.set(false);
        this.createError.set(err?.error?.message ?? this.t('ADMIN.users.messages.createError'));
      },
    });
  }
}
