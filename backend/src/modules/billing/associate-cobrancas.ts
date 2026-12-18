import crypto from 'node:crypto';
import { prisma } from '../../lib/prisma.js';
import { getSicoobConfigEffective } from '../../lib/sicoob/config.js';
import { getBoletoSegundaVia } from '../../lib/sicoob/boleto.js';
import { getAssociadoById } from '../associates/repository.js';
import { findActiveAssociatePixBundle, type PixBundleView } from './pix-bundle.js';
import { toDateOnlyString } from './prisma-utils.js';

const MESES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const;

export type CobrancaTitulo = {
  invoiceId: string;
  faturaLabel: string;
  dueDate: string;
  amountCents: number;
  nossoNumero: string;
  linhaDigitavel: string;
  pixPayload: string;
  atrasado: boolean;
};

export type CobrancaPacote = {
  associateName: string;
  document: string;
  url: string;
  titles: CobrancaTitulo[];
  pixAgrupado: PixBundleView | null;
};

function frontendBaseUrl(): string {
  return (process.env.FRONTEND_URL ?? 'https://www.cdlpauloafonso.com').replace(/\/$/, '');
}

function linkSecret(): string {
  return process.env.JWT_SECRET || 'cdl-paulo-afonso-cobranca';
}

export function signAssociateCobrancaToken(tenantId: string, associateId: string): string {
  const payload = Buffer.from(JSON.stringify({ tenantId, associateId }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', linkSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function readAssociateCobrancaToken(token: string): { tenantId: string; associateId: string } | null {
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', linkSecret()).update(payload).digest('base64url');
  const left = Buffer.from(sig);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !crypto.timingSafeEqual(left, right)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      tenantId?: string;
      associateId?: string;
    };
    if (!data.tenantId || !data.associateId) return null;
    return { tenantId: data.tenantId, associateId: data.associateId };
  } catch {
    return null;
  }
}

export function associateCobrancaUrl(tenantId: string, associateId: string): string {
  const token = signAssociateCobrancaToken(tenantId, associateId);
  return `${frontendBaseUrl()}/cobrancas?t=${encodeURIComponent(token)}`;
}

function todayInBrazil(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

function faturaLabel(dueDate: string): string {
  const [year, month] = dueDate.split('-');
  const nome = MESES[Number(month) - 1];
  if (!year || !nome) return dueDate;
  return `Fatura ${nome}/${year}`;
}

function formatDocument(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 14) {
    return digits.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  }
  if (digits.length === 11) {
    return digits.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  }
  return raw.trim();
}

function isPixPayload(value: string | null | undefined): boolean {
  return Boolean(value && value.replace(/\s/g, '').startsWith('000201'));
}

export async function loadAssociateCobrancas(tenantId: string, associateId: string): Promise<CobrancaPacote> {
  const associate = await getAssociadoById(tenantId, associateId);
  const invoices = await prisma.membershipInvoice.findMany({
    where: { tenantId, associateId, status: { in: ['open', 'overdue'] } },
    orderBy: { dueDate: 'asc' },
  });
  const charges = await prisma.paymentCharge.findMany({
    where: {
      tenantId,
      associateId,
      provider: 'sicoob',
      membershipInvoiceId: { in: invoices.map((invoice) => invoice.id) },
    },
    orderBy: { createdAt: 'desc' },
  });
  const chargeByInvoice = new Map<string, (typeof charges)[number]>();
  for (const charge of charges) {
    if (!chargeByInvoice.has(charge.membershipInvoiceId)) {
      chargeByInvoice.set(charge.membershipInvoiceId, charge);
    }
  }

  let config: Awaited<ReturnType<typeof getSicoobConfigEffective>> | null = null;
  let enriched = 0;
  const today = todayInBrazil();
  const titles: CobrancaTitulo[] = [];

  for (const invoice of invoices) {
    const charge = chargeByInvoice.get(invoice.id);
    const dueDate = toDateOnlyString(invoice.dueDate) ?? today;
    let linha = charge?.pixCopyPaste ?? '';
    let pix = isPixPayload(charge?.pixPayload) ? charge!.pixPayload! : '';
    const nossoNumero = charge?.externalId ?? '';

    if (nossoNumero && nossoNumero !== '0' && !pix && enriched < 8) {
      enriched += 1;
      try {
        if (!config) config = await getSicoobConfigEffective(tenantId);
        if (config.enabled && config.numeroCliente && config.codigoModalidade) {
          const via = await getBoletoSegundaVia(config, Number(nossoNumero));
          if (isPixPayload(via.qrCodePix)) pix = via.qrCodePix!;
          if (via.linhaDigitavel) linha = via.linhaDigitavel;
          if (charge) {
            await prisma.paymentCharge.update({
              where: { id: charge.id },
              data: {
                pixPayload: pix || charge.pixPayload,
                pixCopyPaste: linha || charge.pixCopyPaste,
                barcode: via.codigoBarras || charge.barcode,
                paymentUrl: via.pdfBoleto || charge.paymentUrl,
              },
            });
          }
        }
      } catch (err) {
        console.error('[cobrancas] segunda via', nossoNumero, err instanceof Error ? err.message : err);
      }
    }

    titles.push({
      invoiceId: invoice.id,
      faturaLabel: faturaLabel(dueDate),
      dueDate,
      amountCents: invoice.amountCents,
      nossoNumero,
      linhaDigitavel: linha,
      pixPayload: pix,
      atrasado: dueDate < today,
    });
  }

  const name =
    associate?.razao_social?.trim() ||
    associate?.empresa?.trim() ||
    associate?.nome?.trim() ||
    invoices[0]?.associateName ||
    'Associado';

  return {
    associateName: name,
    document: formatDocument(associate?.cnpj ?? ''),
    url: associateCobrancaUrl(tenantId, associateId),
    titles,
    pixAgrupado: await findActiveAssociatePixBundle(tenantId, associateId),
  };
}
