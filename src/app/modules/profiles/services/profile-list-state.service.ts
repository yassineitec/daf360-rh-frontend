import { Injectable } from '@angular/core';
import { clearOnModuleExit } from '../../../core/module-zone';

/** Tout ce qui décrit l'annuaire des profils tel que l'utilisateur l'a laissé. */
export interface ProfileListState {
  searchText: string;
  /** Filtres du panneau, à plat (`hireDate` en `from..to`) — voir `ProfileListComponent.filters`. */
  filters:    Partial<Record<string, string | string[]>>;
  sort:       string | null;
  page:       number;
  pageSize:   number;
  viewMode:   'grid' | 'list';
}

/**
 * Mémorise les filtres de l'annuaire pour que le retour depuis une fiche (fil d'Ariane)
 * retrouve la liste telle qu'on l'a quittée.
 *
 * Volontairement en mémoire seulement : un rechargement (F5) repart d'une liste propre.
 * Changer de module (accueil du shell, autre module) efface l'état ; toute page du
 * module le garde, et revenir par le menu retrouve l'ancien filtre.
 */
@Injectable({ providedIn: 'root' })
export class ProfileListStateService {
  private state: ProfileListState | null = null;

  constructor() {
    clearOnModuleExit(() => { this.state = null; });
  }

  save(state: ProfileListState): void {
    this.state = state;
  }

  restore(): ProfileListState | null {
    return this.state;
  }
}
