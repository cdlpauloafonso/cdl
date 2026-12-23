'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { getAuth, onIdTokenChanged } from 'firebase/auth';
import { initFirebase } from '@/lib/firebase';
import {
  clearAdminSessionHint,
  getAdminAccess,
  hasAdminSessionHint,
  setAdminSessionToken,
  signOutAdmin,
} from '@/lib/admin-auth';
import { AdminNavBranch } from '@/components/admin/AdminNavBranch';
import {
  adminNavNodeHasActiveDescendant,
  buildIntegracoesAdminNavTree,
  collectExpandedAdminNavKeys,
  isAdminNavHrefActive,
  type AdminNavNode,
} from '@/lib/integration-modules-nav';

type AdminNavItem =
  | { href: string; label: string }
  | { label: string; children: AdminNavNode[] };

const adminNav: AdminNavItem[] = [
  { href: '/admin', label: 'Dashboard' },
  { href: '/admin/carousel', label: 'Carrossel' },
  {
    label: 'Associados',
    children: [
      { href: '/admin/associados', label: 'Lista de Associados' },
      { href: '/admin/associados/adicionar', label: 'Adicionar Associado' },
      { href: '/admin/associados/planos', label: 'Planos' },
      { href: '/admin/billing/invoices', label: 'Faturas (mensalidade)' },
      { href: '/admin/billing/inadimplencia', label: 'Inadimplência' },
    ],
  },
  {
    label: 'Financeiro',
    children: [
      { href: '/admin/financeiro', label: 'Visão geral' },
      { href: '/admin/financeiro/conciliacao', label: 'Conciliação bancária' },
      { href: '/admin/billing/invoices', label: 'Mensalidades' },
      { href: '/admin/billing/inadimplencia', label: 'Inadimplência' },
      { href: '/admin/financeiro/caixa', label: 'Livro caixa' },
      { href: '/admin/financeiro/a-pagar', label: 'Contas a pagar' },
      { href: '/admin/financeiro/a-receber', label: 'Contas a receber' },
      { href: '/admin/financeiro/contas', label: 'Contas bancárias' },
      { href: '/admin/financeiro/relatorios', label: 'Relatórios' },
    ],
  },
  { href: '/admin/aniversarios', label: 'Aniversariantes' },
  { href: '/admin/eventos', label: 'Eventos' },
  {
    label: 'Consultas SPC',
    children: [
      { href: '/admin/consultas-spc', label: 'Nova consulta' },
      { href: '/admin/consultas-spc/historico', label: 'Histórico' },
      { href: '/admin/consultas-spc/relatorio', label: 'Relatório' },
    ],
  },
  { href: '/admin/beneficios-associados', label: 'Benefícios' },
  { href: '/admin/cdl-paulo-afonso', label: 'CDL Paulo Afonso' },
  { href: '/admin/nossa-cidade', label: 'Nossa cidade' },
  { href: '/admin/diretoria', label: 'Diretoria' },
  { href: '/admin/informativos', label: 'Informativos' },
    {
      label: 'Auditório',
      children: [
        { href: '/admin/agendamentos', label: 'Agenda' },
        { href: '/admin/auditorio', label: 'Auditório' },
      ],
    },
  { href: '/admin/contratos', label: 'Contratos' },
    {
      label: 'Soluções para Empresas',
      children: [
        { href: '/admin/certificado-digital', label: 'Certificado Digital' },
        { href: '/admin/servicos', label: 'Serviços' },
      ],
    },
  {
    label: 'Vagas de Emprego',
    children: [
      { href: '/admin/vagas-emprego/vagas', label: 'Vagas' },
      { href: '/admin/vagas-emprego/curriculos', label: 'Currículos' },
    ],
  },
  { href: '/admin/noticias', label: 'Notícias' },
  { href: '/admin/historias', label: 'Histórias' },
  { href: '/admin/contato', label: 'Mensagens' },
  {
    label: 'Comunicação',
    children: [{ href: '/admin/comunicacao/whatsapp', label: 'Campanhas WhatsApp' }],
  },
  {
    label: 'Configurações',
    children: [
      { href: '/admin/configuracoes', label: 'Configurações do site' },
      buildIntegracoesAdminNavTree(),
    ],
  },
];

