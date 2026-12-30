import { ChangeDetectionStrategy, Component, Signal, WritableSignal, computed, inject } from '@angular/core';
import { CanActivateFn, Router, UrlTree } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { BreadcrumbItem, PageMotion, PermissionService, TabItem, TabsComponent } from '@khalilrebhiitec/daf360';

/**
 * Congés, autorisations et télétravail — chaque famille est UNE entrée du groupe « Absences »
 * du sidebar et UNE page (`/rh/conges`, `/rh/autorisations`, `/rh/teletravail`) ; ses écrans
 * (À traiter, Mon équipe, Tous…) sont des onglets de cette page.
 *
 * Même chemin pour tous les onglets, comme la fiche affaire de Finance : l'onglet ouvert est
 * dans `?tab=` (`tabParam` de la lib), changer d'onglet ne navigue pas. F5, signet, lien
 * partagé et précédent/suivant restaurent l'onglet.
 *
 * Les anciennes URL (`conges/inbox`, `conges/modifications/hr`…) redirigent vers
 * `conges?tab=…` (`absenceLegacyTabGuard`) : notifications, raccourcis de l'accueil et guides
 * qui y pointent arrivent toujours au bon onglet.
 *
 * Les codes de chaque onglet sont ceux de son ancienne route : un onglet n'est affiché — et
 * ouvert — que pour qui en a un.
 */
export type AbsenceFamily = 'conges' | 'regularisations' | 'autorisations' | 'teletravail';

export interface AbsenceTabDef {
  /** Valeur de `?tab=`. */
  id: string;
  /** Ancien chemin sous la famille, encore accepté (redirigé vers `?tab=id`). */
  legacyPath: string;
  labelKey: string;
  icon: string;
  /** Any-of, comme `permissionGuard`. */
  permissions: string[];
}

export interface AbsenceFamilyDef {
  titleKey: string;
  icon: string;
  tabs: AbsenceTabDef[];
}

export const ABSENCE_FAMILIES: Record<AbsenceFamily, AbsenceFamilyDef> = {
  conges: {
    titleKey: 'NAV.CONGES',
    icon: 'beach_access',
    tabs: [
      { id: 'inbox', legacyPath: 'inbox', labelKey: 'NAV.CONGES_INBOX', icon: 'inbox', permissions: ['GET_LEAVES', 'RESPONSE_LEAVE'] },
      { id: 'team', legacyPath: 'team', labelKey: 'NAV.CONGES_TEAM', icon: 'groups', permissions: ['GET_EMPLOYEES_LEAVES'] },
      { id: 'global', legacyPath: 'global', labelKey: 'NAV.CONGES_GLOBAL', icon: 'history', permissions: ['GET_GLOBAL_LEAVES'] },
    ],
  },
  // Régularisation — 2026-12-30 : les trois écrans de correction des congés (saisies RH pour
  // autrui, modifications à valider par le responsable puis par les RH) quittent la page
  // Congés pour leur propre page, /rh/regularisations, sous Congés dans le sidebar.
  // `legacyPath` = leur ancien chemin SOUS /rh/conges : voir `congesMovedTabRoutes`.
  regularisations: {
    titleKey: 'NAV.REGULARISATIONS',
    icon: 'event_repeat',
    tabs: [
      { id: 'settle', legacyPath: 'settle', labelKey: 'NAV.CONGES_SETTLE', icon: 'sync', permissions: ['SETTLE_LEAVES'] },
      { id: 'modif-manager', legacyPath: 'modifications/manager', labelKey: 'NAV.CONGES_MODIF_MANAGER', icon: 'edit_calendar', permissions: ['RESPOND_MODIFICATION_MANAGER'] },
      { id: 'modif-hr', legacyPath: 'modifications/hr', labelKey: 'NAV.CONGES_MODIF_HR', icon: 'published_with_changes', permissions: ['RESPOND_MODIFICATION_HR'] },
    ],
  },
  autorisations: {
    titleKey: 'NAV.AUTORISATIONS',
    icon: 'schedule',
    tabs: [
      { id: 'queue', legacyPath: 'queue', labelKey: 'NAV.AUTORISATIONS_QUEUE', icon: 'inbox', permissions: ['GET_LEAVES', 'RESPONSE_LEAVE'] },
      { id: 'mine', legacyPath: 'mine', labelKey: 'NAV.AUTORISATIONS_MINE', icon: 'person', permissions: ['ADD_LEAVE', 'GET_LEAVES'] },
      { id: 'team', legacyPath: 'team', labelKey: 'NAV.AUTORISATIONS_TEAM', icon: 'groups', permissions: ['GET_EMPLOYEES_LEAVES'] },
      { id: 'global', legacyPath: 'global', labelKey: 'NAV.AUTORISATIONS_GLOBAL', icon: 'history', permissions: ['GET_GLOBAL_LEAVES'] },
    ],
  },
  teletravail: {
    titleKey: 'NAV.TELETRAVAIL',
    icon: 'home_work',
    tabs: [
      // Review RH-043 : la file décide, PUT /{id}/decision exige RESPONSE_LEAVE.
      { id: 'queue', legacyPath: 'queue', labelKey: 'NAV.TELETRAVAIL_QUEUE', icon: 'inbox', permissions: ['RESPONSE_LEAVE'] },
      { id: 'mine', legacyPath: 'mine', labelKey: 'NAV.TELETRAVAIL_MINE', icon: 'person', permissions: ['ADD_LEAVE', 'GET_LEAVES'] },
      { id: 'team', legacyPath: 'team', labelKey: 'NAV.TELETRAVAIL_TEAM', icon: 'groups', permissions: ['GET_EMPLOYEES_LEAVES'] },
      { id: 'global', legacyPath: 'global', labelKey: 'NAV.TELETRAVAIL_GLOBAL', icon: 'history', permissions: ['GET_GLOBAL_LEAVES'] },
    ],
  },
};

