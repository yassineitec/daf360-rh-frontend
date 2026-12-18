import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

export type NoticeTone = 'info' | 'warning' | 'success' | 'danger';

/** Full class literals (Tailwind only generates classes it can read in the source). */
const TONES: Record<NoticeTone, { box: string; icon: string; defaultIcon: string }> = {
  info:    { box: 'bg-primary/5 text-on-surface-variant', icon: 'text-primary', defaultIcon: 'info' },
  warning: { box: 'bg-warning/10 text-on-surface',        icon: 'text-warning', defaultIcon: 'warning' },
  success: { box: 'bg-success/10 text-on-surface',        icon: 'text-success', defaultIcon: 'check_circle' },
  danger:  { box: 'bg-danger/10 text-danger',             icon: 'text-danger',  defaultIcon: 'error' },
};

/**
 * Inline message strip (info / warning / success / danger) shown inside a page, a modal or
 * a drawer. The lib has none (`daf-field-message` only sits under a form control and toasts
 * vanish), so this is the RH project's single version of it: same radius, spacing and
 * colour tokens everywhere. The message is the projected content.
 *
 *   <rh-notice tone="danger">{{ error() }}</rh-notice>
 *   <rh-notice tone="warning" icon="hourglass_top">…</rh-notice>
 */
@Component({
  selector: 'rh-notice',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div class="flex items-start gap-2 rounded-xl px-4 py-3 text-sm" [class]="look().box"
         [attr.role]="tone() === 'danger' ? 'alert' : 'status'">
      <span class="material-symbols-outlined shrink-0 text-[18px]" [class]="look().icon" aria-hidden="true">
        {{ icon() || look().defaultIcon }}
      </span>
      <div class="min-w-0 flex-1"><ng-content /></div>
    </div>
  `,
})
export class NoticeComponent {
  readonly tone = input<NoticeTone>('info');
  /** Material Symbol; defaults to the tone's icon. */
  readonly icon = input<string>('');

  protected readonly look = computed(() => TONES[this.tone()]);
}
