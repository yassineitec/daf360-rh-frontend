import { ChangeDetectionStrategy, Component, computed, inject, input, model, output, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  AccordionCardComponent, AvatarComponent, ButtonComponent, CardComponent, GaugeComponent, ProgressBarComponent, StatusBadgeComponent,
} from '@khalilrebhiitec/daf360';
import type { CardAccent, ProgressVariant } from '@khalilrebhiitec/daf360';

import { DafModalComponent } from '../../../shared/daf-modal.component';
import { Answer, InternshipMeeting } from '../internship.model';

/** A free-text answer shown as a lib card (Points forts, À améliorer, Objectifs…), its accent from the lib palette. */
interface TextCard { label: string; text: string; icon: string; accent: CardAccent; }

/** Tint of a text card, read from its question's wording (any other question stays neutral). */
const TEXT_LOOKS: { test: RegExp; icon: string; accent: CardAccent }[] = [
  { test: /fort|strength/i, icon: 'thumb_up', accent: 'teal' },
  { test: /am[ée]lior|improve|faible|weak/i, icon: 'trending_up', accent: 'warning' },
  { test: /objecti|goal|prochaine|next/i, icon: 'flag', accent: 'primary' },
];
const NEUTRAL_LOOK = { icon: 'notes', accent: 'secondary' as CardAccent };
/** Icon colour of a text card = its accent's lib token. */
const ACCENT_TEXT: Record<CardAccent, string> = {
  none: 'text-outline', primary: 'text-primary', secondary: 'text-secondary', tertiary: 'text-tertiary', teal: 'text-teal',
  success: 'text-success', warning: 'text-warning', danger: 'text-danger',
};

/**
 * « PV d'entretien » of one follow-up meeting (V160), read-only for RH — built from the lib:
 * - daf-accordion-card: closed, a summary line (average score · on track); a PDF icon button (headerAction) downloads it;
 * - open: the supervisor (daf-avatar) and the PV state (daf-badge), the average in a daf-gauge (red → green ramp) with the
 *   yes/no answers as badges, one daf-progress-bar per 1–5 rating (red ≤ 2, amber 3, green ≥ 4), the supervisor's summary as
 *   a quote, then the free-text answers as tinted cards;
 * - an « Afficher en grand » icon button opens the same content in the lib pop-up (app-daf-modal: resizable, maximizable).
 */