function isTopLevelGroupChildActive(pathname: string, child: AdminNavNode): boolean {
  if (child.href) return isAdminNavHrefActive(pathname, child.href);
  return adminNavNodeHasActiveDescendant(child, pathname);
}

export default function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  /** Estado único da sessão admin: só decide redirecionar depois do Firebase restaurar a sessão. */
  const [authStatus, setAuthStatus] = useState<'loading' | 'authenticated' | 'unauthenticated'>('loading');
  const loggingOutRef = useRef(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [navSearch, setNavSearch] = useState('');
  const [expandedMenus, setExpandedMenus] = useState<Set<string>>(new Set());
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const isLoginPage = (pathname ?? '').replace(/\/$/, '') === '/admin/login';

  // Sessão = Firebase Auth (persistência local/IndexedDB), assinada UMA vez (não a cada navegação).
  // `onIdTokenChanged` só dispara depois de restaurar a sessão salva, então em reload/aba nova
  // não há falso "deslogado"; também mantém `cdl_admin_token` (usado por `lib/api.ts` e páginas)
  // atualizado quando o Firebase renova o ID token (~1h).
  useEffect(() => {
    if (!mounted || isLoginPage) return;
    initFirebase();
    const auth = getAuth();
    let cancelled = false;
    const unsub = onIdTokenChanged(auth, async (user) => {
      if (!user) {
        clearAdminSessionHint();
        if (!cancelled) setAuthStatus('unauthenticated');
        return;
      }
      void user
        .getIdToken()
        .then((token) => setAdminSessionToken(token))
        .catch(() => {
          /* sem rede: mantém o token anterior; o Firebase tenta renovar depois */
        });
      const access = await getAdminAccess(user);
      if (cancelled) return;
      const allowed =
        access.isInstitutionAdmin ||
        access.isPlatformAdmin ||
        // Falha transitória de leitura (rede/rule): se a sessão veio do login admin, não derruba.
        (!access.definitive && hasAdminSessionHint());
      if (!allowed) {
        clearAdminSessionHint();
        setAuthStatus('unauthenticated');
        return;
      }
      setIsPlatformAdmin(access.isPlatformAdmin);
      setUserEmail(user.email ?? null);
      setAuthStatus('authenticated');
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [mounted, isLoginPage]);

  // Redireciona (fora do render) só quando a sessão foi resolvida como ausente/negada.
  useEffect(() => {
    if (!mounted || isLoginPage || authStatus !== 'unauthenticated') return;
    if (loggingOutRef.current) {
      router.replace('/admin/login');
      return;
    }
    const current = `${window.location.pathname}${window.location.search}`;
    router.replace(`/admin/login?redirect=${encodeURIComponent(current)}`);
  }, [mounted, isLoginPage, authStatus, router]);

  useEffect(() => {
    if (isLoginPage) {
      loggingOutRef.current = false;
      setAuthStatus('loading');
    }
  }, [isLoginPage]);

  useEffect(() => {
    if (typeof document === 'undefined' || !pathname.startsWith('/admin')) return;
    document.title = 'Painel ADM | CDL';
    const href = '/admin-favicon.png';
    let link = document.querySelector<HTMLLinkElement>('link[data-admin-favicon]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      link.setAttribute('data-admin-favicon', 'true');
      document.head.appendChild(link);
    }
    link.href = href;
    link.type = 'image/png';
    return () => {
      link?.remove();
    };
  }, [pathname]);

  // Bloqueia zoom por gesto apenas no painel administrativo mobile.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (!pathname.startsWith('/admin')) return;

    const viewportMeta = document.querySelector('meta[name="viewport"]');
    if (!viewportMeta) return;

    const previousViewport = viewportMeta.getAttribute('content');
    viewportMeta.setAttribute(
      'content',
      'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no'
    );

    return () => {
      if (previousViewport) viewportMeta.setAttribute('content', previousViewport);
    };
  }, [pathname]);

  const toggleMenu = (label: string) => {
    setExpandedMenus(prev => {
      const newSet = new Set(prev);
      if (newSet.has(label)) {
        newSet.delete(label);
      } else {
        newSet.add(label);
      }
      return newSet;
    });
  };

  // Auto-expand menus when their children are active
  useEffect(() => {
    const activeMenus = new Set<string>();
    adminNav.forEach((item) => {
      if (!('children' in item) || !item.children) return;

      const hasActiveChild = item.children.some((child) => isTopLevelGroupChildActive(pathname, child));
      if (hasActiveChild) activeMenus.add(item.label);

      for (const child of item.children) {
        if (!child.children?.length) continue;
        if (!adminNavNodeHasActiveDescendant(child, pathname)) continue;
        const childKey = `${item.label}::${child.label}`;
        activeMenus.add(childKey);
        for (const key of collectExpandedAdminNavKeys(child.children, pathname, childKey)) {
          activeMenus.add(key);
        }
      }
    });
    setExpandedMenus(activeMenus);
  }, [pathname]);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  if (!mounted) return null;

  if (isLoginPage) return <>{children}</>;

  if (authStatus !== 'authenticated') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F2F4FB]">
        <p className="[font-family:var(--font-geist-mono),ui-monospace,monospace] text-xs uppercase tracking-[0.14em] text-neutral-500">
          {authStatus === 'loading' ? 'Carregando sessão...' : 'Redirecionando para o login...'}
        </p>
      </div>
    );
  }

  const MONO = '[font-family:var(--font-geist-mono),ui-monospace,monospace]';
  const SECTION_LABEL = `${MONO} px-3 pb-1.5 pt-4 text-[10px] font-medium uppercase tracking-[0.16em] text-neutral-400`;
  const termo = navSearch.trim().toLocaleLowerCase('pt-BR');
  const matches = (label: string) => !termo || label.toLocaleLowerCase('pt-BR').includes(termo);
  const visibleNav = adminNav.filter((item) =>
    'children' in item
      ? matches(item.label) || item.children.some((c) => matches(c.label))
      : matches(item.label),
  );
  const isTopActive = (href: string) =>
    href === '/admin/eventos'
      ? pathname.startsWith('/admin/eventos')
      : href === '/admin/beneficios-associados'
        ? pathname.startsWith('/admin/beneficios-associados')
        : href === '/admin/historias'
          ? pathname.startsWith('/admin/historias')
          : href === '/admin/nossa-cidade'
            ? pathname.startsWith('/admin/nossa-cidade')
            : pathname === href;
  const userInitials =
    (userEmail ?? '')
      .split('@')[0]
      .split(/[._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join('') || 'AD';

  return (
    <div className="min-h-screen bg-[#F2F4FB] lg:flex">
      {mobileMenuOpen && (
        <button
          type="button"
          className="fixed inset-0 z-40 bg-black/30 backdrop-blur-[1px] lg:hidden"
          aria-label="Fechar menu"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}
      <aside
        className={`${
          sidebarCollapsed ? 'lg:w-0 lg:min-w-0 lg:border-0 lg:p-0' : 'lg:w-[264px]'
        } fixed bottom-3 left-3 top-3 z-50 flex w-72 max-w-[85vw] -translate-x-[110%] flex-col rounded-[24px] border border-black/[0.06] bg-[#F7F8FC] text-neutral-800 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_-12px_rgba(0,0,0,0.12)] transition-all duration-300 lg:z-40 lg:max-w-none lg:translate-x-0 ${
          sidebarCollapsed ? 'overflow-hidden' : 'overflow-visible'
        } ${mobileMenuOpen ? 'translate-x-0' : ''}`}
      >
        {/* Workspace */}
        <div className={`${sidebarCollapsed ? 'lg:hidden' : ''} p-3 pb-2`}>
          <Link
            href="/"
            className="flex items-center gap-3 rounded-2xl p-2 transition-colors hover:bg-white/70"
            title="Abrir o site"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-neutral-950 text-sm font-semibold text-[#2ED1A2]">
              C
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-neutral-950">CDL Paulo Afonso</span>
              <span className={`${MONO} block truncate text-[10px] uppercase tracking-[0.14em] text-neutral-500`}>
                Painel admin
              </span>
            </span>
            <svg className="h-4 w-4 shrink-0 text-neutral-400" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M8 9l4-4 4 4m0 6l-4 4-4-4" />
            </svg>
          </Link>
          <label className="mt-2 flex items-center gap-2 rounded-xl border border-black/[0.06] bg-white px-3 py-2 text-sm text-neutral-500 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
            <svg className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.3-4.3M10.5 18a7.5 7.5 0 110-15 7.5 7.5 0 010 15z" />
            </svg>
            <input
              value={navSearch}
              onChange={(e) => setNavSearch(e.target.value)}
              placeholder="Buscar no menu"
              className="min-w-0 flex-1 bg-transparent text-[13px] text-neutral-800 outline-none placeholder:text-neutral-400"
            />
            <kbd className={`${MONO} rounded-md border border-black/[0.08] bg-neutral-50 px-1.5 py-0.5 text-[10px] text-neutral-500`}>
              ⌘K
            </kbd>
          </label>
        </div>

        {/* Botão de retrair/expandir */}
        <button
          onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
          className={`absolute hidden rounded-full border border-black/[0.08] bg-white p-1.5 text-neutral-600 shadow-md transition-colors hover:bg-neutral-50 lg:block ${
            sidebarCollapsed ? 'left-2 top-4' : '-right-3 top-8'
          }`}
          aria-label={sidebarCollapsed ? 'Expandir menu' : 'Retrair menu'}
        >
          <svg className={`h-3.5 w-3.5 transition-transform ${sidebarCollapsed ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
        </button>

        <nav className={`admin-sidebar-nav-scroll ${sidebarCollapsed ? 'lg:hidden' : ''} flex-1 overflow-y-auto overscroll-contain px-2.5 pb-2`}>
          {visibleNav.map((item) => {
            const section = NAV_SECTIONS[item.label];
            const sectionLabel = section && !termo ? <p className={SECTION_LABEL}>{section}</p> : null;
            if ('children' in item) {
              const open = expandedMenus.has(item.label) || Boolean(termo);
              const hasActive = item.children.some((c) => isTopLevelGroupChildActive(pathname, c));
              return (
                <div key={item.label}>
                  {sectionLabel}
                  <button
                    onClick={() => toggleMenu(item.label)}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium transition-colors ${
                      hasActive ? 'text-neutral-950' : 'text-neutral-600 hover:bg-white/70 hover:text-neutral-950'
                    }`}
                  >
                    <NavIcon name={item.label} />
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {hasActive && <span className="h-1.5 w-1.5 rounded-full bg-cobalto" />}
                    <svg className={`h-3.5 w-3.5 shrink-0 text-neutral-400 transition-transform ${open ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                    </svg>
                  </button>
                  {open && !sidebarCollapsed && (
                    <div className="mx-1 mb-1 mt-0.5 space-y-0.5 rounded-2xl border border-black/[0.05] bg-black/[0.025] p-1.5">
                      {item.children.map((child) => {
                        if (child.children?.length) {
                          const subKey = `${item.label}::${child.label}`;
                          const subExpanded = expandedMenus.has(subKey);
                          return (
                            <div key={subKey}>
                              <button
                                type="button"
                                onClick={() => toggleMenu(subKey)}
                                className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-[13px] font-medium transition-colors ${
                                  subExpanded ? 'text-neutral-950' : 'text-neutral-600 hover:bg-white/70 hover:text-neutral-950'
                                }`}
                              >
                                <span className="min-w-0 flex-1 truncate">{child.label}</span>
                                <svg className={`h-3.5 w-3.5 shrink-0 text-neutral-400 transition-transform ${subExpanded ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                                </svg>
                              </button>
                              {subExpanded && (
                                <AdminNavBranch
                                  nodes={child.children}
                                  pathname={pathname}
                                  menuKeyPrefix={subKey}
                                  expandedMenus={expandedMenus}
                                  onToggle={toggleMenu}
                                  depth={2}
                                />
                              )}
                            </div>
                          );
                        }
                        if (!child.href) return null;
                        const active = isAdminNavHrefActive(pathname, child.href);
                        return (
                          <Link
                            key={child.href}
                            href={child.href}
                            className={`block rounded-xl px-2.5 py-1.5 text-[13px] transition-colors ${
                              active
                                ? 'bg-white font-medium text-cobalto shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                                : 'text-neutral-600 hover:bg-white/70 hover:text-neutral-950'
                            }`}
                          >
                            {child.label}
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            }
            const active = isTopActive(item.href);
            return (
              <div key={item.href}>
                {sectionLabel}
                <Link
                  href={item.href}
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium transition-all ${
                    active
                      ? 'bg-white text-cobalto shadow-[0_1px_3px_rgba(0,0,0,0.08),0_4px_12px_-6px_rgba(0,0,0,0.12)]'
                      : 'text-neutral-600 hover:bg-white/70 hover:text-neutral-950'
                  }`}
                  title={sidebarCollapsed ? item.label : undefined}
                >
                  <NavIcon name={item.label} />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {active && <span className="h-1.5 w-1.5 rounded-full bg-cobalto" />}
                </Link>
              </div>
            );
          })}
          {visibleNav.length === 0 && <p className="px-3 py-4 text-xs text-neutral-500">Nenhum item encontrado.</p>}
        </nav>

        {isPlatformAdmin && !sidebarCollapsed && (
          <div className="px-3 pb-2">
            <Link
              href="/platform"
              className="flex items-center gap-2 rounded-xl border border-black/[0.06] bg-white px-3 py-2 text-[13px] font-medium text-neutral-800 hover:bg-neutral-50"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-violet-500" /> Superadmin (plataforma)
            </Link>
          </div>
        )}

        {/* Usuário */}
        <div className={`${sidebarCollapsed ? 'lg:hidden' : ''} border-t border-black/[0.06] p-3`}>
          <div className="flex items-center gap-3 rounded-2xl bg-white p-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
            <span className={`${MONO} flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-neutral-950 text-[11px] font-medium text-white`}>
              {userInitials}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium text-neutral-950">{userEmail ?? 'Administrador'}</span>
              <span className={`${MONO} block truncate text-[10px] uppercase tracking-[0.14em] text-neutral-500`}>
                {isPlatformAdmin ? 'Superadmin' : 'Administrador'}
              </span>
            </span>
            <button
              type="button"
              onClick={async () => {
                loggingOutRef.current = true;
                await signOutAdmin();
                router.replace('/admin/login');
              }}
              className="shrink-0 rounded-full border border-black/[0.08] px-2.5 py-1 text-[11px] font-medium text-neutral-600 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600"
              title="Sair"
            >
              Sair
            </button>
          </div>
        </div>
      </aside>
      {sidebarCollapsed && (
        <button
          type="button"
          onClick={() => setSidebarCollapsed(false)}
          className="fixed left-3 top-4 z-50 hidden rounded-full border border-black/[0.08] bg-white p-2 text-neutral-700 shadow-md transition-colors hover:bg-neutral-50 lg:inline-flex"
          aria-label="Expandir menu"
          title="Expandir menu"
        >
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
        </button>
      )}
      <div className={`min-w-0 flex-1 ${sidebarCollapsed ? 'lg:pl-0' : 'lg:pl-[276px]'}`}>
        <div className="sticky top-0 z-30 flex items-center justify-between border-b border-black/[0.06] bg-[#F2F4FB]/90 px-4 py-3 backdrop-blur lg:hidden">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="inline-flex items-center justify-center rounded-full border border-black/[0.08] bg-white px-4 py-2 text-sm font-medium text-neutral-800 shadow-sm"
          >
            Menu
          </button>
          <span className={`${MONO} text-[11px] uppercase tracking-[0.14em] text-neutral-600`}>Painel admin</span>
          <div className="w-12" />
        </div>
        <div className="admin-page w-full max-w-full overflow-x-hidden p-4 sm:p-5 lg:p-8">{children}</div>
      </div>
    </div>
  );
}

