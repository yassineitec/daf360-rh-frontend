import { Injectable } from '@angular/core';
import { clearOnModuleExit } from '../../core/module-zone';
import { ProvisioningSort } from './sections/it-provisioning-table-section.component';

/** Tout ce qui décrit l'historique des provisionnements IT tel que l'utilisateur l'a laissé. */
export interface ItProvisioningHistoryState {
  viewMode:          'grid' | 'list';
  search:            string;
  completedRange:    Date[] | null;
  startRange:        Date[] | null;
  profileFilter:     string[];
  positionFilter:    string[];
  completedByFilter: string[];
  sort:              ProvisioningSort | null;
  page:              number;
  pageSize:          number;
}

/**
 * Mémorise les filtres de l'historique des provisionnements IT pour que le retour depuis un
 * dossier (fil d'Ariane, bouton Retour) retrouve l'historique tel qu'on l'a quitté — même
 * principe que `ItProvisioningListStateService` pour la liste en cours.
 *
 * Volontairement en mémoire seulement : un rechargement (F5) repart d'un historique propre.
 * Changer de module (accueil du shell, autre module) efface l'état ; toute page du
 * module le garde.
 */
@Injectable({ providedIn: 'root' })
export class ItProvisioningHistoryStateService {
  private state: ItProvisioningHistoryState | null = null;

  constructor() {
    clearOnModuleExit(() => { this.state = null; });
  }

  save(state: ItProvisioningHistoryState): void {
    this.state = state;
  }

  restore(): ItProvisioningHistoryState | null {
    return this.state;
  }
}
