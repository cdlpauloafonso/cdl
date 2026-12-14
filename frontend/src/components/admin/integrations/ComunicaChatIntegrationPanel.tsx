'use client';

import { useEffect, useState } from 'react';
import {
  fetchComunicaChatIntegration,
  fetchComunicaChatIntegrationStatus,
  saveComunicaChatIntegration,
  testComunicaChatIntegration,
  type ComunicaChatIntegrationPublic,
  type ComunicaChatIntegrationStatus,
} from '@/lib/comunicachat-api';
import { isApiConfiguredForClient } from '@/lib/api-base';
import { IntegrationPlatformNotice } from '@/components/admin/integrations/IntegrationPlatformNotice';

type FeedbackKind = 'ok' | 'err' | null;
type Feedback = { kind: FeedbackKind; text: string };
const EMPTY_FEEDBACK: Feedback = { kind: null, text: '' };
const apiConfigured = isApiConfiguredForClient();

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('pt-BR');
  } catch {
    return iso;
  }
}

export function ComunicaChatIntegrationPanel() {
  const [status, setStatus] = useState<ComunicaChatIntegrationStatus | null>(null);
  const [integration, setIntegration] = useState<ComunicaChatIntegrationPublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(EMPTY_FEEDBACK);
  const [enabled, setEnabled] = useState(false);
  const [platformEnabled, setPlatformEnabled] = useState(true);
  const [clientToken, setClientToken] = useState('');
  const [channelId, setChannelId] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const [st, integ] = await Promise.all([
          fetchComunicaChatIntegrationStatus(),
          fetchComunicaChatIntegration().catch((err) => {
            if (!cancelled) {
              setFeedback({
                kind: 'err',
                text:
                  err instanceof Error
                    ? err.message
                    : 'Não foi possível carregar credenciais ComunicaChat.',
              });
            }
            return null;
          }),
        ]);
        if (cancelled) return;
        setStatus(st);
        if (integ) {
          setIntegration(integ);
          setEnabled(integ.enabled);
          setPlatformEnabled(integ.platformEnabled !== false);
          if (integ.channelId) setChannelId(integ.channelId);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSave() {
    setSaving(true);
    setFeedback(EMPTY_FEEDBACK);
    try {
      const updated = await saveComunicaChatIntegration({
        enabled,
        clientToken: clientToken.trim() ? clientToken.trim() : undefined,
        channelId: channelId.trim() ? channelId.replace(/\D/g, '') : undefined,
      });
      setIntegration(updated);
      setPlatformEnabled(updated.platformEnabled !== false);
      setClientToken('');
      const newStatus = await fetchComunicaChatIntegrationStatus();
      setStatus(newStatus);
      setFeedback({ kind: 'ok', text: 'Configurações ComunicaChat salvas.' });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Não foi possível salvar.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleClearToken() {
    if (!confirm('Remover o client-token?')) return;
    setSaving(true);
    setFeedback(EMPTY_FEEDBACK);
    try {
      const updated = await saveComunicaChatIntegration({ clearClientToken: true });
      setIntegration(updated);
      const newStatus = await fetchComunicaChatIntegrationStatus();
      setStatus(newStatus);
      setFeedback({ kind: 'ok', text: 'Token removido.' });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Não foi possível remover.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    setTesting(true);
    setFeedback(EMPTY_FEEDBACK);
    const result = await testComunicaChatIntegration();
    setTesting(false);
    if (result.ok) {
      setFeedback({
        kind: 'ok',
        text: `Conexão OK${result.accountName ? ` — ${result.accountName}` : ''}${
          result.channelId ? ` · bot ${result.channelId}` : ''
        }.`,
      });
    } else {
      setFeedback({
        kind: 'err',
        text: result.error ?? 'Falha ao contactar ComunicaChat.',
      });
    }
  }

  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl font-bold text-gray-900">ComunicaChat</h1>
      <p className="mt-1 text-sm text-cdl-gray-text">
        Envio de mensagens WhatsApp via bot conectado por <strong>QR Code</strong> (API{' '}
        <code className="text-xs">/messages/wa/qrcode</code>). Usado na régua de cobrança
        (mensalidades e faturas).
      </p>

      <IntegrationPlatformNotice licensed={platformEnabled} />

      {feedback.kind && (
        <div
          className={`mt-4 rounded-lg border px-4 py-2 text-sm ${
            feedback.kind === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <section className="mt-4 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-gray-500">Status</h3>
        {loading ? (
          <p className="mt-3 text-sm text-cdl-gray-text">Verificando...</p>
        ) : status ? (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <span
              className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${
                status.providerReady
                  ? status.enabled
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-900'
                  : 'bg-amber-100 text-amber-900'
              }`}
            >
              {!status.providerReady ? 'Sem credenciais' : status.enabled ? 'Ativo' : 'Desativado'}
            </span>
            {status.channelId && (
              <span className="text-sm text-gray-600">
                Bot: <strong className="font-medium text-gray-900">{status.channelId}</strong>
              </span>
            )}
            <button
              type="button"
              onClick={handleTest}
              disabled={testing}
              className="ml-auto rounded-lg border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-50"
            >
              {testing ? 'Testando...' : 'Testar conexão'}
            </button>
          </div>
        ) : (
          <p className="mt-3 text-sm text-red-700">
            Não foi possível contactar o backend. Faça deploy do backend com as rotas ComunicaChat.
          </p>
        )}
      </section>

      <section className="mt-6 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-gray-500">Credenciais</h3>
        {loading ? (
          <p className="mt-4 text-sm text-cdl-gray-text">Carregando...</p>
        ) : (
          <div className="mt-4 space-y-5">
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                disabled={saving || !platformEnabled}
                className="rounded border-gray-300"
              />
              Integração habilitada (régua de cobrança via WhatsApp)
            </label>

            <div>
              <label className="block text-sm font-medium text-gray-700" htmlFor="cc-channel">
                Número do bot WhatsApp
              </label>
              <p className="mt-1 text-xs text-gray-500">
                Com DDI e DDD, só dígitos — ex.: <code>5575999999999</code>
              </p>
              <input
                id="cc-channel"
                type="text"
                inputMode="numeric"
                value={channelId}
                onChange={(e) => setChannelId(e.target.value)}
                placeholder="5575999999999"
                disabled={saving}
                className="mt-2 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-cdl-blue focus:outline-none focus:ring-2 focus:ring-cdl-blue/30"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700" htmlFor="cc-token">
                Client-token
              </label>
              <div className="mt-1 text-xs text-gray-500">
                Valor atual:{' '}
                <code className="rounded bg-gray-100 px-1 py-0.5">
                  {integration?.hasClientToken ? integration.clientTokenMasked : 'não definido'}
                </code>
              </div>
              <div className="mt-2 flex gap-2">
                <input
                  id="cc-token"
                  type="password"
                  value={clientToken}
                  onChange={(e) => setClientToken(e.target.value)}
                  placeholder={
                    integration?.hasClientToken ? 'Manter atual (deixe em branco)' : 'Cole o token'
                  }
                  autoComplete="off"
                  spellCheck={false}
                  disabled={saving}
                  className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-cdl-blue focus:outline-none focus:ring-2 focus:ring-cdl-blue/30"
                />
                {integration?.hasClientToken && (
                  <button
                    type="button"
                    onClick={handleClearToken}
                    disabled={saving}
                    className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-50"
                  >
                    Remover
                  </button>
                )}
              </div>
            </div>

            <div className="rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-600">
              Origem:{' '}
              <strong>
                {integration?.source === 'firestore'
                  ? 'Painel (Firestore protegido)'
                  : integration?.source === 'env'
                    ? '.env do backend'
                    : 'Sem credenciais'}
              </strong>
              {integration?.updatedAt && (
                <>
                  {' '}
                  · Atualizado em <strong>{formatDate(integration.updatedAt)}</strong>
                  {integration.updatedBy ? (
                    <>
                      {' '}
                      por <strong>{integration.updatedBy}</strong>
                    </>
                  ) : null}
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || !apiConfigured || !platformEnabled}
                className="btn-primary text-sm disabled:opacity-50"
              >
                {saving ? 'Salvando...' : 'Salvar'}
              </button>
              <button
                type="button"
                onClick={handleTest}
                disabled={testing || !apiConfigured}
                className="btn-secondary text-sm disabled:opacity-50"
              >
                {testing ? 'Testando...' : 'Testar conexão'}
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="mt-6 rounded-xl border border-green-100 bg-green-50/80 p-5">
        <h3 className="text-sm font-semibold text-green-900">Documentação</h3>
        <ul className="mt-2 space-y-1 text-sm">
          <li>
            <a
              href="https://mz-wlpartners.readme.io/reference/criarparawhatsappqrcode"
              target="_blank"
              rel="noopener noreferrer"
              className="text-cdl-blue hover:underline"
            >
              Enviar para WhatsApp — QR Code
            </a>
          </li>
          <li>
            <a
              href="https://mz-wlpartners.readme.io/reference/validartoken"
              target="_blank"
              rel="noopener noreferrer"
              className="text-cdl-blue hover:underline"
            >
              Validar client-token
            </a>
          </li>
        </ul>
      </section>
    </div>
  );
}
