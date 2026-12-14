import { Injectable, WritableSignal, effect, inject } from '@angular/core';
import { clearOnModuleExit } from '../../core/module-zone';

/**
 * Mémoire des filtres des sections de `/rh/admin`, une entrée par section (clé libre,
 * ex. `holidays`, `roles.list`).
 *
 * Une section est un composant qui naît à l'ouverture de sa carte et meurt au retour à
 * l'accueil, ou quand elle ouvre un détail interne (un rôle, une règle de notification) :
 * sans cette mémoire, ses filtres repartaient de zéro à chaque fois.
 *
 * Volontairement en mémoire seulement : un rechargement (F5) repart de sections propres.
 * Quitter le module RH efface tout, et changer d'entité aussi (`clear()`, appelé par
 * `AdminComponent`) : les filtres d'un pays — un département, un rôle — n'ont pas de sens
 * dans un autre, et le changement d'entité reconstruit déjà chaque section.
 */
@Injectable({ providedIn: 'root' })
export class AdminSectionStateService {
  private readonly state = new Map<string, Record<string, unknown>>();

  constructor() {
    clearOnModuleExit(() => { this.state.clear(); });
  }

  save(key: string, values: Record<string, unknown>): void {
    this.state.set(key, values);
  }

  restore(key: string): Record<string, unknown> | null {
    return this.state.get(key) ?? null;
  }

  clear(): void {
    this.state.clear();
  }
}

/**
 * Fait mémoriser à une section de `/rh/admin` les signaux qui décrivent sa vue — recherche,
 * filtres, tri, page, vue — et les lui rend quand elle renaît.
 *
 * À appeler en initialiseur de champ, APRÈS la déclaration des signaux passés :
 *
 *   private readonly memory = rememberAdminState('holidays', {
 *     search: this.search, statusFilter: this.statusFilter, page: this.page,
 *   });
 *
 * La restauration a lieu à la construction, donc avant `ngOnInit` et avant le premier
 * rendu : le premier chargement part déjà des bons filtres, et `daf-filter` — qui ne lit
 * `initialValues` qu'une fois — s'ouvre déjà rempli. Seuls des `WritableSignal` (pas des
 * `input()`) ; jamais la sélection en cours ni un panneau/détail ouvert.
 */
export function rememberAdminState(key: string, signals: Record<string, WritableSignal<any>>): void {
  const store = inject(AdminSectionStateService);

  const saved = store.restore(key);
  if (saved) {
    for (const [name, sig] of Object.entries(signals)) {
      if (name in saved) sig.set(saved[name]);
    }
  }

  // Premier passage après la construction : il réécrit l'état restauré, tel quel.
  effect(() => {
    store.save(key, Object.fromEntries(
      Object.entries(signals).map(([name, sig]) => [name, sig()])));
  });
}
