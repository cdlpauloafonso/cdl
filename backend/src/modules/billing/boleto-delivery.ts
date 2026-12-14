import type { PaymentCharge } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { getSicoobConfigEffective } from '../../lib/sicoob/config.js';
import { getBoletoSegundaVia } from '../../lib/sicoob/boleto.js';
import { sendWhatsAppQrCode } from '../../lib/comunicachat/client.js';
import { getComunicaChatEffectiveConfig } from '../../lib/comunicachat/effective-config.js';
import { listAssociadosByTenant } from '../associates/repository.js';
import type { FirestoreAssociadoDoc } from '../associates/types.js';
import { listInvoices } from './invoice-repository.js';
import { formatAmountBRL, sendHtmlEmail } from '../collections/collection-email.js';
import { normalizeBrazilWhatsAppId } from '../collections/collection-whatsapp.js';
import { createBroadcast, setBroadcastAudience, setBroadcastNextEligible, setBroadcastStatus } from '../whatsapp-broadcasts/broadcast-repository.js';
import { replaceBroadcastRecipients } from '../whatsapp-broadcasts/recipient-repository.js';
import { associateCobrancaUrl } from './associate-cobrancas.js';

export type BoletoNotifyScope = 'overdue' | 'upcoming' | 'both';

const OPEN_STATUSES = new Set(['open', 'overdue']);
const WHATSAPP_TEXT = [
  'Olá, {{nome}}!',
  '',
  'Cobrança da CDL Paulo Afonso. Pague preferencialmente pelo Pix — a confirmação é na hora.',
  '',
  '{{resumo}}',
  '',
  'Abra todos os títulos, com QR Code Pix:',
  '{{link}}',
].join('\n');

