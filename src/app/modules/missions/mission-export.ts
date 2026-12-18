import { Mission } from './mission.model';
import { destination, expenseStatusKey, scopeKey, statusKey, toIsoDay } from './mission-display';

/** The three missions screens that export their list. */
export type MissionExportKind = 'manage' | 'history' | 'expenses';

/** Body of `POST /api/hr/missions/export` (rh-service builds the .xlsx). */
export interface MissionExportRequest {
  fileName: string;
  sheetName: string;
  headers: string[];
  /** string | number | boolean | null; an ISO day « yyyy-MM-dd » becomes an Excel date. */
  rows: (string | number | boolean | null)[][];
}

type Cell = string | number | boolean | null;
type Column = { header: string; value: (m: Mission) => Cell };

const day = (iso: string | null | undefined): Cell => (iso ? iso.slice(0, 10) : null);

const FILE: Record<MissionExportKind, { file: string; sheet: string }> = {
  manage:   { file: 'Missions',            sheet: 'MISSIONS.LIST.TITLE' },
  history:  { file: 'Historique_missions', sheet: 'MISSIONS.HISTORY.TITLE' },
  expenses: { file: 'Frais_missions',      sheet: 'MISSIONS.EXPENSES.PAGE_TITLE' },
};

/**
 * The rows a screen shows — its filters, search and sort already applied, every mission and
 * not only the current page — as the export request, labels in the user's language.
 */
export function missionExportRequest(
  kind: MissionExportKind,
  missions: Mission[],
  t: (key: string) => string,
): MissionExportRequest {
  const col = (key: string, value: Column['value']): Column => ({ header: t(key), value });
  const employee = col('MISSIONS.LIST.COL_EMPLOYEE', m => m.employeeName ?? '');
  const subject = col('MISSIONS.LIST.COL_SUBJECT', m => m.title);
  const dest = col('MISSIONS.LIST.COL_DESTINATION', m => destination(m));
  const start = col('MISSIONS.LIST.COL_START', m => day(m.startDate));
  const end = col('MISSIONS.LIST.COL_END', m => day(m.endDate));
  const duration = col('MISSIONS.EXPENSES.COL_DURATION', m => m.durationDays ?? null);
  const status = col('MISSIONS.LIST.COL_STATUS', m => t(statusKey(m.status)));

  const columns: Column[] = kind === 'expenses'
    ? [
        employee, subject, dest, start, end, status,
        col('MISSIONS.EXPENSES.COL_STATUS', m => t(expenseStatusKey(m.expenseStatus))),
        col('MISSIONS.EXPENSES.CURRENCY', m => m.expenseCurrency ?? ''),
        col('MISSIONS.EXPENSES.TOTAL', m => m.expenseTotal ?? null),
        col('MISSIONS.DETAIL.SUBMITTED_BY', m => m.expenseSubmittedByName ?? ''),
        col('MISSIONS.DETAIL.SUBMITTED_AT', m => day(m.expenseSubmittedAt)),
        col('MISSIONS.DETAIL.FINANCE_BY', m => m.financeDecidedByName ?? ''),
        col('MISSIONS.DETAIL.FINANCE_AT', m => day(m.financeDecidedAt)),
      ]
    : [
        employee,
        col('MISSIONS.LIST.COL_HOME_PAYS', m => m.employeePaysName ?? ''),
        col('MISSIONS.LIST.COL_SCOPE', m => t(scopeKey(m.scope))),
        dest, start, end, duration, subject,
        col('MISSIONS.LIST.COL_CREATED_BY', m => m.createdByName ?? ''),
        status,
        ...(kind === 'history'
          ? [
              col('MISSIONS.LIST.COL_DECIDED_BY', m => m.decidedByName ?? ''),
              col('MISSIONS.DETAIL.DECIDED_AT', m => day(m.decidedAt)),
              col('MISSIONS.DETAIL.DECISION_REASON', m => m.decisionReason ?? ''),
            ]
          : []),
      ];

  const sheet = t(FILE[kind].sheet).slice(0, 31);
  return {
    fileName: `${FILE[kind].file}_${toIsoDay(new Date())}.xlsx`,
    sheetName: sheet,
    headers: columns.map(c => c.header),
    rows: missions.map(m => columns.map(c => c.value(m))),
  };
}
