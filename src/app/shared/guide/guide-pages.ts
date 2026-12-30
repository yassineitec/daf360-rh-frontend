import { PROFILE_ACCESS } from '../../modules/profiles/profile-access';
import { CANDIDATE_ACCESS } from '../../modules/candidates/candidate-access';
import { OFFBOARDING_ACCESS } from '../../modules/offboarding/offboarding-access';
import { CDI_CONVERSION_ACCESS } from '../../modules/cdi-conversions/cdi-conversion-access';
import { REQUESTS_ACCESS } from '../../modules/requests/requests-access';
import { ADMIN_ACCESS, ADMIN_TAB_ACCESS } from '../../modules/admin/admin-access';
import { HOME_ACCESS } from '../../modules/home/home-access';
import { MISSIONS_EXPENSES_PAGE, MISSIONS_PAGE } from '../../modules/missions/mission-access';
import { INTERNS_MANAGE, INTERNS_PAGE } from '../../modules/internships/internship-access';

/**
 * A page that has a guide, as listed by the « Centre d'aide » (/rh/aide).
 * `guideKey` is the `storageKey` of the page's `rh-page-guide`; `route` is where to go
 * before starting it, relative to the RH shell.
 */
export interface GuidePageDef {
  guideKey: string;
  labelKey: string;
  icon: string;
  route: string;
  /**
   * Any-of gate; empty = every user. The SAME codes as the route of the page it documents
   * (read from the module's access constant where one exists — PROFILE_ACCESS,
   * CANDIDATE_ACCESS…), so a guide is listed exactly when its page opens (review RH-031).
   */
  permissions: string[];
  /**
   * Help-center tab the guide is listed under, for a sub-page (the profile file sits
   * under « Profils »). Omitted = the guide has its own tab, keyed by `guideKey`.
   */
  helpTab?: string;
  /**
   * For a page whose URL carries an id (`profiles/40225`): the pattern of its path. Such
   * a guide starts on the exact page the user opened the help center from, never on one
   * picked for them; without one, `route` (the list) is where they choose it.
   */
  pattern?: RegExp;
  /**
   * For a section opened by a query parameter (an /rh/admin card, `?tab=roles`): the
   * parameters the URL must carry, also added when the help center opens the page.
   */
  query?: Record<string, string>;
  /**
   * Theme the sub-page is filed under in the help center's section picker (`GUIDE.GROUPS.<group>`),
   * for a tab with many sub-pages (the /rh/admin cards).
   */
  group?: string;
}

