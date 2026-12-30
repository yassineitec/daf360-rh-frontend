import { Component, Injector, OnInit, computed, inject, signal } from '@angular/core';
import { Router, NavigationEnd, RouterOutlet, ActivatedRoute } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { filter, map } from 'rxjs';
import { toSignal } from '@angular/core/rxjs-interop';
import { environment } from '../../environments/environment';
import { UserStore } from '../core/user.store';
import { AuthService } from '../core/auth.service';
import { SideNavComponent, PermissionService, CountryPickerComponent } from '@khalilrebhiitec/daf360';
import { CountryPickerService } from '../core/country-picker.service';
import type { NavItem, SideNavConfig } from '@khalilrebhiitec/daf360';
import { TranslateService } from '@ngx-translate/core';
import en from '@public/assets/i18n/en.json';
import fr from '@public/assets/i18n/fr.json';
import ar from '@public/assets/i18n/ar.json';
import { resolveInitialLang } from '../core/language-preference';
import { HelpCenterComponent } from '../shared/guide/help-center.component';
import { HelpChatComponent } from '../shared/guide/help-chat.component';
import { PROFILE_ACCESS } from '../modules/profiles/profile-access';
import { CANDIDATE_ACCESS } from '../modules/candidates/candidate-access';
import { OFFBOARDING_ACCESS } from '../modules/offboarding/offboarding-access';
import { CDI_CONVERSION_ACCESS } from '../modules/cdi-conversions/cdi-conversion-access';
import { REQUESTS_ACCESS } from '../modules/requests/requests-access';
import { ADMIN_ACCESS } from '../modules/admin/admin-access';
import { HOME_ACCESS } from '../modules/home/home-access';
import { MISSIONS_EXPENSES_PAGE, MISSIONS_PAGE } from '../modules/missions/mission-access';
import { INTERNS_PAGE } from '../modules/internships/internship-access';
import { ABSENCE_FAMILIES, absenceFamilyPermissions } from '../shared/absence-tabs/absence-tabs';
export interface AppNavDef {
  id: string;
  /** i18n key under NAV.*, resolved in `navItems` — never a literal label. */
  labelKey: string;
  icon: string;
  /**
   * Absent sur une entrée à ENFANTS : un parent ne navigue pas, il ouvre sa liste, et
   * seuls les enfants changent l'URL. La page qu'il ouvrait devient son premier enfant —
   * sinon le même clic navigue et déplie, et l'écran change sous une liste qui s'ouvre.
   */
  route?: string;
  /** Any-of gate; empty = visible to every authenticated user. */
  permissions: string[];
  /**
   * Sub-entries, rendered by `daf-side-nav` as an expandable group (one level only —
   * see `NavItem.children` in the lib). `route` is a full path relative to the shell,
   * so it holds several segments where a top-level entry holds one.
   */
  children?: AppNavDef[];
  /** A heading inside a group (lib NavItem.heading): a label, never an entry — no route. */
  heading?: boolean;
  /**
   * Other URL prefixes that light this entry up. For a leaf whose `route` is deeper than
   * the pages it stands for — Offboarding opens `offboarding/type/RESIGNATION`, yet the
   * full list and every `offboarding/:id` file belong to it too.
   */
  activeOn?: string[];
}

/**
 * Exported for `core/rh-landing.guard.ts`: entering /rh lands on the FIRST entry of this list
 * the user may open — keep the order meaningful (Accueil first).
 */
