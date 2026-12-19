import { prisma } from '../prisma.js';
import { getAssociadoById } from '../../modules/associates/repository.js';
import { getInvoiceById, markInvoicePaidFromWebhook } from '../../modules/billing/invoice-repository.js';
import { updatePaymentChargeStatus } from '../../modules/billing/payment-charge-repository.js';
import { onlyDigits } from '../asaas/customer.js';
import { getBoletoByNossoNumero, listBoletosByPagador, type SicoobBoletoListItem } from './boleto.js';
import { getSicoobConfigEffective, type SicoobEffectiveConfig } from './config.js';

const WINDOW_SPAN_DAYS = 34;
const ASSOCIATES_PER_TICK = 8;

type OpenCharge = {
  id: string;
  tenantId: string;
  associateId: string;
  membershipInvoiceId: string;
  externalId: string;
  dueDate: string;
};

let cursor = 0;
let tickRunning = false;

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function todayInBrazil(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

function addDays(iso: string, days: number): string {
  const date = new Date(`${iso.slice(0, 10)}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return isoDate(date);
}

/** Janelas de no máximo 35 dias que cobrem os vencimentos informados. */
function windowsForDueDates(dueDates: string[]): Array<{ dataInicio: string; dataFim: string }> {
  const dates = [...new Set(dueDates.map((value) => value.slice(0, 10)))].sort();
  const windows: Array<{ dataInicio: string; dataFim: string }> = [];
  let index = 0;
  while (index < dates.length && windows.length < 18) {
    const dataInicio = dates[index]!;
    const limit = addDays(dataInicio, WINDOW_SPAN_DAYS);
    let dataFim = dataInicio;
    let next = index;
    while (next < dates.length && dates[next]! <= limit) {
      dataFim = dates[next]!;
      next += 1;
    }
    windows.push({ dataInicio, dataFim });
    index = next;
  }
  return windows;
}

function isLiquidado(item: SicoobBoletoListItem): boolean {
  const situacao = (item.situacaoBoleto ?? '').toLowerCase();
  if (situacao.includes('aberto') || situacao.includes('baix')) return false;
  if (situacao.includes('liquid') || situacao.includes('pago')) return true;
  return true;
}

function classifyBankStatus(situacao: string | undefined): 'paid' | 'open' | 'written_off' | 'unknown' {
  const value = (situacao ?? '').toLowerCase();
  if (!value) return 'unknown';
  if (value.includes('liquid') || value.includes('pago')) return 'paid';
  if (value.includes('aberto')) return 'open';
  if (value.includes('baix')) return 'written_off';
  if (value.includes('protest')) return 'open';
  return 'unknown';
}

/** Consulta um título no Sicoob e quita ou baixa conforme a situação no banco. */
export async function verifyOpenSicoobInvoice(
  tenantId: string,
  invoiceId: string,
): Promise<{ paid: boolean; writtenOff?: boolean; message: string }> {
  const invoice = await getInvoiceById(tenantId, invoiceId);
  if (!invoice) throw new Error('Fatura não encontrada.');
  if (invoice.status === 'paid') return { paid: true, message: 'Este título já está quitado.' };
  if (invoice.status === 'written_off') return { paid: false, writtenOff: true, message: 'Este título já está baixado.' };
  if (invoice.status === 'cancelled') throw new Error('Fatura cancelada não pode ser verificada.');
  if (invoice.status !== 'open' && invoice.status !== 'overdue') {
    throw new Error('Só é possível verificar título em aberto ou vencido.');
  }

  const charge = await prisma.paymentCharge.findFirst({
    where: {
      tenantId,
      membershipInvoiceId: invoice.id,
      provider: 'sicoob',
      method: 'boleto',
      externalId: { not: null },
      status: { in: ['pending', 'overdue'] },
    },
    orderBy: { createdAt: 'desc' },
  });
  if (!charge?.externalId) throw new Error('Este título não tem boleto Sicoob para consultar.');

  const nossoNumero = Number(charge.externalId);
  if (!Number.isFinite(nossoNumero) || nossoNumero <= 0) {
    throw new Error('Este título não tem nosso número válido no Sicoob.');
  }

  const config = await getSicoobConfigEffective(tenantId);
  const boleto = await getBoletoByNossoNumero(config, nossoNumero);
  const state = classifyBankStatus(boleto.situacao);

  if (state === 'paid') {
    await settleSicoobCharge(charge);
    return { paid: true, message: 'Pagamento encontrado no Sicoob. O título foi quitado.' };
  }
  if (state === 'open') return { paid: false, message: 'O Sicoob ainda mostra este boleto em aberto.' };
  if (state === 'written_off') {
    await updatePaymentChargeStatus(charge.tenantId, charge.id, 'cancelled', {
      externalEventId: `sicoob:boleto:written_off:${charge.externalId ?? charge.id}`,
    });
    await prisma.membershipInvoice.update({
      where: { id: invoice.id },
      data: { status: 'written_off' },
    });
    return {
      paid: false,
      writtenOff: true,
      message: 'O Sicoob mostra este boleto baixado, sem pagamento. O título foi baixado no sistema.',
    };
  }
  return { paid: false, message: 'O Sicoob não informou se este boleto foi pago.' };
}

export async function settleSicoobCharge(charge: {
  id: string;
  tenantId: string;
  membershipInvoiceId: string;
  externalId: string | null;
}): Promise<void> {
  const paidAt = todayInBrazil();
  await markInvoicePaidFromWebhook({
    tenantId: charge.tenantId,
    invoiceId: charge.membershipInvoiceId,
    paidAt,
    externalPaymentId: charge.externalId ?? '',
    eventId: `sicoob:boleto:${charge.externalId ?? charge.id}`,
    source: 'sicoob-boleto',
  });
  await updatePaymentChargeStatus(charge.tenantId, charge.id, 'confirmed', {
    confirmedAt: paidAt,
    externalEventId: `sicoob:boleto:${charge.externalId ?? charge.id}`,
  });
}

async function loadOpenCharges(): Promise<OpenCharge[]> {
  const rows = await prisma.paymentCharge.findMany({
    where: {
      provider: 'sicoob',
      method: 'boleto',
      status: { in: ['pending', 'overdue'] },
      externalId: { not: null },
      invoice: { status: { in: ['open', 'overdue'] } },
    },
    select: {
      id: true,
      tenantId: true,
      associateId: true,
      membershipInvoiceId: true,
      externalId: true,
      dueDate: true,
    },
  });
  return rows.flatMap((row) => {
    if (!row.externalId) return [];
    return [
      {
        id: row.id,
        tenantId: row.tenantId,
        associateId: row.associateId,
        membershipInvoiceId: row.membershipInvoiceId,
        externalId: row.externalId,
        dueDate: isoDate(row.dueDate),
      },
    ];
  });
}

async function settleAssociate(
  tenantId: string,
  associateId: string,
  charges: OpenCharge[],
  config: SicoobEffectiveConfig,
): Promise<number> {
  const associate = await getAssociadoById(tenantId, associateId);
  const documento = onlyDigits(associate?.cnpj ?? '');
  if (documento.length !== 11 && documento.length !== 14) return 0;

  const byNossoNumero = new Map(charges.map((charge) => [charge.externalId, charge]));
  let settled = 0;
  for (const window of windowsForDueDates(charges.map((charge) => charge.dueDate))) {
    const boletos = await listBoletosByPagador(config, {
      documento,
      dataInicio: window.dataInicio,
      dataFim: window.dataFim,
      codigoSituacao: 3,
    });
    for (const boleto of boletos) {
      if (!isLiquidado(boleto)) continue;
      const nossoNumero = String(boleto.nossoNumero ?? '');
      const charge = byNossoNumero.get(nossoNumero);
      if (!charge) continue;
      await settleSicoobCharge(charge);
      byNossoNumero.delete(nossoNumero);
      settled += 1;
    }
  }
  return settled;
}

/** Confere um lote de associados com boleto em aberto e quita os que o Sicoob já liquidou. */
export async function settleOpenSicoobBoletos(): Promise<{ checked: number; settled: number }> {
  const open = await loadOpenCharges();
  const groups = new Map<string, OpenCharge[]>();
  for (const charge of open) {
    const key = `${charge.tenantId}\n${charge.associateId}`;
    const list = groups.get(key) ?? [];
    list.push(charge);
    groups.set(key, list);
  }
  const keys = [...groups.keys()].sort();
  if (keys.length === 0) return { checked: 0, settled: 0 };

  const batch: string[] = [];
  for (let count = 0; count < ASSOCIATES_PER_TICK && count < keys.length; count += 1) {
    batch.push(keys[cursor % keys.length]!);
    cursor += 1;
  }

  const configByTenant = new Map<string, SicoobEffectiveConfig | null>();
  let settled = 0;
  for (const key of batch) {
    const charges = groups.get(key);
    if (!charges?.length) continue;
    const tenantId = charges[0]!.tenantId;
    const associateId = charges[0]!.associateId;
    let config = configByTenant.get(tenantId);
    if (config === undefined) {
      try {
        const loaded = await getSicoobConfigEffective(tenantId);
        config = loaded.enabled && loaded.numeroCliente && loaded.codigoModalidade ? loaded : null;
      } catch (err) {
        console.error('[sicoob/baixa] config', err instanceof Error ? err.message : err);
        config = null;
      }
      configByTenant.set(tenantId, config);
    }
    if (!config) continue;
    try {
      settled += await settleAssociate(tenantId, associateId, charges, config);
    } catch (err) {
      console.error('[sicoob/baixa]', associateId, err instanceof Error ? err.message : err);
    }
  }
  if (settled > 0) console.log(`[sicoob/baixa] ${settled} boleto(s) quitado(s).`);
  return { checked: batch.length, settled };
}

export function startSicoobSettlementWorker(intervalMs = 3 * 60 * 1000): void {
  const tick = () => {
    if (tickRunning) return;
    tickRunning = true;
    settleOpenSicoobBoletos()
      .catch((err) => console.error('[sicoob/baixa]', err instanceof Error ? err.message : err))
      .finally(() => {
        tickRunning = false;
      });
  };
  setInterval(tick, intervalMs);
  setTimeout(tick, 20_000);
}
