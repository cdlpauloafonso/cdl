import { Resend } from 'resend';
import { getCertificateEmailEffectiveConfig } from '../../lib/certificate-email/effective-config.js';
import type { CollectionMilestoneCode } from './types.js';

export type CollectionEmailInput = {
  to: string;
  tradeName: string;
  billingPeriod: string;
  dueDate: string;
  amountLabel: string;
  paymentUrl: string;
  milestoneCode: CollectionMilestoneCode;
};

export type CollectionEmailResult =
  | { ok: true; providerRef?: string }
  | { ok: false; code: 'DISABLED' | 'NOT_CONFIGURED' | 'INVALID_EMAIL' | 'SEND_FAILED'; message: string };

let cachedKey: string | null = null;
let client: Resend | null = null;

function getClient(apiKey: string): Resend {
  if (!client || cachedKey !== apiKey) {
    client = new Resend(apiKey);
    cachedKey = apiKey;
  }
  return client;
}

function subjectFor(milestone: CollectionMilestoneCode, tradeName: string): string {
  switch (milestone) {
    case 'reminder_pre_due_7':
    case 'reminder_pre_due_3':
      return `Lembrete de mensalidade — ${tradeName}`;
    case 'due_today':
      return `Mensalidade vence hoje — ${tradeName}`;
    case 'overdue_soft_3':
    case 'overdue_7':
    case 'overdue_15':
      return `Mensalidade em atraso — ${tradeName}`;
    default:
      return `Cobrança CDL — ${tradeName}`;
  }
}

function bodyHtml(input: CollectionEmailInput): string {
  const intro =
    input.milestoneCode === 'due_today'
      ? 'Sua mensalidade <strong>vence hoje</strong>.'
      : input.milestoneCode.startsWith('reminder')
        ? 'Este é um lembrete da sua mensalidade CDL.'
        : 'Identificamos pendência na sua mensalidade CDL.';

  return `<!DOCTYPE html>
<html lang="pt-BR">
<body style="font-family:system-ui,sans-serif;color:#1f2937;line-height:1.5;max-width:560px">
  <p>Olá, <strong>${escapeHtml(input.tradeName)}</strong>,</p>
  <p>${intro}</p>
  <table style="margin:16px 0;border-collapse:collapse">
    <tr><td style="padding:4px 12px 4px 0;color:#6b7280">Competência</td><td><strong>${escapeHtml(input.billingPeriod)}</strong></td></tr>
    <tr><td style="padding:4px 12px 4px 0;color:#6b7280">Vencimento</td><td><strong>${escapeHtml(input.dueDate)}</strong></td></tr>
    <tr><td style="padding:4px 12px 4px 0;color:#6b7280">Valor</td><td><strong>${escapeHtml(input.amountLabel)}</strong></td></tr>
  </table>
  <p><a href="${escapeHtml(input.paymentUrl)}" style="display:inline-block;background:#0369a1;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">Pagar mensalidade</a></p>
  <p style="font-size:12px;color:#9ca3af">Link válido por 72 horas. Não compartilhe este e-mail.</p>
  <p style="font-size:12px;color:#9ca3af">CDL Paulo Afonso</p>
</body>
</html>`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function sendHtmlEmail(input: {
  to: string;
  subject: string;
  html: string;
}): Promise<CollectionEmailResult> {
  const cfg = await getCertificateEmailEffectiveConfig();
  if (!cfg.enabled) {
    return { ok: false, code: 'DISABLED', message: 'Envio de e-mail desativado para esta entidade.' };
  }
  if (!cfg.providerReady) {
    return { ok: false, code: 'NOT_CONFIGURED', message: 'Resend não configurado.' };
  }

  const to = input.to.trim();
  if (!to.includes('@')) {
    return { ok: false, code: 'INVALID_EMAIL', message: 'E-mail do associado inválido.' };
  }

  const resend = getClient(cfg.apiKey);
  const { data, error } = await resend.emails.send({
    from: cfg.fromAddress,
    to,
    subject: input.subject,
    html: input.html,
  });

  if (error) {
    console.error('[collections-email] Resend:', error.message);
    return { ok: false, code: 'SEND_FAILED', message: error.message || 'Falha ao enviar e-mail.' };
  }

  return { ok: true, providerRef: data?.id };
}

export async function sendCollectionEmail(input: CollectionEmailInput): Promise<CollectionEmailResult> {
  const cfg = await getCertificateEmailEffectiveConfig();
  if (!cfg.enabled) {
    return { ok: false, code: 'DISABLED', message: 'Envio de e-mail desativado para esta entidade.' };
  }
  if (!cfg.providerReady) {
    return { ok: false, code: 'NOT_CONFIGURED', message: 'Resend não configurado.' };
  }

  const to = input.to.trim();
  if (!to.includes('@')) {
    return { ok: false, code: 'INVALID_EMAIL', message: 'E-mail do associado inválido.' };
  }

  const resend = getClient(cfg.apiKey);
  const { data, error } = await resend.emails.send({
    from: cfg.fromAddress,
    to,
    subject: subjectFor(input.milestoneCode, input.tradeName),
    html: bodyHtml(input),
  });

  if (error) {
    console.error('[collections-email] Resend:', error.message);
    return { ok: false, code: 'SEND_FAILED', message: error.message || 'Falha ao enviar e-mail.' };
  }

  return { ok: true, providerRef: data?.id };
}

export function formatAmountBRL(amountCents: number): string {
  return (amountCents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
