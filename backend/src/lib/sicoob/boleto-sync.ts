import { isPastDue } from '../../modules/billing/invoice-repository.js';
import { prisma } from '../prisma.js';
import { parseDateOnly, isUniqueConstraintError } from '../../modules/billing/prisma-utils.js';
import { listAssociadosByTenant } from '../../modules/associates/repository.js';
import { getSicoobConfigEffective, type SicoobEffectiveConfig } from './config.js';
import { createBoleto, listBoletosByPagador, type SicoobBoletoListItem } from './boleto.js';
import { settleSicoobCharge } from './boleto-settlement.js';
import { onlyDigits } from '../asaas/customer.js';

const IMPORT_PLAN_ID = 'sicoob-import';
const ASSOCIATE_CACHE_MS = 10 * 60 * 1000;
/** 35 dias corridos, inclusive. A API recusa intervalo maior. */
const WINDOW_SPAN_DAYS = 34;
/** 1 = em aberto, 3 = liquidado. */
const SITUACOES = [1, 3] as const;

type ImportAssociate = { id: string; name: string };
const associateCache = new Map<string, { at: number; documents: Array<[string, ImportAssociate]> }>();

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Doze meses para trás e três à frente, para pegar vencidos e os já emitidos. */
function defaultRange(): { dataInicio: string; dataFim: string } {
  const start = new Date();
  start.setUTCMonth(start.getUTCMonth() - 12);
  const end = new Date();
  end.setUTCMonth(end.getUTCMonth() + 3);
  return { dataInicio: isoDate(start), dataFim: isoDate(end) };
}

function dateWindows(dataInicio: string, dataFim: string): Array<{ dataInicio: string; dataFim: string }> {
  const windows: Array<{ dataInicio: string; dataFim: string }> = [];
  let cursor = dataInicio.slice(0, 10);
  const end = dataFim.slice(0, 10);
  while (cursor <= end) {
    const next = new Date(`${cursor}T00:00:00.000Z`);
    next.setUTCDate(next.getUTCDate() + WINDOW_SPAN_DAYS);
    let windowEnd = isoDate(next);
    if (windowEnd > end) windowEnd = end;
    windows.push({ dataInicio: cursor, dataFim: windowEnd });
    if (windowEnd >= end) break;
    const step = new Date(`${windowEnd}T00:00:00.000Z`);
    step.setUTCDate(step.getUTCDate() + 1);
    cursor = isoDate(step);
  }
  return windows;
}

function boletoEstado(item: SicoobBoletoListItem, codigo: (typeof SITUACOES)[number]): 'open' | 'paid' | 'skip' {
  const situacao = (item.situacaoBoleto ?? '').toLowerCase();
  if (situacao.includes('baix')) return 'skip';
  if (situacao.includes('liquid') || situacao.includes('pago')) return 'paid';
  if (situacao.includes('aberto')) return 'open';
  return codigo === 3 ? 'paid' : 'open';
}

async function membershipForImport(tenantId: string, associateId: string) {
  const existing = await prisma.membership.findFirst({
    where: { tenantId, associateId, planId: IMPORT_PLAN_ID },
  });
  if (existing) return existing;
  return prisma.membership.create({
    data: {
      tenantId,
      associateId,
      planId: IMPORT_PLAN_ID,
      planName: 'Boletos importados Sicoob',
      status: 'paused',
      amountCents: 0,
      startedAt: new Date(),
    },
  });
}

