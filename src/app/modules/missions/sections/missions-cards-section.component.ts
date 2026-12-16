import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  ButtonComponent, EntityCardAction, EntityCardComponent, EntityCardOptions, SkeletonComponent,
} from '@khalilrebhiitec/daf360';

import { Mission } from '../mission.model';
import { MissionActions, NO_MISSION_ACTIONS } from '../mission-access';
import {
  cardBadgeBg, cardStatus, destination, initialsOf, localeDate, localeOf, scopeKey, statusKey,
} from '../mission-display';

/** One card's options plus the mission its actions act on. */
interface MissionCard {
  id: number;
  mission: Mission;
  options: EntityCardOptions;
}

/**
 * What a card or a row can ask the page to do. `validate` opens the inline confirmation,
 * `confirm-validate` / `cancel-validate` answer it; refuse / postpone open the decision
 * dialog, edit the form.
 */
export type MissionCardAction =
  | 'view' | 'validate' | 'confirm-validate' | 'cancel-validate' | 'refuse' | 'postpone' | 'edit';

/** The icon buttons of a mission, in the order the card and the row show them. */
export function actionButtons(a: MissionActions): { id: MissionCardAction; icon: string; key: string; danger?: boolean }[] {
  return [
    ...(a.validate ? [{ id: 'validate' as const, icon: 'check_circle', key: 'MISSIONS.ACTIONS.VALIDATE' }] : []),
    ...(a.refuse ? [{ id: 'refuse' as const, icon: 'cancel', key: 'MISSIONS.ACTIONS.REFUSE', danger: true }] : []),
    ...(a.postpone ? [{ id: 'postpone' as const, icon: 'event_repeat', key: 'MISSIONS.ACTIONS.POSTPONE' }] : []),
    ...(a.edit ? [{ id: 'edit' as const, icon: 'edit', key: 'MISSIONS.ACTIONS.EDIT' }] : []),
  ];
}

/**
 * Card view of « Gestion des missions » / « Historique », on `daf-entity-card`.
 *
 * Stateless: missions in, `(open)`/`(act)` out. The action icons follow `actionsFor`
 * (rights × status, see `missionActions`); « Valider » asks for confirmation INSIDE the
 * card (a strip over its foot: « Confirmer la validation ? Oui / Non »), never a browser
 * `confirm()`.
 */
@Component({
  selector: 'rh-missions-cards-section',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EntityCardComponent, SkeletonComponent, ButtonComponent, TranslatePipe],
  host: { class: 'block' },
  template: `
    @if (loading()) {
      <div class="grid grid-cols-1 gap-6 min-[420px]:grid-cols-2 xl:grid-cols-3">
        @for (i of skeletonSlots(); track i) {
          <daf-skeleton variant="block" radius="xl" width="100%" height="232px" />
        }
      </div>
    } @else {
      <div class="grid grid-cols-1 gap-6 min-[420px]:grid-cols-2 xl:grid-cols-3">
        @for (card of cards(); track card.id) {
          <div class="relative">
            <daf-entity-card
              [options]="card.options"
              (cardClick)="open.emit(card.id)"
              (viewClick)="open.emit(card.id)"
              (actionClick)="act.emit({ mission: card.mission, action: $any($event.id) })" />
            @if (confirmingId() === card.id) {
              <div class="absolute inset-x-0 bottom-0 z-10 flex flex-wrap items-center justify-between gap-2
                          rounded-b-xl border-t border-outline-variant/40 bg-surface px-4 py-3 shadow-sm"
                   (click)="$event.stopPropagation()">
                <span class="text-body-md font-semibold text-on-surface">
                  {{ 'MISSIONS.ACTIONS.CONFIRM_VALIDATE' | translate }}
                </span>
                <div class="flex items-center gap-2">
                  <daf-button
                    [options]="{ variant: 'secondary', size: 'sm', label: ('MISSIONS.ACTIONS.NO' | translate), disabled: busyId() === card.id }"
                    (onClick)="act.emit({ mission: card.mission, action: 'cancel-validate' })" />
                  <daf-button
                    [options]="{ variant: 'teal', size: 'sm', iconStart: 'check', label: ('MISSIONS.ACTIONS.YES' | translate), loading: busyId() === card.id }"
                    (onClick)="act.emit({ mission: card.mission, action: 'confirm-validate' })" />
                </div>
              </div>
            }
          </div>
        } @empty {
          <div class="col-span-full flex flex-col items-center gap-2 rounded-xl
                      border border-dashed border-outline-variant/50 px-6 py-14
                      text-center text-on-surface-variant">
            <span class="material-symbols-outlined text-[40px] text-outline-variant">flight_takeoff</span>
            <p class="text-body-md">{{ emptyMessage() }}</p>
          </div>
        }
      </div>
    }
  `,
})
export class MissionsCardsSectionComponent {
  private translate = inject(TranslateService);