@Component({
  selector: 'rh-meeting-pv-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, DafModalComponent, AccordionCardComponent, AvatarComponent, ButtonComponent, CardComponent, GaugeComponent, ProgressBarComponent, StatusBadgeComponent, TranslatePipe],
  template: `
    <daf-accordion-card
      [options]="{ title: ('INTERNSHIPS.MEETINGS.PV.TITLE' | translate), subtitle: byLine(), icon: 'description',
                   state: 'done', statusLabel: statusLabel(), variant: 'outlined', radius: 'lg' }"
      [(open)]="open">
      <div headerAction class="flex items-center gap-1">
        <!-- Direct icon buttons (an action menu's panel is portaled at z-50, under the lib modal). -->
        <daf-button
          [options]="{ variant: 'ghost', size: 'sm', iconStart: 'open_in_full', title: ('INTERNSHIPS.MEETINGS.PV.EXPAND' | translate) }"
          (onClick)="popup.set(true)" />
        <daf-button
          [options]="{ variant: 'ghost', size: 'sm', iconStart: 'picture_as_pdf', loading: pdfLoading(),
                       title: ('INTERNSHIPS.MEETINGS.PV.PDF' | translate) }"
          (onClick)="download.emit()" />
      </div>

      <ng-container [ngTemplateOutlet]="content" />
    </daf-accordion-card>

    <!-- The same PV in the lib pop-up (resizable, maximizable), with its PDF in the footer. -->
    <app-daf-modal
      [title]="('INTERNSHIPS.MEETINGS.PV.TITLE' | translate) + ' · ' + byLine()"
      [visible]="popup()"
      [hasFooter]="true"
      size="xl"
      (closed)="popup.set(false)">
      <ng-container [ngTemplateOutlet]="content" />
      <div slot="footer">
        <daf-button
          [options]="{ variant: 'secondary', size: 'md', iconStart: 'picture_as_pdf', loading: pdfLoading(),
                       label: ('INTERNSHIPS.MEETINGS.PV.PDF' | translate) }"
          (onClick)="download.emit()" />
      </div>
    </app-daf-modal>

    <ng-template #content>
      <div class="flex flex-col gap-5">
        <!-- 1. Who filed it -->
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex min-w-0 items-center gap-3">
            <daf-avatar [data]="{ name: author() }" size="sm" />
            <div class="flex min-w-0 flex-col">
              <span class="truncate text-body-md font-semibold text-on-surface">{{ author() }}</span>
              <span class="text-body-sm text-outline">{{ 'INTERNSHIPS.MEETINGS.PV.SUPERVISOR' | translate }} · {{ filedAt() }}</span>
            </div>
          </div>
          <daf-badge [label]="'INTERNSHIPS.MEETINGS.FEEDBACK_RECEIVED' | translate" [options]="{ variant: 'success', size: 'sm', icon: 'check' }" />
        </div>
        @if (pdfError()) {
          <p class="text-body-sm text-danger">{{ 'INTERNSHIPS.MEETINGS.PV.PDF_ERROR' | translate }}</p>
        }

        <!-- 2 + 3. Average score and the ratings -->
        @if (ratings().length || yesNo().length) {
          <div class="grid gap-5 rounded-xl bg-surface-container-low p-4 md:grid-cols-[auto_1fr] md:items-center">
            <div class="flex flex-col items-center gap-2">
              @if (average(); as avg) {
                <daf-gauge [value]="avg" [options]="{ max: 5, variant: gaugeVariant(), size: '6.5rem', thickness: 10,
                                                      label: avgLabel(), sublabel: '/ 5',
                                                      ariaLabel: ('INTERNSHIPS.MEETINGS.PV.AVERAGE' | translate) + ' ' + avgLabel() + ' / 5' }" />
                <span class="text-label-caps text-outline">{{ 'INTERNSHIPS.MEETINGS.PV.AVERAGE' | translate }}</span>
              }
              @for (a of yesNo(); track $index) {
                <daf-badge [label]="a.questionLabel + ' ' + (a.number === 1 ? yes() : no())"
                  [options]="{ variant: a.number === 1 ? 'success' : 'warning', size: 'sm', icon: a.number === 1 ? 'check_circle' : 'error' }" />
              }
            </div>
            @if (ratings().length) {
              <div class="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                @for (a of ratings(); track $index) {
                  <div class="flex flex-col gap-1">
                    <div class="flex items-baseline justify-between gap-2">
                      <span class="text-body-sm text-on-surface">{{ a.questionLabel }}</span>
                      <span class="shrink-0 text-body-sm font-semibold text-on-surface">{{ a.number }}/5</span>
                    </div>
                    <daf-progress-bar [value]="a.number ?? 0" [options]="{ max: 5, size: 'sm', rounded: true, showLabel: false, showPercent: false, variant: variantOf(a.number) }" />
                  </div>
                }
              </div>
            }
          </div>
        }

        <!-- 4. Summary as a quote, then the free-text answers as cards -->
        <figure class="flex flex-col gap-1 border-l-4 border-primary/60 pl-4">
          <figcaption class="text-label-caps text-outline">{{ 'INTERNSHIPS.MEETINGS.PV.SUMMARY' | translate }}</figcaption>
          <blockquote class="whitespace-pre-line text-body-md text-on-surface">{{ meeting().feedbackText }}</blockquote>
        </figure>

        @if (texts().length) {
          <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            @for (c of texts(); track $index) {
              <daf-card [options]="{ variant: 'outlined', padding: 'sm', radius: 'lg', accent: c.accent, fullHeight: true }">
                <div class="flex flex-col gap-1.5 pl-1">
                  <span class="flex items-center gap-1.5 text-label-caps text-on-surface-variant">
                    <span class="material-symbols-outlined text-[16px]" [class]="accentText(c.accent)">{{ c.icon }}</span>{{ c.label }}
                  </span>
                  <p class="whitespace-pre-line text-body-md text-on-surface">{{ c.text }}</p>
                </div>
              </daf-card>
            }
          </div>
        }
      </div>
    </ng-template>
  `,
})
export class MeetingPvCardComponent {
  private translate = inject(TranslateService);

