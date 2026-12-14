'use client';

export function IntegrationPlatformNotice({ licensed }: { licensed: boolean }) {
  if (licensed) return null;
  return (
    <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
      <p className="font-medium">Módulo não liberado pela plataforma</p>
      <p className="mt-1">
        Este módulo precisa ser ativado pelo superadmin do SaaS antes que sua instituição possa
        configurar credenciais ou utilizá-lo.
      </p>
    </div>
  );
}
