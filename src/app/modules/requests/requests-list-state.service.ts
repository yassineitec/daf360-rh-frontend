import { Injectable } from '@angular/core';
import { clearOnModuleExit } from '../../core/module-zone';

/**
 * Valeurs des signaux d'état de la page `/rh/requests`, par nom. Deux parties : `list` —
 * la page et son onglet « Demande » (`RequestListComponent`) — et `validation` — l'onglet
 * « Demande de recrutement » (`RecruitmentValidationSectionComponent`), qui tient ses
 * propres filtres.
 */
export type RequestsListPart = 'list' | 'validation';
export type RequestsListValues = Record<string, unknown>;

/**
 * Mémorise les filtres de la page Demandes pour que le retour depuis une fiche retrouve la
 * page telle qu'on l'a quittée — onglet actif compris.
 *
 * Volontairement en mémoire seulement : un rechargement (F5) repart d'une page propre.
 * Changer de module (accueil du shell, autre module) efface l'état ; toute page du
 * module le garde, et revenir par le menu retrouve l'ancien filtre.
 */
@Injectable({ providedIn: 'root' })
export class RequestsListStateService {
  private state: Partial<Record<RequestsListPart, RequestsListValues>> = {};

  constructor() {
    clearOnModuleExit(() => { this.state = {}; });
  }

  save(part: RequestsListPart, values: RequestsListValues): void {
    this.state[part] = values;
  }

  restore(part: RequestsListPart): RequestsListValues | null {
    return this.state[part] ?? null;
  }
}
