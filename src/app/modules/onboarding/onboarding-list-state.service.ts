import { Injectable } from '@angular/core';
import { clearOnModuleExit } from '../../core/module-zone';
import { OnboardingSort } from './sections/onboarding-table-section.component';

/** Tout ce qui décrit la liste des onboardings en attente telle que l'utilisateur l'a laissée. */
export interface OnboardingListState {
  viewMode:        'grid' | 'list';
  search:          string;
  /** Statuts cochés (multi-sélection) ; vide = tous. */
  statusFilter:    string[];
  draftFilter:     '' | 'WITH_DRAFT' | 'NO_DRAFT';
  startRange:      Date[] | null;
  // Plus d'`entityFilter` : le pays vient des drapeaux de la navbar (2026-11-23).
  startPassedOnly: boolean;
  sort:            OnboardingSort | null;
  page:            number;
  pageSize:        number;
}

/**
 * Mémorise les filtres de la liste des onboardings pour que le retour depuis l'assistant
 * d'un candidat retrouve la liste telle qu'on l'a quittée.
 *
 * Volontairement en mémoire seulement : un rechargement (F5) repart d'une liste propre.
 * Changer de module (accueil du shell, autre module) efface l'état ; toute page du
 * module le garde, et revenir par le menu retrouve l'ancien filtre.
 */
@Injectable({ providedIn: 'root' })
export class OnboardingListStateService {
  private state: OnboardingListState | null = null;

  constructor() {
    clearOnModuleExit(() => { this.state = null; });
  }

  save(state: OnboardingListState): void {
    this.state = state;
  }

  restore(): OnboardingListState | null {
    return this.state;
  }
}
