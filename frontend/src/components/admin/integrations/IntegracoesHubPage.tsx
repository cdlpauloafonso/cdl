'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { waitForFirebaseAuthUser } from '@/lib/admin-auth';
import { getApiBaseUrl, isApiConfiguredForClient } from '@/lib/api-base';

export type IntegrationModuleSummary = {
  id: string;
  label: string;
  category: string;
  group?: string;
  description: string;
  implemented: boolean;
  enabled: boolean;
  platformEnabled?: boolean;
  configured: boolean;
  operational?: boolean;
  href: string;
};

async function fetchModules(): Promise<{
  encryptionAtRest: boolean;
  modules: IntegrationModuleSummary[];
}> {
  const user = await waitForFirebaseAuthUser();
  if (!user) throw new Error('Sessão expirada.');
  const token = await user.getIdToken();
  const base = getApiBaseUrl();
  const res = await fetch(`${base}/api/admin/integrations/modules`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? 'Erro ao carregar módulos.');
  return body;
}

export function IntegracoesHubPage({
  title,
  category,
  group,
}: {
  title: string;
  category?: 'bancos' | 'ferramentas';
  group?: string;
}) {
  const [modules, setModules] = useState<IntegrationModuleSummary[]>([]);
  const [encryption, setEncryption] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isApiConfiguredForClient()) {
      setError('API não configurada (NEXT_PUBLIC_API_URL).');
      setLoading(false);
      return;
    }
    fetchModules()
      .then((data) => {
        setEncryption(data.encryptionAtRest);
        const list = data.modules.filter((m) => {
          if (category && m.category !== category) return false;
          if (group && m.group !== group) return false;
          return true;
        });
        setModules(list);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Erro'))
      .finally(() => setLoading(false));
  }, [category, group]);

  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-900">{title}</h1>
      <p className="mt-1 text-sm text-cdl-gray-text">
        Módulos liberados pelo superadmin da plataforma. Configure credenciais apenas nos módulos
        ativos para sua instituição.
      </p>

      {error && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
      )}

      {loading ? (
        <p className="mt-6 text-sm text-cdl-gray-text">Carregando...</p>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {modules.map((m) => (
            <Link
              key={m.id}
              href={m.href}
              className="block rounded-xl border border-gray-200 bg-white p-5 shadow-sm transition hover:border-cdl-blue/40 hover:shadow-md"
            >
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-semibold text-gray-900">{m.label}</h2>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
                    m.platformEnabled !== false
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-gray-100 text-gray-600'
                  }`}
                >
                  {m.platformEnabled !== false ? 'Liberado' : 'Bloqueado'}
                </span>
              </div>
              <p className="mt-2 text-sm text-cdl-gray-text">{m.description}</p>
              <p className="mt-3 text-xs text-gray-500">
                {m.implemented ? (m.configured ? 'Configurado' : 'Não configurado') : 'Em breve'}
              </p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