  readonly meeting = input.required<InternshipMeeting>();
  /** « 21 déc. 2026, 12:07 », in the intern's zone (formatted by the list). */
  readonly filedAt = input('');
  readonly pdfLoading = input(false);
  readonly pdfError = input(false);
  readonly open = model(false);
  readonly download = output<void>();
  /** The PV shown in the pop-up. */
  protected readonly popup = signal(false);

  private readonly answers = computed<Answer[]>(() =>
    [...(this.meeting().pvAnswers ?? [])].sort((a, b) => a.order - b.order));

  protected readonly author = computed(() => this.meeting().feedbackByName ?? '—');
  protected readonly ratings = computed(() => this.answers().filter(a => a.kind === 'RATING_1_5' && a.number !== null));
  protected readonly yesNo = computed(() => this.answers().filter(a => a.kind === 'YES_NO' && a.number !== null));
  protected readonly texts = computed<TextCard[]>(() => this.answers()
    .filter(a => (a.kind === 'TEXT' || a.kind === 'CHOICE') && a.text?.trim())
    .map(a => {
      const look = TEXT_LOOKS.find(l => l.test.test(a.questionLabel)) ?? NEUTRAL_LOOK;
      return { label: a.questionLabel, text: a.text!.trim(), icon: look.icon, accent: look.accent };
    }));

  /** Average of the answered ratings, one decimal; null without ratings. */
  protected readonly average = computed<number | null>(() => {
    const r = this.ratings();
    return r.length ? Math.round(r.reduce((s, a) => s + (a.number ?? 0), 0) / r.length * 10) / 10 : null;
  });
  protected readonly avgLabel = computed(() => {
    const v = this.average();
    return v === null ? '' : v.toLocaleString(this.translate.currentLang() === 'en' ? 'en-GB' : 'fr-FR', { maximumFractionDigits: 1 });
  });

  protected yes(): string { this.translate.currentLang(); return this.translate.instant('INTERNSHIPS.QUESTIONNAIRES.YES'); }
  protected no(): string { this.translate.currentLang(); return this.translate.instant('INTERNSHIPS.QUESTIONNAIRES.NO'); }

  /** Closed card: « Déposé par … le … ». */
  protected readonly byLine = computed(() => {
    this.translate.currentLang();
    return this.translate.instant('INTERNSHIPS.MEETINGS.FEEDBACK', { by: this.author(), date: this.filedAt() });
  });

  /** Status pill of the closed card: « 3,5/5 · Oui » — what RH reads first. */
  protected readonly statusLabel = computed(() => {
    const parts: string[] = [];
    if (this.average() !== null) parts.push(`${this.avgLabel()}/5`);
    const first = this.yesNo()[0];
    if (first) parts.push(first.number === 1 ? this.yes() : this.no());
    return parts.length ? parts.join(' · ') : this.translate.instant('INTERNSHIPS.MEETINGS.FEEDBACK_RECEIVED');
  });

  /** Lib palette for the average: danger under 2.5, warning under 3.5, teal above. */
  protected gaugeVariant(): ProgressVariant {
    const v = this.average() ?? 0;
    return v < 2.5 ? 'danger' : v < 3.5 ? 'warning' : 'teal';
  }

  protected accentText(a: CardAccent): string { return ACCENT_TEXT[a]; }

  /** Lib palette: danger ≤ 2, warning 3, teal ≥ 4. */
  protected variantOf(n: number | null): ProgressVariant {
    return n === null || n <= 2 ? 'danger' : n === 3 ? 'warning' : 'teal';
  }
}
