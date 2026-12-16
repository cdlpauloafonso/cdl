export function onlyDigits(value: string): string {
  return value.replace(/\D/g, '');
}

export function matchesAssociateSearch(
  search: string | undefined,
  fields: { names: Array<string | null | undefined>; cnpj?: string | null },
): boolean {
  const query = search?.trim() ?? '';
  if (!query) return true;

  const haystack = fields.names
    .map((name) => name?.trim() ?? '')
    .filter(Boolean)
    .join(' ')
    .toLocaleLowerCase('pt-BR');
  if (haystack.includes(query.toLocaleLowerCase('pt-BR'))) return true;

  const queryDigits = onlyDigits(query);
  const cnpjDigits = onlyDigits(fields.cnpj ?? '');
  return queryDigits.length >= 3 && cnpjDigits.includes(queryDigits);
}

export function isBillingPeriod(value: string | undefined): value is string {
  return Boolean(value && /^\d{4}-\d{2}$/.test(value));
}
