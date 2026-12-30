import { ChangeDetectionStrategy, Component, computed, inject, input, output, untracked, viewChild } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import {
  BadgeCell, DafCellDirective, DataTableComponent, SortDirection, TableAction, TableColumn,
  TableConfig, TableRow,
} from '@khalilrebhiitec/daf360';

import { RowActionsMenuComponent, rowMenuColumn } from '../../../shared/row-actions-menu.component';

/** Tri d'en-tête du tableau (colonne + sens), tel que la page le mémorise. */
export interface PipelineTableSort {
  key: string;
  dir: 'asc' | 'desc';
}

import { BoardColumn, archiveDaysLeft, canSendOffer, isOfferPending, stepDetail } from '../board.model';
import { statusBadge } from '../../../shared/status-badge.utils';
import { KanbanCandidate } from '../services/pipeline.service';
import { candidateAvatar, candidateInitials, stageVariant } from '../pipeline-display';
import { interviewDateText } from '../../candidates/candidate-display';
import { interviewTypeLabel } from '../../candidates/interview.model';

/** Action d'offre émise par le tableau — même forme que les sorties des cartes du kanban. */
export interface PipelineOfferAction {
  candidate: KanbanCandidate;
  event: Event;
}

/**
 * List view of /rh/candidates — `daf-data-table` on the canonical table pattern
 * (UI-PLAYBOOK §6b), over the same board data flattened stage by stage.
 *
 * The kanban endpoint returns the whole tenant-scoped set in one call, so this
 * view is client-side and needs no pagination; the search and stage filter
 * already applied to the board apply here too.
 *
 * Stateless: rows are derived from `columns`, and every action leaves as an
 * output. `config.loading` renders skeleton rows shaped per column, so this
 * section needs no separate `daf-skeleton` for re-fetches (§10b).
 *
 * Library table tools are on, same as the other RH tables: sortable headers, resizable
 * columns and rows, the column picker and the reset icon. **No `manualSort` here**: with
 * no pagination every candidate is already a row, so the library's own client-side sort
 * orders the whole set — `manualSort` only exists to sort beyond the rows handed in.
 *
 * Les actions de ligne sont dans un menu ⋮ (`rh-row-actions`), projeté dans la colonne
 * `rowMenuColumn()` de largeur fixe.
 */
@Component({
  selector: 'rh-pipeline-table-section',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DataTableComponent, DafCellDirective, RowActionsMenuComponent],
  host: { class: 'hidden sm:block' },
  template: `
    <daf-data-table
      [columns]="columnDefs()"
      [rows]="rows()"
      [config]="tableConfig()"
      (rowClick)="open.emit($any($event)['_source'].id)"
      (sortChange)="onSortChange($event.key, $event.dir)"
      (resetClick)="sortChange.emit(null)">
      <ng-template dafCell="_actions" let-row>
        <rh-row-actions [actions]="rowActions()" [row]="row" />
      </ng-template>
    </daf-data-table>
  `,
})
export class PipelineTableSectionComponent {
  private translate = inject(TranslateService);

  /** The rendered table — the page hands it to `daf-search-toolbar` so the reset + column
   *  picker sit right of Filtres instead of above the card. */
  readonly table = viewChild(DataTableComponent);

  readonly columns      = input.required<BoardColumn[]>();
  readonly loading      = input(false);
  readonly skeletonRows = input(10);
  /**
   * Tri en cours, tenu par la page. Le tri reste fait par la lib (côté client) : cette
   * entrée ne sert qu'à le reposer quand le tableau est (re)créé — retour d'une fiche,
   * retour de la vue Kanban —, sans quoi il repartait dans l'ordre des colonnes.
   */
  readonly sort = input<PipelineTableSort | null>(null);
  /** Candidat dont l'acceptation / le refus d'offre est en cours — boutons grisés, comme sur la carte. */
  readonly actioningId = input<number | null>(null);
  /** RH_HIRE_CANDIDATE — the Salaire column and the offer actions, as on the card (review RH-004). */
  readonly canHire = input(false);

  readonly open = output<number>();
  /** Actions d'offre, les mêmes que sur la carte du kanban (étape Offre). */
  readonly sendOffer   = output<PipelineOfferAction>();
  readonly acceptOffer = output<PipelineOfferAction>();
  readonly renegotiate = output<PipelineOfferAction>();
  readonly refuse      = output<PipelineOfferAction>();
  /** Clic d'en-tête (ou réinitialisation) : la page le mémorise pour le reposer au retour. */
  readonly sortChange = output<PipelineTableSort | null>();

