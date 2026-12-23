'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function CategoriasLivroCaixaLegacyRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/admin/financeiro/caixa/categorias');
  }, [router]);
  return <p className="p-6 text-gray-500">Abrindo categorias do Livro Caixa…</p>;
}