/** A new page with a guide adds one line here. Sub-pages first: they are matched first. */
export const GUIDE_PAGES: GuidePageDef[] = [
  { guideKey: 'profile-new', labelKey: 'GUIDE.PAGES.PROFILE_NEW', icon: 'person_add', route: 'profiles', permissions: [...PROFILE_ACCESS.CREATE],
    helpTab: 'profiles', pattern: /(^|\/)profiles\/user\/\d+$/ },
  { guideKey: 'profile-detail', labelKey: 'GUIDE.PAGES.PROFILE_DETAIL', icon: 'badge', route: 'profiles', permissions: [...PROFILE_ACCESS.DETAIL],
    helpTab: 'profiles', pattern: /(^|\/)profiles\/\d+$/ },
  { guideKey: 'candidate-list', labelKey: 'GUIDE.PAGES.CANDIDATE_LIST', icon: 'table_rows', route: 'candidates/list',
    permissions: ['VIEW_CANDIDATES', 'HR_ONBOARDING', 'EDIT_CANDIDATE', 'CREATE_CANDIDATE'], helpTab: 'candidates' },
  { guideKey: 'candidate-new', labelKey: 'GUIDE.PAGES.CANDIDATE_NEW', icon: 'person_add', route: 'candidates/new', permissions: [...CANDIDATE_ACCESS.CREATE],
    helpTab: 'candidates' },
  { guideKey: 'candidate-detail', labelKey: 'GUIDE.PAGES.CANDIDATE_DETAIL', icon: 'contact_page', route: 'candidates',
    permissions: [...CANDIDATE_ACCESS.DETAIL],
    helpTab: 'candidates', pattern: /(^|\/)candidates\/\d+$/ },
  // Before 'it-provisioning', whose route would also match these two.
  { guideKey: 'it-provisioning-history', labelKey: 'NAV.IT_PROVISIONING_HISTORY', icon: 'history', route: 'it-provisioning/historique', permissions: ['IT_PROVISIONING'],
    helpTab: 'it-provisioning' },
  { guideKey: 'it-provisioning-file', labelKey: 'GUIDE.PAGES.IT_FILE', icon: 'assignment', route: 'it-provisioning', permissions: ['IT_PROVISIONING'],
    helpTab: 'it-provisioning', pattern: /(^|\/)it-provisioning\/\d+$/ },
  { guideKey: 'onboarding-success', labelKey: 'GUIDE.PAGES.ONB_SUCCESS', icon: 'celebration', route: 'onboarding', permissions: ['HR_ONBOARDING'],
    helpTab: 'onboarding', pattern: /(^|\/)onboarding\/success$/ },
  { guideKey: 'onboarding-file', labelKey: 'GUIDE.PAGES.ONBOARDING_FILE', icon: 'assignment_ind', route: 'onboarding', permissions: ['HR_ONBOARDING'],
    helpTab: 'onboarding', pattern: /(^|\/)onboarding\/\d+$/ },
  { guideKey: 'offboarding-file', labelKey: 'GUIDE.PAGES.OFFBOARDING_FILE', icon: 'contact_page', route: 'offboarding',
    permissions: [...OFFBOARDING_ACCESS.PAGE],
    helpTab: 'offboarding', pattern: /(^|\/)offboarding\/\d+$/ },
  { guideKey: 'conges-settle', labelKey: 'NAV.CONGES_SETTLE', icon: 'edit_calendar', route: 'regularisations', query: { tab: 'settle' }, permissions: ['SETTLE_LEAVES'],
    helpTab: 'conges-inbox' },
  { guideKey: 'conges-team', labelKey: 'NAV.CONGES_TEAM', icon: 'groups', route: 'conges', query: { tab: 'team' }, permissions: ['GET_EMPLOYEES_LEAVES'],
    helpTab: 'conges-inbox' },
  { guideKey: 'conges-global', labelKey: 'NAV.CONGES_GLOBAL', icon: 'history', route: 'conges', query: { tab: 'global' }, permissions: ['GET_GLOBAL_LEAVES'],
    helpTab: 'conges-inbox' },
  { guideKey: 'request-detail', labelKey: 'GUIDE.PAGES.REQUEST_DETAIL', icon: 'description', route: 'requests', permissions: [...REQUESTS_ACCESS.HR_REQUESTS],
    helpTab: 'requests', pattern: /(^|\/)requests\/\d+$/ },
  // A hiring request before the history, whose route would also match it.
  { guideKey: 'recruitment-demand', labelKey: 'GUIDE.PAGES.DEMAND_DETAIL', icon: 'work', route: 'requests-history',
    permissions: [...REQUESTS_ACCESS.RECRUITMENT_READ],
    helpTab: 'requests', pattern: /(^|\/)requests-history\/\d+$/ },
  { guideKey: 'requests-history', labelKey: 'NAV.REQUESTS_HISTORY', icon: 'history', route: 'requests-history',
    permissions: [...REQUESTS_ACCESS.HISTORY], helpTab: 'requests' },
  { guideKey: 'missions-history', labelKey: 'NAV.MISSIONS_HISTORY', icon: 'history', route: 'missions/historique', permissions: [...MISSIONS_PAGE],
    helpTab: 'missions' },
  // « Stages » sub-pages, listed under the « Stages » tab. The dossier first: its
  // pattern (`stages/stagiaires/12`) must win over the list's route.
  { guideKey: 'internships-new', labelKey: 'NAV.INTERNSHIPS_NEW', icon: 'person_add', route: 'stages/stagiaires/nouveau',
    permissions: [...INTERNS_MANAGE], helpTab: 'internships' },
  { guideKey: 'internship-dossier', labelKey: 'GUIDE.PAGES.INTERNSHIP_DOSSIER', icon: 'badge', route: 'stages/stagiaires',
    permissions: [...INTERNS_PAGE], helpTab: 'internships', pattern: /(^|\/)stages\/stagiaires\/\d+$/ },
  { guideKey: 'internships-list', labelKey: 'NAV.INTERNSHIPS_LIST', icon: 'groups', route: 'stages/stagiaires',
    permissions: [...INTERNS_PAGE], helpTab: 'internships', pattern: /(^|\/)stages\/stagiaires\/?$/ },
  { guideKey: 'internships-planning', labelKey: 'NAV.INTERNSHIPS_PLANNING', icon: 'calendar_month', route: 'stages/planning',
    permissions: [...INTERNS_PAGE], helpTab: 'internships' },
  { guideKey: 'internships-documents', labelKey: 'NAV.INTERNSHIPS_DOCUMENTS', icon: 'folder_open', route: 'stages/documents',
    permissions: [...INTERNS_PAGE], helpTab: 'internships' },
  // An /rh/admin card, before 'admin' whose route also matches it.
  { guideKey: 'admin-roles', labelKey: 'ADMIN.shell.tabs.roles', icon: 'admin_panel_settings', route: 'admin',
    permissions: [...ADMIN_TAB_ACCESS['roles']], helpTab: 'admin', group: 'ACCESS', query: { tab: 'roles' } },
  { guideKey: 'admin-users', labelKey: 'ADMIN.shell.tabs.users', icon: 'person', route: 'admin',
    permissions: [...ADMIN_TAB_ACCESS['users']], helpTab: 'admin', group: 'ACCESS', query: { tab: 'users' } },
  { guideKey: 'admin-parameters', labelKey: 'ADMIN.shell.tabs.parameters', icon: 'tune', route: 'admin',
    permissions: [...ADMIN_TAB_ACCESS['parameters']], helpTab: 'admin', group: 'DOCS', query: { tab: 'parameters' } },
  { guideKey: 'admin-holidays', labelKey: 'ADMIN.shell.tabs.holidays', icon: 'event', route: 'admin',
    permissions: [...ADMIN_TAB_ACCESS['holidays']], helpTab: 'admin', group: 'TIME', query: { tab: 'holidays' } },
  { guideKey: 'admin-absence-types', labelKey: 'ADMIN.shell.tabs.absenceTypes', icon: 'beach_access', route: 'admin',
    permissions: [...ADMIN_TAB_ACCESS['absence-types']], helpTab: 'admin', group: 'TIME', query: { tab: 'absence-types' } },
  { guideKey: 'admin-pays-calendar', labelKey: 'ADMIN.shell.tabs.paysCalendar', icon: 'calendar_month', route: 'admin',
    permissions: [...ADMIN_TAB_ACCESS['pays-calendar']], helpTab: 'admin', group: 'TIME', query: { tab: 'pays-calendar' } },
  { guideKey: 'admin-request-types', labelKey: 'ADMIN.shell.tabs.requestTypes', icon: 'description', route: 'admin',
    permissions: [...ADMIN_TAB_ACCESS['request-types']], helpTab: 'admin', group: 'REQUESTS', query: { tab: 'request-types' } },
  { guideKey: 'admin-regimes', labelKey: 'ADMIN.shell.tabs.regimes', icon: 'schedule', route: 'admin',
    permissions: [...ADMIN_TAB_ACCESS['regimes']], helpTab: 'admin', group: 'TIME', query: { tab: 'regimes' } },
  { guideKey: 'admin-breaks', labelKey: 'ADMIN.shell.tabs.breaks', icon: 'free_breakfast', route: 'admin',
    permissions: [...ADMIN_TAB_ACCESS['breaks']], helpTab: 'admin', group: 'TIME', query: { tab: 'breaks' } },
  { guideKey: 'admin-overtime', labelKey: 'ADMIN.shell.tabs.overtime', icon: 'more_time', route: 'admin',
    permissions: [...ADMIN_TAB_ACCESS['overtime']], helpTab: 'admin', group: 'TIME', query: { tab: 'overtime' } },
  { guideKey: 'admin-lists', labelKey: 'ADMIN.shell.tabs.lists', icon: 'list_alt', route: 'admin',
    permissions: [...ADMIN_TAB_ACCESS['lists']], helpTab: 'admin', group: 'REQUESTS', query: { tab: 'lists' } },
  { guideKey: 'admin-ref-data', labelKey: 'ADMIN.shell.tabs.refData', icon: 'storage', route: 'admin',
    permissions: [...ADMIN_TAB_ACCESS['ref-data']], helpTab: 'admin', group: 'REQUESTS', query: { tab: 'ref-data' } },
  { guideKey: 'admin-notifications', labelKey: 'ADMIN.shell.tabs.notifications', icon: 'notifications', route: 'admin',
    permissions: [...ADMIN_TAB_ACCESS['notifications']], helpTab: 'admin', group: 'DOCS', query: { tab: 'notifications' } },
  { guideKey: 'admin-interview-types', labelKey: 'ADMIN.shell.tabs.interviewTypes', icon: 'forum', route: 'admin',
    permissions: [...ADMIN_TAB_ACCESS['interview-types']], helpTab: 'admin', group: 'REQUESTS', query: { tab: 'interview-types' } },
  { guideKey: 'admin-offboarding-catalog', labelKey: 'ADMIN.shell.tabs.offboardingCatalog', icon: 'logout', route: 'admin',
    permissions: [...ADMIN_TAB_ACCESS['offboarding-catalog']], helpTab: 'admin', group: 'DOCS', query: { tab: 'offboarding-catalog' } },
  { guideKey: 'admin-document-templates', labelKey: 'ADMIN.shell.tabs.documentTemplates', icon: 'article', route: 'admin',
    permissions: [...ADMIN_TAB_ACCESS['document-templates']], helpTab: 'admin', group: 'DOCS', query: { tab: 'document-templates' } },
  { guideKey: 'admin-sharepoint', labelKey: 'ADMIN.shell.tabs.sharepoint', icon: 'folder_shared', route: 'admin',
    permissions: [...ADMIN_TAB_ACCESS['sharepoint']], helpTab: 'admin', group: 'DOCS', query: { tab: 'sharepoint' } },
  { guideKey: 'admin-contract-alerts', labelKey: 'ADMIN.shell.tabs.contractAlerts', icon: 'event_upcoming', route: 'admin',
    permissions: [...ADMIN_TAB_ACCESS['contract-alerts']], helpTab: 'admin', group: 'DOCS', query: { tab: 'contract-alerts' } },
  { guideKey: 'home', labelKey: 'NAV.ACCUEIL', icon: 'home', route: 'accueil', permissions: [...HOME_ACCESS.PAGE] },
  { guideKey: 'profiles', labelKey: 'NAV.PROFILES', icon: 'account_circle', route: 'profiles', permissions: [...PROFILE_ACCESS.LIST] },
  { guideKey: 'recruitment', labelKey: 'NAV.PIPELINE', icon: 'analytics', route: 'recrutement', permissions: [...CANDIDATE_ACCESS.PIPELINE] },
  { guideKey: 'candidates', labelKey: 'NAV.CANDIDATES', icon: 'group_add', route: 'candidates', permissions: [...CANDIDATE_ACCESS.PAGE] },
  // Same order as the menu: « Provisioning IT » comes after « Candidats ».
  { guideKey: 'it-provisioning', labelKey: 'NAV.IT_PROVISIONING', icon: 'devices', route: 'it-provisioning', permissions: ['IT_PROVISIONING'] },
  { guideKey: 'onboarding', labelKey: 'NAV.ONBOARDING', icon: 'person_add', route: 'onboarding', permissions: ['HR_ONBOARDING'] },
  { guideKey: 'offboarding', labelKey: 'NAV.OFFBOARDING', icon: 'logout', route: 'offboarding',
    permissions: [...OFFBOARDING_ACCESS.PAGE] },
  { guideKey: 'cdi-conversions', labelKey: 'NAV.CDI_CONVERSIONS', icon: 'workspace_premium', route: 'cdi-conversions',
    permissions: [...CDI_CONVERSION_ACCESS.PAGE] },   // review RH-025
  // « Frais des missions » before « missions »: its route is a sub-path and must match first.
  { guideKey: 'missions-expenses', labelKey: 'NAV.MISSIONS_EXPENSES', icon: 'receipt_long', route: 'missions/frais', permissions: [...MISSIONS_EXPENSES_PAGE] },
  { guideKey: 'missions', labelKey: 'NAV.MISSIONS_MANAGE', icon: 'flight_takeoff', route: 'missions', permissions: [...MISSIONS_PAGE] },
  // « Stages » — the group is the tab (`stages` redirects to the list: the dashboard is no longer
  // routed, V1.1); its sub-pages sit above (helpTab 'internships').
  { guideKey: 'internships', labelKey: 'NAV.INTERNSHIPS_GROUP', icon: 'school', route: 'stages', permissions: [...INTERNS_PAGE] },
  // Congés is ONE page with `?tab=` (shared/absence-tabs): the tabbed entries above match first,
  // this one takes the page itself (no tab = the first tab) and its other tabs.
  { guideKey: 'conges-inbox', labelKey: 'NAV.CONGES', icon: 'beach_access', route: 'conges', permissions: ['GET_LEAVES', 'RESPONSE_LEAVE'] },
  { guideKey: 'requests', labelKey: 'NAV.REQUESTS', icon: 'inbox', route: 'requests', permissions: [...REQUESTS_ACCESS.PAGE] },
  // Same list as the /rh/admin route (app.routes.ts), « Journal d'audit » codes included (RH-031).
  { guideKey: 'admin', labelKey: 'NAV.ADMIN', icon: 'admin_panel_settings', route: 'admin',
    permissions: [...ADMIN_ACCESS] },
];

/** Help-center tab of a guide. */
export function helpTabOf(page: GuidePageDef): string {
  return page.helpTab ?? page.guideKey;
}

/** The guide of the page at `url` (an app URL, query string allowed), if it has one. */
export function guidePageAt(url: string): GuidePageDef | undefined {
  const [path, rest = ''] = url.split('?');
  const params = new URLSearchParams(rest.split('#')[0]);
  return GUIDE_PAGES.find(p =>
    (p.pattern ?? new RegExp(`(^|/)${p.route}(/|$)`)).test(path.split('#')[0])
    && Object.entries(p.query ?? {}).every(([k, v]) => params.get(k) === v));
}