  readonly items         = input.required<Mission[]>();
  readonly loading       = input(false);
  readonly emptyMessage  = input('');
  readonly skeletonCount = input(6);
  /** Actions offered per mission; none by default (read-only history). */
  readonly actionsFor    = input<(m: Mission) => MissionActions>(() => NO_MISSION_ACTIONS);
  /** Mission whose « Valider » is waiting for its inline confirmation. */
  readonly confirmingId  = input<number | null>(null);
  /** Mission whose validation request is in flight. */
  readonly busyId        = input<number | null>(null);
  /** `history` shows who decided instead of who created. */
  readonly variant       = input<'manage' | 'history'>('manage');

  readonly open = output<number>();
  readonly act  = output<{ mission: Mission; action: MissionCardAction }>();

  protected readonly skeletonSlots = computed(() =>
    Array.from({ length: Math.max(1, this.skeletonCount()) }, (_, i) => i));

  private readonly locale = computed(() => localeOf(this.translate.currentLang()));

  protected readonly cards = computed<MissionCard[]>(() => {
    this.translate.currentLang();
    const t = (k: string, p?: object) => this.translate.instant(k, p);
    const loc = this.locale();
    const history = this.variant() === 'history';
    const actionsFor = this.actionsFor();

    return this.items().map(m => ({
      id: m.id,
      mission: m,
      options: {
        variant: 'glass',
        clickable: true,
        image: { initials: initialsOf(m.employeeName), badgeBg: cardBadgeBg(m) },
        metadata: {
          title: m.employeeName ?? t('MISSIONS.LIST.EMPLOYEE_UNKNOWN'),
          subtitle: m.title,
          status: cardStatus(m.status),
          statusLabel: t(statusKey(m.status)),
        },
        metricsColumns: 2,
        metrics: [
          { label: t('MISSIONS.LIST.COL_DESTINATION'), value: destination(m) },
          { label: t('MISSIONS.LIST.COL_SCOPE'), value: t(scopeKey(m.scope)) },
          { label: t('MISSIONS.CARD.PERIOD'),
            value: `${localeDate(m.startDate, loc)} → ${localeDate(m.endDate, loc)}` },
          { label: t('MISSIONS.CARD.DURATION'), value: t('MISSIONS.FORM.DURATION', { days: m.durationDays }) },
          history
            ? { label: t('MISSIONS.LIST.COL_DECIDED_BY'), value: m.decidedByName ?? '—' }
            : { label: t('MISSIONS.LIST.COL_CREATED_BY'), value: m.createdByName ?? '—' },
          history
            ? { label: t('MISSIONS.LIST.COL_CREATED_BY'), value: m.createdByName ?? '—' }
            : { label: t('MISSIONS.LIST.COL_HOME_PAYS'), value: m.employeePaysName ?? '—' },
        ],
        actions: actionButtons(actionsFor(m)).map(b => ({
          id: b.id, icon: b.icon, tooltip: t(b.key), variant: b.danger ? 'danger' : 'default',
        } satisfies EntityCardAction)),
        viewLabel: t('MISSIONS.ACTIONS.VIEW'),
      } satisfies EntityCardOptions,
    }));
  });
}
