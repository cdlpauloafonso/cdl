import type { CSSProperties } from 'react';
import type { Metadata, Viewport } from 'next';

/**
 * Fontes via CSS system stack (sem next/font/google).
 * Motivo: build de produção falhava no loader Google
 * (`Cannot read properties of null`) — dependência de rede no CI/local.
 */
export const viewport: Viewport = {
  themeColor: '#050d1a',
};

export const metadata: Metadata = {
  title: 'Cenários, Tendências & Mercado 2026 | CDL Paulo Afonso',
  description:
    'Encontro de qualificação empresarial da CDL Paulo Afonso: palestras, painéis e networking para empresários e gestores do comércio. 11 de junho de 2026 — Auditório da UNIRIOS.',
  openGraph: {
    title: 'Cenários, Tendências & Mercado 2026',
    description:
      'Palestras, painéis e networking para empresários do comércio e serviços. Paulo Afonso — BA.',
    images: ['/eventos/cenarios-tendencias-2026/banner-wide.png'],
  },
};

export default function CenariosTendenciasLayout({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={
        {
          ['--font-ctm-display' as string]:
            'Georgia, "Times New Roman", ui-serif, serif',
          ['--font-ctm-body' as string]:
            'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
          fontFamily: 'var(--font-ctm-body)',
        } as CSSProperties
      }
    >
      {children}
    </div>
  );
}
