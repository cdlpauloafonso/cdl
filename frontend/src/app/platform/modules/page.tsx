'use client';

import { useEffect, useState } from 'react';
import {
  fetchPlatformIntegrationModules,
  fetchPlatformTenants,
  fetchTenantModuleLicenses,
  saveTenantModuleLicense,
  type PlatformIntegrationModuleMeta,
  type PlatformTenant,
  type TenantModuleLicense,
} from '@/lib/platform-api';
import { isApiConfiguredForClient } from '@/lib/api-base';

export default function PlatformModulesPage() {
  const [tenants, setTenants] = useState<PlatformTenant[]>([]);
  const [catalog, setCatalog] = useState<PlatformIntegrationModuleMeta[]>([]);
  const [tenantId, setTenantId] = useState('');
  const [licenses, setLicenses] = useState<TenantModuleLicense[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isApiConfiguredForClient()) {
      setError('API não configurada.');
      setLoading(false);
      return;
    }
    Promise.all([fetchPlatformTenants(), fetchPlatformIntegrationModules()])
      .then(([t, m]) => {
        setTenants(t);
        setCatalog(m);
        if (t.length) setTenantId(t[0].id);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Erro'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!tenantId) return;
    setError(null);
    fetchTenantModuleLicenses(tenantId)
      .then(setLicenses)
      .catch((err) => setError(err instanceof Error ? err.message : 'Erro'));
  }, [tenantId]);

  async function toggleModule(license: TenantModuleLicense) {
    setSavingId(license.moduleId);
    setError(null);
    try {
      const updated = await saveTenantModuleLicense(tenantId, license.moduleId, {
        enabled: !license.enabled,
        notes: license.notes,
      });
      setLicenses((prev) => prev.map((l) => (l.moduleId === updated.moduleId ? updated : l)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar');
    } finally {
      setSavingId(null);
    }
  }

  const byCategory = (cat: string) => catalog.filter((m) => m.category === cat);

  if (loading) return <p className="text-slate-400">Carregando...</p>;

  return (
    <div>
      <h2 className="text-2xl font-bold text-white">Módulos por instituição</h2>
      <p className="mt-2 text-sm text-slate-400">
        Ative ou desative integrações para cada tenant. O admin da instituição só configura credenciais
        dos módulos liberados aqui.
      </p>

      {error && (
        <div className="mt-4 rounded-lg border border-red-500/40 bg-red-950/50 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      )}

      <div className="mt-6">
        <label htmlFor="tenant-select" className="block text-sm font-medium text-slate-300">
          Instituição
        </label>
        <select
          id="tenant-select"
          value={tenantId}
          onChange={(e) => setTenantId(e.target.value)}
          className="mt-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
        >
          {tenants.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} ({t.id})
            </option>
          ))}
        </select>
      </div>

      {(['bancos', 'ferramentas'] as const).map((cat) => (
        <section key={cat} className="mt-8">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
            {cat === 'bancos' ? 'Bancos' : 'Ferramentas'}
          </h3>
          <div className="mt-3 space-y-2">
            {byCategory(cat).map((mod) => {
              const license = licenses.find((l) => l.moduleId === mod.id);
              const enabled = license?.enabled ?? false;
              return (
                <div
                  key={mod.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3"
                >
                  <div>
                    <p className="font-medium text-white">
                      {mod.label}
                      {!mod.implemented && (
                        <span className="ml-2 text-xs text-slate-500">(em breve)</span>
                      )}
                    </p>
                    <p className="text-xs text-slate-400">{mod.description}</p>
                    {license && !license.explicit && (
                      <p className="mt-1 text-xs text-amber-400/90">
                        Padrão do piloto — salve para fixar explicitamente.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={savingId === mod.id}
                    onClick={() => license && void toggleModule(license)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      enabled
                        ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                        : 'bg-slate-800 text-slate-400 ring-1 ring-slate-700'
                    } disabled:opacity-50`}
                  >
                    {savingId === mod.id ? 'Salvando...' : enabled ? 'Ativo' : 'Inativo'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
