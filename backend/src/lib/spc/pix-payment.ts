/**
 * PIX charge lifecycle for SPC consultations.
 * Task 7: replace cancel stub with real gateway cancel.
 */
export async function cancelSpcPixCharge(
  _tenantId: string,
  pixExternalId: string,
): Promise<void> {
  if (!pixExternalId.trim()) {
    return;
  }
  // Stub until Task 7 wires Asaas/Sicoob cancel APIs.
}