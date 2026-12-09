/**
 * Codes of the congé and autorisation screens' actions (permissions review RH-032 … RH-042).
 *
 * Each one is exactly the code the server checks on the call the element makes, so a button is
 * never shown to somebody it would 403. The pages themselves keep their route codes
 * (conges.routes.ts / autorisations.routes.ts, the « Absences » menu and the guide).
 */
export const LEAVE_ACCESS = {
  /** Valider / Refuser, also the « Valider » of the Consulter modal — PUT /{id}/decision. */
  DECIDE: 'RESPONSE_LEAVE',
  /** « Tout valider » + row selection — PUT /api/hr/leave/bulk-approve. */
  BULK_APPROVE: 'BULK_APPROVE_LEAVES',
  /** « Archiver » on the « Tous les … » lists — PUT /{id}/archive. */
  ARCHIVE: 'DELETE_LEAVE',
  /** « Retirer » one's own pending autorisation — PUT /api/hr/autorisations/{id}/withdraw. */
  WITHDRAW: 'ADD_LEAVE',
  /** Modifications: the manager stage (« En attente responsable » card, Transmettre / Refuser). */
  MODIF_MANAGER: 'RESPOND_MODIFICATION_MANAGER',
  /** Modifications: the HR stage (« En attente RH » / « Validées » / « Refusées » cards). */
  MODIF_HR: 'RESPOND_MODIFICATION_HR',
} as const;
