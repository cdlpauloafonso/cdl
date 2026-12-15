import type { ConsultationSummary } from './types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function extractProtocol(raw: unknown): Pick<ConsultationSummary, 'protocol' | 'protocolFormatted'> {
  if (!isRecord(raw)) {
    return { protocol: '', protocolFormatted: '' };
  }

  const numero = raw.numero != null ? String(raw.numero) : '';
  const digito = raw.digito != null ? String(raw.digito) : '';
  const protocoloFormatado = nonEmptyString(raw.protocoloFormatado);

  const protocol = numero && digito ? `${numero}${digito}` : numero || digito;
  const protocolFormatted =
    protocoloFormatado ?? (numero && digito ? `${numero}-${digito}` : protocol);

  return { protocol, protocolFormatted };
}

function extractConsumerName(consumidor: unknown): string | null {
  if (!isRecord(consumidor)) return null;

  const pf = consumidor.consumidorPessoaFisica;
  if (isRecord(pf)) {
    const nome = nonEmptyString(pf.nome);
    if (nome) return nome;
  }

  const pj = consumidor.consumidorPessoaJuridica;
  if (isRecord(pj)) {
    for (const key of ['razaoSocial', 'nomeFantasia', 'nome'] as const) {
      const value = nonEmptyString(pj[key]);
      if (value) return value;
    }
  }

  return null;
}

export function extractConsultationSummary(spcJson: unknown): ConsultationSummary {
  const result = isRecord(spcJson) ? spcJson.result : undefined;
  const returnObject = isRecord(result) ? result.return_object : undefined;
  const resultado = isRecord(returnObject) ? returnObject.resultado : undefined;

  const { protocol, protocolFormatted } = extractProtocol(
    isRecord(resultado) ? resultado.protocolo : undefined,
  );

  const consumerName = extractConsumerName(
    isRecord(resultado) ? resultado.consumidor : undefined,
  );

  return { protocol, protocolFormatted, consumerName };
}