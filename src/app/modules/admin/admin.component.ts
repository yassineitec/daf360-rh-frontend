import {
  Component, DestroyRef, Signal, WritableSignal, computed, effect, inject, signal, untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { PageGuideComponent } from '../../shared/guide/page-guide.component';
import { GuideStep } from '../../shared/guide/page-guide.types';
import {
  CardComponent, PageComponent, PageHeaderComponent,
  TabsComponent, TabItem, SearchToolbarComponent,
} from '@khalilrebhiitec/daf360';
import { UserStore }   from '../../core/user.store';
import { injectHeaderPays } from '../../core/header-pays';
import { RefDataService } from '../../core/ref/ref-data.service';
import { PaysTimezone } from '../../core/ref/ref-data.model';
import { AdminTab }    from './models/admin.model';
import { ADMIN_TAB_ACCESS } from './admin-access';
import { CountryPickerService } from '../../core/country-picker.service';
import { AutorisationRulesAdminComponent } from './autorisation-rules-admin.component';
import { TeletravailRulesAdminComponent } from './teletravail-rules-admin.component';
import { RolesAdminComponent }        from './roles-admin.component';
import { UsersAdminComponent }        from './users/users-admin.component';
import { ParametersAdminComponent }   from './parameters-admin.component';
import { HolidaysAdminComponent }     from './holidays-admin.component';
import { RequestTypesAdminComponent } from './request-types-admin.component';
import { RegimesAdminComponent }      from './regimes-admin.component';
import { BreaksAdminComponent }       from './breaks-admin.component';
import { ListManagerComponent }       from './lists/list-manager.component';
import { NotificationRoutingComponent } from './notifications/notification-routing.component';
import { RefDataAdminComponent }        from './ref-data-admin.component';
import { OvertimeAdminComponent }       from './overtime/overtime-admin.component';
import { InterviewTypesAdminComponent }      from './interview-types-admin.component';
import { OffboardingCatalogAdminComponent }   from './offboarding-catalog-admin.component';
import { DocumentTemplatesAdminComponent }   from './document-templates-admin.component';
import { DocumentSignatoriesAdminComponent } from './document-signatories-admin.component';
import { SharePointAdminComponent }         from './sharepoint/sharepoint-admin.component';
import { DocumentTypesAdminComponent }      from './document-types/document-types-admin.component';
import { AbsenceTypesAdminComponent }       from './absence-types-admin.component';
import { PaysCalendarAdminComponent }       from './pays-calendar-admin.component';
import { ContractAlertsAdminComponent }     from './contract-alerts/contract-alerts-admin.component';
import { HelpFaqAdminComponent }            from './help-faq/help-faq-admin.component';
import { CandidateEmailTemplatesAdminComponent } from './candidate-email-templates/candidate-email-templates-admin.component';
import { AdminSectionStateService }         from './admin-section-state';
import { AuditLogComponent }                from '../../features/audit/audit-log.component';
import { InternshipSettingsAdminComponent } from './internship-settings-admin.component';

/**
 * `?tab=` ↔ signal pour CETTE page, où « aucun onglet » est un état réel.
 *
 * Reprend les trois points que `tabParam` de la bibliothèque a réglés — validation contre
 * une liste qui arrive tard, abonnement à `queryParamMap` (et non `snapshot`, lu une seule
 * fois, qui ignore précédent/suivant), et réécriture de l'URL en `replaceUrl` parce qu'un
 * onglet est un état de vue et non une destination. La seule différence est le type :
 * `AdminTab | null` au lieu de `T extends string`, l'absence de paramètre valant l'accueil.
 *
 * À garder ici, et non dans la bibliothèque : c'est un besoin de cette page. Le jour où une
 * deuxième page porte un accueil de ce genre, `tabParam` pourra accueillir un `fallback`
 * nullable — ça reste un changement de bibliothèque, avec la version partagée qui va avec.
 */
function adminTabParam(ids: Signal<readonly AdminTab[]>): WritableSignal<AdminTab | null> {
  const route      = inject(ActivatedRoute);
  const router     = inject(Router);
  const destroyRef = inject(DestroyRef);

  const read = (value: string | null) => (value ?? null) as AdminTab | null;

  const state = signal<AdminTab | null>(read(route.snapshot.queryParamMap.get('tab')));

  route.queryParamMap
    .pipe(takeUntilDestroyed(destroyRef))
    .subscribe(map => {
      const fromUrl = read(map.get('tab'));
      if (fromUrl !== state()) state.set(fromUrl);
    });

  // Une liste vide ne conclut rien : elle n'est pas encore chargée, et retomber sur
  // l'accueil à ce moment-là effacerait la section demandée par l'URL.
  effect(() => {
    const list    = ids();
    const current = state();
    if (!list.length || current === null) return;
    if (!list.includes(current)) state.set(null);
  });

  effect(() => {
    const value = state();
    if (read(route.snapshot.queryParamMap.get('tab')) === value) return;
    router.navigate([], {
      relativeTo: route,
      // `null` RETIRE le paramètre : l'accueil est l'URL sans `?tab=`, pas `?tab=null`.
      queryParams: { tab: value },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  });

  return state;
}

/** Same tone → icon colour language as /finance/home's own module cards. */
const TONE_ICON: Record<string, { iconColor: string; iconBg: string }> = {
  primary:   { iconColor: 'text-primary',   iconBg: 'bg-primary/10' },
  secondary: { iconColor: 'text-secondary', iconBg: 'bg-secondary/10' },
  teal:      { iconColor: 'text-teal',      iconBg: 'bg-teal/10' },
  warning:   { iconColor: 'text-warning',   iconBg: 'bg-warning/10' },
  danger:    { iconColor: 'text-danger',    iconBg: 'bg-danger/10' },
};

/** Catégories des cartes de l'accueil — filtre purement visuel (daf-tabs), comme /finance/admin. */
type AdminCategory = 'access' | 'time' | 'career' | 'documents' | 'general';
const CATEGORIES: AdminCategory[] = ['access', 'time', 'career', 'documents', 'general'];

/** `permission`: any-of codes, from ADMIN_TAB_ACCESS (permissions review RH-050). */
const TABS: { key: AdminTab; category: AdminCategory; labelKey: string; permission: readonly string[]; icon: string; tone: keyof typeof TONE_ICON }[] = [
  { key: 'roles', category: 'access',               labelKey: 'ADMIN.shell.tabs.roles',               permission: ADMIN_TAB_ACCESS['roles'], icon: 'admin_panel_settings', tone: 'primary' },
  // The account register: the only screen that shows accounts WITHOUT an HR file, which
  // every other list filters out on purpose.
  { key: 'users', category: 'access',               labelKey: 'ADMIN.shell.tabs.users',               permission: ADMIN_TAB_ACCESS['users'], icon: 'person',                tone: 'secondary' },
  { key: 'parameters', category: 'general',          labelKey: 'ADMIN.shell.tabs.parameters',          permission: ADMIN_TAB_ACCESS['parameters'], icon: 'tune',                  tone: 'secondary' },
  { key: 'holidays', category: 'time',            labelKey: 'ADMIN.shell.tabs.holidays',            permission: ADMIN_TAB_ACCESS['holidays'], icon: 'event',                 tone: 'teal' },
  { key: 'request-types', category: 'general',       labelKey: 'ADMIN.shell.tabs.requestTypes',        permission: ADMIN_TAB_ACCESS['request-types'], icon: 'description',           tone: 'primary' },
  { key: 'regimes', category: 'time',             labelKey: 'ADMIN.shell.tabs.regimes',             permission: ADMIN_TAB_ACCESS['regimes'], icon: 'schedule',              tone: 'warning' },
  { key: 'lists', category: 'general',               labelKey: 'ADMIN.shell.tabs.lists',               permission: ADMIN_TAB_ACCESS['lists'], icon: 'list_alt',              tone: 'secondary' },
  { key: 'notifications', category: 'general',       labelKey: 'ADMIN.shell.tabs.notifications',       permission: ADMIN_TAB_ACCESS['notifications'], icon: 'notifications',         tone: 'primary' },
  { key: 'breaks', category: 'time',               labelKey: 'ADMIN.shell.tabs.breaks',              permission: ADMIN_TAB_ACCESS['breaks'], icon: 'free_breakfast',        tone: 'teal' },
  { key: 'ref-data', category: 'general',            labelKey: 'ADMIN.shell.tabs.refData',             permission: ADMIN_TAB_ACCESS['ref-data'], icon: 'storage',               tone: 'secondary' },
  { key: 'overtime', category: 'time',             labelKey: 'ADMIN.shell.tabs.overtime',            permission: ADMIN_TAB_ACCESS['overtime'], icon: 'more_time',             tone: 'warning' },
  { key: 'interview-types', category: 'career',      labelKey: 'ADMIN.shell.tabs.interviewTypes',      permission: ADMIN_TAB_ACCESS['interview-types'], icon: 'forum',                 tone: 'primary' },
  // Emails sent to candidates (the offer): recruitment configuration, same gate as the
  // interview types beside it — and what the backend checks (V134).
  { key: 'candidate-emails', category: 'career',     labelKey: 'ADMIN.shell.tabs.candidateEmails',     permission: ADMIN_TAB_ACCESS['candidate-emails'], icon: 'forward_to_inbox',      tone: 'primary' },
  { key: 'internships', category: 'career',          labelKey: 'ADMIN.shell.tabs.internships',         permission: ADMIN_TAB_ACCESS['internships'], icon: 'school',                tone: 'teal' },
  { key: 'offboarding-catalog', category: 'career',   labelKey: 'ADMIN.shell.tabs.offboardingCatalog',  permission: ADMIN_TAB_ACCESS['offboarding-catalog'], icon: 'logout',                tone: 'danger' },
  { key: 'document-templates', category: 'documents',    labelKey: 'ADMIN.shell.tabs.documentTemplates',   permission: ADMIN_TAB_ACCESS['document-templates'], icon: 'article',               tone: 'teal' },
  // Who signs the HR PDFs (« Je soussigné(e) … ») for the entity: the DG_* / GERANT_* /
  // COMPANY_NAME parameters, as labelled fields instead of raw keys in « Paramètres ».
  { key: 'document-signatories', category: 'documents',  labelKey: 'ADMIN.shell.tabs.documentSignatories', permission: ADMIN_TAB_ACCESS['document-signatories'], icon: 'signature',             tone: 'teal' },
  // Its own permission, not HR_ADMIN_ROLES: the folder browser in this tab can enumerate
  // every employee folder on the HR SharePoint site, which is a different capability from
  // editing roles even though the same people hold both today.
  { key: 'sharepoint', category: 'documents',            labelKey: 'ADMIN.shell.tabs.sharepoint',          permission: ADMIN_TAB_ACCESS['sharepoint'], icon: 'folder_shared',         tone: 'primary' },
  // The per-country catalogue of what may be uploaded into a dossier (document_types). Its
  // own card, not a SharePoint tab: a type exists whether or not it has a SharePoint folder.
  // ADMIN_SHAREPOINT: the code of the /api/hr/sharepoint/document-types* endpoints (RH-050).
  { key: 'document-types', category: 'documents',        labelKey: 'ADMIN.shell.tabs.documentTypes',       permission: ADMIN_TAB_ACCESS['document-types'], icon: 'topic',                 tone: 'teal' },
  // The leave-type catalogue: what a congé IS, as opposed to the congés themselves, which
  // live under /rh/conges. It belongs with the other configurable lists and not in its own
  // nav group — someone adding a leave type is doing the same thing as someone adding a
  // holiday or a request type, and looks in the same place for it.
  { key: 'absence-types', category: 'time',         labelKey: 'ADMIN.shell.tabs.absenceTypes',        permission: ADMIN_TAB_ACCESS['absence-types'], icon: 'beach_access',          tone: 'teal' },
  // Which days an entity rests, and its two default leave delays. Same gate as the timezone
  // setting it sits beside — configuring an entity's hours and configuring which days it
  // works at all are the same job.
  { key: 'pays-calendar', category: 'time',         labelKey: 'ADMIN.shell.tabs.paysCalendar',        permission: ADMIN_TAB_ACCESS['pays-calendar'], icon: 'calendar_month',        tone: 'warning' },
  // Autorisation quotas per entity. Same gate as the calendar beside it — both decide what
  // an entity's working rules ARE, rather than acting on one person's request.
  { key: 'autorisation-rules', category: 'time',    labelKey: 'ADMIN.shell.tabs.autorisationRules',   permission: ADMIN_TAB_ACCESS['autorisation-rules'], icon: 'schedule',              tone: 'warning' },
  // Télétravail rules per entity — durations (the half-day option), caps, notice, balance.
  // Same gate as the autorisation rules beside it, for the same reason.
  { key: 'teletravail-rules', category: 'time',     labelKey: 'ADMIN.shell.tabs.teletravailRules',    permission: ADMIN_TAB_ACCESS['teletravail-rules'], icon: 'home_work',             tone: 'warning' },
  // How many days ahead HR hears about a contract end / a trial-period end. RH_MANAGE_ALERTS,
  // what the backend's configs and « Lancer la vérification » check (RH-050).
  { key: 'contract-alerts', category: 'career',       labelKey: 'ADMIN.shell.tabs.contractAlerts',      permission: ADMIN_TAB_ACCESS['contract-alerts'], icon: 'event_upcoming',        tone: 'danger' },
  // Questions / answers typed by HR, shown by the help assistant and « Aide & guides » next
  // to the FAQ shipped with the app. RH_ADMIN_HELP_FAQ: what HelpFaqService checks (RH-050).
  { key: 'help-faq', category: 'general',              labelKey: 'ADMIN.shell.tabs.helpFaq',             permission: ADMIN_TAB_ACCESS['help-faq'], icon: 'smart_toy',             tone: 'teal' },
  // The merged audit_log + audit_trail timeline. Was a sidebar entry of its own (/rh/audit,
  // which now redirects here). RH_VIEW_AUDIT_LOG (RH-050), given to the roles that held one of
  // the three codes it used to take.
  { key: 'audit', category: 'access',                 labelKey: 'ADMIN.shell.tabs.audit', permission: ADMIN_TAB_ACCESS['audit'], icon: 'history',               tone: 'secondary' },
];

/** Any-of check over a tab's one or several codes. */
function holdsTabPermission(store: UserStore, permission: readonly string[]): boolean {
  return permission.some(p => store.hasPermission(p));
}

/** Steps of the page guide, started from « Aide & guides »; `target` = a `data-guide` anchor. */
const GUIDE_STEPS: GuideStep[] = [
  { icon: 'admin_panel_settings', titleKey: 'ADMIN_GUIDE.WELCOME.TITLE', textKey: 'ADMIN_GUIDE.WELCOME.TEXT' },
  { icon: 'public', titleKey: 'ADMIN_GUIDE.HEADER.TITLE', textKey: 'ADMIN_GUIDE.HEADER.TEXT', target: 'header' },
  { icon: 'dashboard', titleKey: 'ADMIN_GUIDE.CARDS.TITLE', textKey: 'ADMIN_GUIDE.CARDS.TEXT', target: 'cards' },
  { icon: 'help', titleKey: 'ADMIN_GUIDE.END.TITLE', textKey: 'ADMIN_GUIDE.END.TEXT' },
];

@Component({
  selector: 'app-admin',
  standalone: true,
  imports: [
    CardComponent,
    PageComponent,
    PageHeaderComponent,
    TabsComponent,
    SearchToolbarComponent,
    RolesAdminComponent,
    UsersAdminComponent,
    ParametersAdminComponent,
    HolidaysAdminComponent,
    RequestTypesAdminComponent,
    RegimesAdminComponent,
    ListManagerComponent,
    NotificationRoutingComponent,
    BreaksAdminComponent,
    RefDataAdminComponent,
    OvertimeAdminComponent,
    InterviewTypesAdminComponent,
    OffboardingCatalogAdminComponent,
    DocumentTemplatesAdminComponent,
    DocumentSignatoriesAdminComponent,
    SharePointAdminComponent,
    DocumentTypesAdminComponent,
    AbsenceTypesAdminComponent,
    PaysCalendarAdminComponent,
    AutorisationRulesAdminComponent,
    TeletravailRulesAdminComponent,
    ContractAlertsAdminComponent,
    HelpFaqAdminComponent,
    CandidateEmailTemplatesAdminComponent,
    AuditLogComponent,
    InternshipSettingsAdminComponent,
    TranslatePipe,
    PageGuideComponent,
  ],
  template: `
    @if (!hasAnyCard()) {
      <div class="access-denied">
        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1">
          <circle cx="12" cy="12" r="10"/>
          <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>
        </svg>
        <h2>{{ 'ADMIN.shell.accessDenied.title' | translate }}</h2>
        <p>{{ 'ADMIN.shell.accessDenied.message' | translate }}</p>
      </div>
    } @else {
      @if (activeTab() === null) {
        <div class="page-header" data-guide="header">
          <div>
            <h2 class="page-title">{{ 'ADMIN.shell.title' | translate }}</h2>
            <p class="page-sub">{{ 'ADMIN.shell.entity' | translate:{ pays: currentPays() } }}</p>
          </div>
        </div>
      }

      @if (activeTab() === null) {
        <!-- Same module-card recipe as /finance/home: a flex-wrap grid of clickable
             daf-card tiles, one per admin section, instead of a side-nav + tab strip. -->
        <!-- Même barre que /finance/admin : daf-tabs de catégorie à gauche, recherche à
             droite (flex-1), sur un fond blanc commun. Filtre purement côté client. -->
        <div class="admin-toolbar flex flex-wrap items-center gap-3 bg-white rounded-xl p-2">
          <daf-tabs
            [tabs]="categoryTabs()"
            [active]="categoryFilter()"
            (activeChange)="categoryFilter.set($event)"
            variant="pill"
            idPrefix="rh-admin-cat"
            [tabsLabel]="'ADMIN.shell.catTabsLabel' | translate" />
          <daf-search-toolbar class="flex-1" [card]="false"
            [placeholder]="'ADMIN.shell.searchPlaceholder' | translate"
            [value]="search()"
            [debounce]="200"
            (valueChange)="search.set($event)" />
        </div>

        <section class="admin-cards" data-guide="cards">
          @for (tab of filteredTabs(); track tab.key) {
            <daf-card
              class="admin-card"
              [options]="{
                variant: 'glass', padding: 'lg', radius: 'xl', hoverable: true, clickable: true, fullHeight: true,
                icon: tab.icon, iconFilled: true,
                iconBg: toneIcon(tab.tone).iconBg, iconColor: toneIcon(tab.tone).iconColor,
                title: (tab.labelKey | translate),
                description: tab.match ? ('ADMIN.shell.matchedKeyword' | translate:{ keyword: tab.match }) : undefined
              }"
              (cardClick)="activeTab.set(tab.key)" />
          } @empty {
            <p class="admin-empty">{{ 'ADMIN.shell.noResult' | translate }}</p>
          }
        </section>
      } @else {
        <div class="tab-content">
          <daf-page [kpis]="0" [breadcrumbs]="true">
            @if (!(activeTab() === 'roles' && rolesDetailOpen()) && !(activeTab() === 'notifications' && notificationDetailOpen())) {
              <!-- Same daf-page-header breadcrumb convention as the detail pages (requests,
                   recruitment demands, profiles), instead of a back button — the title
                   always matches whichever module card was chosen. Hidden while a role or a
                   notification rule is open: those tabs then show their own breadcrumb, which
                   already includes these same two crumbs plus the role's/rule's name. -->
              <daf-page-header
                class="tab-breadcrumb-header"
                [title]="currentTabLabelKey() | translate"
                [breadcrumbs]="[{ label: ('ADMIN.shell.title' | translate) }, { label: (currentTabLabelKey() | translate) }]"
                (breadcrumbNavigate)="activeTab.set(null)" />
            }

            <!-- Keyed on the pays: switching entity destroys and rebuilds the open tab, so
                 every section reloads for the new one — several of them (regimes, sharepoint)
                 only read [paysId] once and would otherwise keep showing the old entity. -->
            @for (key of paysKey(); track key) {
            @if (activeTab() === 'roles')         { <app-roles-admin (backToAdmin)="activeTab.set(null)" (roleDetailOpen)="rolesDetailOpen.set($event)" /> }
            @if (activeTab() === 'users')         { <app-users-admin /> }
            @if (activeTab() === 'parameters')    { <app-parameters-admin [paysId]="paysId()" /> }
            @if (activeTab() === 'holidays')      { <app-holidays-admin [paysId]="paysId()" [paysLabel]="currentPays()" [paysIsoCode]="currentPaysIso()" /> }
            @if (activeTab() === 'request-types') { <app-request-types-admin [paysId]="paysId()" /> }
            @if (activeTab() === 'regimes')       { <app-regimes-admin [paysId]="paysId()" [paysLabel]="currentPays()" /> }
            @if (activeTab() === 'lists')         { <app-list-manager [paysId]="paysId()" /> }
            @if (activeTab() === 'notifications') { <app-notification-routing (backToAdmin)="activeTab.set(null)" (detailOpen)="notificationDetailOpen.set($event)" /> }
            @if (activeTab() === 'breaks')        { <app-breaks-admin [paysId]="paysId()" /> }
            @if (activeTab() === 'ref-data')     { <app-ref-data-admin [paysId]="paysId()" /> }
            @if (activeTab() === 'overtime')          { <app-overtime-admin [paysId]="paysId()" /> }
            @if (activeTab() === 'interview-types')     { <app-interview-types-admin [paysId]="paysId()" /> }
            @if (activeTab() === 'offboarding-catalog')  { <app-offboarding-catalog-admin [paysId]="paysId()" /> }
            @if (activeTab() === 'document-templates')   { <app-document-templates-admin [paysId]="paysId()" /> }
            @if (activeTab() === 'document-signatories') { <app-document-signatories-admin [paysId]="paysId()" /> }
            @if (activeTab() === 'sharepoint')            { <app-sharepoint-admin [paysId]="paysId()" /> }
            @if (activeTab() === 'document-types')        { <app-document-types-admin [paysId]="paysId()" /> }
            <!-- No [paysId]: the leave-type catalogue is company-wide, not per-country. -->
            @if (activeTab() === 'absence-types')         { <app-absence-types-admin /> }
            <!-- No [paysId]: this screen configures every entity, not the caller's own. -->
            @if (activeTab() === 'pays-calendar')         { <app-pays-calendar-admin /> }
            <!-- No [paysId]: this screen configures every entity in the caller's perimeter. -->
            @if (activeTab() === 'autorisation-rules')    { <app-autorisation-rules-admin /> }
            @if (activeTab() === 'teletravail-rules')     { <app-teletravail-rules-admin /> }
            @if (activeTab() === 'contract-alerts')       { <app-contract-alerts-admin [paysId]="paysId()" /> }
            <!-- No [paysId]: the help questions are company-wide. -->
            @if (activeTab() === 'help-faq')              { <app-help-faq-admin /> }
            @if (activeTab() === 'candidate-emails')      { <app-candidate-email-templates-admin [paysId]="paysId()" /> }
            <!-- No [paysId]: the horizon is company-wide (hr_settings). -->
            @if (activeTab() === 'internships')           { <app-internship-settings-admin /> }
            <!-- [paysId]: the picker narrows the timeline to that entity (plus the company-wide
                 rows); the server still clamps it to the caller's perimeter. [embedded]: the tab's
                 breadcrumb header already names it, so the page's own title is dropped. -->
            @if (activeTab() === 'audit')                 { <app-audit-log [embedded]="true" [paysId]="paysId()" [paysLabel]="currentPays()" /> }
            }
          </daf-page>
        </div>
      }
    }

    <rh-page-guide storageKey="admin" [steps]="guideSteps" />
  `,
  styles: [`
    /* Cancel the shell's page padding so this page fills the full content area edge-to-edge.
       No internal scroll containers here — the shell (.shell-content) owns the single page scrollbar. */
    :host {
      display: block;
      margin: -2rem;
    }
    @media (max-width: 1024px) { :host { margin: -1.5rem } }
    @media (max-width: 768px)  { :host { margin: -0.75rem -1rem } }
    @media (max-width: 480px)  { :host { margin: -0.75rem } }

    .access-denied { display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:80px 24px;color:var(--color-text-muted);text-align:center }
    .access-denied svg { opacity:.25 }
    .access-denied h2  { font-size:var(--text-headline-md);font-weight:600;margin:0;color:var(--color-text) }
    .access-denied p   { font-size:var(--text-body-md);margin:0 }
    .page-header { padding:24px 24px 0; display:flex; flex-wrap:wrap; align-items:flex-end; justify-content:space-between; gap:12px }
    .page-title  { font-family:var(--font-sans);font-size:24px;font-weight:700;letter-spacing:-0.025em;line-height:1.25;margin:0 }
    @media (min-width: 640px) { .page-title { font-size:32px } }
    .page-sub    { font-size:var(--text-body-sm);color:var(--color-text-muted);margin:3px 0 0 }

    /* Flex-wrap grid, same approach as /finance/home's own module cards: four per row on
       wide screens, wrapping down as space runs out — no media-query breakpoints needed. */
    .admin-toolbar { margin: 20px 24px 0 }
    .admin-empty { margin:0; padding:24px 0; color:var(--color-text-muted); font-size:var(--text-body-md) }
    .admin-cards {
      display: flex;
      flex-wrap: wrap;
      gap: 1.5rem;
      padding: 20px 24px;
    }
    .admin-card {
      flex: 0 1 calc(25% - 18px);
      min-width: 220px;
    }
    /* daf-card's title defaults to the 'text-headline-lg' preset when no [size] is set —
       too large for a compact 220px module tile. Target the title only (not [size], which
       also caps the card at max-w-[320px] and would break the 4-per-row grid). */
    .admin-card ::ng-deep h4 { font-size:15px; line-height:1.3 }

    .tab-content  { min-width:0; overflow-x:hidden; padding:20px 24px 24px }

    .tab-breadcrumb-header { display:block }
    /* The active tab's own label is already the breadcrumb trail's last crumb —
       the header's own title line under it would just repeat it. */
    .tab-breadcrumb-header ::ng-deep h1 { display:none }
    /* Bigger than the library's default 12px — it now carries the back-navigation
       affordance on its own, with no button next to it to anchor its size against. */
    .tab-breadcrumb-header ::ng-deep nav { font-size:15px; line-height:1.4 }

    @media (max-width: 640px) {
      .page-header  { padding:16px 16px 0 }
      .admin-toolbar { margin:12px 16px 0 }
      .admin-cards  { padding:12px 16px; gap:12px }
      .tab-content  { padding:12px 16px 16px }
    }
  `],
})
export class AdminComponent {
  readonly guideSteps = GUIDE_STEPS;

  private userStore = inject(UserStore);
  private refData   = inject(RefDataService);

  /**
   * Adossé au paramètre d'URL, comme `tabParam` de la bibliothèque, mais NULLABLE :
   * `null` est l'écran d'accueil en cartes, et c'est un état à part entière — pas d'onglet
   * ouvert, donc pas de `?tab=` dans l'URL.
   *
   * `tabParam` ne peut pas le rendre : son `fallback` est un `T extends string`, et son
   * effet de validation ramène sur ce fallback toute valeur absente de la liste. L'accueil
   * y serait donc inatteignable — un rechargement ouvrirait toujours une section.
   *
   * Cette page était la plus exposée à la perte d'onglet : seize sections derrière un même
   * écran, et un rechargement renvoyait chaque fois au point de départ. La liste vient de
   * `visibleTabs`, filtrée par permission — un lien vers une section qu'on n'a pas le
   * droit de voir retombe donc sur l'accueil au lieu de n'afficher aucun panneau.
   */
  activeTab = adminTabParam(computed(() => this.visibleTabs().map(t => t.key)));

  rolesDetailOpen = signal(false);
  notificationDetailOpen = signal(false);
  /**
   * « Accès refusé » only when the user has NO card (review RH-050). The isAdmin() /
   * isHrManager() shortcuts are gone: they let in people with no card at all (an empty home).
   */
  hasAnyCard  = computed(() => this.visibleTabs().length > 0);

  availablePays  = signal<PaysTimezone[]>([]);

  /** Les drapeaux cochés dans la navbar / la barre latérale (`179,64`), `undefined` = tous. */
  private readonly headerPays = injectHeaderPays();
  private readonly headerIds = computed<number[]>(() =>
    (this.headerPays() ?? '').split(',').map(Number).filter(id => Number.isInteger(id) && id > 0));

  /** L'entité du collaborateur connecté. */
  private readonly ownPaysId = computed(() => this.userStore.currentUser()?.paysId ?? 52);

  /**
   * The flags pick the entity when the role's « Périmètre pays » covers several entities (the
   * /api/hr/ref/pays/header list) — no code (review RH-050). The server has only followed the
   * role's perimeter since 2026-11-23 (TenantService.getPaysScope); RH_SUPER_ADMIN / ADMIN_ROLES
   * no longer play any part, so they no longer decide here either.
   */
  private readonly countryPicker = inject(CountryPickerService);
  canSwitchPays = computed(() => this.countryPicker.multiCountry());

  /**
   * L'entité que règlent toutes les cartes, tirée des drapeaux (plus de sélecteur sur la page) :
   * - un seul pays coché → ce pays ;
   * - aucun (« Tous les pays ») → sa propre entité ;
   * - plusieurs → sa propre entité si elle en fait partie, sinon le premier pays coché.
   */
  paysId = computed(() => {
    const own = this.ownPaysId();
    if (!this.canSwitchPays()) return own;
    const ids = this.headerIds();
    if (ids.length === 1) return ids[0];
    if (ids.length === 0 || ids.includes(own)) return own;
    return ids[0];
  });


  /** One-item list keyed on the pays — the template's @for rebuilds the open tab on change. */
  paysKey = computed(() => [this.paysId()]);

  private sectionState = inject(AdminSectionStateService);

  currentPays = computed(() => {
    const picked = this.availablePays().find(p => p.id === this.paysId());
    return picked?.frenchLabel ?? this.userStore.currentUser()?.isoCode ?? '—';
  });

  currentPaysIso = computed(() => {
    const picked = this.availablePays().find(p => p.id === this.paysId());
    return picked?.isoCode ?? this.userStore.currentUser()?.isoCode ?? '';
  });

  readonly toneIcon = (tone: keyof typeof TONE_ICON) => TONE_ICON[tone];

  /** Each card on its own code(s) — no isAdmin() shortcut (review RH-050). */
  visibleTabs = computed(() =>
    TABS.filter(t => holdsTabPermission(this.userStore, t.permission))
  );

  private translate = inject(TranslateService);

  categoryFilter = signal<string>('all');
  search = signal('');

  /** « Tous » + les catégories qui ont au moins une carte visible pour cet utilisateur. */
  readonly categoryTabs = computed<TabItem[]>(() => {
    this.translate.currentLang();
    const used = new Set(this.visibleTabs().map(t => t.category));
    const t = (key: string) => this.translate.instant('ADMIN.shell.categories.' + key);
    return [
      { id: 'all', label: t('all') },
      ...CATEGORIES.filter(c => used.has(c)).map(c => ({ id: c, label: t(c) })),
    ];
  });

  /**
   * Cartes de l'accueil après filtre de catégorie et recherche par mots-clés.
   *
   * Chaque carte cherche dans son titre ET dans ses mots-clés (`ADMIN.shell.keywords.<clé>`,
   * séparés par des virgules : ce que la section contient — « types de contrat » mène aux
   * Données de référence, aux Listes, aux Tâches offboarding…). Sans accents ni casse, et
   * au pluriel près : chaque mot significatif de la saisie (3 lettres et plus) doit figurer
   * quelque part. `match` = le mot-clé trouvé, affiché sous le titre quand ce n'est pas
   * le titre lui-même qui correspond.
   */
  readonly filteredTabs = computed(() => {
    this.translate.currentLang();
    const cat = this.categoryFilter();
    const norm = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    // Racine grossière : « contrats » trouve « contrat », « types » trouve « type ».
    const stem = (w: string) => w.length > 3 ? w.replace(/(s|x)$/, '') : w;
    const words = norm(this.search().trim()).split(/[^a-z0-9؀-ۿ]+/)
      .filter(w => w.length >= 3).map(stem);

    return this.visibleTabs()
      .filter(tab => cat === 'all' || tab.category === cat)
      .map(tab => {
        if (!words.length) return { ...tab, match: '' };
        const title = this.translate.instant(tab.labelKey) as string;
        const hits = (text: string) => { const n = norm(text); return words.every(w => n.includes(w)); };
        if (hits(title)) return { ...tab, match: '' };
        const kwKey = 'ADMIN.shell.keywords.' + tab.key;
        const raw = this.translate.instant(kwKey) as string;
        const keywords = raw === kwKey ? [] : raw.split(',').map(k => k.trim()).filter(Boolean);
        // D'abord un mot-clé qui contient toute la saisie, sinon titre + mots-clés réunis.
        const kw = keywords.find(hits);
        if (kw) return { ...tab, match: kw };
        if (hits(title + ' ' + keywords.join(' '))) return { ...tab, match: keywords.find(k => words.some(w => norm(k).includes(w))) ?? '' };
        return null;
      })
      .filter((t): t is NonNullable<typeof t> => t !== null);
  });

  currentTabLabelKey = computed(() => TABS.find(t => t.key === this.activeTab())?.labelKey ?? '');

  constructor() {
    this.refData.getPaysTimezones().subscribe(list => this.availablePays.set(list));
    this.countryPicker.load();

    // Changement d'entité (drapeaux) : les filtres mémorisés des sections sont ceux de
    // l'ancienne (un département, un rôle de là-bas) — on les oublie, et `paysKey` reconstruit
    // la section ouverte.
    let previous: number | null = null;
    effect(() => {
      const id = this.paysId();
      if (previous !== null && previous !== id) untracked(() => this.sectionState.clear());
      previous = id;
    });
  }
}
