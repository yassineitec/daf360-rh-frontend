import { Injectable } from '@angular/core';
import { clearOnModuleExit } from '../../core/module-zone';
import { DepartureReason } from './models/offboarding.model';
import { OffboardingSort } from './sections/offboarding-table-section.component';

/** Tout ce qui décrit la liste des offboardings telle que l'utilisateur l'a laissée. */
export interface OffboardingListState {
  /**
   * Le motif de la page d'où l'état vient (`type/:reason`), ou null sur la page complète.
   * L'état n'est restauré que sur la même page : celui de « Démission » n'a rien à faire
   * sur la liste complète, et inversement.
   */
  scope:        DepartureReason | null;
  viewMode:     'kanban' | 'list';
  search:       string;
  /** Statuts et motifs cochés (multi-sélection) ; vide = tous. */
  statusFilter: string[];
  reasonFilter: string[];
  lastDayRange: Date[] | null;
  lateOnly:     boolean;
  tableSort:    OffboardingSort | null;
  columnSort:   Record<string, 'asc' | 'desc'>;
  page:         number;
  pageSize:     number;
}

/**
 * Mémorise les filtres de la liste des offboardings pour que le retour depuis un dossier
 * (fil d'Ariane) retrouve la liste telle qu'on l'a quittée.
 *
 * Volontairement en mémoire seulement : un rechargement (F5) repart d'une liste propre.
 * Changer de module (accueil du shell, autre module) efface l'état ; toute page du
 * module le garde, et revenir par le menu retrouve l'ancien filtre.
 */
@Injectable({ providedIn: 'root' })
export class OffboardingListStateService {
  private state: OffboardingListState | null = null;

  constructor() {
    clearOnModuleExit(() => { this.state = null; });
  }

  save(state: OffboardingListState): void {
    this.state = state;
  }

  /** L'état de la page `scope`, ou null s'il n'y en a pas — ou s'il vient d'une autre page. */
  restore(scope: DepartureReason | null): OffboardingListState | null {
    return this.state && this.state.scope === scope ? this.state : null;
  }
}
