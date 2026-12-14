'use client';

import Link from 'next/link';

export default function FinanceiroEmBreve({ title }: { title: string }) {
  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold text-gray-900">{title}</h1>
      <p className="mt-2 text-sm text-cdl-gray-text">Esta área será implementada na Etapa 15.</p>
      <Link href="/admin/financeiro" className="mt-4 inline-block text-sm text-cdl-blue hover:underline">
        ← Voltar ao Financeiro
      </Link>
    </div>
  );
}
