'use client';

import { useEffect, useState } from 'react';
import {
  fetchIntegrationModule,
  saveIntegrationModule,
  type PlaceholderIntegrationPublic,
} from '@/lib/integration-modules-api';
import { isApiConfiguredForClient } from '@/lib/api-base';
import { IntegrationPlatformNotice } from '@/components/admin/integrations/IntegrationPlatformNotice';

type Props = {
  moduleId: string;
  title: string;
  description: string;
};

export function PlaceholderIntegrationPanel({ moduleId, title, description }: Props) {
  const [module, setModule] = useState<(PlaceholderIntegrationPublic & { platformEnabled?: boolean }) | null>(
    null,
  );
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const platformEnabled = module?.platformEnabled !== false;

  useEffect(() => {
    if (!isApiConfiguredForClient()) {
      setLoading(false);
      return;
    }
    fetchIntegrationModule(moduleId)
      .then((m) => {
        setModule(m);
        setNotes(m.notes);
      })
      .catch((err) =>
        setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Erro ao carregar.' }),
      )
      .finally(() => setLoading(false));
  }, [moduleId]);

  async function handleSave() {
    setSaving(true);
    setFeedback(null);
    try {
      const updated = await saveIntegrationModule(moduleId, { notes });
      setModule(updated);
      setFeedback({ kind: 'ok', text: 'Observações salvas.' });
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Erro ao salvar.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl font-bold text-gray-900">{title}</h1>
      <p className="mt-1 text-cdl-gray-text">{description}</p>

      <IntegrationPlatformNotice licensed={platformEnabled} />

      <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
        Integração em desenvolvimento. A ativação do módulo é feita pelo superadmin da plataforma.
      </div>

      {feedback && (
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

      {loading ? (
        <p className="mt-6 text-sm text-cdl-gray-text">Carregando...</p>
      ) : (
        <section className="mt-6 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
          <p className="text-sm text-gray-700">
            Status na plataforma:{' '}
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                platformEnabled ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-600'
              }`}
            >
              {platformEnabled ? 'Liberado' : 'Não liberado'}
            </span>
          </p>

          <div className="mt-5">
            <label htmlFor={`${moduleId}-notes`} className="block text-sm font-medium text-gray-700">
              Observações internas
            </label>
            <textarea
              id={`${moduleId}-notes`}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              disabled={!platformEnabled}
              className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm disabled:opacity-50"
              placeholder="Ex.: aguardando credenciais do banco"
            />
          </div>

          {module?.updatedAt && (
            <p className="mt-4 text-xs text-gray-500">
              Atualizado em {new Date(module.updatedAt).toLocaleString('pt-BR')}
              {module.updatedBy ? ` por ${module.updatedBy}` : ''}
            </p>
          )}

          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving || !platformEnabled}
            className="btn-primary mt-4 text-sm disabled:opacity-50"
          >
            {saving ? 'Salvando...' : 'Salvar'}
          </button>
        </section>
      )}
    </div>
  );
}