async function saveImportedBoleto(input: {
  tenantId: string;
  associateId: string;
  associateName: string;
  estado: 'open' | 'paid';
  boleto: SicoobBoletoListItem & { pdfBoleto?: string; qrCode?: string };
}): Promise<'imported' | 'skipped'> {
  const nossoNumero = String(input.boleto.nossoNumero ?? '');
  if (!nossoNumero || nossoNumero === '0') return 'skipped';

  const already = await prisma.paymentCharge.findFirst({
    where: { provider: 'sicoob', externalId: nossoNumero },
  });
  if (already) {
    if (input.estado === 'paid' && already.status !== 'confirmed' && already.status !== 'cancelled') {
      await settleSicoobCharge(already);
    }
    return 'skipped';
  }

  const due = (input.boleto.dataVencimento ?? isoDate(new Date())).slice(0, 10);
  const amountCents = Math.round(Number(input.boleto.valor ?? 0) * 100);
  if (!Number.isFinite(amountCents) || amountCents <= 0) return 'skipped';

  const membership = await membershipForImport(input.tenantId, input.associateId);
  const billingPeriod = `sicoob-${nossoNumero}`;
  const paid = input.estado === 'paid';
  const openStatus = isPastDue(due) ? 'overdue' : 'open';

  try {
    await prisma.$transaction(async (tx) => {
      const invoice = await tx.membershipInvoice.create({
        data: {
          tenantId: input.tenantId,
          membershipId: membership.id,
          associateId: input.associateId,
          associateName: input.associateName,
          billingPeriod,
          amountCents,
          dueDate: parseDateOnly(due),
          status: paid ? 'paid' : openStatus,
          paidAt: paid ? new Date() : null,
          description: paid ? `Boleto Sicoob ${nossoNumero} (liquidado)` : `Boleto Sicoob ${nossoNumero}`,
        },
      });

      await tx.paymentCharge.create({
        data: {
          tenantId: input.tenantId,
          membershipInvoiceId: invoice.id,
          associateId: input.associateId,
          amountCents,
          provider: 'sicoob',
          method: 'boleto',
          status: paid ? 'confirmed' : openStatus === 'overdue' ? 'overdue' : 'pending',
          confirmedAt: paid ? new Date() : null,
          externalId: nossoNumero,
          barcode: input.boleto.codigoBarras || null,
          pixCopyPaste: input.boleto.linhaDigitavel || null,
          pixPayload: input.boleto.qrCode || null,
          paymentUrl: input.boleto.pdfBoleto || null,
          dueDate: parseDateOnly(due),
          idempotencyKey: `sicoob:import:${nossoNumero}`,
        },
      });
    });
  } catch (err) {
    if (isUniqueConstraintError(err)) return 'skipped';
    throw err;
  }

  return 'imported';
}

export type ImportOpenBoletosResult = {
  dataInicio: string;
  dataFim: string;
  totalDocuments: number;
  nextOffset: number;
  done: boolean;
  associatesQueried: number;
  imported: number;
  skipped: number;
  failed: number;
  listed: number;
  errors: string[];
};

