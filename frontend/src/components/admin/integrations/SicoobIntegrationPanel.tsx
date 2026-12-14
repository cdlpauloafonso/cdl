'use client';

import { useEffect, useState } from 'react';
import {
  fetchSicoobIntegration,
  fetchSicoobIntegrationStatus,
  readCertificateFileAsBase64,
  saveSicoobIntegration,
  testSicoobIntegration,
  type SicoobIntegrationPublic,
  type SicoobIntegrationStatus,
} from '@/lib/sicoob-api';
import { API_NOT_CONFIGURED_MESSAGE, getApiBaseUrl, isApiConfiguredForClient } from '@/lib/api-base';
import { IntegrationPlatformNotice } from '@/components/admin/integrations/IntegrationPlatformNotice';

const API_BASE = getApiBaseUrl();
const apiConfigured = isApiConfiguredForClient();
const WEBHOOK_URL = `${API_BASE}/api/sicoob/webhook`;

type FeedbackKind = 'ok' | 'err' | null;
type Feedback = { kind: FeedbackKind; text: string };
const EMPTY_FEEDBACK: Feedback = { kind: null, text: '' };

export function SicoobIntegrationPanel() {
  const [status, setStatus] = useState<SicoobIntegrationStatus | null>(null);
  const [integration, setIntegration] = useState<SicoobIntegrationPublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(EMPTY_FEEDBACK);

  const [environment, setEnvironment] = useState<'sandbox' | 'production'>('sandbox');
  const [enabled, setEnabled] = useState(true);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [certificateFile, setCertificateFile] = useState<File | null>(null);
  const [certificatePassphrase, setCertificatePassphrase] = useState('');
  const [pixKey, setPixKey] = useState('');
  const [webhookToken, setWebhookToken] = useState('');
  const [numeroCliente, setNumeroCliente] = useState('');
  const [numeroContaCorrente, setNumeroContaCorrente] = useState('');
  const [codigoModalidade, setCodigoModalidade] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const [st, integ] = await Promise.all([
          fetchSicoobIntegrationStatus(),
          fetchSicoobIntegration().catch((err) => {
            if (!cancelled) {
              setFeedback({
                kind: 'err',
                text: err instanceof Error ? err.message : 'Não foi possível carregar as credenciais.',
              });
            }
            return null;
          }),
        ]);
        if (cancelled) return;
        setStatus(st);
        if (integ) {
          setIntegration(integ);
          setEnvironment(integ.environment);
          setEnabled(integ.enabled);
          setClientId(integ.clientId);
          setNumeroCliente(integ.numeroCliente ? String(integ.numeroCliente) : '');
          setNumeroContaCorrente(integ.numeroContaCorrente ? String(integ.numeroContaCorrente) : '');
          setCodigoModalidade(integ.codigoModalidade ? String(integ.codigoModalidade) : '');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function copyWebhook() {
    try {
      await navigator.clipboard.writeText(WEBHOOK_URL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      alert('Não foi possível copiar. Copie manualmente o endereço abaixo.');
    }
  }

  async function refresh() {
    const [st, integ] = await Promise.all([fetchSicoobIntegrationStatus(), fetchSicoobIntegration()]);
    setStatus(st);
    setIntegration(integ);
  }

  async function handleSave() {
    setSaving(true);
    setFeedback(EMPTY_FEEDBACK);
    try {
      const certificateBase64 = certificateFile ? await readCertificateFileAsBase64(certificateFile) : undefined;
      await saveSicoobIntegration({
        environment,
        enabled,
        clientId: clientId.trim() || undefined,
        clientSecret: clientSecret.trim() || undefined,
        certificateBase64,
        certificatePassphrase: certificatePassphrase.trim() || undefined,
        pixKey: pixKey.trim() || undefined,
        webhookToken: webhookToken.trim() || undefined,
        numeroCliente: numeroCliente.trim() ? Number(numeroCliente) : undefined,
        numeroContaCorrente: numeroContaCorrente.trim() ? Number(numeroContaCorrente) : undefined,
        codigoModalidade: codigoModalidade.trim() ? Number(codigoModalidade) : undefined,
      });
      setClientSecret('');
      setCertificateFile(null);
      setCertificatePassphrase('');
      setWebhookToken('');
      await refresh();
      setFeedback({ kind: 'ok', text: 'Configurações salvas com segurança.' });
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Não foi possível salvar.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    setTesting(true);
    setFeedback(EMPTY_FEEDBACK);
    const result = await testSicoobIntegration();
    setTesting(false);
    if (result.ok) {
      setFeedback({
        kind: 'ok',
        text: `Conexão OAuth2/mTLS bem-sucedida (${result.environment === 'production' ? 'produção' : 'sandbox'}).`,
      });
    } else {
      const detailsText = result.details ? ` — ${JSON.stringify(result.details)}` : '';
      setFeedback({ kind: 'err', text: (result.error ?? 'Falha ao conectar ao Sicoob.') + detailsText });
    }
  }

  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl font-bold text-gray-900">Sicoob</h1>
      <p className="mt-1 text-cdl-gray-text">
        Conta principal de cobrança de mensalidades (Pix e boleto). Autenticação por certificado
        digital (.pfx) + OAuth2. O certificado e a senha são criptografados no servidor e nunca
        exibidos em texto puro depois de salvos.
      </p>

      <IntegrationPlatformNotice licensed />

      {!apiConfigured && (
        <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <p className="font-medium">API não configurada no frontend</p>
          <p className="mt-1">{API_NOT_CONFIGURED_MESSAGE}</p>
        </div>
      )}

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

      <section className="mt-6 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">Sicoob — status</h2>
        {loading ? (
          <p className="mt-3 text-sm text-cdl-gray-text">Verificando servidor...</p>
        ) : status ? (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <span
              className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${
                status.configured ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'
              }`}
            >
              {status.configured ? 'Configurado' : 'Não configurado'}
            </span>
            <span className="text-sm text-gray-600">
              Ambiente:{' '}
              <strong className="font-medium text-gray-900">
                {status.environment === 'production' ? 'Produção' : 'Sandbox'}
              </strong>
            </span>
            {!status.hasBoletoAccount && (
              <span className="text-xs text-amber-700">
                Boleto ainda não configurado (número de cliente/conta/modalidade).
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
          <p className="mt-3 text-sm text-red-700">Não foi possível verificar o status.</p>
        )}
      </section>

      <section className="mt-6 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">Webhook Pix</h2>
        <p className="mt-2 text-sm text-cdl-gray-text">
          Registre esta URL no Portal Developers do Sicoob para receber confirmações de pagamento Pix.
        </p>
        <div className="mt-3 flex items-center gap-2">
          <code className="flex-1 truncate rounded-lg bg-gray-100 px-3 py-2 text-xs">{WEBHOOK_URL}</code>
          <button
            type="button"
            onClick={copyWebhook}
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm hover:bg-gray-50"
          >
            {copied ? 'Copiado!' : 'Copiar'}
          </button>
        </div>
      </section>

      <section className="mt-6 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">Credenciais</h2>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="text-sm">
            <span className="mb-1 block font-medium text-gray-700">Ambiente</span>
            <select
              value={environment}
              onChange={(e) => setEnvironment(e.target.value as 'sandbox' | 'production')}
              className="w-full rounded-lg border border-gray-300 px-3 py-2"
            >
              <option value="sandbox">Sandbox</option>
              <option value="production">Produção</option>
            </select>
          </label>
          <label className="flex items-end gap-2 text-sm">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            <span className="font-medium text-gray-700">Habilitado</span>
          </label>

          <label className="text-sm sm:col-span-2">
            <span className="mb-1 block font-medium text-gray-700">Client ID</span>
            <input
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2"
              placeholder="Gerado no Portal Developers do Sicoob"
            />
          </label>

          <label className="text-sm sm:col-span-2">
            <span className="mb-1 block font-medium text-gray-700">
              Client Secret {integration?.hasClientSecret && <span className="text-gray-400">({integration.clientSecretMasked})</span>}
            </span>
            <input
              type="password"
              value={clientSecret}
              onChange={(e) => setClientSecret(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2"
              placeholder="Deixe em branco para manter o valor atual"
            />
          </label>

          <label className="text-sm sm:col-span-2">
            <span className="mb-1 block font-medium text-gray-700">
              Certificado (.pfx) {integration?.hasCertificate && <span className="text-gray-400">(já configurado)</span>}
            </span>
            <input
              type="file"
              accept=".pfx,.p12"
              onChange={(e) => setCertificateFile(e.target.files?.[0] ?? null)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2"
            />
          </label>

          <label className="text-sm">
            <span className="mb-1 block font-medium text-gray-700">Senha do certificado</span>
            <input
              type="password"
              value={certificatePassphrase}
              onChange={(e) => setCertificatePassphrase(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2"
              placeholder="Deixe em branco para manter o valor atual"
            />
          </label>

          <label className="text-sm">
            <span className="mb-1 block font-medium text-gray-700">
              Chave Pix {integration?.hasPixKey && <span className="text-gray-400">({integration.pixKeyMasked})</span>}
            </span>
            <input
              value={pixKey}
              onChange={(e) => setPixKey(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2"
              placeholder="Chave Pix do recebedor"
            />
          </label>

          <label className="text-sm">
            <span className="mb-1 block font-medium text-gray-700">
              Webhook token {integration?.hasWebhookToken && <span className="text-gray-400">({integration.webhookTokenMasked})</span>}
            </span>
            <input
              type="password"
              value={webhookToken}
              onChange={(e) => setWebhookToken(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2"
              placeholder="Opcional — validação extra do webhook"
            />
          </label>

          <div className="sm:col-span-2 border-t border-gray-100 pt-4">
            <p className="mb-2 text-xs font-semibold uppercase text-gray-500">
              Dados de contrato (boleto — Cobrança Bancária V3)
            </p>
          </div>

          <label className="text-sm">
            <span className="mb-1 block font-medium text-gray-700">Número do cliente</span>
            <input
              value={numeroCliente}
              onChange={(e) => setNumeroCliente(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2"
              inputMode="numeric"
            />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium text-gray-700">Número da conta corrente</span>
            <input
              value={numeroContaCorrente}
              onChange={(e) => setNumeroContaCorrente(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2"
              inputMode="numeric"
            />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium text-gray-700">Código da modalidade</span>
            <input
              value={codigoModalidade}
              onChange={(e) => setCodigoModalidade(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2"
              inputMode="numeric"
            />
          </label>
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="btn-primary disabled:opacity-50"
          >
            {saving ? 'Salvando...' : 'Salvar'}
          </button>
        </div>
      </section>
    </div>
  );
}
