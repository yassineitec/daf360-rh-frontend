import { ChangeDetectionStrategy, Component, computed, inject, input, output, untracked, viewChild } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import {
  BadgeCell, DafCellDirective, DataTableComponent, SortDirection, TableAction, TableColumn,
  TableConfig, TableRow,
} from '@khalilrebhiitec/daf360';

import { RowActionsMenuComponent, rowMenuColumn } from '../../../shared/row-actions-menu.component';

import { CandidateListItem } from '../candidate.model';
import { candidateAvatar, candidateInitials, formatDate } from '../candidate-display';
import { LifecycleCard } from '../lifecycle-board.model';

/** Icônes des lignes « méta » de la carte candidat (candidateCard) : entretien vs demande. */
const INTERVIEW_ICONS = new Set(['event', 'event_busy']);

/** Table column → Candidate entity field, for the server-side sort. `status` sorts on the
 *  stored enum name (alphabetical), not the translated label or the pipeline order. */
const SERVER_SORT_FIELD: Record<string, string> = {
  candidat:          'firstName',
  poste:             'appliedPosition',
  status:            'status',
  expectedStartDate: 'expectedStartDate',
};

/**
 * Candidate list table — `daf-data-table` on the canonical table pattern
 * (UI-PLAYBOOK §6b, mirroring `/rh/profiles`). Shared by `/rh/recrutement`
 * (list view) and `/rh/candidates/list`, which had two identical tables before.
 *
 * Stateless: rows are derived from `candidates`, and every action leaves as an
 * output. A row click and the trailing view action are deliberately *separate*
 * outputs — recrutement opens the candidate on both, while the list page opens
 * the decision-history drawer on the row and navigates only from the action.
 *
 * The section carries **no breakpoint class**: the page decides whether it is
 * desktop-only (recrutement pairs it with a mobile card list) or shown at every
 * width (the list page has no mobile variant and scrolls horizontally instead).
 *
 * Accept / reject are per-row (PENDING + permission): `TableAction` with per-row
 * `hidden` / `disabled` predicates, shown in the ⋮ menu (`rh-row-actions`) of the
 * `rowMenuColumn()` column. The row being accepted is disabled while its request runs.
 *
 * `tools` (on for /rh/recrutement) turns on the library table tools — sortable headers,
 * resizable columns and rows, the column picker, the reset icon — with **server-side
 * sorting** (`manualSort`): the list is server-paginated, so a header click emits
 * `sortChange` with a Spring `sort` value and the page re-fetches from page 0.
 */
@Component({
  selector: 'rh-candidates-table-section',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DataTableComponent, DafCellDirective, RowActionsMenuComponent],
  template: `
    <daf-data-table
      [columns]="columns()"
      [rows]="rows()"
      [config]="tableConfig()"
      (rowClick)="rowActivate.emit($any($event)['_source'].id)"
      (sortChange)="onSortChange($event.key, $event.dir)"
      (resetClick)="onSortChange('', null)">
      <ng-template dafCell="_actions" let-row>
        <rh-row-actions [actions]="rowActions()" [row]="row" />
      </ng-template>
    </daf-data-table>
  `,
})
export class CandidatesTableSectionComponent {
  private translate = inject(TranslateService);

  /** The rendered table — the page hands it to `daf-search-toolbar` so the reset + column
   *  picker sit right of Filtres instead of above the card. */
  readonly table = viewChild(DataTableComponent);

  readonly candidates      = input.required<CandidateListItem[]>();
  readonly loading         = input(false);
  readonly skeletonRows    = input(10);
  readonly canAcceptReject = input(false);
  readonly actioningId     = input<number | null>(null);
  /** Status → translated badge label + variant, owned by the page. */
  readonly statusBadge     = input.required<(status: string) => BadgeCell>();
  /**
   * Status → global status badge (« En recrutement », « Onboarding »…). Given on « Pipeline
   * RH » only, where it adds a « Phase » column before the status; null elsewhere.
   */
  readonly phaseBadge      = input<((status: string) => BadgeCell) | null>(null);
  /** Sort, resize, column picker and reset, with server-side sort — /rh/recrutement and /rh/candidates/list. */
  readonly tools           = input(false);
  /**
   * Tri serveur en cours (`firstName,asc`…), tel que la page le tient (`tools` seulement).
   * Il ne sert qu'à placer la flèche quand le tableau est (re)créé — retour d'une fiche,
   * retour de la vue Kanban : sans lui, la liste restait triée mais aucune colonne ne le montrait.
   */
  readonly sort            = input<string | null>(null);
  /**
   * Les cartes candidat du tableau de bord (/rh/recrutement), par id de candidat. Donné,
   * il ajoute les colonnes de la carte : étape, avancement, prochain entretien, demande,
   * étapes validées. Null ailleurs (/rh/candidates/list), où ces colonnes n'existent pas.
   */
  readonly cards           = input<Map<number, LifecycleCard> | null>(null);

