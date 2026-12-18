import {
  ChangeDetectionStrategy, Component, effect, inject, input, output, signal, untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { FormFieldComponent } from '@khalilrebhiitec/daf360';
import { Subject, catchError, debounceTime, map, of, switchMap } from 'rxjs';

import { CitySuggestion } from './mission.model';
import { MissionService } from './mission.service';

/** Wait this long after the last keystroke before asking the server. */
const DEBOUNCE_MS = 250;

/**
 * « Ville de destination »: a free-text field that proposes the cities of the chosen country
 * as the user types (GET /api/hr/missions/cities — the server proxies the maps provider).
 *
 * A suggestion is a help, never a constraint: whatever is typed stays the value, a pick only
 * replaces it. No country (« Autre pays »), a provider that is off or failing → no list, the
 * field behaves exactly like the plain one it replaces.
 *
 * Keyboard: ↓ / ↑ move, Entrée picks, Échap closes. The list closes when the focus leaves.
 */
@Component({
  selector: 'rh-city-autocomplete',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormFieldComponent, TranslatePipe],
  template: `
    <div class="relative"
         (keydown)="onKeydown($event)"
         (focusin)="focused.set(true)"
         (focusout)="onFocusOut($event)">
      <daf-form-field
        [value]="value()"
        [options]="{
          label: label(),
          placeholder: placeholder(),
          hint: country() ? ('MISSIONS.FORM.CITY_SUGGEST_HINT' | translate) : undefined,
          required: true, maxLength: 120, fullWidth: true, prefixIcon: country() ? 'location_on' : undefined
        }"
        (valueChange)="onType($event)" />

      @if (showList()) {
        <ul role="listbox"
            class="absolute left-0 right-0 top-[80px] z-50 max-h-64 overflow-auto rounded-xl border border-outline-variant bg-white py-1 shadow-xl">
          @if (loading() && !suggestions().length) {
            <li class="flex items-center gap-2 px-4 py-2 text-body-sm text-on-surface-variant">
              <span class="material-symbols-outlined animate-spin text-[18px]">progress_activity</span>
              {{ 'MISSIONS.FORM.CITY_SEARCHING' | translate }}
            </li>
          }
          @for (s of suggestions(); track s.name + '|' + s.region; let i = $index) {
            <li role="option"
                [attr.aria-selected]="i === active()"
                class="flex cursor-pointer items-center gap-3 px-4 py-2"
                [class]="i === active() ? 'bg-surface-container-high' : 'hover:bg-surface-container-low'"
                (mousedown)="$event.preventDefault()"
                (mouseenter)="active.set(i)"
                (click)="pick(s)">
              <span class="material-symbols-outlined text-[18px] text-on-surface-variant">location_on</span>
              <span class="flex min-w-0 flex-col">
                <span class="truncate text-body-md text-on-surface">{{ s.name }}</span>
                @if (s.region) {
                  <span class="truncate text-body-sm text-on-surface-variant">{{ s.region }}</span>
                }
              </span>
            </li>
          }
          @if (!loading() && !suggestions().length) {
            <li class="px-4 py-2 text-body-sm text-on-surface-variant">
              {{ 'MISSIONS.FORM.CITY_NO_MATCH' | translate }}
            </li>
          }
        </ul>
      }
    </div>
  `,
})
export class CityAutocompleteComponent {
  private missions = inject(MissionService);

  readonly value       = input<string>('');
  /** ISO alpha-2 of the destination country; null = no suggestions (free text only). */
  readonly country     = input<string | null>(null);
  readonly label       = input<string>('');
  readonly placeholder = input<string>('');

  readonly valueChange = output<string>();

  protected readonly suggestions = signal<CitySuggestion[]>([]);
  protected readonly loading     = signal(false);
  protected readonly focused     = signal(false);
  /** The list is open: something was typed since the last pick / Échap. */
  protected readonly open        = signal(false);
  protected readonly active      = signal(-1);

  private readonly query$ = new Subject<{ country: string; q: string }>();

  constructor() {
    this.query$.pipe(
      debounceTime(DEBOUNCE_MS),
      switchMap(({ country, q }) => this.missions.citySuggestions(country, q).pipe(
        catchError(() => of([] as CitySuggestion[])),
        map(rows => ({ q, rows })),
      )),
      takeUntilDestroyed(),
    ).subscribe(({ q, rows }) => {
      // A late answer for a query the field no longer holds is dropped — the newer one is on its way.
      if (q.toLowerCase() !== (this.value() ?? '').trim().toLowerCase()) return;
      this.loading.set(false);
      this.suggestions.set(rows);
      this.active.set(rows.length ? 0 : -1);
    });

    // Another country: the old list means nothing any more.
    effect(() => {
      this.country();
      untracked(() => this.reset());
    });
  }

  /** Open while typing: « searching », the cities, or « no city found » once the server has answered. */
  protected showList(): boolean {
    return !!this.country() && this.focused() && this.open() && !!this.value()?.trim();
  }

  protected onType(raw: unknown): void {
    const text = typeof raw === 'string' ? raw : '';
    this.valueChange.emit(text);
    const country = this.country();
    const q = text.trim();
    if (!country || !q) {
      this.reset();
      return;
    }
    this.open.set(true);
    // Loading from the keystroke, not from the request: no « no city found » during the debounce.
    this.loading.set(true);
    this.query$.next({ country, q });
  }

  protected pick(s: CitySuggestion): void {
    this.valueChange.emit(s.name);
    this.open.set(false);
    this.active.set(-1);
  }

  protected onKeydown(e: KeyboardEvent): void {
    if (!this.showList()) return;
    const rows = this.suggestions();
    switch (e.key) {
      case 'ArrowDown':
        if (!rows.length) return;
        e.preventDefault();
        this.active.set((this.active() + 1) % rows.length);
        break;
      case 'ArrowUp':
        if (!rows.length) return;
        e.preventDefault();
        this.active.set((this.active() - 1 + rows.length) % rows.length);
        break;
      case 'Enter': {
        const row = rows[this.active()];
        if (!row) return;
        e.preventDefault();
        this.pick(row);
        break;
      }
      case 'Escape':
        // Closes the list only — not the modal around it.
        e.preventDefault();
        e.stopPropagation();
        this.open.set(false);
        break;
    }
  }

  /** Focus moving inside the component (field → option) keeps the list open. */
  protected onFocusOut(e: FocusEvent): void {
    const next = e.relatedTarget as Node | null;
    if (next && (e.currentTarget as HTMLElement).contains(next)) return;
    this.focused.set(false);
    this.open.set(false);
  }

  private reset(): void {
    this.suggestions.set([]);
    this.loading.set(false);
    this.open.set(false);
    this.active.set(-1);
  }
}
