import Link from 'next/link';

export default function PlatformHomePage() {
  return (
    <div>
      <h2 className="text-2xl font-bold text-white">Painel da plataforma</h2>
      <p className="mt-2 max-w-2xl text-slate-300">
        Gerencie instituições (tenants) e quais módulos de integração cada uma pode utilizar.
        Credenciais continuam sendo configuradas pelo admin de cada instituição.
      </p>
      <Link
        href="/platform/modules"
        className="mt-6 inline-flex rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-500"
      >
        Módulos por instituição
      </Link>
    </div>
  );
}