function todayInBrazil(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function formatBrDate(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split('-');
  if (!year || !month || !day) return iso;
  return `${day}/${month}/${year}`;
}

function matchesScope(dueDate: string, scope: BoletoNotifyScope, today: string, until: string): boolean {
  switch (scope) {
    case 'overdue':
      return dueDate < today;
    case 'upcoming':
      return dueDate >= today && dueDate <= until;
    case 'both':
      return dueDate <= until;
    default: {
      const exhaustive: never = scope;
      return exhaustive;
    }
  }
}

function looksLikePdf(value: string | null | undefined): boolean {
  if (!value) return false;
  const raw = value.replace(/^data:application\/pdf;base64,/i, '').replace(/\s/g, '');
  return raw.startsWith('JVBERi');
}

function associatePhone(associate: FirestoreAssociadoDoc): string {
  const extra = associate as FirestoreAssociadoDoc & { whatsapp?: string; celular?: string };
  return String(extra.whatsapp ?? extra.celular ?? associate.telefone ?? '').trim();
}

function associateOptOut(associate: FirestoreAssociadoDoc): boolean {
  const extra = associate as FirestoreAssociadoDoc & {
    cobranca_whatsapp_opt_out?: boolean;
    whatsapp_opt_out?: boolean;
  };
  return Boolean(extra.cobranca_whatsapp_opt_out ?? extra.whatsapp_opt_out);
}

function associateLabel(associate: FirestoreAssociadoDoc | undefined, fallback: string): string {
  return (
    associate?.razao_social?.trim() ||
    associate?.empresa?.trim() ||
    associate?.nome?.trim() ||
    fallback
  );
}

async function latestSicoobCharge(tenantId: string, invoiceId: string): Promise<PaymentCharge | null> {
  return prisma.paymentCharge.findFirst({
    where: { tenantId, membershipInvoiceId: invoiceId, provider: 'sicoob' },
    orderBy: { createdAt: 'desc' },
  });
}

async function chargesByInvoice(tenantId: string, invoiceIds: string[]): Promise<Map<string, PaymentCharge>> {
  if (invoiceIds.length === 0) return new Map();
  const rows = await prisma.paymentCharge.findMany({
    where: { tenantId, provider: 'sicoob', membershipInvoiceId: { in: invoiceIds } },
    orderBy: { createdAt: 'desc' },
  });
  const map = new Map<string, PaymentCharge>();
  for (const row of rows) {
    if (!map.has(row.membershipInvoiceId)) map.set(row.membershipInvoiceId, row);
  }
  return map;
}

export async function getInvoiceBoletoPdf(
  tenantId: string,
  invoiceId: string,
): Promise<{ pdf: string; linhaDigitavel?: string; nossoNumero: string }> {
  const invoice = await prisma.membershipInvoice.findFirst({ where: { id: invoiceId, tenantId } });
  if (!invoice) throw new Error('Fatura não encontrada.');

  const charge = await latestSicoobCharge(tenantId, invoiceId);
  if (!charge?.externalId) throw new Error('Esta fatura não tem boleto Sicoob para imprimir.');

  const nossoNumero = charge.externalId;
  if (looksLikePdf(charge.paymentUrl)) {
    return {
      pdf: charge.paymentUrl!,
      linhaDigitavel: charge.pixCopyPaste ?? undefined,
      nossoNumero,
    };
  }

  const config = await getSicoobConfigEffective(tenantId);
  if (!config.enabled) throw new Error('SICOOB_NOT_CONFIGURED');
  const via = await getBoletoSegundaVia(config, Number(nossoNumero));
  if (!via.pdfBoleto) throw new Error('O Sicoob não devolveu o PDF deste boleto.');

  await prisma.paymentCharge.update({
    where: { id: charge.id },
    data: {
      paymentUrl: via.pdfBoleto,
      pixCopyPaste: via.linhaDigitavel || charge.pixCopyPaste,
      pixPayload: via.qrCodePix || charge.pixPayload,
      barcode: via.codigoBarras || charge.barcode,
    },
  });

  return { pdf: via.pdfBoleto, linhaDigitavel: via.linhaDigitavel, nossoNumero };
}

function chargeMessage(input: { nome: string; resumo: string; link: string }): string {
  return WHATSAPP_TEXT.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_full, token: string) => {
    switch (token) {
      case 'nome':
        return input.nome;
      case 'resumo':
        return input.resumo;
      case 'link':
        return input.link;
      default:
        return '';
    }
  });
}

export async function sendInvoiceWhatsApp(tenantId: string, invoiceId: string): Promise<void> {
  const invoice = await prisma.membershipInvoice.findFirst({ where: { id: invoiceId, tenantId } });
  if (!invoice) throw new Error('Fatura não encontrada.');
  if (!OPEN_STATUSES.has(invoice.status)) throw new Error('Só é possível cobrar fatura em aberto.');

  const charge = await latestSicoobCharge(tenantId, invoiceId);
  const associados = await listAssociadosByTenant(tenantId);
  const associate = associados.find((item) => item.id === invoice.associateId);
  if (!associate) throw new Error('Associado não encontrado.');
  if (associateOptOut(associate)) throw new Error('Este associado está com o WhatsApp de cobrança desativado.');

  const contactId = normalizeBrazilWhatsAppId(associatePhone(associate));
  if (!contactId) throw new Error('Telefone do associado inválido para WhatsApp.');

  const cfg = await getComunicaChatEffectiveConfig(tenantId);
  if (!cfg.enabled || !cfg.providerReady) throw new Error('ComunicaChat não configurado ou desativado.');

  const nome = associateLabel(associate, invoice.associateName || 'Associado');
  const result = await sendWhatsAppQrCode({
    clientToken: cfg.clientToken,
    channelId: cfg.channelId,
    contactId,
    contactName: nome,
    messages: [
      {
        type: 'TEXT',
        text: chargeMessage({
          nome,
          resumo: `${formatBrDate(invoice.dueDate.toISOString().slice(0, 10))} — ${formatAmountBRL(invoice.amountCents)}${charge?.pixCopyPaste ? `\nLinha digitável: ${charge.pixCopyPaste}` : ''}`,
          link: associateCobrancaUrl(tenantId, invoice.associateId),
        }),
      },
    ],
  });
  if (!result.ok) throw new Error(result.message);
}