/** Union des codes des onglets d'une famille — l'entrée du sidebar s'affiche dès qu'un onglet le peut. */
export function absenceFamilyPermissions(family: AbsenceFamily): string[] {
  return [...new Set(ABSENCE_FAMILIES[family].tabs.flatMap(t => t.permissions))];
}

/**
 * L'état d'onglet de la page hôte (`AbsencePageComponent`), injecté par la barre d'onglets et
 * le fil d'Ariane des écrans qu'elle affiche. Classe abstraite = jeton DI, sans dépendance de
 * ce fichier vers la page hôte (qui importe les écrans, qui importent ce fichier).
 */
export abstract class AbsenceTabHost {
  abstract readonly family: AbsenceFamily;
  /** Onglet ouvert, lié à `?tab=` ; toujours un onglet autorisé. */
  abstract readonly shown: Signal<string>;
  /** Écrire ici change `?tab=` (sans navigation de route). */
  abstract readonly active: WritableSignal<string>;
  /** URL absolue de la page (`/rh/conges`), sans `?tab=` — le lien du titre du fil d'Ariane. */
  abstract readonly basePath: string[];
  /** Onglets autorisés, dans l'ordre. */
  abstract readonly visibleTabs: Signal<AbsenceTabDef[]>;
  /** `slide` à l'arrivée sur la page, `none` après un changement d'onglet. */
  abstract readonly motion: Signal<PageMotion>;
}

/**
 * Fil d'Ariane « Congés › onglet actif ». À appeler dans un initialiseur de champ d'un écran
 * affiché par la page hôte. Le titre ramène à l'onglet par défaut (même page, sans `?tab=`).
 */
export function absenceBreadcrumbs(): Signal<BreadcrumbItem[]> {
  const translate = inject(TranslateService);
  const host = inject(AbsenceTabHost);
  return computed(() => {
    translate.currentLang();
    const def = ABSENCE_FAMILIES[host.family];
    const tab = def.tabs.find(t => t.id === host.shown());
    return [
      { label: translate.instant(def.titleKey), link: host.basePath },
      ...(tab ? [{ label: translate.instant(tab.labelKey) }] : []),
    ];
  });
}

/**
 * Ancienne URL d'un onglet (`/rh/conges/modifications/hr?x=1`) → page de la famille avec
 * l'onglet (`/rh/conges?x=1&tab=modif-hr`). Les autres paramètres sont gardés.
 */
