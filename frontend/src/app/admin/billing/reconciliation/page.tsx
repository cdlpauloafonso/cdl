'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** Redirect legado → módulo Financeiro (Etapa 15). */
export default function LegacyBillingReconciliationRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/admin/financeiro/conciliacao');
  }, [router]);
  return <p className="p-6 text-gray-500">Redirecionando para Financeiro…</p>;
}