type NoticeRow = {
  invoiceId: string;
  associateId: string;
  associateName: string;
  billingPeriod: string;
  dueDate: string;
  amountCents: number;
  linha: string;
  situacao: 'em atraso' | 'a vencer';
};

async function selectNoticeRows(
  tenantId: string,
  scope: BoletoNotifyScope,
  upcomingDays: number,
): Promise<NoticeRow[]> {
  const today = todayInBrazil();
  const until = addDays(today, upcomingDays);
  const invoices = await listInvoices(tenantId);
  const open = invoices.filter((invoice) => OPEN_STATUSES.has(invoice.status) && matchesScope(invoice.dueDate, scope, today, until));
  const charges = await chargesByInvoice(tenantId, open.map((invoice) => invoice.id));

  return open.map((invoice) => {
    const charge = charges.get(invoice.id);
    return {
      invoiceId: invoice.id,
      associateId: invoice.associateId,
      associateName: invoice.associateName || invoice.associateId,
      billingPeriod: invoice.billingPeriod,
      dueDate: invoice.dueDate,
      amountCents: invoice.amountCents,
      linha: charge?.pixCopyPaste ?? '',
      situacao: invoice.dueDate < today ? 'em atraso' : 'a vencer',
    };
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function emailHtml(nome: string, rows: NoticeRow[], link: string): string {
  const body = rows
    .map(
      (row) => `<tr>
        <td style="padding:6px 10px;border-bottom:1px solid #e5e7eb">${escapeHtml(row.billingPeriod)}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #e5e7eb">${escapeHtml(formatBrDate(row.dueDate))}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #e5e7eb">${escapeHtml(formatAmountBRL(row.amountCents))}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #e5e7eb">${escapeHtml(row.situacao)}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;font-family:monospace">${escapeHtml(row.linha || '—')}</td>
      </tr>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="pt-BR">
<body style="font-family:system-ui,sans-serif;color:#1f2937;line-height:1.5">
  <p>Olá, <strong>${escapeHtml(nome)}</strong>,</p>
  <p>Pague preferencialmente pelo <strong>Pix</strong>. No link, o QR Code fica grande e identificado.</p>
  <p><a href="${escapeHtml(link)}" style="display:inline-block;background:#047857;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">Abrir cobranças e pagar com Pix</a></p>
  <table style="border-collapse:collapse;font-size:14px">
    <thead>
      <tr>
        <th align="left" style="padding:6px 10px">Competência</th>
        <th align="left" style="padding:6px 10px">Vencimento</th>
        <th align="left" style="padding:6px 10px">Valor</th>
        <th align="left" style="padding:6px 10px">Situação</th>
        <th align="left" style="padding:6px 10px">Linha digitável</th>
      </tr>
    </thead>
    <tbody>${body}</tbody>
  </table>
  <p style="font-size:12px;color:#9ca3af">CDL Paulo Afonso</p>
</body>
</html>`;
}

export async function sendInvoiceNoticeEmails(
  tenantId: string,
  scope: BoletoNotifyScope,
  upcomingDays: number,
): Promise<{ sent: number; skipped: number; failed: number; errors: string[] }> {
  const rows = await selectNoticeRows(tenantId, scope, upcomingDays);
  const associados = await listAssociadosByTenant(tenantId);
  const byId = new Map(associados.map((associate) => [associate.id, associate]));
  const grouped = new Map<string, NoticeRow[]>();
  for (const row of rows) {
    const list = grouped.get(row.associateId) ?? [];
    list.push(row);
    grouped.set(row.associateId, list);
  }

  let sent = 0;
  let skipped = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const [associateId, titles] of grouped) {
    const associate = byId.get(associateId);
    const email = associate?.email?.trim() ?? '';
    const nome = associateLabel(associate, titles[0]?.associateName ?? 'Associado');
    if (!email.includes('@')) {
      skipped += 1;
      if (errors.length < 8) errors.push(`${nome}: sem e-mail`);
      continue;
    }

    const subject =
      titles.every((row) => row.situacao === 'a vencer')
        ? `Boletos a vencer — ${nome}`
        : `Cobranças em atraso — ${nome}`;
    const result = await sendHtmlEmail({
      to: email,
      subject,
      html: emailHtml(nome, titles, associateCobrancaUrl(tenantId, associateId)),
    });
    if (result.ok) sent += 1;
    else {
      failed += 1;
      if (errors.length < 8) errors.push(`${nome}: ${result.message}`);
      if (result.code === 'DISABLED' || result.code === 'NOT_CONFIGURED') break;
    }
  }

  return { sent, skipped, failed, errors };
}

export async function enqueueInvoiceWhatsApp(
  tenantId: string,
  scope: BoletoNotifyScope,
  upcomingDays: number,
  createdBy: string,
): Promise<{ broadcastId: string; queued: number; skipped: number }> {
  const rows = await selectNoticeRows(tenantId, scope, upcomingDays);
  const associados = await listAssociadosByTenant(tenantId);
  const byId = new Map(associados.map((associate) => [associate.id, associate]));

  const grouped = new Map<string, NoticeRow[]>();
  for (const row of rows) {
    const list = grouped.get(row.associateId) ?? [];
    list.push(row);
    grouped.set(row.associateId, list);
  }

  const recipients: Array<{ contactId: string; displayName: string; variables: Record<string, string> }> = [];
  let skipped = 0;
  for (const [associateId, titles] of grouped) {
    const associate = byId.get(associateId);
    if (!associate || associateOptOut(associate)) {
      skipped += 1;
      continue;
    }
    const contactId = normalizeBrazilWhatsAppId(associatePhone(associate));
    if (!contactId) {
      skipped += 1;
      continue;
    }
    const nome = associateLabel(associate, titles[0]?.associateName ?? 'Associado');
    const shown = titles.slice(0, 8);
    const resumo = shown
      .map((row) => `${formatBrDate(row.dueDate)} — ${formatAmountBRL(row.amountCents)} (${row.situacao})`)
      .join('\n');
    const extra = titles.length > shown.length ? `\n+ ${titles.length - shown.length} título(s) no link` : '';
    recipients.push({
      contactId,
      displayName: nome,
      variables: {
        nome,
        resumo: `${resumo}${extra}`,
        link: associateCobrancaUrl(tenantId, associateId),
      },
    });
  }

  if (recipients.length === 0) {
    throw new Error('Nenhum título com telefone válido para a fila de WhatsApp.');
  }

  const cfg = await getComunicaChatEffectiveConfig(tenantId);
  if (!cfg.enabled || !cfg.providerReady) throw new Error('ComunicaChat não configurado ou desativado.');

  const scopeLabel = scope === 'overdue' ? 'vencidos' : scope === 'upcoming' ? 'a vencer' : 'vencidos e a vencer';
  const broadcast = await createBroadcast({
    tenantId,
    name: `Cobrança ${scopeLabel} ${todayInBrazil()}`,
    messageBlocks: [{ type: 'text', text: WHATSAPP_TEXT }],
    variableTokens: ['nome', 'resumo', 'link'],
    delayMinSec: 20,
    delayMaxSec: 45,
    createdBy,
  });
  await replaceBroadcastRecipients(tenantId, broadcast.id, recipients);
  await setBroadcastAudience(broadcast.id, { audienceSource: 'csv', totalRecipients: recipients.length });
  await setBroadcastNextEligible(broadcast.id, null);
  await setBroadcastStatus(broadcast.id, 'sending');

  return { broadcastId: broadcast.id, queued: recipients.length, skipped };
}
