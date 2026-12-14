import { inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';

/** Préfixe du module RH sous le shell. */
const MODULE_PREFIX = '/rh';

/**
 * Appelle `onLeave` quand l'utilisateur quitte le module RH pour un autre écran du shell
 * (accueil, Finance, Paie…). Toute page du module — une autre liste, une fiche, l'accueil
 * RH — garde la mémoire des filtres ; changer de module l'efface.
 *
 * App servie seule (chemins sans préfixe) : il n'y a pas d'autre module où aller, la mémoire
 * n'est donc jamais effacée par la navigation.
 *
 * Toujours en mémoire seulement : un rechargement (F5) repart de listes propres.
 *
 * À appeler dans un contexte d'injection (constructeur d'un service `providedIn: 'root'`).
 */
export function clearOnModuleExit(onLeave: () => void): void {
  let underShell = false;
  inject(Router).events
    .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
    .subscribe(e => {
      const path = e.urlAfterRedirects.split(/[?#]/)[0];
      if (path === MODULE_PREFIX || path.startsWith(MODULE_PREFIX + '/')) {
        underShell = true;
        return;
      }
      if (underShell) onLeave();
    });
}
