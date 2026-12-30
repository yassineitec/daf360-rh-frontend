import { Component, DestroyRef, OnInit, TemplateRef, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { map, tap } from 'rxjs';
import { injectAdminViewPays, loadPerPays } from '../admin-view-pays';
import { CountryPickerService } from '../../../core/country-picker.service';
import { inHeaderPays, injectHeaderPays } from '../../../core/header-pays';
import {
  ButtonComponent, DataTableComponent, DafCellDirective, FormFieldComponent,
  ModalRef, ModalService, PaginationComponent, PaginationConfig, SelectComponent,
  SearchToolbarComponent, SortDirection, StatusBadgeComponent, TableAction, TableColumn, TableConfig, TableRow,
  TabItem, TabsComponent, ToggleComponent, FilterField, FilterResult, SearchToolbarFilterConfig,
} from '@khalilrebhiitec/daf360';
import { adminFilterConfig, filterValues } from '../admin-filters';
import type { BadgeVariant, SelectOption } from '@khalilrebhiitec/daf360';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FolderPickerComponent } from './folder-picker.component';
import { BodyPortalDirective } from '../../../shared/body-portal.directive';
import { RowActionsMenuComponent, rowMenuColumn } from '../../../shared/row-actions-menu.component';
import { ActivityFeedComponent } from '../../../shared/history/activity-feed.component';
import { DrawerComponent, type DrawerConfig } from '@khalilrebhiitec/daf360';
import { rememberAdminState } from '../admin-section-state';
import { PageGuideComponent } from '../../../shared/guide/page-guide.component';
import { GuideStep } from '../../../shared/guide/page-guide.types';
import {
  CandidateCvBackfill, Diagnosis, DocKindInfo, DocumentSyncProgress, DocumentSyncRun, DocumentTypeRow, EmployeeFolderRow,
  PERSON_FOLDER_KINDS, SharePointAdminService, SharePointLocation, SharePointStatus,
} from './sharepoint-admin.service';

type Panel = 'paths' | 'required' | 'employees' | 'diagnose';

/** Same client-side page size as the other admin catalog tables (ref-data-admin,
 * request-types-admin) — both lists here are fetched whole from the backend. */
import { TableSort, searchRows, sortByColumn, toTableSort } from '../../../shared/table-sort.utils';

const PAGE_SIZE = 10;

/**
 * Guide of the « SharePoint » card, started from « Aide & guides ». `tab` = a panel id:
 * the guide switches panels through onGuideTab before measuring each target.
 */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'folder_shared', titleKey: 'ADMIN_SHAREPOINT_GUIDE.WELCOME.TITLE', textKey: 'ADMIN_SHAREPOINT_GUIDE.WELCOME.TEXT', tab: 'paths' },
  { icon: 'folder_open', titleKey: 'ADMIN_SHAREPOINT_GUIDE.PATHS.TITLE', textKey: 'ADMIN_SHAREPOINT_GUIDE.PATHS.TEXT', target: 'sharepoint-paths-toolbar', tab: 'paths' },
  { icon: 'checklist', titleKey: 'ADMIN_SHAREPOINT_GUIDE.REQUIRED.TITLE', textKey: 'ADMIN_SHAREPOINT_GUIDE.REQUIRED.TEXT', target: 'sharepoint-required-table', tab: 'required' },
  { icon: 'sync', titleKey: 'ADMIN_SHAREPOINT_GUIDE.SYNC.TITLE', textKey: 'ADMIN_SHAREPOINT_GUIDE.SYNC.TEXT', target: 'sharepoint-sync', tab: 'required' },
  { icon: 'description', titleKey: 'ADMIN_SHAREPOINT_GUIDE.KIND.TITLE', textKey: 'ADMIN_SHAREPOINT_GUIDE.KIND.TEXT', target: 'sharepoint-kind', tab: 'employees' },
  { icon: 'group', titleKey: 'ADMIN_SHAREPOINT_GUIDE.EMPLOYEES.TITLE', textKey: 'ADMIN_SHAREPOINT_GUIDE.EMPLOYEES.TEXT', target: 'sharepoint-employees-table', tab: 'employees' },
  { icon: 'troubleshoot', titleKey: 'ADMIN_SHAREPOINT_GUIDE.DIAGNOSE.TITLE', textKey: 'ADMIN_SHAREPOINT_GUIDE.DIAGNOSE.TEXT', target: 'sharepoint-diagnose-form', tab: 'diagnose' },
  { icon: 'help', titleKey: 'ADMIN_SHAREPOINT_GUIDE.END.TITLE', textKey: 'ADMIN_SHAREPOINT_GUIDE.END.TEXT' },
];

/** Un type de document avec son pays (le back ne le renvoie pas : on le tient de l'appel). */
type RequiredTypeView = DocumentTypeRow & { paysId: number };

/** What each "chemins" (paths) column sorts on (the country column is sorted by its label, in the component). */
const PATH_SORT: Record<string, (l: SharePointLocation) => string | number | null> = {
  isoCode:      l => l.isoCode || null,
  docKind:      l => l.docKind || null,
  pathTemplate: l => l.pathTemplate || null,
};

/** What each "employés" column sorts on. A never-resolved folder (no status) sorts last. */
const EMPLOYEE_FOLDER_SORT: Record<string, (e: EmployeeFolderRow) => string | number | null> = {
  fullName:      e => e.fullName || null,
  status:        e => e.status || null,
  folderSegment: e => e.folderSegment || null,
};

/**
 * Status → badge colour. `null` (never looked up) is deliberately its own, neutral state:
 * before the batch action existed that was the condition of ~128 of 130 employees, and
 * showing it as a failure would have hidden the real point — nobody had ever asked.
 */
const STATUS_VARIANTS: Record<SharePointStatus, BadgeVariant> = {
  FOUND:              'success',
  NO_CONFIG:          'neutral',
  FOLDER_MISSING:     'danger',
  AMBIGUOUS:          'warning',
  AMBIGUOUS_EMPLOYEE: 'warning',
  NO_NAME:            'warning',
  UNAVAILABLE:        'info',
};

