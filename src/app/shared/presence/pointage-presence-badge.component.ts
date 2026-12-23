import {
  ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, signal,
} from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { catchError, of, switchMap, timer } from 'rxjs';
import { environment } from '../../../environments/environment';

/** POST /log/v1/status/presence — see PresenceBadge in log-service (log V13). */
interface PresenceBadge {
  userId: number;
  status: string | null;
  statusLabel: string | null;
  color: string | null;
  icon: string | null;
  since: string | null;
}

/**
 * The employee's CURRENT pointage status on their RH profile (log V13): a coloured dot and
 * the status label, « Hors ligne » when nothing was recorded today.
 *
 * Self-contained on purpose — the status lives in DAF360_LOG, which rh-service cannot read,
 * so this goes straight to the log service (same pattern as PointageStatusService) and
 * refreshes once a minute. Renders nothing until the first answer, and nothing on failure:
 * a profile must never look broken because pointage is down.
 */
@Component({
  selector: 'rh-pointage-presence-badge',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe],
  host: { class: 'contents' },
  template: `
    @if (badge(); as b) {
      <span
        class="inline-flex max-w-full items-center gap-1.5 rounded-full bg-surface-container px-3 py-1
               text-[12px] font-semibold text-on-surface-variant"
        [title]="b.status ? ('PROFILES.DETAIL.PRESENCE_SINCE' | translate: { time: sinceTime(b) }) : ''">
        <span class="size-2 shrink-0 rounded-full"
              [style.background-color]="b.status ? (b.color || '#64748B') : '#CBD5E1'"></span>
        <span class="truncate">
          {{ b.status ? (b.statusLabel || b.status) : ('PROFILES.DETAIL.PRESENCE_OFFLINE' | translate) }}
        </span>
      </span>
    }
  `,
})
export class PointagePresenceBadgeComponent {
  private readonly http = inject(HttpClient);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  readonly userId = input<number | null | undefined>(null);
  protected readonly badge = signal<PresenceBadge | null>(null);

  private sub?: { unsubscribe(): void };

  constructor() {
    effect(() => {
      const id = this.userId();
      this.sub?.unsubscribe();
      this.badge.set(null);
      if (!id) return;
      this.sub = timer(0, 60_000).pipe(
        switchMap(() => this.http.post<PresenceBadge[]>(
          environment.logApiUrl + '/log/v1/status/presence?lang=' + (this.translate.currentLang() ?? 'fr'),
          { userIds: [id] },
          { withCredentials: true },
        ).pipe(catchError(() => of(null)))),
        takeUntilDestroyed(this.destroyRef),
      ).subscribe(list => {
        if (list) this.badge.set(list.find(b => b.userId === id) ?? null);
      });
    });
  }

  protected sinceTime(b: PresenceBadge): string {
    if (!b.since) return '';
    const d = new Date(b.since);
    return Number.isNaN(d.getTime())
      ? ''
      : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
}
