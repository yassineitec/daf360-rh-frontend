import { TranslateService } from '@ngx-translate/core';
import { FilterOption, FilterResult, SearchToolbarFilterConfig } from '@khalilrebhiitec/daf360';

/**
 * Shared bits of the « Filtrer » panel of the /rh/admin list sections, so every card's
 * panel reads the same (labels under `ADMIN.filters`) and decodes its result the same way.
 */

/** The panel's chrome (title, buttons, chips), translated, plus the section's seed values. */
export function adminFilterConfig(t: TranslateService, initialValues: FilterResult): SearchToolbarFilterConfig {
  const k = (key: string) => t.instant('ADMIN.filters.' + key);
  return {
    title: k('title'), applyLabel: k('apply'), cancelLabel: k('cancel'), resetLabel: k('reset'),
    triggerLabel: k('trigger'), clearAllLabel: k('clearAll'), removeFilterLabel: k('removeFilter'),
    activeFiltersLabel: k('activeFilters'), align: 'right',
    initialValues,
  };
}

/** A `select` emits a scalar, a `multiselect` an array — normalise to one string, '' when unset. */
export function filterValue(v: unknown): string {
  const raw = Array.isArray(v) ? v[0] : v;
  return raw == null ? '' : String(raw);
}

/** A `multiselect` value as a string array (empty when unset). */
export function filterValues(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter(x => x != null && x !== '').map(String);
  return v == null || v === '' ? [] : [String(v)];
}

/** Seed value of a `select` field: the library expects a `string[]`. */
export function seedSelect(v: string): string[] {
  return v ? [v] : [];
}

/** The usual « Statut » options: active / inactive (values 'true' / 'false'). */
export function activeOptions(t: TranslateService): FilterOption[] {
  return [
    { value: 'true',  label: t.instant('ADMIN.filters.active') },
    { value: 'false', label: t.instant('ADMIN.filters.inactive') },
  ];
}

/** Yes / no options (values 'true' / 'false'). */
export function yesNoOptions(t: TranslateService): FilterOption[] {
  return [
    { value: 'true',  label: t.instant('ADMIN.filters.yes') },
    { value: 'false', label: t.instant('ADMIN.filters.no') },
  ];
}

/** Does a boolean field match a 'true' / 'false' / '' filter ('' = no filter)? */
export function matchesBool(value: boolean | null | undefined, filter: string): boolean {
  return !filter || String(!!value) === filter;
}
