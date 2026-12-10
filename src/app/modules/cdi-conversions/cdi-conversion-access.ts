/**
 * Who may use the « Passages en CDI » screens — mirror of rh-service `CdiConversionService`
 * (permissions review RH-025 / RH-026). Change both together.
 */
export const CDI_CONVERSION_ACCESS = {
  /**
   * /rh/cdi-conversions, its sidebar entry and guide (RH-025): exactly the server's read check
   * (`CdiConversionService.list/get/history`, requireAny of these five, pays scope applied).
   */
  PAGE: [
    'RH_REQUEST_CDI_CONVERSION', 'RH_VALIDATE_CDI_CONVERSION', 'RH_ARBITRATE_CDI_CONVERSION',
    'RH_MANAGE_LIFECYCLE', 'RH_VIEW_CONTRACTS',
  ],
  /**
   * « À traiter par moi » KPI and « À traiter » tab (RH-025): the only codes for which the
   * server ever sets canDecide / canConvert. A requester or a reader alone would always see 0.
   */
  TODO: ['RH_VALIDATE_CDI_CONVERSION', 'RH_ARBITRATE_CDI_CONVERSION', 'RH_MANAGE_LIFECYCLE'],
} as const satisfies Record<string, readonly string[]>;
