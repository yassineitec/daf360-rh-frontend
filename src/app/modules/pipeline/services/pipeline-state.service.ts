import { Injectable } from '@angular/core';
import { clearOnModuleExit } from '../../../core/module-zone';
import { PipelineTableSort } from '../sections/pipeline-table-section.component';

/** Tout ce qui décrit le tableau des candidatures (`/rh/candidates`) tel que l'utilisateur l'a laissé. */
export interface PipelineState {
  viewMode:          'kanban' | 'list';
  search:            string;
  stageFilter:       string[];
  demandFilter:      string[];
  minFitFilter:      string;
  urgentOnly:        boolean;
  columnSortDirs:    Record<string, 'asc' | 'desc'>;
  mobileStageFilter: string | null;
  listSort:          PipelineTableSort | null;
}

/**
 * Mémorise les filtres du tableau des candidatures pour que le retour depuis la fiche
 * d'un candidat (fil d'Ariane) retrouve la page telle qu'on l'a quittée.
 *
 * Volontairement en mémoire seulement : un rechargement (F5) repart d'une page propre.
 * Changer de module (accueil du shell, autre module) efface l'état ; toute page du
 * module le garde, et revenir par le menu retrouve l'ancien filtre.
 */
@Injectable({ providedIn: 'root' })
export class PipelineStateService {
  private state: PipelineState | null = null;

  constructor() {
    clearOnModuleExit(() => { this.state = null; });
  }

  save(state: PipelineState): void {
    this.state = state;
  }

  restore(): PipelineState | null {
    return this.state;
  }
}