export const APP_NAV_DEFS: AppNavDef[] = [
  // VIEW_DASHBOARD since 2026-12-11 (V151) — was open to everyone (review RH-030).
  { id: 'accueil', labelKey: 'NAV.ACCUEIL', icon: 'home', route: 'accueil', permissions: [...HOME_ACCESS.PAGE] },
  { id: 'profiles', labelKey: 'NAV.PROFILES', icon: 'account_circle', route: 'profiles', permissions: [...PROFILE_ACCESS.LIST] },
  // « Journal d'audit » has no entry any more: it is a card of Administration (tab `audit`).
  //
  // « Pipeline RH » — the lifecycle board across every process (candidature, IT, onboarding,
  // CDI, offboarding). Its own entry, outside the group below: it is the overview of the
  // whole group, not one more step of it.
  {
    id: 'recrutement',
    labelKey: 'NAV.PIPELINE',
    icon: 'analytics',
    route: 'recrutement',
    permissions: [...CANDIDATE_ACCESS.PIPELINE],   // review RH-010
  },
  // Lifecycle — ONE group for the screens of each step a person goes through, from
  // candidature to departure: candidatures, IT provisioning, onboarding, CDI conversions and
  // offboarding. The rail draws one level of children only, so a screen that used to be a
  // group of its own (IT provisioning: en cours + historique) is ONE entry whose sub-screens
  // are tabs inside the page. « Mes entretiens » is no longer here: it is the « Entretiens »
  // tab of the shell's self-service.
  //
  // No permission on the group itself: it shows as soon as one child does (see `visible`).
  {
    id: 'lifecycle',
    labelKey: 'NAV.LIFECYCLE',
    icon: 'conversion_path',
    permissions: [],
    children: [
      {
        id: 'candidates',
        labelKey: 'NAV.CANDIDATES',
        icon: 'group_add',
        route: 'candidates',
        permissions: [...CANDIDATE_ACCESS.PAGE],   // review RH-004
      },
      // « Dossiers en cours » and « Historique » are the two tabs of this page.
      {
        id: 'it-provisioning',
        labelKey: 'NAV.IT_PROVISIONING',
        icon: 'devices',
        route: 'it-provisioning',
        permissions: ['IT_PROVISIONING'],
      },
      {
        id: 'onboarding',
        labelKey: 'NAV.ONBOARDING',
        icon: 'person_add',
        route: 'onboarding',
        permissions: ['HR_ONBOARDING'],
      },
      // CIVP → CDI requests: the validator's, the arbiter's and RH's queue, and each
      // requester's own list. Requests themselves are filed from the profile's contract card.
      {
        id: 'cdi-conversions',
        labelKey: 'NAV.CDI_CONVERSIONS',
        icon: 'workspace_premium',
        route: 'cdi-conversions',
        permissions: [...CDI_CONVERSION_ACCESS.PAGE],   // review RH-025 (+ RH_VIEW_CONTRACTS, like the route)
      },
      // Was a group with one child per departure reason. RESIGNATION is the only reason
      // with a screen, so the entry opens it directly; when a second reason gets one, the
      // reasons become tabs of the offboarding page — never a second level in the rail.
      {
        id: 'offboarding',
        labelKey: 'NAV.OFFBOARDING',
        icon: 'logout',
        route: 'offboarding/type/RESIGNATION',
        activeOn: ['offboarding'],
        permissions: [...OFFBOARDING_ACCESS.PAGE],   // review RH-022
      },
    ],
  },
  // « Missions » (v3, spécification §2.1): « Gestion des missions » (create, validate /
  // refuse / postpone, calendar), « Historique des missions » (read-only) and « Frais des
  // missions » (expense lines, receipts, submission to finance).
  //
  // The group carries the UNION of its children's codes, and each child keeps its own: an
  // expense officer with only RH_MANAGE_MISSION_BILLETERIE sees « Frais des missions » alone.
  {
    id: 'missions',
    labelKey: 'NAV.MISSIONS_GROUP',
    icon: 'flight_takeoff',
    permissions: [...MISSIONS_PAGE, ...MISSIONS_EXPENSES_PAGE],
    children: [
      {
        id: 'missions-manage',
        labelKey: 'NAV.MISSIONS_MANAGE',
        icon: 'flight_takeoff',
        route: 'missions',
        permissions: [...MISSIONS_PAGE],
      },
      {
        id: 'missions-history',
        labelKey: 'NAV.MISSIONS_HISTORY',
        icon: 'history',
        route: 'missions/historique',
        permissions: [...MISSIONS_PAGE],
      },
      {
        id: 'missions-expenses',
        labelKey: 'NAV.MISSIONS_EXPENSES',
        icon: 'receipt_long',
        route: 'missions/frais',
        permissions: [...MISSIONS_EXPENSES_PAGE],
      },
    ],
  },
  // « Stages » : le groupe porte l'union des codes de lecture. V1.1 : tableau de bord, nouveau dossier et
  // planning retirés du menu ; « Ajouter un stagiaire » de la liste ouvre toujours le formulaire. Pas
  // d'`activeOn` : la correspondance par plus long préfixe allume « Liste des stagiaires » sur
  // `stages/stagiaires/12` et `stages/stagiaires/nouveau`.
  {
    id: 'internships',
    labelKey: 'NAV.INTERNSHIPS_GROUP',
    icon: 'school',
    permissions: [...INTERNS_PAGE],
    children: [
      { id: 'internships-list', labelKey: 'NAV.INTERNSHIPS_LIST', icon: 'groups', route: 'stages/stagiaires', permissions: [...INTERNS_PAGE] },
      { id: 'internships-planning', labelKey: 'NAV.INTERNSHIPS_PLANNING', icon: 'calendar_month', route: 'stages/planning', permissions: [...INTERNS_PAGE] },
      { id: 'internships-documents', labelKey: 'NAV.INTERNSHIPS_DOCUMENTS', icon: 'folder_open', route: 'stages/documents', permissions: [...INTERNS_PAGE] },
    ],
  },
  // Absences — ONE group for the three kinds of leave and their statistics: congés,
  // autorisations, télétravail and the HR statistics answer the same question — who is away,
  // and how much. Since 2026-12-28 each kind is ONE entry whose screens are tabs of its page
  // (they were 15 entries under headings); an entry shows as soon as one of its tabs may.
  //
  // Two screens DELIBERATELY have no door here: the employee's own congé request, a card of
  // the shell's self-service, and the type catalogue, a tab of Administration.
  {
    id: 'absences',
    labelKey: 'NAV.ABSENCES',
    icon: 'event_busy',
    permissions: ['GET_LEAVES', 'ADD_LEAVE', 'RESPONSE_LEAVE', 'GET_EMPLOYEES_LEAVES', 'GET_GLOBAL_LEAVES',
                  'SETTLE_LEAVES', 'RESPOND_MODIFICATION_MANAGER', 'RESPOND_MODIFICATION_HR'],
    children: [
      // Congés, autorisations, télétravail — ONE entry per family. Each family's screens
      // (À traiter, Mon équipe, Tous…) are TABS of its page (shared/absence-tabs): the rail
      // had 15 entries under headings here. Each entry's codes are the union of its tabs',
      // and its route is the family root, which lands on the first tab the user may open.
      {
        id: 'conges',
        labelKey: ABSENCE_FAMILIES.conges.titleKey,
        icon: ABSENCE_FAMILIES.conges.icon,
        route: 'conges',
        permissions: absenceFamilyPermissions('conges'),
      },
      // Régularisation — right under Congés: saisies RH pour autrui and the two stages of
      // congé modifications, tabs of their own page since 2026-12-30.
      {
        id: 'regularisations',
        labelKey: ABSENCE_FAMILIES.regularisations.titleKey,
        icon: ABSENCE_FAMILIES.regularisations.icon,
        route: 'regularisations',
        permissions: absenceFamilyPermissions('regularisations'),
      },
      // Autorisations — short paid absences in minutes. A workflow shared with congés, no
      // model shared: its own page rather than a kind of congé.
      {
        id: 'autorisations',
        labelKey: ABSENCE_FAMILIES.autorisations.titleKey,
        icon: ABSENCE_FAMILIES.autorisations.icon,
        route: 'autorisations',
        permissions: absenceFamilyPermissions('autorisations'),
      },
      // Télétravail — a day or half a day of remote work.
      {
        id: 'teletravail',
        labelKey: ABSENCE_FAMILIES.teletravail.titleKey,
        icon: ABSENCE_FAMILIES.teletravail.icon,
        route: 'teletravail',
        permissions: absenceFamilyPermissions('teletravail'),
      },
      // The « Statistiques » entry (/rh/absences/statistiques) was removed on 2026-12-30.
    ],
  },
  {
    id: 'requests', labelKey: 'NAV.REQUESTS', icon: 'inbox',
    // Review RH-017 / RH-020: the group = the union of its two entries.
    permissions: [...REQUESTS_ACCESS.PAGE, ...REQUESTS_ACCESS.HISTORY],
    children: [
      {
        // L'écran que « Demandes » ouvrait avant de devenir un groupe.
        id: 'requests-inbox',
        labelKey: 'NAV.REQUESTS_INBOX',
        icon: 'inbox',
        route: 'requests',
        permissions: [...REQUESTS_ACCESS.PAGE],   // review RH-017
      },
      {
        id: 'requests-history',
        labelKey: 'NAV.REQUESTS_HISTORY',
        icon: 'history',
        // The historique page: decided HR requests + recruitment demands, one tab each.
        route: 'requests-history',
        permissions: [...REQUESTS_ACCESS.HISTORY],   // review RH-020
      },
    ],
  },
  {
    id: 'admin',
    labelKey: 'NAV.ADMIN',
    icon: 'settings',
    route: 'admin',
    // Same codes as the route guard: the OR of every card's codes (review RH-050).
    permissions: [...ADMIN_ACCESS],
  },
];

