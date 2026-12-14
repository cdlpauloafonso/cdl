'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { fetchPublicPaymentPage, formatCentsBRL } from '@/lib/billing-pay-api';

function PagarContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get('t')?.trim() ?? '';
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<Awaited<ReturnType<typeof fetchPublicPaymentPage>> | null>(null);

  useEffect(() => {
    if (!token) {
      setData({ expired: true, error: 'Link inválido.' });
      setLoading(false);
      return;
    }
    fetchPublicPaymentPage(token)
      .then(setData)
      .catch(() => setData({ expired: true, error: 'Erro ao carregar cobrança.' }))
      .finally(() => setLoading(false));
  }, [token]);

  if (loading) {
    return <p className="text-center text-gray-500">Carregando…</p>;
  }

  if (!data || data.expired) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-center">
        <h1 className="text-lg font-semibold text-amber-900">Link indisponível</h1>
        <p className="mt-2 text-sm text-amber-800">
          {data?.error ?? 'Este link expirou ou a fatura já foi quitada.'}
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-cdl-blue">CDL Paulo Afonso</p>
      <h1 className="mt-2 text-xl font-bold text-gray-900">Mensalidade</h1>
      <p className="mt-1 text-gray-600">{data.tradeName}</p>

      <dl className="mt-6 space-y-2 text-sm">
        <div className="flex justify-between">
          <dt className="text-gray-500">Competência</dt>
          <dd className="font-medium">{data.billingPeriod}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-gray-500">Vencimento</dt>
          <dd className="font-medium">{data.dueDate}</dd>
        </div>
        <div className="flex justify-between text-base">
          <dt className="text-gray-500">Valor</dt>
          <dd className="font-bold text-gray-900">
            {data.amountCents != null ? formatCentsBRL(data.amountCents) : '—'}
          </dd>
        </div>
      </dl>

      {data.paymentUrl && (
        <a
          href={data.paymentUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-primary mt-6 block w-full text-center"
        >
          Pagar agora
        </a>
      )}

      {data.pixCopyPaste && (
        <div className="mt-4">
          <p className="text-xs font-medium text-gray-600">Pix copia e cola</p>
          <textarea
            readOnly
            value={data.pixCopyPaste}
            rows={4}
            className="mt-1 w-full rounded-lg border border-gray-300 p-2 text-xs"
          />
        </div>
      )}

      {!data.paymentUrl && !data.pixCopyPaste && (
        <p className="mt-6 text-sm text-gray-500">
          Ainda não há cobrança emitida para esta fatura. Entre em contato com a CDL.
        </p>
      )}
    </div>
  );
}

export default function PagarMensalidadePage() {
  return (
    <div className="min-h-screen bg-gray-50 px-4 py-12">
      <div className="mx-auto max-w-md">
        <Suspense fallback={<p className="text-center text-gray-500">Carregando…</p>}>
          <PagarContent />
        </Suspense>
      </div>
    </div>
  );
}
