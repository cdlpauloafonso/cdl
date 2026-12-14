import { listAssociadosByTenant } from '../associates/repository.js';
import { normalizeBrazilWhatsAppId } from '../collections/collection-whatsapp.js';
import { parseCsv } from './csv-import.js';

export type ResolvedRecipient = {
  contactId: string;
  displayName: string;
  variables: Record<string, string>;
};

export type AudienceResolutionResult = {
  recipients: ResolvedRecipient[];
  skippedCount: number;
};

/**
 * Associados aptos a receber campanhas: ativos, com telefone válido e sem opt-out de
 * campanhas. Separado do opt-out de cobrança (`cobranca_whatsapp_opt_out`) porque o
 * consentimento LGPD é por finalidade — cobrança e comunicação institucional são
 * finalidades distintas.
 */
export async function resolveAssociadosAudience(
  tenantId: string,
  filter?: { status?: string; associateIds?: string[] },
): Promise<AudienceResolutionResult> {
  const associados = await listAssociadosByTenant(tenantId);
  const idSet = filter?.associateIds?.length ? new Set(filter.associateIds) : null;
  const recipients: ResolvedRecipient[] = [];
  let skippedCount = 0;

  for (const a of associados) {
    if (idSet && !idSet.has(a.id)) continue;

    if (a.status === 'desativado') {
      skippedCount += 1;
      continue;
    }
    if (!idSet && filter?.status && a.status !== filter.status) {
      skippedCount += 1;
      continue;
    }
    const optOut = Boolean((a as unknown as { campanhas_opt_out?: boolean }).campanhas_opt_out);
    if (optOut) {
      skippedCount += 1;
      continue;
    }

    const rawPhone = String(
      (a as unknown as { whatsapp?: string }).whatsapp ?? a.telefone ?? '',
    ).trim();
    const contactId = normalizeBrazilWhatsAppId(rawPhone);
    if (!contactId) {
      skippedCount += 1;
      continue;
    }

    const nome = String(a.nome ?? a.empresa ?? 'Associado');
    const empresa = String(a.empresa ?? a.razao_social ?? a.nome_fantasia ?? '');
    recipients.push({
      contactId,
      displayName: nome,
      variables: { nome, empresa },
    });
  }

  return { recipients, skippedCount };
}

export type CsvColumnMapping = {
  telefone: string;
  nome?: string;
  variables: Record<string, string>; // nome da variável → nome da coluna
};

export function resolveCsvAudience(
  csvContent: string,
  mapping: CsvColumnMapping,
): AudienceResolutionResult {
  const { headers, rows } = parseCsv(csvContent);
  const colIndex = (col: string) => headers.findIndex((h) => h.trim() === col.trim());

  const phoneIdx = colIndex(mapping.telefone);
  const nameIdx = mapping.nome ? colIndex(mapping.nome) : -1;
  const variableIdx = Object.entries(mapping.variables).map(([varName, col]) => ({
    varName,
    idx: colIndex(col),
  }));

  const recipients: ResolvedRecipient[] = [];
  let skippedCount = 0;

  for (const row of rows) {
    const rawPhone = phoneIdx >= 0 ? row[phoneIdx] ?? '' : '';
    const contactId = normalizeBrazilWhatsAppId(rawPhone);
    if (!contactId) {
      skippedCount += 1;
      continue;
    }

    const displayName = nameIdx >= 0 ? (row[nameIdx] ?? '').trim() || 'Contato' : 'Contato';
    const variables: Record<string, string> = { nome: displayName };
    for (const { varName, idx } of variableIdx) {
      variables[varName] = idx >= 0 ? (row[idx] ?? '').trim() : '';
    }

    recipients.push({ contactId, displayName, variables });
  }

  return { recipients, skippedCount };
}