@Component({
  selector: 'app-hr-shell',
  standalone: true,
  imports: [RouterOutlet, SideNavComponent, CountryPickerComponent, HelpCenterComponent, HelpChatComponent],
  templateUrl: './hr-shell.component.html',
  styleUrl: './hr-shell.component.scss',
  host: { style: 'display:block;height:100%' },
})
export class HrShellComponent implements OnInit {
  private userStore = inject(UserStore);
  private perm = inject(PermissionService);
  private http = inject(HttpClient);
  private router = inject(Router);
  private activatedRoute = inject(ActivatedRoute);
  private auth = inject(AuthService);
  private injector = inject(Injector);
  private translate = inject(TranslateService);
  /** Sélecteur de pays du bas de la barre latérale (lib 5.19.0). */
  readonly countryPicker = inject(CountryPickerService);

  /**
   * Libellés du sélecteur de pays, traduits ICI avec le TranslateService ENFANT du RH (il a les
   * clés RH) — CountryPickerService est `providedIn: 'root'` et reçoit celui du shell, qui ne
   * les a pas : « Tous les pays » et « 2 pays » restaient en français en anglais (2026-11-27).
   */
  readonly allCountriesLabel = computed<string | undefined>(() => {
    this.translate.currentLang();
    return this.countryPicker.multiCountry() ? this.translate.instant('HOME.ALL_COUNTRIES') : undefined;
  });
  /** « 2 pays » / « 2 countries » — la lib a un défaut français (`n => `${n} pays``), sans i18n. */
  readonly severalLabel = computed<(n: number) => string>(() => {
    this.translate.currentLang();
    return (n: number) => this.translate.instant('HOME.COUNTRIES_SELECTED', { n });
  });

