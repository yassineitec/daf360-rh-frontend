import { Injectable } from '@angular/core';
import { clearOnModuleExit } from '../../core/module-zone';

/** Tout ce qui décrit la page Recrutement telle que l'utilisateur l'a laissée. */
export interface RecrutementState {
  viewMode:          'kanban' | 'list';
  search:            string;
  statusFilter:      string[];
  departmentFilter:  string[];
  demandFilter:      string[];
  createdRange:      Date[] | null;
  sort:              string | null;
  page:              number;
  pageSize:          number;
  columnSortDirs:    Record<string, 'asc' | 'desc'>;
  mobileStageFilter: string | null;
}

/**
 * Mémorise les filtres de la page Recrutement pour que le retour depuis la fiche d'un
 * candidat retrouve la page telle qu'on l'a quittée.
 *
 * Volontairement en mémoire seulement : un rechargement (F5) repart d'une page propre.
 * Changer de module (accueil du shell, autre module) efface l'état ; toute page du
 * module le garde, et revenir par le menu retrouve l'ancien filtre.
 */
@Injectable({ providedIn: 'root' })
export class RecrutementStateService {
  private state: RecrutementState | null = null;

  constructor() {
    clearOnModuleExit(() => { this.state = null; });
  }

  save(state: RecrutementState): void {
    this.state = state;
  }

  restore(): RecrutementState | null {
    return this.state;
  }
}
