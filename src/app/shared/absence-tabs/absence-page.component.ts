import { ChangeDetectionStrategy, Component, computed, forwardRef, inject, linkedSignal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { PageMotion, PermissionService, tabParam } from '@khalilrebhiitec/daf360';

import { AbsenceFamily, AbsenceTabHost, visibleAbsenceTabs } from './absence-tabs';
import { CongeInboxComponent } from '../../modules/conges/conge-inbox.component';
import { CongeSettleComponent } from '../../modules/conges/conge-settle.component';
import { CongeModificationsComponent } from '../../modules/conges/conge-modifications.component';
import { CongeHistoryComponent } from '../../modules/conges/conge-history.component';
import { AutorisationListComponent } from '../../modules/autorisations/autorisation-list.component';
import { TeletravailListComponent } from '../../modules/teletravail/teletravail-list.component';

/**
 * La page d'une famille d'absences (`/rh/conges`, `/rh/regularisations`, `/rh/autorisations`, `/rh/teletravail`,
 * famille lue dans `data.family` de la route). Un seul chemin : l'onglet est dans `?tab=`, et
 * changer d'onglet remplace l'écran affiché sans navigation de route — comme la fiche affaire.
 *
 * Chaque écran reste son propre composant (en-tête, KPI, filtres mémorisés sous sa propre
 * clé) ; il reçoit son périmètre en `@Input` au lieu de le lire dans les données de route.
 * Changer d'onglet détruit l'écran quitté et crée le nouveau : chacun recharge ses données.
 */
@Component({
  selector: 'rh-absence-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CongeInboxComponent, CongeSettleComponent, CongeModificationsComponent, CongeHistoryComponent,
    AutorisationListComponent, TeletravailListComponent,
  ],
  providers: [{ provide: AbsenceTabHost, useExisting: forwardRef(() => AbsencePageComponent) }],
  host: { class: 'block' },
  template: `
    @switch (family + ':' + shown()) {
      @case ('conges:inbox')         { <app-conge-inbox /> }
      @case ('conges:team')          { <app-conge-history scope="team" /> }
      @case ('conges:global')        { <app-conge-history scope="global" /> }

      @case ('regularisations:settle')        { <app-conge-settle /> }
      @case ('regularisations:modif-manager') { <app-conge-modifications stage="manager" /> }
      @case ('regularisations:modif-hr')      { <app-conge-modifications stage="hr" /> }

      @case ('autorisations:queue')  { <app-autorisation-list scope="queue" /> }
      @case ('autorisations:mine')   { <app-autorisation-list scope="mine" /> }
      @case ('autorisations:team')   { <app-autorisation-list scope="team" /> }
      @case ('autorisations:global') { <app-autorisation-list scope="global" /> }

      @case ('teletravail:queue')    { <app-teletravail-list scope="queue" /> }
      @case ('teletravail:mine')     { <app-teletravail-list scope="mine" /> }
      @case ('teletravail:team')     { <app-teletravail-list scope="team" /> }
      @case ('teletravail:global')   { <app-teletravail-list scope="global" /> }
    }
  `,
})
export class AbsencePageComponent extends AbsenceTabHost {
  private readonly route = inject(ActivatedRoute);
  private readonly perms = inject(PermissionService);

  readonly family = this.route.snapshot.data['family'] as AbsenceFamily;

  readonly basePath = ['/', ...this.route.snapshot.pathFromRoot.flatMap(r => r.url.map(s => s.path))];

  /** Les permissions sont chargées avant l'entrée dans le RH (guard du shell) : liste fixe. */
  private readonly tabs = visibleAbsenceTabs(this.perms, this.family);
  readonly visibleTabs = computed(() => this.tabs);

  /** `?tab=` — onglet inconnu ou non autorisé → premier onglet autorisé. */
  readonly active = tabParam(this.tabs.map(t => t.id), this.tabs[0]?.id ?? '');

  /**
   * Ce qui est réellement affiché. `tabParam` corrige une valeur interdite dans un effet,
   * donc après un premier rendu : sans ce garde, un `?tab=` forgé ferait créer l'écran — et
   * partir ses appels en 403 — avant la correction.
   */
  readonly shown = computed(() => {
    const id = this.active();
    return this.tabs.some(t => t.id === id) ? id : (this.tabs[0]?.id ?? '');
  });

  /**
   * Comme /rh/requests : le glissement et le squelette pleine page de `daf-page` ne jouent qu'à
   * l'arrivée sur la page. Dès que l'onglet change
   * (clic, retour arrière), l'en-tête, les KPI et les onglets restent affichés et seul le
   * tableau montre son chargement.
   */
  readonly motion = linkedSignal<string, PageMotion>({
    source: this.shown,
    computation: (_tab, previous) => (previous ? 'none' : 'slide'),
  });
}
