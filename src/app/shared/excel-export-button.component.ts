import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

/**
 * Bouton d'export Excel sans texte : flèche de téléchargement + logo Excel « Microsoft 365 »,
 * le libellé passant en info-bulle (`title`) et en nom accessible (`aria-label`). Même rendu
 * que la paie et la facturation (`shared/excel-export-button.component.ts`).
 *
 * Bouton natif plutôt que `daf-button` : celui-ci n'affiche que des glyphes Material Symbols,
 * qui n'ont pas de logo Excel. Styles de composant (pas de classes Tailwind) : une classe
 * inédite n'existerait pas dans le styles.css du remote tant qu'il n'est pas reconstruit.
 *
 * Usage — à l'intérieur de `daf-search-toolbar`, projeté juste à gauche de « Filtres » :
 *   <app-excel-export-button [title]="'COMMON.exportExcel' | translate"
 *     [loading]="exporting()" (pressed)="exportExcel()" />
 */
@Component({
  selector: 'app-excel-export-button',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-flex' },
  styles: [`
    .xls-btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      padding: 8px 12px; border-radius: 10px; cursor: pointer; user-select: none;
      background: transparent; color: var(--color-on-surface, #191c1e);
      border: 1px solid var(--color-outline-variant, #c4c6d0);
      transition: background-color .2s ease, transform .1s ease;
    }
    .xls-btn:hover:not(:disabled) { background: var(--color-surface-container, #eceef0); }
    .xls-btn:active:not(:disabled) { transform: scale(.95); }
    .xls-btn:focus-visible { outline: 2px solid var(--color-primary, #003d9b); outline-offset: 2px; }
    .xls-btn:disabled { opacity: .4; cursor: not-allowed; }
    .xls-btn .material-symbols-outlined { font-size: 20px; line-height: 1; }
    .xls-spin { animation: xls-spin 1s linear infinite; }
    @keyframes xls-spin { to { transform: rotate(360deg); } }
  `],
  template: `
    <button type="button" class="xls-btn"
      [disabled]="disabled() || loading()"
      [attr.aria-disabled]="disabled() || loading()"
      [attr.title]="title()"
      [attr.aria-label]="title()"
      (click)="pressed.emit($event)">
      <span class="material-symbols-outlined" aria-hidden="true"
            [class.xls-spin]="loading()">{{ loading() ? 'progress_activity' : 'download' }}</span>
      <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
        <path d="M8.5 3H14.5V7.5H7V4.5A1.5 1.5 0 0 1 8.5 3Z" fill="#21A366" />
        <path d="M14.5 3H20.5A1.5 1.5 0 0 1 22 4.5V7.5H14.5Z" fill="#33C481" />
        <rect x="7" y="7.5" width="7.5" height="4.5" fill="#107C41" />
        <rect x="14.5" y="7.5" width="7.5" height="4.5" fill="#21A366" />
        <rect x="7" y="12" width="7.5" height="4.5" fill="#185C37" />
        <rect x="14.5" y="12" width="7.5" height="4.5" fill="#107C41" />
        <path d="M7 16.5H22V19.5A1.5 1.5 0 0 1 20.5 21H8.5A1.5 1.5 0 0 1 7 19.5Z" fill="#185C37" />
        <rect x="2" y="6.5" width="11" height="11" rx="1.5" fill="#107C41" />
        <path d="M4 8.5h2.1l1.4 2.3 1.4-2.3H11l-2.4 3.5 2.4 3.5H8.9l-1.4-2.3-1.4 2.3H4l2.4-3.5z" fill="#fff" />
      </svg>
    </button>
  `,
})
export class ExcelExportButtonComponent {
  /** Libellé de l'action (info-bulle + lecteur d'écran) — obligatoire, rien d'autre ne nomme le bouton. */
  readonly title = input.required<string>();
  readonly disabled = input(false);
  readonly loading = input(false);

  readonly pressed = output<MouseEvent>();
}
