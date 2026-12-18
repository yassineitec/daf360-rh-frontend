import { Signal, computed, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of } from 'rxjs';
import type { SelectOption } from '@khalilrebhiitec/daf360';
import { CountryPickerService } from '../../core/country-picker.service';
import { injectHeaderPays } from '../../core/header-pays';

/**
 * Pays qu'une carte de /rh/admin AFFICHE, tirés des drapeaux de la barre (même règle que
 * la carte Listes) :
 * - un ou plusieurs drapeaux cochés → exactement ces pays ;
 * - aucun (« Tous les pays ») → tous les pays du sélecteur (périmètre du rôle) ;
 * - en attendant cette liste (ou si elle est vide) → l'entité `paysId` passée par /rh/admin.
 *
 * À appeler dans un contexte d'injection (initialiseur de champ d'un composant).
 * `paysId` = l'entité passée par la page (signal ou fonction qui la lit).
 */
export function injectAdminViewPays(paysId: () => number | null | undefined) {
  const headerPays = injectHeaderPays();
  const countryPicker = inject(CountryPickerService);

  const ids: Signal<number[]> = computed(() => {
    const flags = (headerPays() ?? '').split(',')
      .map(Number).filter(id => Number.isInteger(id) && id > 0);
    if (flags.length) return flags;
    const all = [...new Set(countryPicker.countries().map(c => Number(c.id)))]
      .filter(id => Number.isInteger(id) && id > 0).sort((a, b) => a - b);
    if (all.length) return all;
    const own = paysId();
    return own != null ? [own] : [];
  });

  /** Plusieurs pays affichés → colonne Pays + choix du pays à la création. */
  const multi = computed(() => ids().length > 1);

  /** Pays proposé par défaut (création, réglage unique) : l'entité si affichée, sinon le premier. */
  const main = computed<number | null>(() => {
    const list = ids();
    const own = paysId() ?? null;
    return own != null && list.includes(own) ? own : (list[0] ?? own);
  });

  /** Clé texte (`64,179`) : un `effect` qui la compare ne recharge que sur un VRAI changement. */
  const key = computed(() => ids().join(','));

  function label(id: number | null | undefined): string {
    if (id == null) return '';
    return countryPicker.countries().find(c => Number(c.id) === id)?.label ?? `#${id}`;
  }

  function flag(id: number | null | undefined): string | undefined {
    if (id == null) return undefined;
    return countryPicker.countries().find(c => Number(c.id) === id)?.flagClass;
  }

  /** Pays affichés, pour un `daf-select` (valeurs en chaîne). */
  const options = computed<SelectOption[]>(() =>
    ids().map(id => ({ value: String(id), label: label(id) })));

  /** Rang d'un pays dans l'ordre des drapeaux, pour ranger les lignes par pays. */
  function rank(id: number | null | undefined): number {
    const i = id == null ? -1 : ids().indexOf(id);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  }

  return { ids, multi, main, key, label, flag, options, rank };
}

export type AdminViewPays = ReturnType<typeof injectAdminViewPays>;

/**
 * Un appel par pays (les endpoints RH n'en lisent qu'un), résultats concaténés.
 * Un pays refusé (hors périmètre) ne bloque pas les autres : il ne donne rien.
 * `allFailed` = tous les appels ont échoué (à afficher comme une erreur de chargement).
 * `byPays` garde la réponse de chaque pays, pour les éléments où le back ne renvoie pas le pays.
 */
export function loadPerPays<T>(
  ids: number[],
  call: (paysId: number) => Observable<T[]>,
): Observable<{ items: T[]; allFailed: boolean; byPays: Map<number, T[]> }> {
  if (!ids.length) return of({ items: [], allFailed: false, byPays: new Map() });
  let failed = 0;
  return forkJoin(ids.map(p => call(p).pipe(
    map(list => list ?? []),
    catchError(() => { failed++; return of([] as T[]); }),
  ))).pipe(map(lists => ({
    items: lists.flat(),
    allFailed: failed === ids.length,
    byPays: new Map(ids.map((p, i) => [p, lists[i]] as const)),
  })));
}