export function absenceLegacyTabGuard(family: AbsenceFamily, tabId: string): CanActivateFn {
  return (route, state): UrlTree => {
    const router = inject(Router);
    const tab = ABSENCE_FAMILIES[family].tabs.find(t => t.id === tabId)!;
    const path = state.url.split(/[?#]/)[0].replace(/\/+$/, '');
    const base = path.endsWith('/' + tab.legacyPath) ? path.slice(0, -(tab.legacyPath.length + 1)) : path;
    const tree = router.parseUrl(base || '/');
    tree.queryParams = { ...route.queryParams, tab: tab.id };
    tree.fragment = route.fragment;
    return tree;
  };
}

/** Les routes des anciens chemins d'une famille, à mettre à côté de la route `''` de sa page. */
export function absenceLegacyRoutes(family: AbsenceFamily) {
  return ABSENCE_FAMILIES[family].tabs.map(t => ({
    path: t.legacyPath,
    canActivate: [absenceLegacyTabGuard(family, t.id)],
    children: [],
  }));
}

/**
 * La barre d'onglets, posée par chaque écran sous ses cartes KPI (en-tête › KPI › onglets ›
 * barre d'outils). Elle lit et écrit l'état de la page hôte.
 */
@Component({
  selector: 'rh-absence-tabs',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TabsComponent],
  host: { class: 'block' },
  template: `
    <daf-tabs
      variant="underline"
      style="--daf-tabs-fade: var(--color-background)"
      [idPrefix]="'absences-' + host.family"
      [tabs]="tabs()"
      [active]="host.shown()"
      (activeChange)="host.active.set($event)" />
  `,
})
export class AbsenceTabsComponent {
  private readonly translate = inject(TranslateService);
  protected readonly host = inject(AbsenceTabHost);

  protected readonly tabs = computed<TabItem[]>(() => {
    this.translate.currentLang();
    return this.host.visibleTabs()
      .map(t => ({ id: t.id, label: this.translate.instant(t.labelKey), icon: t.icon }));
  });
}

/** Onglets d'une famille que l'utilisateur peut ouvrir. */
export function visibleAbsenceTabs(perms: PermissionService, family: AbsenceFamily): AbsenceTabDef[] {
  return ABSENCE_FAMILIES[family].tabs.filter(t => perms.hasAny(t.permissions));
}

/** Animation de `daf-page` pour un écran affiché par la page hôte : `[motion]="pageMotion()"`. */
export function absencePageMotion(): Signal<PageMotion> {
  return inject(AbsenceTabHost).motion;
}

/**
 * Les onglets passés de Congés à Régularisation (2026-12-30). Les liens qui visent encore
 * l'ancien emplacement — notifications du backend (`/rh/conges/modifications/hr`), signets,
 * `/rh/conges?tab=settle` — arrivent sur `/rh/regularisations?tab=…`, autres paramètres gardés.
 */
function toRegularisations(state: { url: string }, queryParams: Record<string, unknown>, fragment: string | null,
                           tabId: string, congesSuffix: string): UrlTree {
  const router = inject(Router);
  const path = state.url.split(/[?#]/)[0].replace(/\/+$/, '');
  const suffix = '/conges' + (congesSuffix ? '/' + congesSuffix : '');
  const base = path.endsWith(suffix) ? path.slice(0, -suffix.length) : path.replace(/\/conges(\/.*)?$/, '');
  const tree = router.parseUrl((base || '') + '/regularisations');
  tree.queryParams = { ...queryParams, tab: tabId };
  tree.fragment = fragment;
  return tree;
}

/** Les anciens chemins `/rh/conges/<legacyPath>` des onglets de Régularisation. */
export function congesMovedTabRoutes() {
  return ABSENCE_FAMILIES.regularisations.tabs.map(t => ({
    path: t.legacyPath,
    canActivate: [((route, state) =>
      toRegularisations(state, route.queryParams, route.fragment, t.id, t.legacyPath)) as CanActivateFn],
    children: [],
  }));
}

/** `/rh/conges?tab=settle` (ancien onglet) → `/rh/regularisations?tab=settle`. */
export const congesMovedTabGuard: CanActivateFn = (route, state) => {
  const tab = route.queryParams['tab'];
  return ABSENCE_FAMILIES.regularisations.tabs.some(t => t.id === tab)
    ? toRegularisations(state, route.queryParams, route.fragment, tab, '')
    : true;
};
