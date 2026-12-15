'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { SpcBalcaoSubnav, SPC_PAYMENT_STATUS_LABEL } from '@/components/admin/spc/SpcBalcaoSubnav';
import { API_NOT_CONFIGURED_MESSAGE, isApiConfiguredForClient } from '@/lib/api-base';
import {
  cancelSpcConsultation,
  courtesySpcConsultation,
  createSpcConsultationPix,
  executeSpcConsultation,
  formatCentsAsBrl,
  listSpcBalconyProducts,
  parseBrlInputToCents,
  paySpcConsultation,
  type SpcBalconyProduct,
  type SpcConsultationSummary,
  type SpcConsumerType,
  type SpcPixChargePublic,
} from '@/lib/spc-api';

type ConsultationSession = {
  consultation: SpcConsultationSummary;
  result: unknown;
};

export default function AdminConsultasSpcPage() {
  const [products, setProducts] = useState<SpcBalconyProduct[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [productId, setProductId] = useState('');
  const [consumerType, setConsumerType] = useState<SpcConsumerType>('F');
  const [document, setDocument] = useState('');
  const [selectedInsumoCodigos, setSelectedInsumoCodigos] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [executing, setExecuting] = useState(false);
  const [session, setSession] = useState<ConsultationSession | null>(null);
  const [pixCharge, setPixCharge] = useState<SpcPixChargePublic | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [receivedInput, setReceivedInput] = useState('');

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === productId) ?? null,
    [products, productId],
  );

  const saleTotalCents = useMemo(() => {
    if (!selectedProduct) return 0;
    let total = selectedProduct.salePriceCents;
    for (const codigo of selectedInsumoCodigos) {
      const ins = selectedProduct.optionalInsumos.find((i) => i.codigo === codigo);
      if (ins) total += ins.salePriceCents;
    }
    return total;
  }, [selectedProduct, selectedInsumoCodigos]);

  const loadProducts = useCallback(async () => {
    if (!isApiConfiguredForClient()) {
      setError(API_NOT_CONFIGURED_MESSAGE);
      setLoadingProducts(false);
      return;
    }
    setLoadingProducts(true);
    setError(null);
    try {
      const list = await listSpcBalconyProducts({ activeOnly: true });
      setProducts(list);
      setProductId((prev) => prev || list[0]?.id || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar catálogo.');
    } finally {
      setLoadingProducts(false);
    }
  }, []);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  useEffect(() => {
    if (!selectedProduct) return;
    if (!selectedProduct.consumerTypes.includes(consumerType)) {
      setConsumerType(selectedProduct.consumerTypes[0] ?? 'F');
    }
    setSelectedInsumoCodigos([]);
  }, [selectedProduct, consumerType]);

  function toggleInsumo(codigo: number) {
    setSelectedInsumoCodigos((prev) =>
      prev.includes(codigo) ? prev.filter((c) => c !== codigo) : [...prev, codigo],
    );
  }

  function resetSession() {
    setSession(null);
    setPixCharge(null);
    setReceivedInput('');
    setDocument('');
    setSelectedInsumoCodigos([]);
  }

  async function handleConsult() {
    if (!selectedProduct) {
      setError('Selecione um produto.');
      return;
    }
    const ok = window.confirm(
      'A consulta será enviada à SPC Brasil e pode gerar custo. Deseja continuar?',
    );
    if (!ok) return;

    setExecuting(true);
    setError(null);
    setSession(null);
    setPixCharge(null);
    try {
      const payload = await executeSpcConsultation({
        productId: selectedProduct.id,
        consumerType,
        document,
        selectedInsumoCodigos,
      });
      setSession(payload);
      setReceivedInput(formatCentsAsBrl(payload.consultation.salePriceCents).replace('R$', '').trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha na consulta.');
    } finally {
      setExecuting(false);
    }
  }

  async function refreshConsultation(updated: SpcConsultationSummary) {
    setSession((prev) => (prev ? { ...prev, consultation: updated } : null));
  }

  async function handlePix() {
    if (!session) return;
    setActionLoading('pix');
    setError(null);
    try {
      const pix = await createSpcConsultationPix(session.consultation.id);
      setPixCharge(pix);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar PIX.');
    } finally {
      setActionLoading(null);
    }
  }

  async function handlePay(method: 'dinheiro' | 'cartao_maquina') {
    if (!session) return;
    const receivedCents = parseBrlInputToCents(receivedInput);
    if (receivedCents === null) {
      setError('Valor recebido inválido.');
      return;
    }
    setActionLoading(method);
    setError(null);
    try {
      const updated = await paySpcConsultation(session.consultation.id, {
        method,
        receivedCents,
      });
      await refreshConsultation(updated);
      setPixCharge(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao registrar pagamento.');
    } finally {
      setActionLoading(null);
    }
  }

  async function handleCourtesy() {
    if (!session) return;
    if (!window.confirm('Registrar esta consulta como cortesia?')) return;
    setActionLoading('courtesy');
    setError(null);
    try {
      const updated = await courtesySpcConsultation(session.consultation.id);
      await refreshConsultation(updated);
      setPixCharge(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao registrar cortesia.');
    } finally {
      setActionLoading(null);
    }
  }

  async function handleCancel() {
    if (!session) return;
    if (!window.confirm('Cancelar o pagamento desta consulta?')) return;
    setActionLoading('cancel');
    setError(null);
    try {
      const updated = await cancelSpcConsultation(session.consultation.id);
      await refreshConsultation(updated);
      setPixCharge(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao cancelar.');
    } finally {
      setActionLoading(null);
    }
  }

  const consultation = session?.consultation;
  const paymentPending = consultation?.paymentStatus === 'pendente';

  return (
    <div className="p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Consultas SPC — balcão</h1>
          <p className="mt-1 max-w-2xl text-sm text-cdl-gray-text">
            Execute consultas PF/PJ com catálogo da instituição. O resultado completo fica somente nesta
            sessão (não é armazenado no servidor).
          </p>
        </div>
        <Link
          href="/admin/configuracoes/integracoes/ferramentas/spc"
          className="text-sm font-medium text-[var(--cdl-blue)] hover:underline"
        >
          Configuração SPC
        </Link>
      </div>
      <SpcBalcaoSubnav />

      {error && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {!session && (
        <div className="mt-6 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-gray-900">Nova consulta</h2>
          {loadingProducts ? (
            <p className="mt-4 text-sm text-gray-500">Carregando produtos…</p>
          ) : products.length === 0 ? (
            <p className="mt-4 text-sm text-gray-600">
              Nenhum produto ativo. Cadastre em{' '}
              <Link href="/admin/configuracoes/integracoes/ferramentas/spc" className="text-[var(--cdl-blue)]">
                integrações SPC
              </Link>
              .
            </p>
          ) : (
            <div className="mt-4 space-y-5">
              <div>
                <label className="block text-sm font-medium text-gray-700" htmlFor="spc-product">
                  Produto
                </label>
                <select
                  id="spc-product"
                  className="mt-1 w-full max-w-md rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  value={productId}
                  onChange={(e) => setProductId(e.target.value)}
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.productCode}) — {formatCentsAsBrl(p.salePriceCents)}
                    </option>
                  ))}
                </select>
              </div>

              {selectedProduct && selectedProduct.optionalInsumos.length > 0 && (
                <fieldset>
                  <legend className="text-sm font-medium text-gray-700">Insumos opcionais</legend>
                  <ul className="mt-2 space-y-2">
                    {selectedProduct.optionalInsumos.map((ins) => (
                      <li key={ins.codigo}>
                        <label className="flex cursor-pointer items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={selectedInsumoCodigos.includes(ins.codigo)}
                            onChange={() => toggleInsumo(ins.codigo)}
                          />
                          <span>
                            {ins.nome} ({ins.codigo}) — {formatCentsAsBrl(ins.salePriceCents)}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </fieldset>
              )}

              <fieldset>
                <legend className="text-sm font-medium text-gray-700">Tipo de consumidor</legend>
                <div className="mt-2 flex gap-4">
                  {(['F', 'J'] as const)
                    .filter((t) => selectedProduct?.consumerTypes.includes(t))
                    .map((t) => (
                      <label key={t} className="flex items-center gap-2 text-sm">
                        <input
                          type="radio"
                          name="consumerType"
                          checked={consumerType === t}
                          onChange={() => setConsumerType(t)}
                        />
                        {t === 'F' ? 'Pessoa física (CPF)' : 'Pessoa jurídica (CNPJ)'}
                      </label>
                    ))}
                </div>
              </fieldset>

              <div>
                <label className="block text-sm font-medium text-gray-700" htmlFor="spc-document">
                  {consumerType === 'F' ? 'CPF' : 'CNPJ'}
                </label>
                <input
                  id="spc-document"
                  className="mt-1 w-full max-w-md rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  value={document}
                  onChange={(e) => setDocument(e.target.value)}
                  placeholder={consumerType === 'F' ? 'Somente números' : 'Somente números'}
                  inputMode="numeric"
                />
              </div>

              <p className="text-sm text-gray-600">
                Valor de venda: <strong>{formatCentsAsBrl(saleTotalCents)}</strong>
              </p>

              <button
                type="button"
                disabled={executing || !document.trim()}
                onClick={() => void handleConsult()}
                className="rounded-lg bg-[var(--cdl-blue)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {executing ? 'Consultando…' : 'Consultar na SPC'}
              </button>
            </div>
          )}
        </div>
      )}

      {session && consultation && (
        <div className="mt-6 space-y-6">
          <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-gray-900">Resultado da consulta</h2>
                <p className="mt-1 text-sm text-gray-600">
                  Protocolo <strong>{consultation.protocolFormatted}</strong> ·{' '}
                  {consultation.consumerName ?? 'Nome não retornado'} ·{' '}
                  {SPC_PAYMENT_STATUS_LABEL[consultation.paymentStatus]}
                </p>
              </div>
              <button
                type="button"
                onClick={resetSession}
                className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                Nova consulta
              </button>
            </div>

            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <dt className="text-gray-500">Produto</dt>
                <dd className="font-medium text-gray-900">{consultation.productNameSnapshot}</dd>
              </div>
              <div>
                <dt className="text-gray-500">Valor</dt>
                <dd className="font-medium text-gray-900">
                  {formatCentsAsBrl(consultation.salePriceCents)}
                </dd>
              </div>
              <div>
                <dt className="text-gray-500">SPC</dt>
                <dd className="font-medium text-gray-900">
                  {consultation.spcSuccess ? 'Sucesso' : 'Falha na consulta'}
                </dd>
              </div>
            </dl>

            <div className="mt-4 max-h-[480px] overflow-auto rounded-lg border border-gray-200 bg-gray-50 p-4">
              <pre className="whitespace-pre-wrap break-words text-xs text-gray-800">
                {session.result != null
                  ? JSON.stringify(session.result, null, 2)
                  : 'Sem payload retornado pela SPC.'}
              </pre>
            </div>
          </div>

          {paymentPending && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-6">
              <h3 className="text-base font-semibold text-gray-900">Pagamento pendente</h3>
              <p className="mt-1 text-sm text-gray-600">
                Registre recebimento, gere PIX ou marque cortesia conforme política da instituição.
              </p>

              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={actionLoading !== null}
                  onClick={() => void handlePix()}
                  className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {actionLoading === 'pix' ? 'Gerando…' : 'Gerar PIX'}
                </button>
                <button
                  type="button"
                  disabled={actionLoading !== null}
                  onClick={() => void handleCourtesy()}
                  className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium disabled:opacity-50"
                >
                  Cortesia
                </button>
                <button
                  type="button"
                  disabled={actionLoading !== null}
                  onClick={() => void handleCancel()}
                  className="rounded-lg border border-red-300 bg-white px-3 py-2 text-sm font-medium text-red-700 disabled:opacity-50"
                >
                  Cancelar
                </button>
              </div>

              <div className="mt-4 flex flex-wrap items-end gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-600" htmlFor="received">
                    Valor recebido (R$)
                  </label>
                  <input
                    id="received"
                    className="mt-1 w-36 rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    value={receivedInput}
                    onChange={(e) => setReceivedInput(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  disabled={actionLoading !== null}
                  onClick={() => void handlePay('dinheiro')}
                  className="rounded-lg bg-[var(--cdl-blue)] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  Dinheiro
                </button>
                <button
                  type="button"
                  disabled={actionLoading !== null}
                  onClick={() => void handlePay('cartao_maquina')}
                  className="rounded-lg bg-gray-800 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  Cartão
                </button>
              </div>

              {pixCharge && (
                <div className="mt-6 rounded-lg border border-emerald-200 bg-white p-4">
                  <p className="text-sm font-medium text-gray-900">
                    PIX ({pixCharge.provider}) — {formatCentsAsBrl(pixCharge.amountCents)}
                  </p>
                  {pixCharge.encodedImage && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`data:image/png;base64,${pixCharge.encodedImage}`}
                      alt="QR Code PIX"
                      className="mt-3 h-40 w-40"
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
          )}
        </div>
      )}
    </div>
  );
}