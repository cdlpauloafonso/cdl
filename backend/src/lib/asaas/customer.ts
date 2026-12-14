import { asaasRequest } from './client.js';
import type { AsaasCustomer } from './types.js';
import type { getAsaasConfigEffective } from './config.js';

export function onlyDigits(s: string): string {
  return s.replace(/\D/g, '');
}

export async function findOrCreateAsaasCustomer(
  input: { name: string; cpfCnpj: string; email?: string },
  config: Awaited<ReturnType<typeof getAsaasConfigEffective>>,
): Promise<AsaasCustomer> {
  if (input.cpfCnpj.length >= 11) {
    const listed = await asaasRequest<{ data: AsaasCustomer[] }>(
      'GET',
      `/customers?cpfCnpj=${encodeURIComponent(input.cpfCnpj)}&limit=1`,
      undefined,
      config,
    );
    const existing = listed.data?.[0];
    if (existing?.id) return existing;
  }

  return asaasRequest<AsaasCustomer>(
    'POST',
    '/customers',
    {
      name: input.name,
      cpfCnpj: input.cpfCnpj || undefined,
      email: input.email,
      notificationDisabled: true,
    },
    config,
  );
}