@Component({
  selector: 'app-sharepoint-admin',
  standalone: true,
  imports: [
    ButtonComponent, FormFieldComponent, SelectComponent, StatusBadgeComponent,
    DataTableComponent, DafCellDirective, FolderPickerComponent, TabsComponent,
    PaginationComponent, SearchToolbarComponent, ToggleComponent, TranslatePipe, PageGuideComponent,
    DrawerComponent, ActivityFeedComponent, BodyPortalDirective, RowActionsMenuComponent,
  ],
  template: `
    <rh-page-guide storageKey="admin-sharepoint" [steps]="guideSteps" (tabChange)="onGuideTab($event)" />

    <!-- Panneau « Activité » des réglages SharePoint ; rechargé à chaque ouverture. -->
    <daf-drawer rhBodyPortal [(open)]="activityLogOpen" [config]="activityLogConfig()">
      @if (activityLogOpen()) {
        <rh-activity-feed [load]="loadActivity" [i18n]="'ADMIN.sharepoint.ACTIVITY'"
          [categoryBadges]="activityBadges" [categoryOrder]="activityOrder" />
      }
    </daf-drawer>

    <div class="spa-wrap">

      <div class="spa-header">
        <div>
          <h2 class="spa-title">{{ 'ADMIN.sharepoint.title' | translate }}</h2>
          <p class="spa-sub">{{ 'ADMIN.sharepoint.subtitle' | translate }}</p>
          @if (multiPays()) {
            <p class="spa-sub">{{ 'ADMIN.multiPays.subtitle' | translate:{ pays: paysNames() } }}</p>
          }
        </div>
        <div class="spa-kind" data-guide="sharepoint-kind" style="display:flex;align-items:flex-end;gap:12px">
          <daf-button data-guide="sharepoint-activity"
            [label]="'ADMIN.sharepoint.ACTIVITY.BUTTON' | translate"
            variant="secondary"
            [options]="{ iconStart: 'history' }"
            (onClick)="activityLogOpen.set(true)" />
          <daf-select
            [options]="kindOptions()"
            [config]="{ label: ('ADMIN.sharepoint.kindLabel' | translate), fullWidth: false }"
            [selected]="[docKind()]"
            (selectedChange)="onKindChange($event)" />
        </div>
      </div>

      @if (error()) { <div class="spa-error">{{ error() }}</div> }

      <!-- Real daf-tabs strip, same convention as regimes-admin / role-editor — not three
           stacked sections: the three answer different questions and only one is ever
           being read at a time. -->
      <daf-tabs
        class="spa-tabs"
        variant="underline"
        [tabs]="panelTabs()"
        [active]="panel()"
        (activeChange)="panel.set($any($event))" />

      <!-- ══ Panel 1: configured paths ══════════════════════════════════════ -->
      @if (panel() === 'paths') {
        <div class="spa-panel-head">
          <p class="spa-panel-hint">{{ 'ADMIN.sharepoint.paths.hint' | translate }}</p>
        </div>

        <!-- Same toolbar as the other list pages: search, « Ajouter un chemin », and [table]
             puts the table's reset + column picker on the right of the bar. -->
        <daf-search-toolbar class="spa-toolbar" data-guide="sharepoint-paths-toolbar"
          [placeholder]="'REQUESTS.TABLE.SEARCH' | translate"
          [value]="pathsSearch()"
          [debounce]="200"
          (valueChange)="onPathsSearch($event)"
          [table]="pathsTable">
          <daf-button
            [label]="'ADMIN.sharepoint.paths.add' | translate"
            variant="teal"
            [options]="{ iconStart: 'add' }"
            (onClick)="openPathForm(null)" />
        </daf-search-toolbar>

        <div class="table-scroll">
          <daf-data-table #pathsTable [columns]="pathColumns()" [rows]="pathRows()" [config]="pathTableConfig()"
                          (sortChange)="onPathsSortChange($event.key, $event.dir)"
                          (resetClick)="onPathsSortChange('', null)">
            <ng-template dafCell="isoCode" let-row>
              <span class="spa-pays">
                @if (paysFlag(row['_source'].paysId); as flag) { <span [class]="flag"></span> }
                {{ row['isoCode'] }}
              </span>
            </ng-template>
            <ng-template dafCell="pathTemplate" let-row>
              <code class="spa-path">{{ row['pathTemplate'] }}</code>
              @if (row['_source'].problems.length) {
                <div class="spa-problems">
                  @for (p of row['_source'].problems; track p) {
                    <span class="spa-problem">{{ p | translate }}</span>
                  }
                </div>
              }
            </ng-template>
            <ng-template dafCell="_actions" let-row>
              <rh-row-actions [actions]="pathRowActions()" [row]="row" />
            </ng-template>
          </daf-data-table>
        </div>

        @if (pathsTotalPages() > 1) {
          <div class="spa-pagination">
            <daf-pagination
              [currentPage]="pathsCurrentPage()"
              [totalPages]="pathsTotalPages()"
              [totalElements]="filteredLocations().length"
              [config]="paginationConfig"
              (pageChange)="onPathsPageChange($event)" />
          </div>
        }

        <!-- Candidate CVs → SharePoint (V166): how many CVs are still on the server disk only,
             and a manual catch-up — the same pass runs every night at 03:00. Polled every 3 s
             while it runs. -->
        @if (cvSync(); as s) {
          <div class="spa-sync spa-sync--cv">
            <div class="spa-sync-text">
              <strong class="spa-sync-title">{{ 'ADMIN.sharepoint.cvSync.title' | translate }}</strong>
              @if (cvNeedsMigration()) {
                <span class="spa-problem">{{ 'ADMIN.sharepoint.cvSync.needsMigration' | translate }}</span>
              } @else if (s.pending) {
                <span class="spa-detail">{{ 'ADMIN.sharepoint.cvSync.pending' | translate:{ count: s.pending } }}</span>
              } @else {
                <span class="spa-detail">{{ 'ADMIN.sharepoint.cvSync.allDone' | translate }}</span>
              }
              @if (!s.running && s.finishedAt) {
                <span class="spa-detail">{{ 'ADMIN.sharepoint.cvSync.last' | translate:{ date: formatRunDate(s.finishedAt) } }}</span>
              }
            </div>
            <daf-button
              [label]="(s.running ? 'ADMIN.sharepoint.cvSync.running' : 'ADMIN.sharepoint.cvSync.run') | translate"
              variant="teal"
              [options]="{ iconStart: 'cloud_upload', disabled: s.running || cvNeedsMigration(), loading: s.running }"
              (onClick)="startCvSync()" />
          </div>

          @if (s.total !== null) {
            @if (s.running) {
              <div class="spa-progress" role="status" aria-live="polite">
                <span class="spa-sync-title">{{ 'ADMIN.sharepoint.cvSync.progress' | translate:{ done: s.processed, total: s.total } }}</span>
                <div class="spa-bar"><div class="spa-bar-fill" [style.width.%]="cvPercent()"></div></div>
              </div>
            }
            @if (s.fatalError) {
              <div class="spa-outcome spa-outcome--FAILED">
                <span class="material-symbols-outlined">error</span>
                <div class="spa-sync-text"><span>{{ s.fatalError }}</span></div>
              </div>
            }
            <div class="spa-tally">
              <div class="spa-tally-item"><span class="spa-detail">{{ 'ADMIN.sharepoint.cvSync.copied' | translate }}</span><strong class="spa-tally-count">{{ s.copied }}</strong></div>
              <div class="spa-tally-item"><span class="spa-detail">{{ 'ADMIN.sharepoint.cvSync.noFile' | translate }}</span><strong class="spa-tally-count">{{ s.noFile }}</strong></div>
              <div class="spa-tally-item"><span class="spa-detail">{{ 'ADMIN.sharepoint.cvSync.noPath' | translate }}</span><strong class="spa-tally-count">{{ s.noPath }}</strong></div>
              <div class="spa-tally-item">
                <span [class]="s.failed ? 'spa-problem' : 'spa-detail'">{{ 'ADMIN.sharepoint.cvSync.failed' | translate }}</span>
                <strong class="spa-tally-count">{{ s.failed }}</strong>
              </div>
            </div>
          }
        }
      }

      <!-- ══ Panel 1b: documents required for a complete dossier (V121) ═══════
           RH's checklist, per country. Drives the « Documents manquants » card, the
           per-employee documents bar and the nightly SharePoint → dossier sync, which reads
           each required type from the folder configured for it in « Chemins ». -->
      @if (panel() === 'required') {
        <div class="spa-panel-head">
          <p class="spa-panel-hint">{{ 'ADMIN.sharepoint.required.hint' | translate }}</p>
        </div>

        <!-- Manual run of the nightly sync. Runs in the background (minutes of Graph calls,
             past any proxy timeout), polled every 3 s: a progress bar while it runs, a clear
             outcome (succès / terminé avec erreurs / échec / interrompue) once it ends. -->
        <div class="spa-sync" data-guide="sharepoint-sync">
          <div class="spa-sync-text">
            <strong class="spa-sync-title">{{ 'ADMIN.sharepoint.sync.title' | translate }}</strong>
            @if (syncRunning()) {
              <span class="spa-detail">{{ 'ADMIN.sharepoint.sync.running' | translate }}</span>
            } @else if (syncLastRun(); as r) {
              <span class="spa-detail">
                {{ 'ADMIN.sharepoint.sync.last' | translate:{ date: formatRunDate(r.finishedAt ?? r.startedAt) } }}
              </span>
            } @else {
              <span class="spa-detail">{{ 'ADMIN.sharepoint.sync.never' | translate }}</span>
            }
          </div>
          <daf-button
            [label]="(syncRunning() ? 'ADMIN.sharepoint.sync.running' : 'ADMIN.sharepoint.sync.run') | translate"
            variant="teal"
            [options]="{ iconStart: 'sync', disabled: syncRunning(), loading: syncRunning() }"
            (onClick)="startSync()" />
        </div>

        @if (syncRunning()) {
          <!-- ── In flight ── -->
          <div class="spa-progress" role="status" aria-live="polite">
            @if (syncProgress(); as p) {
              <div class="spa-progress-head">
                <span class="spa-sync-title">
                  @if (p.total) {
                    {{ 'ADMIN.sharepoint.sync.progress' | translate:{ done: p.done, total: p.total } }}
                  } @else {
                    {{ 'ADMIN.sharepoint.sync.preparing' | translate }}
                  }
                </span>
                <span class="spa-detail">{{ syncPercent() }} % · {{ syncElapsed() }}</span>
              </div>
              <div class="spa-bar"><div class="spa-bar-fill" [style.width.%]="syncPercent()"></div></div>
              @if (p.current) {
                <span class="spa-detail">{{ 'ADMIN.sharepoint.sync.current' | translate:{ name: p.current } }}</span>
              }
              <div class="spa-tally spa-tally--flat">
                <div class="spa-tally-item"><span class="spa-detail">{{ 'ADMIN.sharepoint.sync.listed' | translate }}</span><strong class="spa-tally-count">{{ p.foldersListed }}</strong></div>
                <div class="spa-tally-item"><span class="spa-detail">{{ 'ADMIN.sharepoint.sync.imported' | translate }}</span><strong class="spa-tally-count">{{ p.imported }}</strong></div>
                <div class="spa-tally-item"><span class="spa-detail">{{ 'ADMIN.sharepoint.sync.restored' | translate }}</span><strong class="spa-tally-count">{{ p.restored }}</strong></div>
                <div class="spa-tally-item"><span class="spa-detail">{{ 'ADMIN.sharepoint.sync.removed' | translate }}</span><strong class="spa-tally-count">{{ p.removed }}</strong></div>
                <div class="spa-tally-item"><span class="spa-detail">{{ 'ADMIN.sharepoint.sync.unreadable' | translate }}</span><strong class="spa-tally-count">{{ p.foldersUnreadable }}</strong></div>
                <div class="spa-tally-item"><span class="spa-detail">{{ 'ADMIN.sharepoint.sync.ambiguous' | translate }}</span><strong class="spa-tally-count">{{ p.foldersAmbiguous }}</strong></div>
                @if (p.failed) {
                  <div class="spa-tally-item"><span class="spa-problem">{{ 'ADMIN.sharepoint.sync.failed' | translate }}</span><strong class="spa-tally-count">{{ p.failed }}</strong></div>
                }
              </div>
            } @else {
              <span class="spa-detail">{{ 'ADMIN.sharepoint.sync.preparing' | translate }}</span>
              <div class="spa-bar"><div class="spa-bar-fill spa-bar-fill--busy"></div></div>
            }
          </div>
        } @else if (syncLastRun(); as r) {
          <!-- ── Outcome of the last run ── -->
          <div [class]="'spa-outcome spa-outcome--' + outcomeOf(r)">
            <span class="material-symbols-outlined">{{ outcomeIcon(outcomeOf(r)) }}</span>
            <div class="spa-sync-text">
              <strong>{{ ('ADMIN.sharepoint.sync.outcome.' + outcomeOf(r)) | translate }}</strong>
              @if (r.lastError) { <span>{{ cleanError(r.lastError) }}</span> }
            </div>
          </div>
          <div class="spa-tally">
            <div class="spa-tally-item"><span class="spa-detail">{{ 'ADMIN.sharepoint.sync.profiles' | translate }}</span><strong class="spa-tally-count">{{ r.profilesScanned }}</strong></div>
            <!-- Folders actually read: without it "0 importés" cannot tell "read, nothing new"
                 from "nothing was read at all". -->
            <div class="spa-tally-item"><span class="spa-detail">{{ 'ADMIN.sharepoint.sync.listed' | translate }}</span><strong class="spa-tally-count">{{ r.foldersListed }}</strong></div>
            <div class="spa-tally-item"><span class="spa-detail">{{ 'ADMIN.sharepoint.sync.imported' | translate }}</span><strong class="spa-tally-count">{{ r.imported }}</strong></div>
            <div class="spa-tally-item"><span class="spa-detail">{{ 'ADMIN.sharepoint.sync.restored' | translate }}</span><strong class="spa-tally-count">{{ r.restored }}</strong></div>
            <div class="spa-tally-item"><span class="spa-detail">{{ 'ADMIN.sharepoint.sync.removed' | translate }}</span><strong class="spa-tally-count">{{ r.removed }}</strong></div>
            <div class="spa-tally-item"><span class="spa-detail">{{ 'ADMIN.sharepoint.sync.unreadable' | translate }}</span><strong class="spa-tally-count">{{ r.foldersUnreadable }}</strong></div>
            <div class="spa-tally-item"><span class="spa-detail">{{ 'ADMIN.sharepoint.sync.ambiguous' | translate }}</span><strong class="spa-tally-count">{{ r.foldersAmbiguous }}</strong></div>
          </div>
        }

        <div class="table-scroll" data-guide="sharepoint-required-table">
          <daf-data-table [columns]="requiredColumns()" [rows]="requiredRows()" [config]="requiredTableConfig()">
            <ng-template dafCell="paysId" let-row>
              <span class="spa-pays">
                @if (paysFlag(row['paysId']); as flag) { <span [class]="flag"></span> }
                {{ paysLabel(row['paysId']) }}
              </span>
            </ng-template>
            <ng-template dafCell="required" let-row>
              <daf-toggle
                [checked]="row['_source'].requiredForCompletion"
                [options]="{ disabled: savingRequired() === row['_source'].paysId + '|' + row['_source'].code }"
                (checkedChange)="toggleRequired(row['_source'], $event)" />
            </ng-template>
            <ng-template dafCell="folder" let-row>
              @if (row['_folder']) {
                <code class="spa-path">{{ row['_folder'] }}</code>
                @if (row['_shared']) {
                  <div class="spa-problems">
                    <span class="spa-problem">{{ 'ADMIN.sharepoint.required.sharedFolder' | translate }}</span>
                  </div>
                }
              } @else if (row['_source'].requiredForCompletion) {
                <span class="spa-problem">{{ 'ADMIN.sharepoint.required.noFolder' | translate }}</span>
              } @else {
                <span class="spa-detail">—</span>
              }
            </ng-template>
          </daf-data-table>
        </div>
      }

      <!-- ══ Panel 2: who resolves, who does not ════════════════════════════ -->
      @if (panel() === 'employees') {
        <div class="spa-panel-head">
          <p class="spa-panel-hint">{{ 'ADMIN.sharepoint.employees.hint' | translate }}</p>
          <daf-button
            [label]="(resolving() ? 'ADMIN.sharepoint.employees.resolving'
                                  : 'ADMIN.sharepoint.employees.resolveAll') | translate"
            variant="teal"
            [options]="{ iconStart: 'sync', disabled: resolving(), loading: resolving() }"
            (onClick)="resolveAll()" />
        </div>

        <!-- The tally, which is the number an operator actually reads -->
        @if (tally().length) {
          <div class="spa-tally">
            @for (t of tally(); track t.status) {
              <div class="spa-tally-item">
                <daf-badge [label]="('ADMIN.sharepoint.status.' + t.status) | translate"
                           [options]="{ variant: variantFor(t.status), size: 'sm' }" />
                <strong class="spa-tally-count">{{ t.count }}</strong>
              </div>
            }
          </div>
        }

        <daf-search-toolbar class="spa-toolbar"
          [placeholder]="'REQUESTS.TABLE.SEARCH' | translate"
          [value]="employeesSearch()"
          [debounce]="200"
          (valueChange)="onEmployeesSearch($event)"
          [filterFields]="employeesFilterFields()"
          [filterConfig]="employeesFilterConfig()"
          (filterApply)="applyEmployeesFilters($event)"
          [table]="employeesTable" />

        <div class="table-scroll" data-guide="sharepoint-employees-table">
          <daf-data-table #employeesTable [columns]="employeeColumns()" [rows]="employeeRows()" [config]="employeeTableConfig()"
                          (sortChange)="onEmployeesSortChange($event.key, $event.dir)"
                          (resetClick)="onEmployeesSortChange('', null)">
            <ng-template dafCell="paysId" let-row>
              <span class="spa-pays">
                @if (paysFlag(row['paysId']); as flag) { <span [class]="flag"></span> }
                {{ row['_paysName'] }}
              </span>
            </ng-template>
            <ng-template dafCell="status" let-row>
              @if (row['_source'].status) {
                <daf-badge [label]="('ADMIN.sharepoint.status.' + row['_source'].status) | translate"
                           [options]="{ variant: variantFor(row['_source'].status), size: 'sm' }" />
              } @else {
                <daf-badge [label]="'ADMIN.sharepoint.status.NEVER' | translate"
                           [options]="{ variant: 'neutral', size: 'sm' }" />
              }
            </ng-template>
            <ng-template dafCell="folderSegment" let-row>
              @if (row['_source'].folderSegment) {
                <code class="spa-path">{{ row['_source'].folderSegment }}</code>
                @if (row['_source'].source === 'MANUAL') {
                  <span class="spa-manual">{{ 'ADMIN.sharepoint.employees.manual' | translate }}</span>
                }
              } @else if (row['_source'].lastError) {
                <span class="spa-detail">{{ row['_source'].lastError }}</span>
              } @else {
                <span class="spa-detail">—</span>
              }
            </ng-template>
            <ng-template dafCell="_actions" let-row>
              <rh-row-actions [actions]="employeeRowActions()" [row]="row" />
            </ng-template>
          </daf-data-table>
        </div>

        @if (employeesTotalPages() > 1) {
          <div class="spa-pagination">
            <daf-pagination
              [currentPage]="employeesCurrentPage()"
              [totalPages]="employeesTotalPages()"
              [totalElements]="filteredEmployees().length"
              [config]="paginationConfig"
              (pageChange)="onEmployeesPageChange($event)" />
          </div>
        }
      }

      <!-- ══ Panel 3: diagnosis ═════════════════════════════════════════════ -->
      @if (panel() === 'diagnose') {
        <p class="spa-panel-hint">{{ 'ADMIN.sharepoint.diagnose.hint' | translate }}</p>

        <div class="spa-diag-form" data-guide="sharepoint-diagnose-form">
          <daf-form-field
            [options]="{ label: ('ADMIN.sharepoint.diagnose.profileId' | translate),
                         type: 'number', fullWidth: false }"
            [value]="diagProfileId()"
            (valueChange)="diagProfileId.set($event === null || $event === '' ? null : +$event)" />
          <daf-button [label]="'ADMIN.sharepoint.diagnose.run' | translate"
                      variant="teal"
                      [options]="{ disabled: !diagProfileId() || diagnosing(), loading: diagnosing() }"
                      (onClick)="runDiagnose(false)" />
          <!-- Force exists because a remembered failure is trusted for 24h; after fixing a
               folder in SharePoint, waiting that out is not an acceptable answer. -->
          <daf-button [label]="'ADMIN.sharepoint.diagnose.force' | translate"
                      variant="secondary"
                      [options]="{ disabled: !diagProfileId() || diagnosing() }"
                      (onClick)="runDiagnose(true)" />
        </div>

        @if (diagnosis(); as d) {
          <div class="spa-diag-result">
            <div class="spa-diag-row">
              <span class="spa-diag-key">{{ 'ADMIN.sharepoint.diagnose.status' | translate }}</span>
              <daf-badge [label]="('ADMIN.sharepoint.status.' + d.status) | translate"
                         [options]="{ variant: variantFor(d.status), size: 'sm' }" />
            </div>
            @if (!d.graphConfigured) {
              <div class="spa-warn">{{ 'ADMIN.sharepoint.diagnose.notConfigured' | translate }}</div>
            }
            @if (d.detail) {
              <div class="spa-diag-row">
                <span class="spa-diag-key">{{ 'ADMIN.sharepoint.diagnose.detail' | translate }}</span>
                <span class="spa-detail">{{ d.detail }}</span>
              </div>
            }
            @if (d.employeeFolder) {
              <div class="spa-diag-row">
                <span class="spa-diag-key">{{ 'ADMIN.sharepoint.diagnose.folder' | translate }}</span>
                <code class="spa-path">{{ d.employeeFolder }}</code>
              </div>
            }
            @if (d.basePath) {
              <div class="spa-diag-row">
                <span class="spa-diag-key">{{ 'ADMIN.sharepoint.diagnose.path' | translate }}</span>
                <code class="spa-path">{{ d.basePath }}</code>
              </div>
            }
            @if (d.years.length) {
              <div class="spa-diag-row">
                <span class="spa-diag-key">{{ 'ADMIN.sharepoint.diagnose.years' | translate }}</span>
                <span class="spa-detail">{{ d.years.join(', ') }}</span>
              </div>
            }
            <!-- Files matter: a FOUND folder holding nothing looks identical to a resolution
                 failure from the employee's side of the app. -->
            <div class="spa-diag-row">
              <span class="spa-diag-key">{{ 'ADMIN.sharepoint.diagnose.files' | translate }}</span>
              @if (d.files.length) {
                <ul class="spa-files">
                  @for (f of d.files; track f) { <li><code class="spa-path">{{ f }}</code></li> }
                </ul>
              } @else {
                <span class="spa-detail">{{ 'ADMIN.sharepoint.diagnose.noFiles' | translate }}</span>
              }
            </div>
          </div>
        }
      }

      <!-- ══ Path form. Projected into the real daf-modal-host via ModalService, same
           convention as the other admin catalog pages. ═══════════════════════════ -->
      <ng-template #pathFormTpl>
        <div class="spa-form">
          <!-- Plusieurs pays affichés : on choisit le pays du chemin parmi eux (figé en modification). -->
          @if (multiPays()) {
            <daf-select
              [options]="paysOptions()"
              [selected]="formPaysId() != null ? [formPaysId()!.toString()] : []"
              [config]="{ label: ('ADMIN.multiPays.paysLabel' | translate), hint: ('ADMIN.multiPays.paysHint' | translate),
                          disabled: !!editingPath(), searchable: true, fullWidth: true }"
              (selectedChange)="onFormPaysChange($event.at(0) ?? null)" />
          } @else {
            <daf-form-field
              [options]="{ label: ('ADMIN.sharepoint.paths.paysId' | translate), type: 'number',
                           disabled: !!editingPath(), fullWidth: true }"
              [value]="formPaysId()"
              (valueChange)="onFormPaysChange($event)" />
          }

          <daf-select
            [options]="formKindOptions()"
            [config]="{ label: ('ADMIN.sharepoint.kindLabel' | translate),
                        disabled: !!editingPath(), fullWidth: true }"
            [selected]="[formKind()]"
            (selectedChange)="formKind.set($event[0])" />

          <div class="spa-form-path">
            <daf-form-field
              [options]="{ label: ('ADMIN.sharepoint.paths.template' | translate),
                           hint: pathHint(), fullWidth: true }"
              [value]="formTemplate()"
              (valueChange)="formTemplate.set($any($event) ?? '')" />
            <daf-button [label]="'ADMIN.sharepoint.paths.browse' | translate"
                        variant="secondary" [options]="{ iconStart: 'folder_open' }"
                        (onClick)="showPicker.set(true)" />
          </div>

          <!-- Tokens inserted as chips: they are literal placeholders, not free text, and
               mistyping one is the difference between a working path and every employee
               resolving to the same folder. -->
          <div class="spa-tokens">
            <span class="spa-tokens-label">{{ 'ADMIN.sharepoint.paths.tokens' | translate }}</span>
            <button type="button" class="spa-token" (click)="appendToken('{employeeFolder}')">
              {{ '{employeeFolder}' }}
            </button>
            @if (selectedKindYearScoped()) {
              <button type="button" class="spa-token" (click)="appendToken('{year}')">
                {{ '{year}' }}
              </button>
            }
          </div>

          @if (formProblems().length) {
            <div class="spa-problems">
              @for (p of formProblems(); track p) {
                <span class="spa-problem">{{ p | translate }}</span>
              }
            </div>
          }
        </div>
        <div class="spa-form-footer">
          <daf-button [label]="'ADMIN.sharepoint.cancel' | translate"
                      variant="secondary" (onClick)="closePathForm()" />
          <daf-button [label]="'ADMIN.sharepoint.save' | translate"
                      variant="teal"
                      [options]="{ disabled: !canSavePath() || savingPath(), loading: savingPath() }"
                      (onClick)="savePath()" />
        </div>
      </ng-template>

      <!-- ══ Manual override form ═══════════════════════════════════════════ -->
      <ng-template #pinFormTpl>
        <p class="spa-pin-who">{{ pinTarget()?.fullName }}</p>
        <p class="spa-panel-hint">{{ 'ADMIN.sharepoint.pin.hint' | translate }}</p>
        <daf-form-field
          [options]="{ label: ('ADMIN.sharepoint.pin.segment' | translate),
                       hint: ('ADMIN.sharepoint.pin.segmentHint' | translate), fullWidth: true }"
          [value]="pinSegment()"
          (valueChange)="pinSegment.set($any($event) ?? '')" />
        @if (pinProblem()) {
          <p class="spa-problem">{{ pinProblem()! | translate }}</p>
        }
        <div class="spa-form-footer">
          <daf-button [label]="'ADMIN.sharepoint.cancel' | translate"
                      variant="secondary" (onClick)="closePinForm()" />
          <daf-button [label]="'ADMIN.sharepoint.save' | translate"
                      variant="teal"
                      [options]="{ disabled: !pinSegment().trim() || pinning(), loading: pinning() }"
                      (onClick)="savePin()" />
        </div>
      </ng-template>

      <app-folder-picker
        [visible]="showPicker()"
        [startPath]="formTemplate()"
        (choose)="onPickedFolder($event)"
        (cancel)="showPicker.set(false)" />
    </div>
  `,
  styles: [`
    .spa-wrap { width:100% }
    .spa-header { display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:16px;margin-bottom:16px }
    .spa-title { font-size:var(--text-headline-md);font-weight:600;color:var(--color-on-surface);margin:0 }
    .spa-sub   { font-size:var(--text-body-sm);color:var(--color-on-surface-variant);margin:3px 0 0;max-width:62ch }
    .spa-kind  { min-width:220px }

    .spa-tabs { margin-bottom:16px }
    .spa-toolbar { display:block;margin-bottom:14px }

    .spa-panel-head { display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px }
    .spa-panel-hint { font-size:var(--text-body-sm);color:var(--color-on-surface-variant);margin:0;max-width:70ch }

    .spa-tally { display:flex;flex-wrap:wrap;gap:14px;margin-bottom:14px;padding:12px 14px;
                 background:var(--color-surface-container);border-radius:10px }
    .spa-tally-item  { display:flex;align-items:center;gap:7px }
    .spa-tally-count { font-size:var(--text-body-md);color:var(--color-on-surface) }

    .spa-path { font-size:var(--text-body-sm);color:var(--color-on-surface);
                background:var(--color-surface-container);padding:2px 7px;border-radius:6px;word-break:break-all }
    .spa-manual { font-size:var(--text-label-sm);color:var(--color-warning);margin-left:7px;text-transform:uppercase;letter-spacing:.04em }
    .spa-detail { font-size:var(--text-body-sm);color:var(--color-on-surface-variant) }
    .spa-pays { display:inline-flex;align-items:center;gap:6px;font-size:var(--text-body-sm);color:var(--color-on-surface);white-space:nowrap }

    .spa-problems { display:flex;flex-wrap:wrap;gap:6px;margin-top:6px }
    .spa-problem  { font-size:var(--text-body-sm);color:var(--color-danger) }
    .spa-error { background:var(--color-error-container);border-radius:8px;padding:10px 14px;
                 font-size:var(--text-body-sm);color:var(--color-on-error-container);margin-bottom:14px }
    .spa-warn  { background:color-mix(in srgb, var(--color-warning) 14%, transparent);
                 border-radius:8px;padding:9px 13px;font-size:var(--text-body-sm);color:var(--color-warning) }

    .spa-form { display:flex;flex-direction:column;gap:14px }
    .spa-form-path { display:flex;align-items:flex-end;gap:10px }
    .spa-form-path daf-form-field { flex:1 }
    .spa-tokens { display:flex;flex-wrap:wrap;align-items:center;gap:8px }
    .spa-tokens-label { font-size:var(--text-body-sm);color:var(--color-on-surface-variant) }
    .spa-token { background:var(--color-secondary-container);border:0;border-radius:6px;
                 padding:3px 9px;cursor:pointer;font-family:inherit;font-size:var(--text-body-sm);
                 color:var(--color-on-secondary-container) }
    .spa-form-footer { display:flex;justify-content:flex-end;gap:10px;margin-top:16px;
                        padding-top:14px;border-top:1px solid var(--color-outline-variant) }

    .spa-diag-form { display:flex;flex-wrap:wrap;align-items:flex-end;gap:10px;margin-bottom:16px }
    .spa-diag-result { display:flex;flex-direction:column;gap:10px;padding:14px 16px;
                       border:1px solid var(--color-outline-variant);border-radius:10px }
    .spa-diag-row { display:flex;flex-wrap:wrap;align-items:baseline;gap:10px }
    .spa-diag-key { min-width:120px;font-size:var(--text-body-sm);color:var(--color-on-surface-variant) }
    .spa-files { list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px }

    .spa-pin-who { font-size:var(--text-body-md);font-weight:600;color:var(--color-on-surface);margin:0 0 4px }

    .spa-pagination { display:flex;justify-content:flex-end;padding:10px 0 }

    .spa-sync { display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;
                margin-bottom:12px;padding:12px 14px;border:1px solid var(--color-outline-variant);border-radius:10px }
    .spa-sync-text  { display:flex;flex-direction:column;gap:2px }
    .spa-sync-title { font-size:var(--text-body-md);color:var(--color-on-surface) }
    .spa-sync-error { margin-bottom:14px }
    .spa-sync--cv   { margin-top:16px }

    .spa-progress { display:flex;flex-direction:column;gap:8px;margin-bottom:14px;padding:12px 14px;
                    background:var(--color-surface-container);border-radius:10px }
    .spa-progress-head { display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:8px }
    .spa-bar { position:relative;height:8px;border-radius:999px;overflow:hidden;
               background:var(--color-outline-variant) }
    .spa-bar-fill { height:100%;border-radius:999px;background:var(--color-tertiary);transition:width .4s ease }
    .spa-bar-fill--busy { width:30%;position:absolute;animation:spa-busy 1.2s ease-in-out infinite }
    @keyframes spa-busy { 0% { left:-30% } 100% { left:100% } }
    .spa-tally--flat { margin:0;padding:0;background:none }

    .spa-outcome { display:flex;align-items:flex-start;gap:10px;margin-bottom:10px;padding:10px 14px;
                   border-radius:10px;font-size:var(--text-body-sm) }
    .spa-outcome .material-symbols-outlined { font-size:20px }
    .spa-outcome--SUCCESS     { background:color-mix(in srgb, var(--color-success) 14%, transparent); color:var(--color-success) }
    .spa-outcome--PARTIAL     { background:color-mix(in srgb, var(--color-warning) 14%, transparent); color:var(--color-warning) }
    .spa-outcome--INTERRUPTED { background:color-mix(in srgb, var(--color-warning) 14%, transparent); color:var(--color-warning) }
    .spa-outcome--FAILED      { background:var(--color-error-container); color:var(--color-on-error-container) }
    .spa-outcome--RUNNING     { background:var(--color-surface-container); color:var(--color-on-surface) }

    .table-scroll { overflow-x:auto }
  `],
})
export class SharePointAdminComponent implements OnInit {
  private readonly svc = inject(SharePointAdminService);
  private readonly i18n = inject(TranslateService);
  private readonly modal = inject(ModalService);

