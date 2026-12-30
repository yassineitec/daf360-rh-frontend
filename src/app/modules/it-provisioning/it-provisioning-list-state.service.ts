import { Injectable } from '@angular/core';
import { clearOnModuleExit } from '../../core/module-zone';
import { ProvisioningSort } from './sections/it-provisioning-table-section.component';

/** Tout ce qui décrit la liste des provisionnements IT telle que l'utilisateur l'a laissée. */
export interface ItProvisioningListState {
  viewMode:      'grid' | 'list';
  search:        string;
  statusFilter:  string[];
  overdueOnly:   boolean;
  missingFilter: ('HARDWARE' | 'LICENCES' | 'EMAIL')[];
  startRange:    Date[] | null;
  profileFilter:  string[];
  positionFilter: string[];
  sort:          ProvisioningSort | null;
  page:          number;
  pageSize:      number;
}

/**
 * Mémorise les filtres de la liste des provisionnements IT pour que le retour depuis un
 * dossier (fil d'Ariane, bouton Retour) retrouve la liste telle qu'on l'a quittée.
 *
 * Volontairement en mémoire seulement : un rechargement (F5) repart d'une liste propre.
 * Changer de module (accueil du shell, autre module) efface l'état ; toute page du
 * module le garde, et revenir par le menu retrouve l'ancien filtre.
 */
@Injectable({ providedIn: 'root' })
export class ItProvisioningListStateService {
  private state: ItProvisioningListState | null = null;

  constructor() {
    clearOnModuleExit(() => { this.state = null; });
  }

  save(state: ItProvisioningListState): void {
    this.state = state;
  }

  restore(): ItProvisioningListState | null {
    return this.state;
  }
}
