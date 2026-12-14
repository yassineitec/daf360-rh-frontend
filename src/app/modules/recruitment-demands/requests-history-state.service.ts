import { Injectable } from '@angular/core';
import { clearOnModuleExit } from '../../core/module-zone';

/**
 * Valeurs des signaux d'état de l'Historique des demandes, par nom (voir
 * `RecruitmentDemandListComponent.persisted`) : onglet, vue, et recherche / filtres / tri /
 * pagination de chacun des deux onglets.
 */
export type RequestsHistoryState = Record<string, unknown>;

/**
 * Mémorise les filtres de l'Historique des demandes pour que le retour depuis une fiche
 * retrouve la page telle qu'on l'a quittée — onglet actif compris.
 *
 * Volontairement en mémoire seulement : un rechargement (F5) repart d'une page propre.
 * Changer de module (accueil du shell, autre module) efface l'état ; toute page du
 * module le garde, et revenir par le menu retrouve l'ancien filtre.
 */
@Injectable({ providedIn: 'root' })
export class RequestsHistoryStateService {
  private state: RequestsHistoryState | null = null;

  constructor() {
    clearOnModuleExit(() => { this.state = null; });
  }

  save(state: RequestsHistoryState): void {
    this.state = state;
  }

  restore(): RequestsHistoryState | null {
    return this.state;
  }
}