/** Seções visuais do menu (rótulo exibido antes do item). */
const NAV_SECTIONS: Record<string, string> = {
  Dashboard: 'Workspace',
  Aniversariantes: 'Relacionamento',
  Informativos: 'Operação',
  Notícias: 'Conteúdo',
  Configurações: 'Sistema',
};

const NAV_ICON_PATHS: Record<string, string> = {
  Dashboard: 'M4 5h7v7H4zM13 5h7v4h-7zM13 11h7v8h-7zM4 14h7v5H4z',
  Carrossel: 'M4 6h16v12H4zM8 10l3 3 2-2 3 3',
  Associados: 'M16 19v-1a4 4 0 00-4-4H7a4 4 0 00-4 4v1M9.5 10a3 3 0 100-6 3 3 0 000 6zM21 19v-1a4 4 0 00-3-3.9M16 4.1a3 3 0 010 5.8',
  Financeiro: 'M12 3v18M16.5 7.5C16 6 14.5 5 12 5S7.5 6.2 7.5 8s1.8 2.6 4.5 3 4.5 1.3 4.5 3.3S14.5 19 12 19s-4.2-1-4.7-2.6',
  Aniversariantes: 'M12 7a2 2 0 002-2c0-1-2-3-2-3s-2 2-2 3a2 2 0 002 2zM4 21v-6a2 2 0 012-2h12a2 2 0 012 2v6M4 17c2 1 4 1 5.3 0 1.4-1 2.4-1 3.4 0 1.3 1 3.3 1 5.3 0M3 21h18',
  Eventos: 'M8 7V3m8 4V3M4 11h16M5 5h14a1 1 0 011 1v13a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1z',
  Benefícios: 'M20 12v8H4v-8M2 7h20v5H2zM12 20V7M12 7H8a2 2 0 110-4c3 0 4 4 4 4zM12 7h4a2 2 0 100-4c-3 0-4 4-4 4z',
  'CDL Paulo Afonso': 'M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6',
  'Nossa cidade': 'M12 21s-7-6.2-7-11a7 7 0 1114 0c0 4.8-7 11-7 11zM12 12.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z',
  Diretoria: 'M12 11a4 4 0 100-8 4 4 0 000 8zM4 21v-1a6 6 0 0112 0v1M18 8l1.5 1.5L22 7',
  Informativos: 'M4 5h13a3 3 0 013 3v11H7a3 3 0 01-3-3zM8 9h8M8 13h8M8 17h4',
  Auditório: 'M4 20V8l8-4 8 4v12M8 20v-5h8v5M8 11h.01M12 11h.01M16 11h.01',
  Contratos: 'M14 3H6a1 1 0 00-1 1v16a1 1 0 001 1h12a1 1 0 001-1V8zM14 3v5h5M9 13h6M9 17h6',
  'Soluções para Empresas': 'M4 8h16v11H4zM9 8V5h6v3M4 13h16',
  'Vagas de Emprego': 'M10 6V4h4v2M4 7h16v12H4zM4 12h16',
  Notícias: 'M5 4h11v16H6a1 1 0 01-1-1zM16 8h3v11a1 1 0 01-1 1h-2M8 8h5M8 12h5M8 16h3',
  Histórias: 'M12 6v6l3 3M21 12a9 9 0 11-3-6.7M21 4v4h-4',
  Mensagens: 'M4 5h16v11H8l-4 4z',
  Comunicação: 'M3 11l15-6v14L3 13zM7 12.5V18a2 2 0 004 0v-4',
  Configurações: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z',
};

function NavIcon({ name }: { name: string }) {
  const d = NAV_ICON_PATHS[name] ?? 'M5 12h14';
  return (
    <svg className="h-[17px] w-[17px] shrink-0 text-neutral-500" fill="none" stroke="currentColor" strokeWidth={1.6} viewBox="0 0 24 24" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d={d} />
    </svg>
  );
}