  /** The trailing view action — always means "open this candidate". */
  readonly open = output<number>();
  /**
   * A row was clicked. Separate from `open` on purpose: recrutement opens the
   * candidate, while /rh/candidates/list opens the decision-history drawer.
   */
  readonly rowActivate = output<number>();
  readonly accept      = output<{ candidate: CandidateListItem; event: Event }>();
  readonly reject      = output<{ candidate: CandidateListItem; event: Event }>();
  /** Spring `sort` value from a header click (`tools` only), or null when cleared. */
  readonly sortChange  = output<string | null>();

  protected readonly columns = computed<TableColumn[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    // Sortable only with `tools`, and then server-side (`manualSort`): the list is
    // server-paginated, so a client-side sort would reorder only the visible page (§10b).
    const sortable = this.tools();
    return [
      { key: 'candidat',          label: t('CANDIDATES.LIST.COL_CANDIDATE'), type: 'avatar', sortable },
      { key: 'poste',             label: t('CANDIDATES.LIST.COL_POSITION'), sortable },
      // Not server-sortable: the phase is derived from the status, not a column of its own.
      ...(this.phaseBadge()
        ? [{ key: 'phase', label: t('CANDIDATES.LIST.COL_PHASE'), type: 'badge', sortable: false } as TableColumn]
        : []),
      { key: 'status',            label: t('CANDIDATES.LIST.COL_STATUS'), type: 'badge', sortable },
      { key: 'expectedStartDate', label: t('CANDIDATES.LIST.COL_START_DATE'), sortable },
      // Ce que montre la carte candidat du tableau de bord. Pas de tri serveur : ces valeurs
      // viennent du flux du kanban, pas de l'entité Candidate.
      ...(this.cards()
        ? [
            { key: 'step',          label: t('CANDIDATES.LIST.COL_STEP') },
            { key: 'stepDetail',    label: t('CANDIDATES.LIST.COL_STEP_DETAIL') },
            { key: 'nextInterview', label: t('CANDIDATES.LIST.COL_NEXT_INTERVIEW') },
            { key: 'demand',        label: t('CANDIDATES.LIST.COL_DEMAND') },
            { key: 'doneSteps',     label: t('CANDIDATES.LIST.COL_DONE_STEPS') },
          ] as TableColumn[]
        : []),
      rowMenuColumn(),
    ];
  });

  protected readonly rows = computed<TableRow[]>(() =>
    this.candidates().map(c => ({
      // Hors du recrutement en cours (embauché, onboarding…), le candidat n'a pas de carte : « — ».
      ...this.cardCells(this.cards()?.get(c.id)),
      candidat: {
        name:     `${c.firstName} ${c.lastName}`,
        initials: candidateInitials(c.firstName, c.lastName),
        avatar:   candidateAvatar(c.gender),
        subtitle: c.emailPersonal,
      },
      poste:             c.appliedPosition ?? '—',
      phase:             this.phaseBadge()?.(c.status) ?? null,
      status:            this.dottedBadge(c.status),
      expectedStartDate: formatDate(c.expectedStartDate),
      _source:           c,
    })),
  );

  protected readonly tableConfig = computed<TableConfig>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const cand = (row: TableRow) => row['_source'] as CandidateListItem;
    return {
      showHeader:   false,          // the page's daf-page-header is the only h1
      hoverable:    true,
      loading:      this.loading(),
      skeletonRows: Math.min(this.skeletonRows(), 20),
      emptyMessage: t('CANDIDATES.PIPELINE_RH.NO_CANDIDATES_FOUND'),
      // Stable row identity: row heights and sorting are keyed by it, not by render index.
      rowId:        (row) => cand(row).id,
      ...(this.tools() ? {
        resizableColumns:  true,
        resizableRows:     true,
        columnPicker:      true,
        columnPickerLabel: t('REQUESTS.TABLE.COLUMN_PICKER'),
        showReset:         true,
        resetLabel:        t('REQUESTS.TABLE.RESET'),
        sortLabel:         t('REQUESTS.TABLE.SORT_BY'),
        // Rows are rendered in the order the server returned; sortChange still fires.
        manualSort:        true,
        // Lu une seule fois (`untracked`) : le suivre reconstruirait la config à chaque
        // clic d'en-tête, et la lib n'applique de toute façon `defaultSort` qu'au premier rendu.
        ...this.defaultSort(untracked(this.sort)),
      } : {}),
    };
  });

  /** Actions de ligne, dans le menu ⋮ de la colonne `_actions`. */
  protected readonly rowActions = computed<TableAction[]>(() => {
    this.translate.currentLang();
    const t = (k: string) => this.translate.instant(k);
    const cand = (row: TableRow) => row['_source'] as CandidateListItem;
    const decidable = (row: TableRow) => cand(row).status === 'PENDING' && this.canAcceptReject();
    const busy = (row: TableRow) => this.actioningId() === cand(row).id;
    // Les handlers de la page appellent event.stopPropagation() (la liste de cartes leur
    // passe le vrai clic) ; le menu ⋮ arrête déjà la propagation, un Event simple suffit.
    const click = () => new Event('click');
    return [
      { id: 'accept', icon: 'check_circle', tooltip: t('CANDIDATES.ACTIONS.ACCEPT'),
        hidden: (row) => !decidable(row), disabled: busy,
        onClick: (row) => this.accept.emit({ candidate: cand(row), event: click() }) },
      { id: 'reject', icon: 'cancel', variant: 'danger', tooltip: t('CANDIDATES.ACTIONS.REJECT'),
        hidden: (row) => !decidable(row), disabled: busy,
        onClick: (row) => this.reject.emit({ candidate: cand(row), event: click() }) },
      { id: 'view', icon: 'visibility', tooltip: t('CANDIDATES.ACTIONS.VIEW'),
        onClick: (row) => this.open.emit(cand(row).id) },
    ];
  });

  /** Inverse de `onSortChange` : `firstName,asc` → la flèche sur la colonne `candidat`. */
  private defaultSort(sort: string | null): Pick<TableConfig, 'defaultSort'> {
    const [field, dir] = (sort ?? '').split(',');
    const key = Object.keys(SERVER_SORT_FIELD).find(k => SERVER_SORT_FIELD[k] === field);
    return key && (dir === 'asc' || dir === 'desc') ? { defaultSort: { key, dir } } : {};
  }

  /** Header click (or the reset icon) → Spring `sort` value, or null when cleared. */
  protected onSortChange(key: string, dir: SortDirection): void {
    if (!this.tools()) return;
    const field = SERVER_SORT_FIELD[key];
    this.sortChange.emit(field && dir ? `${field},${dir}` : null);
  }

  /** Les valeurs de la carte candidat, une par colonne. */
  private cardCells(card: LifecycleCard | undefined): Record<string, string> {
    if (!card) return { step: '—', stepDetail: '—', nextInterview: '—', demand: '—', doneSteps: '—' };
    const interview = card.meta.find(m => INTERVIEW_ICONS.has(m.icon));
    const demand    = card.meta.find(m => !INTERVIEW_ICONS.has(m.icon));
    return {
      step:          card.stepLabel,
      stepDetail:    card.stepDetail ?? '—',
      nextInterview: interview?.text ?? '—',
      demand:        demand?.text ?? '—',
      doneSteps:     card.doneSteps.length ? card.doneSteps.join(' · ') : '—',
    };
  }

  /** Status badges carry a dot everywhere in the app (§6b). */
  private dottedBadge(status: string): BadgeCell {
    const cell = this.statusBadge()(status);
    return { ...cell, options: { ...cell.options, dot: true } };
  }
}