  /** L'entité que passe /rh/admin (repli quand aucun pays n'est connu). */
  readonly paysId = input<number | null>(null);

  /** Pays affichés : drapeaux cochés, sinon tous ceux du sélecteur (voir `injectAdminViewPays`). */
  private readonly view = injectAdminViewPays(() => this.paysId());
  /** Drapeaux cochés (`undefined` = « Tous les pays ») : filtre des listes lues sur tout le périmètre. */
  private readonly headerPays = injectHeaderPays();
  private readonly countryPicker = inject(CountryPickerService);
  readonly multiPays   = this.view.multi;
  readonly paysLabel   = this.view.label;
  readonly paysFlag    = this.view.flag;
  readonly paysOptions = this.view.options;
  readonly paysNames   = computed(() => this.view.ids().map(id => this.view.label(id)).join(', '));

  paysList(ids: number[]): string {
    return ids.map(id => this.paysLabel(id)).join(', ');
  }

  /** Libellé d'un pays : celui du sélecteur, sinon le code ISO lu avec la ligne. */
  private paysName(paysId: number | null | undefined, iso?: string | null): string {
    if (paysId != null && this.countryPicker.countries().some(c => Number(c.id) === paysId)) {
      return this.paysLabel(paysId);
    }
    return iso || (paysId != null ? '#' + paysId : '—');
  }

