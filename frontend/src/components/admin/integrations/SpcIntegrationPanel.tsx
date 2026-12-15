'use client';

import { useEffect, useState, type ReactNode } from 'react';
import {
  fetchSpcIntegration,
  saveSpcIntegration,
  testSpcIntegration,
  SpcApiError,
  type SpcEnvironment,
  type SpcIntegrationPublic,
} from '@/lib/spc-api';
import { API_NOT_CONFIGURED_MESSAGE, getApiBaseUrl, isApiConfiguredForClient } from '@/lib/api-base';
import { IntegrationPlatformNotice } from '@/components/admin/integrations/IntegrationPlatformNotice';
import { SpcBalconyCatalogPanel } from '@/components/admin/integrations/SpcBalconyCatalogPanel';

const API_BASE = getApiBaseUrl();
const apiConfigured = isApiConfiguredForClient();

type TabId = 'config' | 'catalog';

type FeedbackKind = 'ok' | 'err' | null;
type Feedback = { kind: FeedbackKind; text: string };
const EMPTY_FEEDBACK: Feedback = { kind: null, text: '' };

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('pt-BR');
  } catch {
    return iso;
  }
}

function environmentLabel(env: SpcEnvironment): string {
  return env === 'prod' ? 'Produção' : 'Homologação (treinamento)';
}

