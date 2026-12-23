'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function LivroCaixaLegacyRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/admin/financeiro/caixa');
  }, [router]);
  return <p className="p-6 text-gray-500">Abrindo Livro Caixa…</p>;
}