  /** Code ISO (majuscules) → pays, pour les employés que le back ne renvoie qu'avec leur ISO. */
  private readonly paysByIso = computed(() => {
    const byIso = new Map<string, number>();
    for (const l of this.locations()) {
      if (l.isoCode) byIso.set(l.isoCode.toUpperCase(), l.paysId);
    }
    for (const c of this.countryPicker.countries()) {
      if (c.code) byIso.set(c.code.toUpperCase(), Number(c.id));
    }
    return byIso;
  });

  paysOfEmployee(e: EmployeeFolderRow): number | null {
    return e.paysIso ? this.paysByIso().get(e.paysIso.toUpperCase()) ?? null : null;
  }

  /**
   * Recharge ce qui se lit pays par pays (types de document, documents requis) à chaque VRAI
   * changement de pays affichés. Chemins et employés sont lus une fois sur tout le périmètre
   * et filtrés ici.
   */
  private loadedKey: string | null = null;
  private readonly followPays = effect(() => {
    const key = this.view.key();
    untracked(() => {
      if (key === this.loadedKey) return;
      // Premier passage : les pages restaurées (`memory`) doivent survivre.
      const first = this.loadedKey === null;
      this.loadedKey = key;
      if (!first) {
        this.pathsCurrentPage.set(0);
        this.employeesCurrentPage.set(0);
        this.error.set(null);
      }
      this.loadKinds();
      this.loadDocTypes();
    });
  });

