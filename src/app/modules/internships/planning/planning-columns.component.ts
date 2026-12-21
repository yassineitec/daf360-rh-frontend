import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';

import { InternshipStatus, PlanningItem } from '../internship.model';
import { dossierLink, localeDate, localeOf, PLANNING_COLUMN_ORDER, statusKey } from '../internship-display';
import { LifecycleCard, LifecycleColumn, tone } from '../../candidates/lifecycle-board.model';
import { LifecycleBoardSectionComponent } from '../../candidates/sections/lifecycle-board-section.component';

/** Column look per status — lib tokens, same mechanism as the « Pipeline RH » columns. */
const COLUMN_LOOK: Record<InternshipStatus, { icon: string; token: string }> = {
  PREPARATION: { icon: 'hourglass_top', token: 'secondary' },
  IN_PROGRESS: { icon: 'play_circle',   token: 'teal' },
  SUSPENDED:   { icon: 'pause_circle',  token: 'warning' },
  COMPLETED:   { icon: 'task_alt',      token: 'on-surface-variant' },
  CANCELLED:   { icon: 'cancel',        token: 'danger' },
};

/** An internship ending within this many days gets the red flag next to its pill. */
const ENDING_SOON_DAYS = 7;

const DAY_MS = 86_400_000;
const utc = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return Date.UTC(y, m - 1, d); };
const dayDiff = (from: string, to: string) => Math.round((utc(to) - utc(from)) / DAY_MS);
const todayIso = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`; };

/**
 * « Par statut » view of the planning (§4.4): the five status columns — En préparation, En cours,
 * Suspendu, Terminé, Annulé — drawn with the « Pipeline RH » board (same columns, cards, empty
 * state, per-column scroll and minimap). One card per internship: type in the pill, intern and
 * reference, where the internship stands (starts in N days / day X of Y), then period, department,
 * supervisor. A click opens the dossier.
 */
@Component({
  selector: 'rh-planning-columns',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LifecycleBoardSectionComponent],
  template: `
    <rh-lifecycle-board-section [columns]="columns()" [loading]="loading()" emptyKey="INTERNSHIPS.PLANNING.COLUMN_EMPTY" (open)="onOpen($event)" />
  `,
})
export class PlanningColumnsComponent {
  private translate = inject(TranslateService);

  readonly items = input<PlanningItem[]>([]);
  readonly loading = input(false);
  readonly openIntern = output<number>();

  private readonly locale = computed(() => localeOf(this.translate.currentLang()));
  private date(iso: string | null): string { return localeDate(iso, this.locale()); }

  protected readonly columns = computed<LifecycleColumn[]>(() => {
    this.translate.currentLang();
    const t = (k: string, p?: object) => this.translate.instant(k, p);
    const today = todayIso();
    return PLANNING_COLUMN_ORDER.map(status => ({
      key: status,
      label: t(statusKey(status)),
      icon: COLUMN_LOOK[status].icon,
      ...tone(COLUMN_LOOK[status].token),
      cards: this.items().filter(i => i.status === status)
        .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.internName.localeCompare(b.internName))
        .map(it => this.card(it, today, t)),
    }));
  });

  private card(it: PlanningItem, today: string, t: (k: string, p?: object) => string): LifecycleCard {
    const end = it.effectiveEndDate || it.endDate;
    let detail: string | null = null;
    let alert: string | null = null;
    if (it.status === 'PREPARATION' && it.startDate > today) {
      detail = t('INTERNSHIPS.CARD.PROGRESS_STARTS', { days: dayDiff(today, it.startDate) });
    } else if (it.status === 'IN_PROGRESS' && end) {
      const total = Math.max(1, dayDiff(it.startDate, end) + 1);
      const day = Math.min(total, Math.max(1, dayDiff(it.startDate, today) + 1));
      detail = t('INTERNSHIPS.CARD.PROGRESS_DAY', { day, total, pct: Math.round((day / total) * 100) });
      const left = dayDiff(today, end);
      if (left >= 0 && left <= ENDING_SOON_DAYS) {
        alert = left === 0 ? t('INTERNSHIPS.CARD.PROGRESS_LAST_DAY') : t('INTERNSHIPS.CARD.PROGRESS_LEFT', { days: left });
      }
    }
    const initials = it.internName.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join('');
    return {
      key: `S-${it.internshipId}`,
      name: it.internName,
      subtitle: it.reference,
      avatar: null,
      initials,
      stepLabel: it.typeLabel ?? t(statusKey(it.status)),
      stepIcon: 'school',
      stepDetail: detail,
      meta: [
        { icon: 'date_range', text: `${this.date(it.startDate)} → ${this.date(end)}` },
        { icon: 'apartment', text: it.departmentLabel ?? '—', muted: !it.departmentLabel },
        { icon: 'supervisor_account', text: it.supervisorName ?? '—', muted: !it.supervisorName },
        ...(it.archived ? [{ icon: 'inventory_2', text: t('INTERNSHIPS.COMMON.ARCHIVED_BADGE'), muted: true }] : []),
      ],
      doneSteps: [],
      noFooter: true,
      alert,
      haystack: `${it.internName} ${it.matricule} ${it.reference}`.toLowerCase(),
      commands: dossierLink(it.internId),
    };
  }

  protected onOpen(card: LifecycleCard): void {
    const internId = Number(card.commands[card.commands.length - 1]);
    if (internId) this.openIntern.emit(internId);
  }
}
