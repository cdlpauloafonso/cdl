'use client';

import { useEffect, useState } from 'react';
import {
  fetchResendIntegration,
  fetchResendIntegrationStatus,
  saveResendIntegration,
  testResendIntegration,
  type ResendIntegrationPublic,
  type ResendIntegrationStatus,
} from '@/lib/resend-api';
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

export function ResendIntegrationPanel() {
  const [status, setStatus] = useState<ResendIntegrationStatus | null>(null);
  const [integration, setIntegration] = useState<ResendIntegrationPublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(EMPTY_FEEDBACK);
  const [environment, setEnvironment] = useState<'sandbox' | 'production'>('sandbox');
  const [platformEnabled, setPlatformEnabled] = useState(true);
  const [sandboxKey, setSandboxKey] = useState('');
  const [productionKey, setProductionKey] = useState('');
  const [fromSandbox, setFromSandbox] = useState('onboarding@resend.dev');
  const [fromProduction, setFromProduction] = useState(
    'CDL Paulo Afonso <certificados@cdlpauloafonso.com>',
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const [st, integ] = await Promise.all([
          fetchResendIntegrationStatus(),
          fetchResendIntegration().catch((err) => {
            if (!cancelled) {
              setFeedback({
                kind: 'err',
                text:
                  err instanceof Error
                    ? err.message
                    : 'Não foi possível carregar credenciais Resend.',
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
          setPlatformEnabled(integ.platformEnabled !== false);
          if (integ.fromAddressSandbox) setFromSandbox(integ.fromAddressSandbox);
          if (integ.fromAddressProduction) setFromProduction(integ.fromAddressProduction);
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
      const updated = await saveResendIntegration({
        environment,
        apiKeySandbox: sandboxKey.trim() ? sandboxKey.trim() : undefined,
        apiKeyProduction: productionKey.trim() ? productionKey.trim() : undefined,
        fromAddressSandbox: fromSandbox.trim() ? fromSandbox.trim() : undefined,
        fromAddressProduction: fromProduction.trim() ? fromProduction.trim() : undefined,
      });
      setIntegration(updated);
      setPlatformEnabled(updated.platformEnabled !== false);
      setSandboxKey('');
      setProductionKey('');
      const newStatus = await fetchResendIntegrationStatus();
      setStatus(newStatus);
      setFeedback({ kind: 'ok', text: 'Configurações Resend salvas.' });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Não foi possível salvar.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleClear(field: 'apiKeySandbox' | 'apiKeyProduction') {
    const label = field === 'apiKeySandbox' ? 'a chave de sandbox' : 'a chave de produção';
    if (!confirm(`Remover ${label}?`)) return;
    setSaving(true);
    setFeedback(EMPTY_FEEDBACK);
    try {
      const updated = await saveResendIntegration({
        clearSandboxKey: field === 'apiKeySandbox' || undefined,
        clearProductionKey: field === 'apiKeyProduction' || undefined,
      });
      setIntegration(updated);
      setPlatformEnabled(updated.platformEnabled !== false);
      const newStatus = await fetchResendIntegrationStatus();
      setStatus(newStatus);
      setFeedback({ kind: 'ok', text: 'Chave removida.' });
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
    const result = await testResendIntegration();
    setTesting(false);
    if (result.ok) {
      setFeedback({
        kind: 'ok',
        text: `Conexão Resend OK (${result.environment === 'production' ? 'produção' : 'sandbox'})${
          result.domainsCount != null ? ` · ${result.domainsCount} domínio(s) verificado(s)` : ''
        }.`,
      });
    } else {
      setFeedback({
        kind: 'err',
        text: result.error ?? 'Falha ao contactar Resend.',
      });
    }
  }

  const activeFrom =
    environment === 'production'
      ? integration?.fromAddressProduction || fromProduction
      : integration?.fromAddressSandbox || fromSandbox;

  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl font-bold text-gray-900">Resend</h1>
      <p className="mt-1 text-sm text-cdl-gray-text">
        Envio de certificados em PDF. Em <strong>sandbox</strong>, use{' '}
        <code className="text-xs">onboarding@resend.dev</code> e envie só para e-mails verificados
        no Resend. Em <strong>produção</strong>, verifique o domínio{' '}
        <strong>cdlpauloafonso.com</strong> antes de enviar em massa.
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
              {!status.providerReady
                ? 'Sem API key'
                : status.enabled
                  ? 'Ativo'
                  : 'Desativado'}
            </span>
            <span className="text-sm text-gray-600">
              Ambiente:{' '}
              <strong className="font-medium text-gray-900">
                {status.environment === 'production' ? 'Produção' : 'Sandbox'}
              </strong>
            </span>
            {status.fromAddress && (
              <span className="text-sm text-gray-600">
                Remetente:{' '}
                <strong className="font-medium text-gray-900">{status.fromAddress}</strong>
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
            Não foi possível contactar o backend. Se o Asaas responde mas o Resend não, faça deploy
            do backend no servidor (git pull + build + PM2 restart).
          </p>
        )}
      </section>

      <section className="mt-6 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-gray-500">Credenciais</h3>
        <p className="mt-2 text-xs text-gray-500">
          Cada ambiente usa sua própria API key. Campo em branco mantém a chave atual ao salvar.
        </p>
        {loading ? (
          <p className="mt-4 text-sm text-cdl-gray-text">Carregando...</p>
        ) : (
          <div className="mt-4 space-y-5">
            <div>
              <label className="block text-sm font-medium text-gray-700" htmlFor="resend-env">
                Ambiente ativo
              </label>
              <select
                id="resend-env"
                value={environment}
                onChange={(e) =>
                  setEnvironment(e.target.value === 'production' ? 'production' : 'sandbox')
                }
                className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-cdl-blue focus:outline-none focus:ring-2 focus:ring-cdl-blue/30"
              >
                <option value="sandbox">Sandbox (testes — onboarding@resend.dev)</option>
                <option value="production">Produção (domínio verificado)</option>
              </select>
              <p className="mt-1 text-xs text-gray-500">
                Remetente em uso: <code className="rounded bg-gray-100 px-1">{activeFrom}</code>
              </p>
            </div>

            <CredentialField
              id="resend-sandbox-key"
              label="API key — Sandbox"
              masked={integration?.apiKeySandboxMasked ?? ''}
              hasValue={Boolean(integration?.hasSandboxKey)}
              value={sandboxKey}
              onChange={setSandboxKey}
              onClear={() => handleClear('apiKeySandbox')}
              placeholder="re_..."
              disabled={saving}
            />

            <CredentialField
              id="resend-prod-key"
              label="API key — Produção"
              masked={integration?.apiKeyProductionMasked ?? ''}
              hasValue={Boolean(integration?.hasProductionKey)}
              value={productionKey}
              onChange={setProductionKey}
              onClear={() => handleClear('apiKeyProduction')}
              placeholder="re_..."
              disabled={saving}
            />

            <div>
              <label className="block text-sm font-medium text-gray-700" htmlFor="resend-from-sandbox">
                Remetente — Sandbox
              </label>
              <input
                id="resend-from-sandbox"
                type="text"
                value={fromSandbox}
                onChange={(e) => setFromSandbox(e.target.value)}
                placeholder="onboarding@resend.dev"
                disabled={saving}
                className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-cdl-blue focus:outline-none focus:ring-2 focus:ring-cdl-blue/30"
              />
            </div>

            <div>
              <label
                className="block text-sm font-medium text-gray-700"
                htmlFor="resend-from-production"
              >
                Remetente — Produção
              </label>
              <input
                id="resend-from-production"
                type="text"
                value={fromProduction}
                onChange={(e) => setFromProduction(e.target.value)}
                placeholder="CDL Paulo Afonso <certificados@cdlpauloafonso.com>"
                disabled={saving}
                className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-cdl-blue focus:outline-none focus:ring-2 focus:ring-cdl-blue/30"
              />
              <p className="mt-1 text-xs text-gray-500">
                Formato: <code>Nome &lt;email@dominio.com&gt;</code>
              </p>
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
                  {' '}· Atualizado em <strong>{formatDate(integration.updatedAt)}</strong>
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

      <section className="mt-6 rounded-xl border border-violet-100 bg-violet-50/80 p-5">
        <h3 className="text-sm font-semibold text-violet-900">Resend — links úteis</h3>
        <ul className="mt-2 space-y-1 text-sm">
          <li>
            <a
              href="https://resend.com/api-keys"
              target="_blank"
              rel="noopener noreferrer"
              className="text-cdl-blue hover:underline"
            >
              Criar API key
            </a>
          </li>
          <li>
            <a
              href="https://resend.com/domains"
              target="_blank"
              rel="noopener noreferrer"
              className="text-cdl-blue hover:underline"
            >
              Verificar domínio
            </a>
          </li>
          <li>
            <a
              href="https://resend.com/docs/send-with-nodejs"
              target="_blank"
              rel="noopener noreferrer"
              className="text-cdl-blue hover:underline"
            >
              Documentação Node.js
            </a>
          </li>
        </ul>
      </section>
    </div>
  );
}

type CredentialFieldProps = {
  id: string;
  label: string;
  masked: string;
  hasValue: boolean;
  value: string;
  onChange: (v: string) => void;
  onClear: () => void;
  placeholder: string;
  disabled: boolean;
};

function CredentialField({
  id,
  label,
  masked,
  hasValue,
  value,
  onChange,
  onClear,
  placeholder,
  disabled,
}: CredentialFieldProps) {
  const [reveal, setReveal] = useState(false);
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700" htmlFor={id}>
        {label}
      </label>
      <div className="mt-1 text-xs text-gray-500">
        Valor atual:{' '}
        <code className="rounded bg-gray-100 px-1 py-0.5">
          {hasValue ? masked : 'não definido'}
        </code>
      </div>
      <div className="mt-2 flex gap-2">
        <input
          id={id}
          type={reveal ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={hasValue ? 'Manter atual (deixe em branco)' : placeholder}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-cdl-blue focus:outline-none focus:ring-2 focus:ring-cdl-blue/30"
        />
        <button
          type="button"
          onClick={() => setReveal((r) => !r)}
          disabled={!value}
          className="rounded-lg border border-gray-300 px-3 py-2 text-xs text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          {reveal ? 'Ocultar' : 'Mostrar'}
        </button>
        {hasValue && (
          <button
            type="button"
            onClick={onClear}
            disabled={disabled}
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-50"
          >
            Remover
          </button>
        )}
      </div>
    </div>
  );
}