  /** Panneau « Activité » : chemins et types de document modifiés. */
  readonly activityLogOpen = signal(false);
  readonly activityLogConfig = computed<DrawerConfig>(() => {
    this.i18n.currentLang();
    return {
      title:      this.i18n.instant('ADMIN.sharepoint.ACTIVITY.TITLE'),
      icon:       'history',
      side:       'right',
      width:      '760px',
      closeLabel: this.i18n.instant('ADMIN.sharepoint.ACTIVITY.BUTTON'),
      showToggle: false,
    };
  });
  readonly activityBadges = { CHEMINS: 'primary', TYPES: 'teal', OBLIGATOIRES: 'warning' } as const;
  readonly activityOrder  = ['CHEMINS', 'TYPES', 'OBLIGATOIRES'];
  readonly loadActivity = () => this.svc.activity();

  readonly pathFormTpl = viewChild.required<TemplateRef<unknown>>('pathFormTpl');
  readonly pinFormTpl  = viewChild.required<TemplateRef<unknown>>('pinFormTpl');
  private pathModalRef: ModalRef | null = null;
  private pinModalRef:  ModalRef | null = null;

  readonly panel = signal<Panel>('paths');

  readonly guideSteps = GUIDE_STEPS;

  /** A guide step asks for its panel: switch to it. */
  onGuideTab(id: string): void {
    this.panel.set(id as Panel);
  }

  readonly panelTabs = computed<TabItem[]>(() => [
    { id: 'paths',     label: this.i18n.instant('ADMIN.sharepoint.panel.paths'),     icon: 'folder_open' },
    { id: 'required',  label: this.i18n.instant('ADMIN.sharepoint.panel.required'),  icon: 'checklist' },
    { id: 'employees', label: this.i18n.instant('ADMIN.sharepoint.panel.employees'), icon: 'group' },
    { id: 'diagnose',  label: this.i18n.instant('ADMIN.sharepoint.panel.diagnose'),  icon: 'troubleshoot' },
  ]);

  /** Types des pays affichés (fusionnés par code) : liste de l'en-tête et libellés. */
  readonly kinds    = signal<DocKindInfo[]>([]);
  /** Types du pays choisi dans le formulaire de chemin. */
  readonly formKinds = signal<DocKindInfo[]>([]);
  readonly docKind  = signal('PHOTO');
  readonly error    = signal<string | null>(null);

  /** Same client-side pagination config as the other admin catalog tables. */
  readonly paginationConfig: PaginationConfig = {
    showFirstLast: true,
    showPrevNext:  true,
    maxVisible:    5,
    size:          'sm',
  };

  // Panel 1
  readonly locations    = signal<SharePointLocation[]>([]);
  readonly loadingPaths = signal(false);
  readonly editingPath  = signal<SharePointLocation | null>(null);
  readonly formPaysId   = signal<number | null>(null);
  readonly formKind     = signal('');
  readonly formTemplate = signal('');
  readonly formProblems = signal<string[]>([]);
  readonly savingPath   = signal(false);
  readonly showPicker   = signal(false);
  readonly pathsCurrentPage = signal(0);
  /** Paths-table header sort — applied to the whole list, before paging (`manualSort`). */
  readonly pathsSort = signal<TableSort | null>(null);
  /** Paths toolbar search — filters the whole list, before sort and paging. */
  readonly pathsSearch = signal('');

  // Panel 2
  readonly employees        = signal<EmployeeFolderRow[]>([]);
  readonly loadingEmployees = signal(false);
  readonly resolving        = signal(false);
  readonly pinTarget        = signal<EmployeeFolderRow | null>(null);
  readonly pinSegment       = signal('');
  readonly pinProblem       = signal<string | null>(null);
  readonly pinning          = signal(false);
  readonly employeesCurrentPage = signal(0);
  /** Employees-table header sort — applied to the whole list, before paging (`manualSort`). */
  readonly employeesSort = signal<TableSort | null>(null);
  /** Employees toolbar search — filters the whole list, before sort and paging. */
  readonly employeesSearch = signal('');
  /** Panneau « Filtrer » des employés : statuts cochés ('NEVER' = jamais recherché, vide = tous). */
  readonly employeesStatusFilter = signal<string[]>([]);

  // ── Mémoire de la section ──────────────────────────────────────────────────
  /**
   * Onglet, type de document, recherches, tris et pages gardés tant qu'on reste dans
   * /rh/admin (voir `rememberAdminState`). Ni le dossier du sélecteur ni le diagnostic.
   */
  private readonly memory = rememberAdminState('sharepoint', {
    panel: this.panel, docKind: this.docKind,
    pathsCurrentPage: this.pathsCurrentPage, pathsSort: this.pathsSort, pathsSearch: this.pathsSearch,
    employeesCurrentPage: this.employeesCurrentPage, employeesSort: this.employeesSort,
    employeesSearch: this.employeesSearch, employeesStatusFilter: this.employeesStatusFilter,
  });

  // Panel 3
  readonly diagProfileId = signal<number | null>(null);
  readonly diagnosis     = signal<Diagnosis | null>(null);
  readonly diagnosing    = signal(false);

  // Panel 1b — required documents (V121), every displayed country
  readonly docTypes         = signal<RequiredTypeView[]>([]);
  readonly loadingDocTypes  = signal(false);
  /** `paysId|code` being saved — its toggle is disabled until the server answers. */
  readonly savingRequired   = signal<string | null>(null);

  // SharePoint → dossier sync (manual run + last run summary)
  readonly syncRunning  = signal(false);
  readonly syncLastRun  = signal<DocumentSyncRun | null>(null);
  readonly syncProgress = signal<DocumentSyncProgress | null>(null);
  /** Ticks every poll so the elapsed time moves even when the counts do not. */
  private readonly syncNow = signal(Date.now());

  readonly syncPercent = computed(() => {
    const p = this.syncProgress();
    if (!p || !p.total) return 0;
    return Math.min(100, Math.round((p.done / p.total) * 100));
  });

  readonly syncElapsed = computed(() => {
    const p = this.syncProgress();
    if (!p) return '';
    const s = Math.max(0, Math.round((this.syncNow() - new Date(p.startedAt).getTime()) / 1000));
    return Math.floor(s / 60) + ' min ' + String(s % 60).padStart(2, '0') + ' s';
  });

  /**
   * The server's outcome, or the same rule applied here when it sent none (an rh-service
   * deployed before the field existed) — never an untranslated "outcome.undefined".
   */
  outcomeOf(r: DocumentSyncRun): NonNullable<DocumentSyncRun['outcome']> {
    if (r.outcome) return r.outcome;
    if (!r.finishedAt) return this.syncRunning() ? 'RUNNING' : 'INTERRUPTED';
    if (!r.lastError) return 'SUCCESS';
    return r.lastError.startsWith('[ÉCHEC]') ? 'FAILED' : 'PARTIAL';
  }

  outcomeIcon(outcome: NonNullable<DocumentSyncRun['outcome']>): string {
    return { SUCCESS: 'check_circle', PARTIAL: 'warning', FAILED: 'error',
             INTERRUPTED: 'history_toggle_off', RUNNING: 'sync' }[outcome] ?? 'info';
  }

  /** The server's fatal marker is for the outcome, not for the reader. */
  cleanError(error: string): string {
    return error.replace(/^\[ÉCHEC\]\s*/, '');
  }
  private syncPoll: ReturnType<typeof setInterval> | null = null;
  private readonly destroyRef = inject(DestroyRef);

  // Candidate CVs → SharePoint (V166): catch-up status, polled while a pass runs.
  readonly cvSync = signal<CandidateCvBackfill | null>(null);
  readonly cvNeedsMigration = computed(() => (this.cvSync()?.pending ?? 0) < 0);
  readonly cvPercent = computed(() => {
    const s = this.cvSync();
    if (!s?.total) return 0;
    return Math.min(100, Math.round(((s.processed ?? 0) / s.total) * 100));
  });
  private cvPoll: ReturnType<typeof setInterval> | null = null;

  ngOnInit(): void {
    // Types de document et documents requis : chargés par `followPays`.
    this.loadLocations();
    this.loadEmployees();
    this.loadSyncStatus();
    this.loadCvSyncStatus();
    this.destroyRef.onDestroy(() => { this.stopSyncPoll(); this.stopCvPoll(); });
  }

  // ── Candidate CVs → SharePoint (V166) ─────────────────────────────────────

