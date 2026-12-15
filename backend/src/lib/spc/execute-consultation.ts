import { z } from 'zod';
import { getBalconyProduct, type SpcBalconyOptionalInsumo } from './balcony-products-store.js';
import { runSpcConsulta, type SpcConsultaRequestBody } from './client.js';
import { toConsultationSummary, type SpcConsultationSummary } from './consultation-api.js';
import {
  createConsultation,
  type SpcConsultationRecord,
  type SpcSelectedInsumoSnapshot,
} from './consultations-repository.js';
import { getSpcRuntimeConfig, type SpcRuntimeConfig } from './integration-store.js';
import { extractConsultationSummary } from './summary.js';

export const executeConsultationBodySchema = z.object({
  productId: z.string().trim().min(1),
  consumerType: z.enum(['F', 'J']),
  document: z.string().trim().min(1),
  selectedInsumoCodigos: z.array(z.number().int()).default([]),
});

export type ExecuteConsultationBody = z.infer<typeof executeConsultationBodySchema>;

export class ExecuteConsultationError extends Error {
  readonly code: string;
  readonly httpStatus: number;

  constructor(code: string, message: string, httpStatus: number) {
    super(message);
    this.name = 'ExecuteConsultationError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

function normalizeDocumentDigits(raw: string): string {
  return raw.replace(/\D/g, '');
}

function validateDocumentForConsumerType(
  digits: string,
  consumerType: 'F' | 'J',
): void {
  const expectedLen = consumerType === 'F' ? 11 : 14;
  if (digits.length !== expectedLen) {
    throw new ExecuteConsultationError(
      'INVALID_DOCUMENT',
      `Documento deve ter ${expectedLen} dígitos para consumidor ${consumerType}.`,
      400,
    );
  }
}

function resolveSelectedInsumos(
  productOptional: SpcBalconyOptionalInsumo[],
  codigos: number[],
): SpcSelectedInsumoSnapshot[] {
  const byCode = new Map(productOptional.map((row) => [row.codigo, row]));

  const snapshots: SpcSelectedInsumoSnapshot[] = [];
  for (const codigo of codigos) {
    const match = byCode.get(codigo);
    if (!match) {
      throw new ExecuteConsultationError(
        'UNKNOWN_INSUMO_CODIGO',
        `Insumo opcional desconhecido: ${codigo}.`,
        400,
      );
    }
    snapshots.push({
      codigo: String(match.codigo),
      nome: match.nome,
      salePriceCents: match.salePriceCents,
      costCents: match.costCents,
    });
  }
  return snapshots;
}

function sumSnapshots(
  snapshots: SpcSelectedInsumoSnapshot[],
  field: 'salePriceCents' | 'costCents',
): number {
  return snapshots.reduce((acc, row) => acc + row[field], 0);
}

export type ExecuteBalconyConsultationDeps = {
  getProduct: typeof getBalconyProduct;
  getRuntimeConfig: typeof getSpcRuntimeConfig;
  runConsulta: (
    config: Pick<SpcRuntimeConfig, 'environment' | 'username' | 'password'>,
    body: SpcConsultaRequestBody,
  ) => Promise<unknown>;
  createRecord: typeof createConsultation;
};

const defaultDeps: ExecuteBalconyConsultationDeps = {
  getProduct: getBalconyProduct,
  getRuntimeConfig: getSpcRuntimeConfig,
  runConsulta: runSpcConsulta,
  createRecord: createConsultation,
};

export type ExecuteBalconyConsultationInput = {
  tenantId: string;
  operatorUserId: string;
  body: ExecuteConsultationBody;
};

export type ExecuteBalconyConsultationResult = {
  consultation: SpcConsultationSummary;
  result: unknown;
};

export async function executeBalconyConsultation(
  input: ExecuteBalconyConsultationInput,
  deps: ExecuteBalconyConsultationDeps = defaultDeps,
): Promise<ExecuteBalconyConsultationResult> {
  const document = normalizeDocumentDigits(input.body.document);
  if (!document) {
    throw new ExecuteConsultationError('INVALID_DOCUMENT', 'Documento é obrigatório.', 400);
  }
  validateDocumentForConsumerType(document, input.body.consumerType);

  const codigos = input.body.selectedInsumoCodigos;
  const uniqueCodigos = new Set(codigos);
  if (uniqueCodigos.size !== codigos.length) {
    throw new ExecuteConsultationError(
      'DUPLICATE_INSUMO_CODIGO',
      'selectedInsumoCodigos não pode repetir o mesmo código.',
      400,
    );
  }

  const product = await deps.getProduct(input.tenantId, input.body.productId);
  if (!product) {
    throw new ExecuteConsultationError('BALCONY_PRODUCT_NOT_FOUND', 'Produto balcão não encontrado.', 404);
  }
  if (!product.active) {
    throw new ExecuteConsultationError('BALCONY_PRODUCT_INACTIVE', 'Produto balcão está inativo.', 400);
  }
  if (!product.consumerTypes.includes(input.body.consumerType)) {
    throw new ExecuteConsultationError(
      'CONSUMER_TYPE_NOT_ALLOWED',
      'Tipo de consumidor não permitido para este produto.',
      400,
    );
  }

  const selectedInsumos = resolveSelectedInsumos(product.optionalInsumos, codigos);
  const salePriceCents =
    product.salePriceCents + sumSnapshots(selectedInsumos, 'salePriceCents');
  const costOnSuccess =
    product.costCents + sumSnapshots(selectedInsumos, 'costCents');

  const runtime = await deps.getRuntimeConfig(input.tenantId);
  if (!runtime.enabled) {
    throw new ExecuteConsultationError(
      'SPC_DISABLED',
      'Integração SPC desabilitada para esta instituição.',
      400,
    );
  }
  if (!runtime.username.trim() || !runtime.password.trim()) {
    throw new ExecuteConsultationError(
      'SPC_CREDENTIALS_INCOMPLETE',
      'Credenciais SPC incompletas. Configure usuário e senha WebService.',
      400,
    );
  }

  const consultaBody: SpcConsultaRequestBody = {
    codigoProduto: product.productCode,
    tipoConsumidor: input.body.consumerType,
    documentoConsumidor: document,
    codigoInsumoOpcional: codigos,
  };

  const spcCalledAt = new Date();
  let spcJson: unknown = null;
  let spcSuccess = false;
  let spcCostCents = 0;
  let protocol = '';
  let protocolFormatted = '';
  let consumerName: string | null = null;

  try {
    spcJson = await deps.runConsulta(runtime, consultaBody);
    spcSuccess = true;
    spcCostCents = costOnSuccess;
    const extracted = extractConsultationSummary(spcJson);
    protocol = extracted.protocol;
    protocolFormatted = extracted.protocolFormatted;
    consumerName = extracted.consumerName;
  } catch {
    spcSuccess = false;
    spcCostCents = 0;
    protocol = '';
    protocolFormatted = '';
    consumerName = null;
  }

  const record: SpcConsultationRecord = await deps.createRecord({
    tenantId: input.tenantId,
    productCode: product.productCode,
    productNameSnapshot: product.name,
    selectedInsumos,
    consumerType: input.body.consumerType,
    document,
    consumerName,
    protocol,
    protocolFormatted,
    salePriceCents,
    spcCostCents,
    spcCalledAt,
    spcSuccess,
    operatorUserId: input.operatorUserId,
    origin: 'balcao',
    billingMode: 'avulsa',
    settlementStatus: 'na',
  });

  return {
    consultation: toConsultationSummary(record),
    result: spcSuccess ? spcJson : null,
  };
}

/** GET /consultations/:id — never includes SPC payload. */
export function buildConsultationDetailResponse(record: SpcConsultationRecord): {
  consultation: SpcConsultationSummary;
} {
  return { consultation: toConsultationSummary(record) };
}