export async function importOpenSicoobBoletos(
  tenantId: string,
  options?: { dataInicio?: string; dataFim?: string; offset?: number; limit?: number },
): Promise<ImportOpenBoletosResult> {
  const config = await getSicoobConfigEffective(tenantId);
  if (!config.enabled) throw new Error('SICOOB_NOT_CONFIGURED');
  if (!config.numeroCliente || !config.codigoModalidade) {
    throw new Error('SICOOB_BOLETO_ACCOUNT_NOT_CONFIGURED');
  }

  const defaults = defaultRange();
  const dataInicio = (options?.dataInicio || defaults.dataInicio).slice(0, 10);
  const dataFim = (options?.dataFim || defaults.dataFim).slice(0, 10);
  const windows = dateWindows(dataInicio, dataFim);
  const offset = Math.max(0, options?.offset ?? 0);
  // Um CNPJ por chamada: cada um gera dezenas de consultas de 35 dias.
  const limit = 1;

  const cached = associateCache.get(tenantId);
  let documents: Array<[string, ImportAssociate]>;
  if (cached && Date.now() - cached.at < ASSOCIATE_CACHE_MS) {
    documents = cached.documents;
  } else {
    const associados = await listAssociadosByTenant(tenantId);
    const byDocument = new Map<string, ImportAssociate>();
    for (const a of associados) {
      const doc = onlyDigits(a.cnpj ?? '');
      if (doc.length !== 11 && doc.length !== 14) continue;
      if (!byDocument.has(doc)) {
        byDocument.set(doc, {
          id: a.id,
          name: a.razao_social?.trim() || a.empresa?.trim() || a.nome?.trim() || doc,
        });
      }
    }
    documents = [...byDocument.entries()];
    associateCache.set(tenantId, { at: Date.now(), documents });
  }
  const slice = documents.slice(offset, offset + limit);

  let imported = 0;
  let skipped = 0;
  let failed = 0;
  let listed = 0;
  const errors: string[] = [];

  for (const [documento, associate] of slice) {
    const seen = new Set<string>();
    try {
      for (const window of windows) {
        const batches = await Promise.all(
          SITUACOES.map(async (codigoSituacao) => ({
            codigoSituacao,
            boletos: await listBoletosByPagador(config, {
              documento,
              dataInicio: window.dataInicio,
              dataFim: window.dataFim,
              codigoSituacao,
            }),
          })),
        );
        for (const batch of batches) {
          for (const boleto of batch.boletos) {
            const nossoNumero = String(boleto.nossoNumero ?? '');
            if (!nossoNumero || nossoNumero === '0' || seen.has(nossoNumero)) continue;
            seen.add(nossoNumero);
            listed += 1;
            const estado = boletoEstado(boleto, batch.codigoSituacao);
            if (estado === 'skip') {
              skipped += 1;
              continue;
            }
            const result = await saveImportedBoleto({
              tenantId,
              associateId: associate.id,
              associateName: associate.name,
              estado,
              boleto,
            });
            if (result === 'imported') imported += 1;
            else skipped += 1;
          }
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Falha ao consultar pagador.';
      const transport = /conectar ao Sicoob|fetch failed|ECONN|ETIMEDOUT|ENOTFOUND|CERT_|TLS|handshake|UND_ERR|certificado|\.pfx|senha do certificado|invalid_scope|recusou o token/i.test(message);
      if (transport) throw err;
      failed += 1;
      if (errors.length < 8) errors.push(`${documento}: ${message}`);
    }
  }

  const nextOffset = offset + slice.length;
  return {
    dataInicio,
    dataFim,
    totalDocuments: documents.length,
    nextOffset,
    done: nextOffset >= documents.length,
    associatesQueried: slice.length,
    imported,
    skipped,
    failed,
    listed,
    errors,
  };
}

export async function emitTestSicoobBoleto(
  tenantId: string,
  input: { documento: string; amountCents: number; dueDate: string },
): Promise<{ nossoNumero: string; linhaDigitavel?: string; codigoBarras?: string; pdf?: string; invoiceId: string }> {
  const config: SicoobEffectiveConfig = await getSicoobConfigEffective(tenantId);
  if (!config.enabled) throw new Error('SICOOB_NOT_CONFIGURED');

  const documento = onlyDigits(input.documento);
  if (documento.length !== 11 && documento.length !== 14) {
    throw new Error('Informe o CPF ou CNPJ do associado, só com números.');
  }
  if (!Number.isFinite(input.amountCents) || input.amountCents <= 0) {
    throw new Error('Informe um valor maior que zero.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) {
    throw new Error('Vencimento inválido. Use o formato AAAA-MM-DD.');
  }

  const associados = await listAssociadosByTenant(tenantId);
  const associate = associados.find((a) => onlyDigits(a.cnpj ?? '') === documento);
  if (!associate) throw new Error('Associado não encontrado para esse CPF/CNPJ.');

  const nome = (associate.razao_social?.trim() || associate.empresa?.trim() || associate.nome?.trim() || 'Associado').slice(0, 50);
  const boleto = await createBoleto(config, {
    seuNumero: `T${String(Date.now()).slice(-10)}`,
    amountCents: input.amountCents,
    dataVencimento: input.dueDate,
    pagador: {
      numeroCpfCnpj: documento,
      nome,
      endereco: (associate.endereco?.trim() || 'Endereco nao informado').slice(0, 40),
      bairro: 'Centro',
      cidade: (associate.cidade?.trim() || 'Paulo Afonso').slice(0, 30),
      cep: onlyDigits(associate.cep ?? '').slice(0, 8) || '48601000',
      uf: (associate.estado ?? 'BA').slice(0, 2).toUpperCase(),
      email: associate.email,
    },
    mensagensInstrucao: ['Boleto de teste emitido pelo admin CDL'],
  });

  await saveImportedBoleto({
    tenantId,
    associateId: associate.id,
    associateName: nome,
    estado: 'open',
    boleto: {
      nossoNumero: boleto.nossoNumero,
      seuNumero: boleto.seuNumero,
      valor: input.amountCents / 100,
      dataVencimento: input.dueDate,
      linhaDigitavel: boleto.linhaDigitavel,
      codigoBarras: boleto.codigoBarras,
      pdfBoleto: boleto.pdfBoleto,
    },
  });

  const charge = await prisma.paymentCharge.findFirst({
    where: { provider: 'sicoob', externalId: String(boleto.nossoNumero) },
  });

  return {
    nossoNumero: String(boleto.nossoNumero),
    linhaDigitavel: boleto.linhaDigitavel,
    codigoBarras: boleto.codigoBarras,
    pdf: boleto.pdfBoleto,
    invoiceId: charge?.membershipInvoiceId ?? '',
  };
}
