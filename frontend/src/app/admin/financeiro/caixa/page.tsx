'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** F3 parcial: UI legada em /admin/livro-caixa até migração completa. */
export default function FinanceiroCaixaPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/admin/livro-caixa');
  }, [router]);
  return <p className="p-6 text-gray-500">Abrindo Livro Caixa…</p>;
}