  startCvSync(): void {
    const s = this.cvSync();
    if (s) this.cvSync.set({ ...s, running: true });
    this.svc.startCandidateCvBackfill().subscribe({
      // 409 = a pass is already going (nightly or another admin): follow it.
      next:  () => this.startCvPoll(),
      error: err => err?.status === 409 ? this.startCvPoll() : (this.loadCvSyncStatus(), this.fail('ADMIN.sharepoint.cvSync.error')),
    });
  }

  private loadCvSyncStatus(): void {
    this.svc.candidateCvBackfillStatus().subscribe({
      next: s => {
        this.cvSync.set(s);
        if (s.running) this.startCvPoll(); else this.stopCvPoll();
      },
      // An rh-service without the endpoint: the block stays hidden.
      error: () => this.stopCvPoll(),
    });
  }

  private startCvPoll(): void {
    if (this.cvPoll) return;
    this.cvPoll = setInterval(() => this.loadCvSyncStatus(), 3000);
  }

  private stopCvPoll(): void {
    if (this.cvPoll) { clearInterval(this.cvPoll); this.cvPoll = null; }
  }

  // ── SharePoint → dossier sync ─────────────────────────────────────────────

  startSync(): void {
    this.syncRunning.set(true);
    this.svc.startDocumentSync().subscribe({
      // 409 = already running (nightly or another admin): follow that run instead.
      next:  () => this.startSyncPoll(),
      error: err => err?.status === 409 ? this.startSyncPoll() : (this.syncRunning.set(false), this.fail('ADMIN.sharepoint.sync.error')),
    });
  }

  private loadSyncStatus(): void {
    this.svc.documentSyncStatus().subscribe({
      next: s => {
        this.syncLastRun.set(s.lastRun);
        this.syncRunning.set(s.running);
        this.syncProgress.set(s.progress);
        this.syncNow.set(Date.now());
        if (s.running) this.startSyncPoll(); else this.stopSyncPoll();
      },
      error: () => this.stopSyncPoll(),
    });
  }

  private startSyncPoll(): void {
    if (this.syncPoll) return;
    this.syncPoll = setInterval(() => this.loadSyncStatus(), 3000);
  }

  private stopSyncPoll(): void {
    if (this.syncPoll) { clearInterval(this.syncPoll); this.syncPoll = null; }
  }

  formatRunDate(iso: string | null): string {
    if (!iso) return '—';
    return new Date(iso).toLocaleString(this.i18n.currentLang() === 'en' ? 'en-GB' : 'fr-FR',
      { dateStyle: 'short', timeStyle: 'short' });
  }

  // ── Panel 1b: required documents ──────────────────────────────────────────

  /** Jeton du dernier chargement des documents requis : une réponse d'une ancienne sélection est ignorée. */
  private docTypesSeq = 0;

  /**
   * Un appel par pays affiché, fusionnés et rangés par pays (ordre des drapeaux). Chaque type
   * garde le pays de l'appel qui l'a lu. Un pays refusé ne bloque pas les autres.
   */
  private loadDocTypes(): void {
    const ids = this.view.ids();
    const seq = ++this.docTypesSeq;
    const failed: number[] = [];
    if (!ids.length) { this.docTypes.set([]); return; }
    this.loadingDocTypes.set(true);
    loadPerPays(ids, p => this.svc.listDocumentTypes(p).pipe(
      map(rows => (rows ?? []).map(r => ({ ...r, paysId: p }) as RequiredTypeView)),
      tap({ error: () => failed.push(p) }),
    )).subscribe(({ items, allFailed }) => {
      if (seq !== this.docTypesSeq) return;
      this.docTypes.set([...items].sort((a, b) => this.view.rank(a.paysId) - this.view.rank(b.paysId)));
      this.loadingDocTypes.set(false);
      if (allFailed) {
        this.fail('ADMIN.sharepoint.errors.load');
      } else if (failed.length) {
        this.error.set(this.i18n.instant('ADMIN.multiPays.loadErrorPays', { pays: this.paysList(failed) }));
      }
    });
  }

  /** Folder configured for a type in this country, as the sync will read it. */
  private folderFor(paysId: number, code: string): string | null {
    const l = this.locations().find(x => x.paysId === paysId && x.docKind === code
                                          && x.active && !x.problems.length);
    return l?.pathTemplate ?? null;
  }

  readonly requiredColumns = computed<TableColumn[]>(() => [
    { key: 'required', label: this.i18n.instant('ADMIN.sharepoint.required.colRequired'), width: '110px', type: 'custom' },
    ...(this.multiPays()
      ? [{ key: 'paysId', label: this.i18n.instant('ADMIN.multiPays.colPays'), width: '150px', type: 'custom' } as TableColumn]
      : []),
    { key: 'label',    label: this.i18n.instant('ADMIN.sharepoint.kindLabel'),            width: '220px' },
    { key: 'code',     label: this.i18n.instant('ADMIN.sharepoint.required.colCode'),     width: '170px' },
    { key: 'folder',   label: this.i18n.instant('ADMIN.sharepoint.required.colFolder'),   type: 'custom' },
  ]);

  readonly requiredRows = computed<TableRow[]>(() => {
    const active = this.docTypes().filter(t => t.active);
    // Two REQUIRED types on one folder (same country): the sync cannot tell which a file is, and skips it.
    const requiredFolders = new Map<string, number>();
    for (const t of active) {
      const f = t.requiredForCompletion ? this.folderFor(t.paysId, t.code) : null;
      if (f) {
        const k = t.paysId + '|' + f.toLowerCase();
        requiredFolders.set(k, (requiredFolders.get(k) ?? 0) + 1);
      }
    }
    return active.map(t => {
      const folder = this.folderFor(t.paysId, t.code);
      return {
        id: t.id,
        paysId: t.paysId,
        label: t.labelFr,
        code: t.code,
        _folder: folder,
        _shared: !!folder && t.requiredForCompletion
          && (requiredFolders.get(t.paysId + '|' + folder.toLowerCase()) ?? 0) > 1,
        _source: t,
      };
    });
  });

  readonly requiredTableConfig = computed<TableConfig>(() => ({
    showHeader:   false,
    hoverable:    false,
    loading:      this.loadingDocTypes(),
    emptyMessage: this.i18n.instant(!this.view.ids().length
      ? 'ADMIN.sharepoint.required.pickCountry' : 'ADMIN.sharepoint.required.empty'),
    rowId: (row: TableRow) => (row['_source'] as RequiredTypeView).id,
  }));

  /** Toujours le pays DE LA LIGNE. */
  toggleRequired(t: RequiredTypeView, required: boolean): void {
    const paysId = t.paysId;
    if (required === t.requiredForCompletion) return;
    this.savingRequired.set(paysId + '|' + t.code);
    this.svc.setRequired(paysId, t.code, required).subscribe({
      next: () => {
        this.savingRequired.set(null);
        this.docTypes.update(rows => rows.map(r => r.paysId === paysId && r.code === t.code
          ? { ...r, requiredForCompletion: required } : r));
      },
      error: err => {
        this.savingRequired.set(null);
        if (err?.status === 409) {
          // The database's own words: "Invalid column name 'required_for_completion'" means
          // V121 is missing from THIS server's database; anything else is a different problem.
          const cause = err?.error?.message as string | undefined;
          this.error.set(this.i18n.instant('ADMIN.sharepoint.required.needsMigration')
            + (cause ? ' — ' + cause : ''));
        } else {
          this.fail('ADMIN.sharepoint.errors.save');
        }
        this.loadDocTypes();   // put the toggle back where the server has it
      },
    });
  }

  /**
   * The country changed in the path form.
   *
   * Reloads the form's kinds, because document types belong to a country: keeping the previous
   * country's list would offer a type this one does not have, and the save would then be
   * rejected as an unknown kind with no clue why.
   */
  protected onFormPaysChange(value: string | number | null): void {
    this.formPaysId.set(value === null || value === '' ? null : +value);
    this.loadFormKinds();
  }

  /** Jeton du dernier chargement des types (en-tête / formulaire). */
  private kindsSeq = 0;
  private formKindsSeq = 0;

  /**
   * Loads the configurable kinds of the displayed countries (header dropdown, labels).
   *
   * Document types are per-country ({@code document_types}, V87): one call per displayed
   * country, merged by code (the first country in flag order gives the label). Without any
   * country the endpoint returns only the three built-in kinds.
   */
  private loadKinds(): void {
    const ids = this.view.ids();
    const seq = ++this.kindsSeq;
    const source = ids.length
      ? loadPerPays(ids, p => this.svc.kinds(p)).pipe(map(r => ({ items: r.items, allFailed: r.allFailed })))
      : this.svc.kinds().pipe(map(items => ({ items, allFailed: false })));
    source.subscribe({
      next: ({ items, allFailed }) => {
        if (seq !== this.kindsSeq) return;
        if (allFailed) { this.fail('ADMIN.sharepoint.errors.load'); return; }
        const seen = new Set<string>();
        const k = items.filter(x => !seen.has(x.code) && !!seen.add(x.code));
        this.kinds.set(k);
        if (k.length && !k.some(x => x.code === this.docKind())) {
          // Le type affiché n'existe dans aucun des pays : on prend le premier et on relit les employés.
          this.docKind.set(k[0].code);
          this.diagnosis.set(null);
          this.loadEmployees();
        }
      },
      error: () => this.fail('ADMIN.sharepoint.errors.load'),
    });
  }

  /** Types proposés dans le formulaire de chemin : ceux du pays du formulaire seulement. */
  private loadFormKinds(): void {
    const paysId = this.formPaysId();
    const seq = ++this.formKindsSeq;
    this.svc.kinds(paysId ?? undefined).subscribe({
      next: k => {
        if (seq !== this.formKindsSeq) return;
        this.formKinds.set(k);
        if (!this.editingPath() && k.length && !k.some(x => x.code === this.formKind())) {
          this.formKind.set(k[0].code);
        }
      },
      error: () => this.fail('ADMIN.sharepoint.errors.load'),
    });
  }

  // ── Shared ────────────────────────────────────────────────────────────────