  constructor() {
    // Populate the RH translation store. The shell route now provides an ISOLATED
    // child TranslateService (see app.routes), so this writes to RH's OWN store and
    // never clobbers the shell host's translations. Runs before child routes render
    // so pipes find the keys on first eval; setTranslation before use() lets
    // loadOrExtendLanguage skip the loader.
    this.translate.setTranslation('fr', fr, true);
    this.translate.setTranslation('en', en, true);
    this.translate.setTranslation('ar', ar, true);
    // getCurrentLang() returns string | null (snapshot, not signal).
    // Only activate 'fr' when nothing is set; respect whatever lang the shell picked.
    // Le repli prend la préférence ENREGISTRÉE et non 'fr' en dur : le service de
    // traduction de RH est isolé, il démarre donc vide même quand l'hôte est en anglais.
    if (!this.translate.getCurrentLang()) {
      this.translate.use(resolveInitialLang());
    }
  }

  onboardingCount = signal(0);

  private readonly rawUrl = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url, injector: this.injector },
  );

  // daf-side-nav highlights on an exact `activeRoute === item.route` match, but nav
  // routes are single segments ('accueil', 'admin', …) while the URL is absolute
  // (e.g. /rh/admin/roles). Map the live URL to the matching nav segment (longest
  // match first) so nested/child routes still light up their top-level item.
  //
  // Sub-entries are in the same pool, and longest-match-first is what makes them win:
  // on /rh/offboarding/type/RESIGNATION both 'offboarding/type/RESIGNATION' and
  // 'offboarding' match, and returning the parent would leave the child permanently
  // unlit. The lib lights the parent anyway, via its own `hasActiveChild`.
  readonly activeRoute = computed(() => {
    const url = (this.rawUrl() ?? '').split(/[?#]/)[0];
    const match = APP_NAV_DEFS.flatMap((d) => [d, ...(d.children ?? [])])
      // Les groupes n'ont plus de route : sans ce filtre, `(^|/)(/|$)` correspondrait à
      // n'importe quelle URL et le premier groupe rencontré éteindrait toute la barre.
      .filter((d): d is AppNavDef & { route: string } => !!d.route)
      // One candidate per prefix: the entry's own route, then its `activeOn` aliases — all
      // resolving to the entry's route, which is what the lib compares against.
      .flatMap((d) => [d.route, ...(d.activeOn ?? [])].map((prefix) => ({ prefix, route: d.route })))
      .sort((a, b) => b.prefix.length - a.prefix.length)
      .find((d) => new RegExp(`(^|/)${d.prefix}(/|$)`).test(url));
    return match ? match.route : '';
  });

  // `translate.instant` is a plain call, not reactive — reading `currentLang()` (a
  // Signal in ngx-translate v18) is what makes these recompute on a language switch.
  // Without it the sidebar keeps the labels of whatever language was active at first
  // render. daf-side-nav takes NavItem/SideNavConfig objects, not templates, so the
  // translate PIPE isn't an option here.
  readonly navItems = computed<NavItem[]>(() => {
    this.translate.currentLang();
    const visible = (def: AppNavDef): boolean =>
      (def.permissions.length === 0 || this.perm.hasAny(def.permissions)) &&
      // A group shows only with at least one real entry under it — headings do not count,
      // the lib already hides a heading left with nothing beneath it.
      (!def.children?.length || def.children.some((c) => !c.heading && visible(c)));

    const toNavItem = (def: AppNavDef): NavItem => {
      const children = (def.children ?? []).filter(visible).map(toNavItem);
      return {
        id: def.id,
        label: this.translate.instant(def.labelKey),
        icon: def.icon,
        ...(def.heading ? { heading: true } : {}),
        // Jamais de route sur un groupe — le clic ne doit que déplier.
        ...(children.length ? {} : { route: def.route }),
        // Omitted when empty: `children: []` would still make the lib treat the item as
        // an expandable group, so it would render a chevron that opens nothing.
        ...(children.length ? { children } : {}),
        ...(def.id === 'onboarding' && this.onboardingCount() > 0
          ? { badge: this.onboardingCount() }
          : {}),
        // The collapsed group still says something waits inside it: its children's badges
        // (each count is only ever loaded for a user who sees that child).
        ...(def.id === 'lifecycle' && this.onboardingCount() > 0
          ? { badge: this.onboardingCount() }
          : {}),
      };
    };

    return APP_NAV_DEFS.filter(visible).map(toNavItem);
  });

  readonly sideNavConfig = computed<SideNavConfig>(() => {
    this.translate.currentLang();
    return {
      sectionLabel: this.translate.instant('NAV.SECTION_LABEL'),
    };
  });

  ngOnInit(): void {
    this.countryPicker.load();
    // NOTE: the remote's styles.css is injected + awaited by the shell
    // (ensureRemoteStyles) before this route activates — no runtime injection here.
    if (this.userStore.hasPermission('HR_ONBOARDING')) {
      this.http.get<any[]>(`${environment.hrApiUrl}/api/hr/onboarding/pending`).subscribe({
        next: (list) => this.onboardingCount.set(list.length),
        error: () => {},
      });
    }
    const paysId = this.userStore.currentUser()?.paysId;
    // if (paysId && this.userStore.hasPermission('RH_VIEW_CONTRACTS')) {
    //   this.http.get<any[]>(`${environment.hrApiUrl}/api/hr/lifecycle/alerts?paysId=${paysId}&acknowledged=false`).subscribe({
    //     next: list => this.lifecycleAlertCount.set(list.length),
    //     error: () => {},
    //   });
    // }
  }

  onNavClick(item: NavItem): void {
    // Seules des feuilles arrivent ici : depuis la lib 4.27.0, un item à enfants n'émet
    // plus `itemClick`, son clic ne fait que déplier. Le garde sur `children` est donc
    // parti avec la montée de version.
    if (item.route) {
      // Split: a sub-entry's route is multi-segment ('offboarding/type/RESIGNATION'),
      // and one array element per segment is unambiguous where a single slash-bearing
      // string relies on the router re-parsing it.
      this.router.navigate(item.route.split('/'), { relativeTo: this.activatedRoute });
    }
  }

  logout(): void {
    this.auth.logout();
  }
}
