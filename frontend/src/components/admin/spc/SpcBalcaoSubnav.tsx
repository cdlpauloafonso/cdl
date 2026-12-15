'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { SpcPaymentMethod, SpcPaymentStatus } from '@/lib/spc-api';

const links = [
  { href: '/admin/consultas-spc', label: 'Nova consulta', exact: true },
  { href: '/admin/consultas-spc/historico', label: 'Histórico', exact: false },
  { href: '/admin/consultas-spc/relatorio', label: 'Relatório', exact: false },
] as const;

export function SpcBalcaoSubnav() {
  const pathname = usePathname();

  return (
    <nav className="mt-4 flex flex-wrap gap-2" aria-label="Consultas SPC">
      {links.map((link) => {
        const active = link.exact ? pathname === link.href : pathname.startsWith(link.href);
        return (
          <Link
            key={link.href}
            href={link.href}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
              active
                ? 'bg-[var(--cdl-blue)] text-white shadow-sm'
                : 'border border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
            }`}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}

export const SPC_PAYMENT_STATUS_LABEL: Record<SpcPaymentStatus, string> = {
  pendente: 'Pendente',
  pago: 'Pago',
  cortesia: 'Cortesia',
  cancelada: 'Cancelada',
};

export const SPC_PAYMENT_METHOD_LABEL: Record<SpcPaymentMethod, string> = {
  pix: 'PIX',
  dinheiro: 'Dinheiro',
  cartao_maquina: 'Cartão (maquininha)',
};