export function SpcIntegrationPanel() {
  const [tab, setTab] = useState<TabId>('config');
  const [moduleLicensed, setModuleLicensed] = useState(true);
  const [integration, setIntegration] = useState<SpcIntegrationPublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(EMPTY_FEEDBACK);

  const [environment, setEnvironment] = useState<SpcEnvironment>('homolog');
  const [enabled, setEnabled] = useState(true);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [stationCode, setStationCode] = useState('');
  const [operatorCode, setOperatorCode] = useState('');

  const [testProductCode, setTestProductCode] = useState('');
  const [testDocument, setTestDocument] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const integ = await fetchSpcIntegration();
        if (cancelled) return;
        setModuleLicensed(true);
        setIntegration(integ);
        setEnvironment(integ.environment);
        setEnabled(integ.enabled);
        setUsername(integ.username);
        setStationCode(integ.stationCode ?? '');
        setOperatorCode(integ.operatorCode ?? '');
      } catch (err) {
        if (cancelled) return;
        if (err instanceof SpcApiError && err.httpStatus === 403) {
          setModuleLicensed(false);
        } else {
          setFeedback({
            kind: 'err',
            text: err instanceof Error ? err.message : 'Não foi possível carregar a configuração SPC.',
          });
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
      const updated = await saveSpcIntegration({
        environment,
        enabled,
        username: username.trim() ? username.trim() : undefined,
        password: password.trim() ? password.trim() : undefined,
        stationCode: stationCode.trim() ? stationCode.trim() : undefined,
        operatorCode: operatorCode.trim() ? operatorCode.trim() : undefined,
      });
      setIntegration(updated);
      setPassword('');
      setFeedback({ kind: 'ok', text: 'Configurações SPC salvas.' });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Não foi possível salvar.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleClearPassword() {
    if (!confirm('Remover a senha WebService SPC armazenada?')) return;
    setSaving(true);
    setFeedback(EMPTY_FEEDBACK);
    try {
      const updated = await saveSpcIntegration({ clearPassword: true });
      setIntegration(updated);
      setPassword('');
      setFeedback({ kind: 'ok', text: 'Senha removida.' });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Não foi possível remover a senha.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    const productCode = testProductCode.trim();
    const document = testDocument.trim();
    if (!productCode || !document) {
      setFeedback({
        kind: 'err',
        text: 'Informe código do produto e documento do consumidor para o teste.',
      });
      return;
    }

    const inProd = environment === 'prod';
    const msg = inProd
      ? 'ATENÇÃO: ambiente de PRODUÇÃO. Este teste dispara uma consulta real na SPC e pode ser COBRADO. Continuar?'
      : 'Este teste dispara uma consulta real na SPC (mesmo em homologação pode haver custo ou consumo de cota). Continuar?';
    if (!confirm(msg)) return;

    setTesting(true);
    setFeedback(EMPTY_FEEDBACK);
    const result = await testSpcIntegration({ productCode, document });
    setTesting(false);
    if (result.ok) {
      setFeedback({
        kind: 'ok',
        text: `Consulta de teste concluída (${result.environment ? environmentLabel(result.environment) : 'SPC'}).`,
      });
    } else {
      setFeedback({
        kind: 'err',
        text: result.error ?? 'Falha ao contactar SPC Brasil.',
      });
    }
  }

  const formsDisabled = !apiConfigured || !moduleLicensed || saving;

  return (
    <div className="max-w-4xl">
      <h1 className="text-2xl font-bold text-gray-900">SPC Brasil</h1>
      <p className="mt-1 text-cdl-gray-text">
        Consultas PF/PJ no balcão. Credenciais WebService ficam no servidor (criptografadas quando
        configurado) e aparecem mascaradas no painel.
      </p>

      <IntegrationPlatformNotice licensed={moduleLicensed} />

      {!apiConfigured && (
        <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <p className="font-medium">API não configurada no frontend</p>
          <p className="mt-1">{API_NOT_CONFIGURED_MESSAGE}</p>
          <p className="mt-2 text-xs">
            Backend esperado: <code className="rounded bg-amber-100 px-1">{API_BASE}</code>
          </p>
        </div>
      )}

      <div className="mt-6 flex gap-1 border-b border-gray-200">
        <TabButton active={tab === 'config'} onClick={() => setTab('config')}>
          Credenciais
        </TabButton>
        <TabButton active={tab === 'catalog'} onClick={() => setTab('catalog')}>
          Catálogo balcão
        </TabButton>
      </div>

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

      {tab === 'config' ? (
        <>
          <section className="mt-6 rounded-xl border border-amber-200 bg-amber-50/80 p-5 shadow-sm">
            <h2 className="text-sm font-semibold text-amber-950">Teste de conexão (consulta real)</h2>
            <p className="mt-2 text-sm text-amber-900">
              O botão abaixo chama a API SPC com o produto e documento informados. Isso{' '}
              <strong>pode gerar cobrança</strong> conforme contrato com a SPC, inclusive em
              homologação dependendo do pacote da entidade.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-medium text-gray-800" htmlFor="spc-test-product">
                  Código produto (teste)
                </label>
                <input
                  id="spc-test-product"
                  value={testProductCode}
                  onChange={(e) => setTestProductCode(e.target.value)}
                  disabled={formsDisabled || testing}
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  placeholder="Ex.: código do manual SPC"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-800" htmlFor="spc-test-doc">
                  CPF/CNPJ (somente dígitos ou formatado)
                </label>
                <input
                  id="spc-test-doc"
                  value={testDocument}
                  onChange={(e) => setTestDocument(e.target.value)}
                  disabled={formsDisabled || testing}
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  placeholder="000.000.000-00"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleTest()}
              disabled={testing || formsDisabled}
              className="mt-4 rounded-lg border border-amber-400 bg-white px-4 py-2 text-sm font-medium text-amber-950 hover:bg-amber-100 disabled:opacity-50"
            >
              {testing ? 'Consultando SPC...' : 'Testar consulta na SPC'}
            </button>
          </section>

          <section className="mt-6 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">
              Credenciais WebService
            </h2>
            {loading ? (
              <p className="mt-4 text-sm text-cdl-gray-text">Carregando...</p>
            ) : (
              <div className="mt-4 space-y-5">
                <span
                  className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${
                    integration?.enabled && integration.hasPassword
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-900'
                  }`}
                >
                  {integration?.enabled && integration.hasPassword
                    ? 'Pronto para consultas'
                    : 'Configuração incompleta'}
                </span>

                <div>
                  <label className="block text-sm font-medium text-gray-700" htmlFor="spc-enabled">
                    Integração ativa
                  </label>
                  <label className="mt-2 flex items-center gap-2 text-sm">
                    <input
                      id="spc-enabled"
                      type="checkbox"
                      checked={enabled}
                      onChange={(e) => setEnabled(e.target.checked)}
                      disabled={formsDisabled}
                    />
                    Permitir consultas SPC nesta instituição
                  </label>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700" htmlFor="spc-env">
                    Ambiente
                  </label>
                  <select
                    id="spc-env"
                    value={environment}
                    onChange={(e) =>
                      setEnvironment(e.target.value === 'prod' ? 'prod' : 'homolog')
                    }
                    disabled={formsDisabled}
                    className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-cdl-blue focus:outline-none focus:ring-2 focus:ring-cdl-blue/30"
                  >
                    <option value="homolog">Homologação (treinamento SPC)</option>
                    <option value="prod">Produção</option>
                  </select>
                  <p className="mt-1 text-xs text-gray-500">
                    Ambiente atual na API:{' '}
                    <strong>{integration ? environmentLabel(integration.environment) : '—'}</strong>
                  </p>
                </div>

                <CredentialField
                  id="spc-user"
                  label="Usuário WebService"
                  masked={integration?.username ?? ''}
                  hasValue={Boolean(integration?.username)}
                  value={username}
                  onChange={setUsername}
                  onClear={() => {}}
                  placeholder="Usuário fornecido pela SPC"
                  isText
                  disabled={formsDisabled}
                  clearHidden
                />

                <CredentialField
                  id="spc-pass"
                  label="Senha WebService"
                  masked={integration?.passwordMasked ?? ''}
                  hasValue={Boolean(integration?.hasPassword)}
                  value={password}
                  onChange={setPassword}
                  onClear={handleClearPassword}
                  placeholder="Senha"
                  disabled={formsDisabled}
                />

                <div>
                  <label className="block text-sm font-medium text-gray-700" htmlFor="spc-station">
                    Código estação (opcional)
                  </label>
                  <input
                    id="spc-station"
                    value={stationCode}
                    onChange={(e) => setStationCode(e.target.value)}
                    disabled={formsDisabled}
                    className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700" htmlFor="spc-operator">
                    Código operador (opcional)
                  </label>
                  <input
                    id="spc-operator"
                    value={operatorCode}
                    onChange={(e) => setOperatorCode(e.target.value)}
                    disabled={formsDisabled}
                    className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  />
                </div>

                <div className="rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-600">
                  Origem:{' '}
                  <strong>
                    {integration?.source === 'firestore'
                      ? 'Painel (Firestore)'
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

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSave()}
                    disabled={formsDisabled}
                    className="btn-primary text-sm disabled:opacity-50"
                  >
                    {saving ? 'Salvando...' : 'Salvar'}
                  </button>
                </div>
              </div>
            )}
          </section>

          <section className="mt-6 rounded-xl border border-sky-100 bg-sky-50/80 p-5">
            <h2 className="text-sm font-semibold text-sky-900">Referência</h2>
            <ul className="mt-2 space-y-1 text-sm">
              <li>
                Homolog:{' '}
                <code className="text-xs">treinamento.spcbrasil.com.br</code> (consulta padrão REST)
              </li>
              <li>
                Produção: <code className="text-xs">api.spcbrasil.com.br</code>
              </li>
            </ul>
          </section>
        </>
      ) : (
        <SpcBalconyCatalogPanel disabled={!moduleLicensed} />
      )}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-t-lg px-4 py-2 text-sm font-medium ${
        active
          ? 'border border-b-white border-gray-200 bg-white text-cdl-blue'
          : 'text-gray-600 hover:bg-gray-50'
      }`}
    >
      {children}
    </button>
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
  isText?: boolean;
  clearHidden?: boolean;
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
  isText,
  clearHidden,
}: CredentialFieldProps) {
  const [reveal, setReveal] = useState(false);
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700" htmlFor={id}>
        {label}
      </label>
      <div className="mt-1 text-xs text-gray-500">
        {isText ? (
          <>
            Usuário atual:{' '}
            <code className="rounded bg-gray-100 px-1 py-0.5">
              {hasValue ? masked : 'não definido'}
            </code>
          </>
        ) : (
          <>
            Senha armazenada:{' '}
            <code className="rounded bg-gray-100 px-1 py-0.5">
              {hasValue ? masked : 'não definida'}
            </code>
          </>
        )}
      </div>
      <div className="mt-2 flex gap-2">
        <input
          id={id}
          type={isText ? 'text' : reveal ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={hasValue && !isText ? 'Manter atual (deixe em branco)' : placeholder}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-cdl-blue focus:outline-none focus:ring-2 focus:ring-cdl-blue/30"
        />
        {!isText && (
          <button
            type="button"
            onClick={() => setReveal((r) => !r)}
            disabled={!value}
            className="rounded-lg border border-gray-300 px-3 py-2 text-xs text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            {reveal ? 'Ocultar' : 'Mostrar'}
          </button>
        )}
        {hasValue && !clearHidden && (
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