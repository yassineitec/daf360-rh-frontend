import { Injectable } from '@angular/core';
import { clearOnModuleExit } from '../../core/module-zone';

/** Tout ce qui décrit la liste des candidats (`/rh/candidates/list`) telle que l'utilisateur l'a laissée. */
export interface CandidateListState {
  search:           string;
  statusFilter:     string[];
  departmentFilter: string[];
  demandFilter:     string[];
  createdRange:     Date[] | null;
  sort:             string | null;
  page:             number;
  pageSize:         number;
}

/**
 * Mémorise les filtres de la liste des candidats pour que le retour depuis la fiche d'un
 * candidat retrouve la liste telle qu'on l'a quittée.
 *
 * Volontairement en mémoire seulement : un rechargement (F5) repart d'une liste propre.
 * Changer de module (accueil du shell, autre module) efface l'état ; toute page du
 * module le garde, et revenir par le menu retrouve l'ancien filtre.
 */
@Injectable({ providedIn: 'root' })
export class CandidateListStateService {
  private state: CandidateListState | null = null;

  constructor() {
    clearOnModuleExit(() => { this.state = null; });
  }

  save(state: CandidateListState): void {
    this.state = state;
  }

  restore(): CandidateListState | null {
    return this.state;
  }
}
