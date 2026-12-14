'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { isCurrentUserPlatformAdmin } from '@/lib/platform-auth';

const nav = [
  { href: '/platform', label: 'Início' },
  { href: '/platform/modules', label: 'Módulos por instituição' },
];

export default function PlatformShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    isCurrentUserPlatformAdmin()
      .then((ok) => {
        setAllowed(ok);
        if (!ok) router.replace('/admin/login?redirect=/platform');
      })
      .finally(() => setReady(true));
  }, [router]);

  if (!ready) {
    return <p className="p-8 text-sm text-gray-500">Verificando acesso...</p>;
  }
  if (!allowed) return null;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/80">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-violet-400">CDL Platform</p>
            <h1 className="text-lg font-bold">Superadmin</h1>
          </div>
          <Link href="/admin" className="text-sm text-slate-300 hover:text-white">
            Voltar ao admin da instituição
          </Link>
        </div>
      </header>
      <div className="mx-auto flex max-w-6xl gap-8 px-4 py-8">
        <aside className="w-56 shrink-0">
          <nav className="space-y-1">
            {nav.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`block rounded-lg px-3 py-2 text-sm ${
                  pathname === item.href
                    ? 'bg-violet-600/20 font-medium text-violet-200'
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </aside>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}
