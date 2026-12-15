'use client';

import { useState } from 'react';
import {
  cancelSpcConsultation,
  courtesySpcConsultation,
  createSpcConsultationPix,
  formatCentsAsBrl,
  parseBrlInputToCents,
  paySpcConsultation,
  type SpcConsultationSummary,
  type SpcPixChargePublic,
} from '@/lib/spc-api';

type Props = {
  consultation: SpcConsultationSummary;
  onUpdated: (updated: SpcConsultationSummary) => void;
  onError: (message: string) => void;
  variant?: 'panel' | 'inline';
};

export function SpcPendingPaymentActions({
  consultation,
  onUpdated,
  onError,
  variant = 'panel',
}: Props) {
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [pixCharge, setPixCharge] = useState<SpcPixChargePublic | null>(null);
  const [receivedInput, setReceivedInput] = useState(
    formatCentsAsBrl(consultation.salePriceCents).replace('R$', '').trim(),
  );

  if (consultation.paymentStatus !== 'pendente') {
    return null;
  }

  async function runAction(key: string, fn: () => Promise<SpcConsultationSummary | void>) {
    setActionLoading(key);
    onError('');
    try {
      const updated = await fn();
      if (updated) {
        onUpdated(updated);
        setPixCharge(null);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erro na operação.');
    } finally {
      setActionLoading(null);
    }
  }

  async function handlePixGenerate() {
    await runAction('pix-generate', async () => {
      const pix = await createSpcConsultationPix(consultation.id);
      setPixCharge(pix);
    });
  }

  async function handlePay(method: 'dinheiro' | 'cartao_maquina' | 'pix') {
    const receivedCents =
      method === 'pix'
        ? consultation.salePriceCents
        : parseBrlInputToCents(receivedInput);
    if (receivedCents === null) {
      onError('Valor recebido inválido.');
      return;
    }
    if (method === 'pix' && !window.confirm('Confirmar recebimento via PIX (confirmação manual)?')) {
      return;
    }
    await runAction(method, async () =>
      paySpcConsultation(consultation.id, { method, receivedCents }),
    );
  }

  const wrapperClass =
    variant === 'panel'
      ? 'mt-4 rounded-lg border border-amber-200 bg-amber-50/50 p-4'
      : 'mt-2 rounded-lg border border-amber-100 bg-amber-50/30 p-3';

  return (
    <div className={wrapperClass}>
      {variant === 'panel' && (
        <p className="text-sm text-gray-600">
          Registre recebimento, gere PIX ou marque cortesia conforme política da instituição.
        </p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={actionLoading !== null}
          onClick={() => void handlePixGenerate()}
          className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 sm:text-sm"
        >
          {actionLoading === 'pix-generate' ? 'Gerando…' : 'Gerar PIX'}
        </button>
        <button
          type="button"
          disabled={actionLoading !== null}
          onClick={() => void handlePay('pix')}
          className="rounded-lg border border-emerald-700 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 disabled:opacity-50 sm:text-sm"
        >
          {actionLoading === 'pix' ? 'Confirmando…' : 'Confirmar PIX'}
        </button>
        <button
          type="button"
          disabled={actionLoading !== null}
          onClick={() =>
            void runAction('courtesy', async () => {
              if (!window.confirm('Registrar esta consulta como cortesia?')) {
                return;
              }
              return courtesySpcConsultation(consultation.id);
            })
          }
          className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium disabled:opacity-50 sm:text-sm"
        >
          Cortesia
        </button>
        <button
          type="button"
          disabled={actionLoading !== null}
          onClick={() =>
            void runAction('cancel', async () => {
              if (!window.confirm('Cancelar o pagamento desta consulta?')) {
                return;
              }
              return cancelSpcConsultation(consultation.id);
            })
          }
          className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-700 disabled:opacity-50 sm:text-sm"
        >
          Cancelar
        </button>
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-xs font-medium text-gray-600" htmlFor={`received-${consultation.id}`}>
            Valor recebido (R$)
          </label>
          <input
            id={`received-${consultation.id}`}
            className="mt-1 w-36 rounded-lg border border-gray-300 px-3 py-2 text-sm"
            value={receivedInput}
            onChange={(e) => setReceivedInput(e.target.value)}
          />
        </div>
        <button
          type="button"
          disabled={actionLoading !== null}
          onClick={() => void handlePay('dinheiro')}
          className="rounded-lg bg-[var(--cdl-blue)] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 sm:text-sm"
        >
          Dinheiro
        </button>
        <button
          type="button"
          disabled={actionLoading !== null}
          onClick={() => void handlePay('cartao_maquina')}
          className="rounded-lg bg-gray-800 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 sm:text-sm"
        >
          Cartão
        </button>
      </div>

      {pixCharge && (
        <div className="mt-4 rounded-lg border border-emerald-200 bg-white p-4">
          <p className="text-sm font-medium text-gray-900">
            PIX ({pixCharge.provider}) — {formatCentsAsBrl(pixCharge.amountCents)}
          </p>
          {pixCharge.encodedImage && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`data:image/png;base64,${pixCharge.encodedImage}`}
              alt="QR Code PIX"
              className="mt-3 h-32 w-32 sm:h-40 sm:w-40"
            />
          )}
          <textarea
            readOnly
            className="mt-3 w-full rounded border border-gray-200 p-2 font-mono text-xs"
            rows={3}
            value={pixCharge.copyPaste}
          />
        </div>
      )}
    </div>
  );
}