  protected readonly columnDefs = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const src = (row: TableRow) => row['_source'] as KanbanCandidate;
    return [
      // Avatar / text cells: the library's own fallback sorts on .name / the text.
      { key: 'candidat',  label: t('PIPELINE.COL_CANDIDATE'), type: 'avatar', sortable: true },
      { key: 'poste',     label: t('PIPELINE.COL_POSITION'), sortable: true,
        sortAccessor: (row) => src(row).poste || null },
      // Board order (Entretiens → Validation RH → Offre), not the badge label's alphabetical order.
      { key: 'stage',     label: t('PIPELINE.COL_STAGE'), type: 'badge', sortable: true,
        sortAccessor: (row) => row['stageIndex'] as number },
      // Where the candidature stands inside its step — the rail's own words.
      { key: 'stepDetail', label: t('PIPELINE.COL_STEP_DETAIL'), sortable: false },
      { key: 'status',    label: t('PIPELINE.COL_STATUS'), type: 'badge', sortable: true,
        sortAccessor: (row) => src(row).status ?? null },
      // The number, not the "85%" string ("100%" would sort before "9%").
      { key: 'fit',       label: t('PIPELINE.COL_FIT'), align: 'right', sortable: true,
        sortAccessor: (row) => src(row).fitScore ?? null },
      // Le reste de ce que montre la carte du kanban (pipeline-kanban-card).
      { key: 'demand',        label: t('PIPELINE.COL_DEMAND'), sortable: true,
        sortAccessor: (row) => src(row).demandTitle ?? null },
      { key: 'skills',        label: t('PIPELINE.COL_SKILLS') },
      { key: 'nextInterview', label: t('PIPELINE.COL_NEXT_INTERVIEW'), sortable: true,
        sortAccessor: (row) => src(row).nextInterviewAt ?? null },
      { key: 'location',      label: t('PIPELINE.COL_LOCATION'), sortable: true,
        sortAccessor: (row) => src(row).location ?? null },
      { key: 'offer',         label: t('PIPELINE.COL_OFFER') },
      // Salaries = RH_HIRE_CANDIDATE (review RH-004); the server sends them to nobody else.
      ...(this.canHire() ? [{ key: 'salary', label: t('PIPELINE.COL_SALARY') }] : []),
      rowMenuColumn(),
    ];
  });

  /**
   * Rows carry the stage *label of the column they were grouped into*, not
   * `candidate.stageLabel`: the board moves a pending candidate with a planned
   * interview into Entretien, and the table has to agree with what the board shows.
   */
  protected readonly rows = computed<TableRow[]>(() => {
    const lang = this.translate.currentLang() ?? 'fr';
    const t = (k: string, p?: Record<string, unknown>) => this.translate.instant(k, p);
    return this.columns().flatMap((col, stageIndex) =>
      col.candidates.map((c: KanbanCandidate) => {
        const detail = stepDetail(c);
        const status = statusBadge(c.status ?? 'PENDING', this.translate);
        // Mêmes règles que la carte : entretien et lieu à l'étape Entretiens, offre à l'étape Offre.
        const interviews = col.key === 'INTERVIEWS';
        const offerStage = col.key === 'OFFER';
        const pending    = isOfferPending(c);
        return {
        candidat: {
          name:     c.fullName,
          initials: c.initials || candidateInitials(c.fullName),
          avatar:   candidateAvatar(c),
          subtitle: c.email,
        },
        poste:   c.poste || '—',
        stage:   { label: col.label, options: { variant: stageVariant(col.key), dot: true } } as BadgeCell,
        stepDetail: detail ? this.translate.instant(detail.key, detail.params) : '—',
        status:  { label: status.label, options: { variant: status.options.variant } } as BadgeCell,
        fit:     c.fitScore != null ? t('PIPELINE.FIT_SCORE', { score: c.fitScore }) : '—',
        demand:  c.demandTitle || t('PIPELINE.CARD.SPONTANEOUS'),
        skills:  c.skills?.length ? c.skills.slice(0, 3).join(', ') : '—',
        nextInterview: interviews
          ? [this.nextEventLabel(c, lang) || t('PIPELINE.CARD.INTERVIEW_TO_SCHEDULE'), c.interviewLocation]
              .filter(Boolean).join(' · ')
          : '—',
        location: c.location || '—',
        offer: offerStage
          ? (pending
              ? [t('PIPELINE.CARD.PENDING_SIGNATURE'), c.offerExpiry ? t('PIPELINE.CARD.EXPIRES', { date: c.offerExpiry }) : '']
                  .filter(Boolean).join(' ')
              : c.note || t('PIPELINE.CARD.OFFER_IN_PREP'))
          : '—',
        salary: offerStage ? `${c.askedSalary || '—'} ~ ${c.proposedSalary || '—'}` : '—',
        stageIndex,
        _offerStage: offerStage,
        _source: c,
        };
      }),
    );
  });

  protected readonly tableConfig = computed<TableConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const src = (row: TableRow) => row['_source'] as KanbanCandidate;
    return {
      showHeader:   false,          // the page's daf-page-header is the only h1
      hoverable:    true,
      loading:      this.loading(),
      skeletonRows: Math.min(this.skeletonRows(), 20),
      emptyMessage: t('PIPELINE.NO_CANDIDATES'),
      // Stable row identity: row heights and sorting are keyed by it, not by render index.
      rowId:        (row) => src(row).id,
      resizableColumns:  true,
      resizableRows:     true,
      columnPicker:      true,
      columnPickerLabel: t('REQUESTS.TABLE.COLUMN_PICKER'),
      showReset:         true,
      resetLabel:        t('REQUESTS.TABLE.RESET'),
      sortLabel:         t('REQUESTS.TABLE.SORT_BY'),
      // Lu une seule fois (`untracked`) : le suivre reconstruirait la config à chaque clic
      // d'en-tête, et la lib n'applique de toute façon `defaultSort` qu'au premier rendu.
      ...(untracked(this.sort) ? { defaultSort: untracked(this.sort)! } : {}),
    };
  });

  /** Actions de ligne, dans le menu ⋮ de la colonne `_actions`. */
  protected readonly rowActions = computed<TableAction[]>(() => {
    this.translate.currentLang();
    // Suivi pour regriser / dégriser accepter-refuser quand l'appel démarre ou se termine.
    this.actioningId();
    this.canHire();
    const t = (k: string) => this.translate.instant(k);
    const src = (row: TableRow) => row['_source'] as KanbanCandidate;
    return [
      // Actions d'offre de la carte du kanban, mêmes conditions d'affichage.
      // Offer actions = RH_HIRE_CANDIDATE, exactly the server (review RH-004).
      { id: 'sendOffer', icon: 'send', tooltip: t('PIPELINE.CARD.SEND_OFFER_TITLE'),
        hidden: (row) => !this.canHire() || !row['_offerStage'] || !canSendOffer(src(row)) || archiveDaysLeft(src(row)) !== null,
        onClick: (row) => this.sendOffer.emit(this.offerAction(row)) },
      { id: 'acceptOffer', icon: 'check_circle', tooltip: t('PIPELINE.CARD.ACCEPT_OFFER_TITLE'),
        hidden: (row) => this.hideOfferDecision(row),
        disabled: (row) => this.actioningId() === src(row).id,
        onClick: (row) => this.acceptOffer.emit(this.offerAction(row)) },
      { id: 'renegotiate', icon: 'sync', tooltip: t('PIPELINE.CARD.RENEGOTIATE_TITLE'),
        hidden: (row) => this.hideOfferDecision(row),
        onClick: (row) => this.renegotiate.emit(this.offerAction(row)) },
      { id: 'refuse', icon: 'cancel', tooltip: t('PIPELINE.CARD.REFUSE_OFFER_TITLE'),
        hidden: (row) => this.hideOfferDecision(row),
        disabled: (row) => this.actioningId() === src(row).id,
        onClick: (row) => this.refuse.emit(this.offerAction(row)) },
      { id: 'view', icon: 'visibility', tooltip: t('PIPELINE.VIEW'),
        onClick: (row) => this.open.emit(src(row).id) },
    ];
  });

  /** Accepter / renégocier / refuser : offre en attente et pas d'envoi possible (cf. la carte). */
  private hideOfferDecision(row: TableRow): boolean {
    const c = row['_source'] as KanbanCandidate;
    return !this.canHire() || !row['_offerStage'] || canSendOffer(c) || !isOfferPending(c) || archiveDaysLeft(c) !== null;
  }

  /** Les gestionnaires de la page appellent `event.stopPropagation()` : un clic d'action
   *  du tableau ne transmet pas d'événement, on leur en donne un neutre. */
  private offerAction(row: TableRow): PipelineOfferAction {
    return { candidate: row['_source'] as KanbanCandidate, event: new Event('click') };
  }

  /** « Type · 12 juil. · 14:00 », comme sur la carte ; sinon le libellé du serveur. */
  private nextEventLabel(c: KanbanCandidate, lang: string): string {
    const when = interviewDateText(c.nextInterviewAt, lang === 'en' ? 'en-GB' : 'fr-FR');
    if (!when) return c.nextEvent ?? '';
    const type = c.nextInterviewType ? interviewTypeLabel(c.nextInterviewType, c.nextInterviewTypeEn, lang) : '';
    return type ? `${type} · ${when}` : when;
  }

  protected onSortChange(key: string, dir: SortDirection): void {
    this.sortChange.emit(key && (dir === 'asc' || dir === 'desc') ? { key, dir } : null);
  }
}