  /**
   * A readable name for any kind code, built-in or document type.
   *
   * ONE resolver, used by the dropdown AND the paths table. The table used to call
   * `instant('ADMIN.sharepoint.kind.' + code)` directly, which is only correct for the three
   * built-in kinds — every document type (CONTRAT, JUSTIFICATIF_ABSENCE, …) has no i18n entry
   * and so rendered as the raw key `ADMIN.sharepoint.kind.CONTRAT` in the Chemins list.
   *
   * Document types are deliberately NOT translated here: their labels live in
   * `document_types.label_fr` / `label_en`, which is the whole point of putting labels in the
   * table — a type added this afternoon has to be readable without an i18n release.
   *
   * A built-in whose key is somehow absent falls back to its code rather than to the key:
   * `PAYSLIP` is poor, `ADMIN.sharepoint.kind.PAYSLIP` is broken.
   */
  kindLabel(code: string | null | undefined): string {
    if (!code) return '—';
    // A person's root folder (interns, candidate CVs): the server's label is French only.
    if (PERSON_FOLDER_KINDS.includes(code)) return this.i18n.instant('ADMIN.sharepoint.kind.' + code);
    const known = this.kinds().find(k => k.code === code) ?? this.formKinds().find(k => k.code === code);
    if (known && !known.builtIn) return known.label;

    const key = 'ADMIN.sharepoint.kind.' + code;
    const label = this.i18n.instant(key);
    if (label !== key) return label;
    // Not in `kinds()` either — a path pointing at a type that has since been removed.
    // Its own label is gone with it, so the code is all there is to show.
    return known?.label || code;
  }

  /** Header picker = the employee table's kind: no employee is filed under a person-folder kind. */
  readonly kindOptions = computed<SelectOption[]>(() =>
    this.kinds().filter(k => !PERSON_FOLDER_KINDS.includes(k.code))
      .map(k => ({ value: k.code, label: this.kindLabel(k.code) })));

  readonly formKindOptions = computed<SelectOption[]>(() =>
    this.formKinds().map(k => ({ value: k.code, label: this.kindLabel(k.code) })));

  readonly selectedKindYearScoped = computed(() =>
    this.formKinds().find(k => k.code === this.formKind())?.yearScoped ?? false);

  variantFor(status: SharePointStatus): BadgeVariant {
    return STATUS_VARIANTS[status] ?? 'neutral';
  }

  onKindChange(selected: string[]): void {
    const next = selected[0];
    if (!next || next === this.docKind()) return;
    this.docKind.set(next);
    this.diagnosis.set(null);
    this.employeesCurrentPage.set(0);
    this.loadEmployees();
  }

  private fail(key: string): void {
    this.error.set(this.i18n.instant(key));
  }

  // ── Panel 1: paths ────────────────────────────────────────────────────────

  private loadLocations(): void {
    this.loadingPaths.set(true);
    this.svc.listLocations().subscribe({
      next: rows => {
        this.locations.set(rows); this.loadingPaths.set(false);
        // Page restaurée (ou après une suppression) au-delà de la liste → dernière page existante.
        if (this.pathsCurrentPage() > this.pathsTotalPages() - 1) this.pathsCurrentPage.set(this.pathsTotalPages() - 1);
      },
      error: () => { this.loadingPaths.set(false); this.fail('ADMIN.sharepoint.errors.load'); },
    });
  }

  readonly pathColumns = computed<TableColumn[]>(() => [
    { key: 'isoCode',      label: this.i18n.instant('ADMIN.sharepoint.paths.country'), width: '150px', sortable: true, type: 'custom' },
    { key: 'docKind',      label: this.i18n.instant('ADMIN.sharepoint.kindLabel'),     width: '190px', sortable: true },
    { key: 'pathTemplate', label: this.i18n.instant('ADMIN.sharepoint.paths.template'), sortable: true },
    rowMenuColumn(),
  ]);

  /** Actions de ligne des chemins, regroupées dans le menu ⋮ de la colonne `_actions`. */
  readonly pathRowActions = computed<TableAction[]>(() => {
    this.i18n.currentLang();
    return [
      {
        id: 'edit', icon: 'edit',
        tooltip: this.i18n.instant('ADMIN.sharepoint.paths.edit'),
        onClick: (row: TableRow) => this.openPathForm(row['_source'] as SharePointLocation),
      },
      {
        id: 'delete', icon: 'delete', variant: 'danger',
        tooltip: this.i18n.instant('ADMIN.sharepoint.paths.delete'),
        onClick: (row: TableRow) => this.deletePath(row['_source'] as SharePointLocation),
      },
    ];
  });

