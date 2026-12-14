import Link from 'next/link';

export default function IntegracoesLayout({ children }: { children: React.ReactNode }) {
  return (
    <div>
      <p className="text-sm text-cdl-gray-text">
        <Link href="/admin/configuracoes" className="text-cdl-blue hover:underline">
          Configurações
        </Link>
        <span className="mx-2 text-gray-300">/</span>
        <span className="text-gray-700">APIs e integrações</span>
      </p>
      <div className="mt-6">{children}</div>
    </div>
  );
}