  readonly pathTableConfig = computed<TableConfig>(() => {
    const t = (k: string) => this.i18n.instant(k);
    // A seed read once by the table — tracking it would rebuild the config on every header click.
    const sort = untracked(this.pathsSort);
    return {
    showHeader: false,
    hoverable:    true,
    loading:      this.loadingPaths(),
    emptyMessage: this.i18n.instant('ADMIN.sharepoint.paths.empty'),
    // Stable row identity: row heights are keyed by it, not by render index.
    rowId: (row: TableRow) => (row['_source'] as SharePointLocation).id,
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

  /** Paths header click (or reset): a new order makes the current page meaningless. */
  onPathsSortChange(key: string, dir: SortDirection): void {
    this.pathsSort.set(toTableSort(key, dir));
    this.pathsCurrentPage.set(0);
  }

  /** New search → back to the first page (otherwise it can land on an empty one). */
  onPathsSearch(value: string): void {
    if (value === this.pathsSearch()) return;   // daf-search-toolbar re-emits on blur
    this.pathsSearch.set(value);
    this.pathsCurrentPage.set(0);
  }

  /**
   * Chemins des pays affichés : le back renvoie tout le périmètre ; avec des drapeaux cochés on
   * ne garde que ces pays, rangés dans l'ordre des drapeaux (ordre du back gardé dans chaque pays).
   */
  readonly visibleLocations = computed(() => {
    const pays = this.headerPays();
    return this.locations()
      .filter(l => inHeaderPays(pays, l.paysId))
      .map((l, i) => ({ l, i }))
      .sort((a, b) => (this.view.rank(a.l.paysId) - this.view.rank(b.l.paysId)) || (a.i - b.i))
      .map(x => x.l);
  });

  /** Searches what the cells show: country (ISO and label), document type label, template, problems. */
  readonly filteredLocations = computed(() => {
    this.i18n.currentLang();
    return searchRows(this.visibleLocations(), this.pathsSearch(), l => [
      l.isoCode, this.paysName(l.paysId, l.isoCode), this.kindLabel(l.docKind), l.pathTemplate,
      ...l.problems.map(p => this.i18n.instant(p)),
    ]);
  });

  /** Tri : PATH_SORT, le pays par son libellé. */
  private readonly pathSortAccessors: typeof PATH_SORT = {
    ...PATH_SORT,
    isoCode: l => this.paysName(l.paysId, l.isoCode) || null,
  };

  readonly pathsTotalPages = computed(() =>
    Math.max(1, Math.ceil(this.filteredLocations().length / PAGE_SIZE)));

  onPathsPageChange(page: number): void {
    this.pathsCurrentPage.set(page);
  }

  private readonly pagedLocations = computed(() => {
    const start = this.pathsCurrentPage() * PAGE_SIZE;
    return sortByColumn(this.filteredLocations(), this.pathsSort(), this.pathSortAccessors).slice(start, start + PAGE_SIZE);
  });

  readonly pathRows = computed<TableRow[]>(() =>
    this.pagedLocations().map(l => ({
      isoCode: this.paysName(l.paysId, l.isoCode),
      docKind: this.kindLabel(l.docKind),
      pathTemplate: l.pathTemplate,
      _source: l,
    })));

  readonly pathHint = computed(() =>
    this.i18n.instant('ADMIN.sharepoint.paths.templateHint'));

  readonly canSavePath = computed(() =>
    !!this.formPaysId() && !!this.formKind() && !!this.formTemplate().trim());

  openPathForm(existing: SharePointLocation | null): void {
    this.editingPath.set(existing);
    this.formProblems.set([]);
    // Modification : le pays DE LA LIGNE ; création : le pays principal des pays affichés.
    this.formPaysId.set(existing?.paysId ?? this.view.main() ?? null);
    this.formKind.set(existing?.docKind ?? this.docKind());
    this.formTemplate.set(existing?.pathTemplate ?? '');
    // Types intégrés en attendant ceux du pays du formulaire.
    this.formKinds.set(this.kinds().filter(k => k.builtIn));
    this.loadFormKinds();
    this.pathModalRef = this.modal.open({
      minWidth:    '360px',
      minHeight:   '260px',
      resizable:   true,
      maximizable: true,
      title: this.i18n.instant('ADMIN.sharepoint.paths.formTitle'),
      body: this.pathFormTpl(),
      size: 'md',
      closeOnBackdrop: false,
    });
  }

  closePathForm(): void {
    this.pathModalRef?.close();
  }

  appendToken(token: string): void {
    const current = this.formTemplate().replace(/\/+$/, '');
    this.formTemplate.set(current ? `${current}/${token}` : token);
  }

  /**
   * The picker returns a real folder path; the tokens are appended afterwards. Kept separate
   * on purpose — the picker can only ever show folders that exist, and the per-employee part
   * of a template by definition does not.
   */
  onPickedFolder(path: string): void {
    this.showPicker.set(false);
    this.formTemplate.set(path);
  }

  savePath(): void {
    const paysId = this.formPaysId();
    if (!paysId) return;
    this.savingPath.set(true);
    this.formProblems.set([]);
    this.svc.saveLocation(paysId, this.formKind(), this.formTemplate().trim()).subscribe({
      next: () => {
        this.savingPath.set(false);
        this.pathModalRef?.close();
        this.loadLocations();
      },
      error: err => {
        this.savingPath.set(false);
        // 422 carries the same validation keys the resolver applies, so the form cannot save
        // a template the resolver would then silently ignore.
        const problems = Array.isArray(err?.error) ? err.error : null;
        this.formProblems.set(problems ?? ['ADMIN.sharepoint.errors.save']);
      },
    });
  }

  deletePath(row: SharePointLocation): void {
    this.svc.deleteLocation(row.id).subscribe({
      next: () => this.loadLocations(),
      error: () => this.fail('ADMIN.sharepoint.errors.save'),
    });
  }

  // ── Panel 2: employees ────────────────────────────────────────────────────

  private loadEmployees(): void {
    this.loadingEmployees.set(true);
    this.svc.listEmployees(this.docKind()).subscribe({
      next: rows => {
        this.employees.set(rows); this.loadingEmployees.set(false);
        // Page restaurée au-delà de la liste rechargée → dernière page existante.
        if (this.employeesCurrentPage() > this.employeesTotalPages() - 1) this.employeesCurrentPage.set(this.employeesTotalPages() - 1);
      },
      error: () => { this.loadingEmployees.set(false); this.fail('ADMIN.sharepoint.errors.load'); },
    });
  }

  readonly employeeColumns = computed<TableColumn[]>(() => [
    { key: 'fullName',      label: this.i18n.instant('ADMIN.sharepoint.employees.name'), sortable: true },
    ...(this.multiPays()
      ? [{ key: 'paysId', label: this.i18n.instant('ADMIN.multiPays.colPays'), width: '150px', sortable: true, type: 'custom' } as TableColumn]
      : []),
    { key: 'status',        label: this.i18n.instant('ADMIN.sharepoint.employees.status'), width: '150px', sortable: true },
    { key: 'folderSegment', label: this.i18n.instant('ADMIN.sharepoint.employees.folder'), sortable: true },
    rowMenuColumn(),
  ]);

  /** Actions de ligne des employés, regroupées dans le menu ⋮ de la colonne `_actions`. */
  readonly employeeRowActions = computed<TableAction[]>(() => {
    this.i18n.currentLang();
    return [
      {
        id: 'diagnose', icon: 'troubleshoot',
        tooltip: this.i18n.instant('ADMIN.sharepoint.employees.diagnose'),
        onClick: (row: TableRow) => this.diagnoseFrom(row['_source'] as EmployeeFolderRow),
      },
      {
        id: 'pin', icon: 'edit_note',
        tooltip: this.i18n.instant('ADMIN.sharepoint.employees.pin'),
        onClick: (row: TableRow) => this.openPinForm(row['_source'] as EmployeeFolderRow),
      },
      {
        id: 'reset', icon: 'restart_alt',
        tooltip: this.i18n.instant('ADMIN.sharepoint.employees.reset'),
        onClick: (row: TableRow) => this.resetEmployee(row['_source'] as EmployeeFolderRow),
      },
    ];
  });

  readonly employeeTableConfig = computed<TableConfig>(() => {
    const t = (k: string) => this.i18n.instant(k);
    // A seed read once by the table — tracking it would rebuild the config on every header click.
    const sort = untracked(this.employeesSort);
    return {
    showHeader: false,
    hoverable:    true,
    loading:      this.loadingEmployees(),
    emptyMessage: this.i18n.instant('ADMIN.sharepoint.employees.empty'),
    // Stable row identity: row heights are keyed by it, not by render index.
    rowId: (row: TableRow) => (row['_source'] as EmployeeFolderRow).profileId,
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

  /** Employees header click (or reset): a new order makes the current page meaningless. */
  onEmployeesSortChange(key: string, dir: SortDirection): void {
    this.employeesSort.set(toTableSort(key, dir));
    this.employeesCurrentPage.set(0);
  }

  /** New search → back to the first page (otherwise it can land on an empty one). */
  onEmployeesSearch(value: string): void {
    if (value === this.employeesSearch()) return;   // daf-search-toolbar re-emits on blur
    this.employeesSearch.set(value);
    this.employeesCurrentPage.set(0);
  }

  /** « Filtrer » panel of the employees tab: the statuses present, as the badges name them. */
  readonly employeesFilterFields = computed<FilterField[]>(() => {
    this.i18n.currentLang();
    const t = (k: string) => this.i18n.instant(k);
    return [
      { name: 'status', label: t('ADMIN.sharepoint.employees.status'), type: 'multiselect',
        placeholder: t('ADMIN.filters.all'),
        options: this.tally().map(s => ({ value: s.status, label: t('ADMIN.sharepoint.status.' + s.status) })) },
    ];
  });

  readonly employeesFilterConfig = computed<SearchToolbarFilterConfig>(() => {
    this.i18n.currentLang();
    return adminFilterConfig(this.i18n, { status: filterValues(this.employeesStatusFilter()) });
  });

  applyEmployeesFilters(r: FilterResult): void {
    this.employeesStatusFilter.set(filterValues(r['status']));
    this.employeesCurrentPage.set(0);
  }

  /**
   * Employés des pays affichés : le back renvoie tout le périmètre (avec le seul code ISO du
   * pays) ; avec des drapeaux cochés on ne garde que ces pays, rangés dans l'ordre des drapeaux.
   */
  readonly visibleEmployees = computed(() => {
    const pays = this.headerPays();
    return this.employees()
      .map((e, i) => ({ e, i, p: this.paysOfEmployee(e) }))
      .filter(x => inHeaderPays(pays, x.p))
      .sort((a, b) => (this.view.rank(a.p) - this.view.rank(b.p)) || (a.i - b.i))
      .map(x => x.e);
  });

  /** Tri : EMPLOYEE_FOLDER_SORT, le pays par son libellé. */
  private readonly employeeSortAccessors: typeof EMPLOYEE_FOLDER_SORT = {
    ...EMPLOYEE_FOLDER_SORT,
    paysId: e => this.paysName(this.paysOfEmployee(e), e.paysIso) || null,
  };

  /** Searches what the cells show: name, country, status badge, folder (or the last error). */
  readonly filteredEmployees = computed(() => {
    this.i18n.currentLang();
    const t = (k: string) => this.i18n.instant(k);
    // filterValues : l'état mémorisé peut encore être une valeur unique.
    const statuses = filterValues(this.employeesStatusFilter());
    const multi = this.multiPays();
    const all = this.visibleEmployees();
    const list = statuses.length ? all.filter(e => statuses.includes(e.status ?? 'NEVER')) : all;
    return searchRows(list, this.employeesSearch(), e => [
      e.fullName,
      multi ? this.paysName(this.paysOfEmployee(e), e.paysIso) : null,
      t('ADMIN.sharepoint.status.' + (e.status ?? 'NEVER')),
      e.folderSegment ?? e.lastError,
      e.folderSegment && e.source === 'MANUAL' ? t('ADMIN.sharepoint.employees.manual') : null,
    ]);
  });

  readonly employeesTotalPages = computed(() =>
    Math.max(1, Math.ceil(this.filteredEmployees().length / PAGE_SIZE)));

  onEmployeesPageChange(page: number): void {
    this.employeesCurrentPage.set(page);
  }

  private readonly pagedEmployees = computed(() => {
    const start = this.employeesCurrentPage() * PAGE_SIZE;
    return sortByColumn(this.filteredEmployees(), this.employeesSort(), this.employeeSortAccessors).slice(start, start + PAGE_SIZE);
  });

  readonly employeeRows = computed<TableRow[]>(() =>
    this.pagedEmployees().map(e => ({
      fullName: e.fullName,
      paysId: this.paysOfEmployee(e),
      _paysName: this.paysName(this.paysOfEmployee(e), e.paysIso),
      status: e.status ?? '',
      folderSegment: e.folderSegment ?? '',
      _source: e,
    })));

  /** Counts per status (displayed countries), worst first — the failures are what the operator is here for. */
  readonly tally = computed(() => {
    const counts = new Map<string, number>();
    for (const e of this.visibleEmployees()) {
      const key = e.status ?? 'NEVER';
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const order = ['FOLDER_MISSING', 'AMBIGUOUS', 'AMBIGUOUS_EMPLOYEE', 'NO_NAME',
                   'UNAVAILABLE', 'NEVER', 'NO_CONFIG', 'FOUND'];
    return [...counts.entries()]
      .map(([status, count]) => ({ status: status as SharePointStatus, count }))
      .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
  });

  resolveAll(): void {
    this.resolving.set(true);
    this.error.set(null);
    this.svc.resolveAll(this.docKind(), true).subscribe({
      next: () => { this.resolving.set(false); this.loadEmployees(); },
      error: () => { this.resolving.set(false); this.fail('ADMIN.sharepoint.errors.resolve'); },
    });
  }

  openPinForm(row: EmployeeFolderRow): void {
    this.pinTarget.set(row);
    this.pinSegment.set(row.folderSegment ?? row.fullName);
    this.pinProblem.set(null);
    this.pinModalRef = this.modal.open({
      minWidth:    '360px',
      minHeight:   '260px',
      resizable:   true,
      maximizable: true,
      title: this.i18n.instant('ADMIN.sharepoint.pin.title'),
      body: this.pinFormTpl(),
      size: 'md',
      closeOnBackdrop: false,
    });
  }

  closePinForm(): void {
    this.pinModalRef?.close();
  }

  savePin(): void {
    const target = this.pinTarget();
    if (!target) return;
    this.pinning.set(true);
    this.pinProblem.set(null);
    this.svc.pinFolder(target.profileId, this.docKind(), this.pinSegment().trim()).subscribe({
      next: () => { this.pinning.set(false); this.pinModalRef?.close(); this.loadEmployees(); },
      error: err => {
        this.pinning.set(false);
        // The backend refuses an override pointing at a folder that does not exist — one that
        // looks configured but resolves to nothing is worse than none at all.
        this.pinProblem.set(typeof err?.error === 'string'
          ? err.error : 'ADMIN.sharepoint.errors.save');
      },
    });
  }

  resetEmployee(row: EmployeeFolderRow): void {
    this.svc.clearFolder(row.profileId, this.docKind()).subscribe({
      next: () => this.loadEmployees(),
      error: () => this.fail('ADMIN.sharepoint.errors.save'),
    });
  }

  diagnoseFrom(row: EmployeeFolderRow): void {
    this.diagProfileId.set(row.profileId);
    this.panel.set('diagnose');
    this.runDiagnose(false);
  }

  // ── Panel 3: diagnosis ────────────────────────────────────────────────────

  runDiagnose(force: boolean): void {
    const id = this.diagProfileId();
    if (!id) return;
    this.diagnosing.set(true);
    this.error.set(null);
    this.svc.diagnose(id, this.docKind(), force).subscribe({
      next: d => { this.diagnosis.set(d); this.diagnosing.set(false); },
      error: () => { this.diagnosing.set(false); this.fail('ADMIN.sharepoint.errors.load'); },
    });
  }
}
