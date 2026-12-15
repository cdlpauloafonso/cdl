/** Navegação e metadados — integrações no admin (espelha backend). */

export type IntegrationModuleId =
  | 'asaas'
  | 'sicoob'
  | 'sicredi'
  | 'bb'
  | 'caixa'
  | 'resend'
  | 'smtp'
  | 'comunicachat'
  | 'spc';

export type IntegrationNavItem = {
  id: IntegrationModuleId;
  label: string;
  href: string;
  implemented: boolean;
};

export const INTEGRACOES_NAV = {
  hub: '/admin/configuracoes/integracoes',
  bancos: '/admin/configuracoes/integracoes/bancos',
  ferramentas: '/admin/configuracoes/integracoes/ferramentas',
  email: '/admin/configuracoes/integracoes/ferramentas/email',
  whatsapp: '/admin/configuracoes/integracoes/ferramentas/whatsapp',
  spc: '/admin/configuracoes/integracoes/ferramentas/spc',
  bancosItems: [
    { id: 'asaas', label: 'Asaas', href: '/admin/configuracoes/integracoes/bancos/asaas', implemented: true },
    { id: 'sicoob', label: 'SICOOB', href: '/admin/configuracoes/integracoes/bancos/sicoob', implemented: false },
    { id: 'sicredi', label: 'Sicredi', href: '/admin/configuracoes/integracoes/bancos/sicredi', implemented: false },
    { id: 'bb', label: 'Banco do Brasil', href: '/admin/configuracoes/integracoes/bancos/bb', implemented: false },
    { id: 'caixa', label: 'Caixa', href: '/admin/configuracoes/integracoes/bancos/caixa', implemented: false },
  ] as IntegrationNavItem[],
  emailItems: [
    { id: 'resend', label: 'Resend', href: '/admin/configuracoes/integracoes/ferramentas/email/resend', implemented: true },
    { id: 'smtp', label: 'SMTP', href: '/admin/configuracoes/integracoes/ferramentas/email/smtp', implemented: false },
  ] as IntegrationNavItem[],
  whatsappItems: [
    {
      id: 'comunicachat',
      label: 'ComunicaChat',
      href: '/admin/configuracoes/integracoes/ferramentas/whatsapp/comunicachat',
      implemented: true,
    },
  ] as IntegrationNavItem[],
  spcItems: [
    {
      id: 'spc',
      label: 'SPC Brasil',
      href: '/admin/configuracoes/integracoes/ferramentas/spc',
      implemented: false,
    },
  ] as IntegrationNavItem[],
};

export function isIntegracoesPath(pathname: string): boolean {
  return pathname.startsWith('/admin/configuracoes/integracoes');
}

/** Nó do menu lateral principal (AdminShell). */
export type AdminNavNode = {
  label: string;
  href?: string;
  children?: AdminNavNode[];
};

function toNavNodes(items: IntegrationNavItem[]): AdminNavNode[] {
  return items.map((item) => ({ label: item.label, href: item.href }));
}

/** Subárvore de APIs e integrações para o menu escuro principal. */
export function buildIntegracoesAdminNavTree(): AdminNavNode {
  return {
    label: 'APIs e integrações',
    children: [
      { label: 'Visão geral', href: INTEGRACOES_NAV.hub },
      {
        label: 'Bancos',
        children: [
          { label: 'Todos os bancos', href: INTEGRACOES_NAV.bancos },
          ...toNavNodes(INTEGRACOES_NAV.bancosItems),
        ],
      },
      {
        label: 'Ferramentas',
        children: [
          { label: 'Visão geral', href: INTEGRACOES_NAV.ferramentas },
          {
            label: 'E-mail',
            children: [
              { label: 'Todos os e-mails', href: INTEGRACOES_NAV.email },
              ...toNavNodes(INTEGRACOES_NAV.emailItems),
            ],
          },
          {
            label: 'WhatsApp',
            children: [
              { label: 'Todos os WhatsApp', href: INTEGRACOES_NAV.whatsapp },
              ...toNavNodes(INTEGRACOES_NAV.whatsappItems),
            ],
          },
          ...toNavNodes(INTEGRACOES_NAV.spcItems),
        ],
      },
    ],
  };
}

const INTEGRACOES_HUB_HREFS = new Set([
  INTEGRACOES_NAV.hub,
  INTEGRACOES_NAV.bancos,
  INTEGRACOES_NAV.ferramentas,
  INTEGRACOES_NAV.email,
  INTEGRACOES_NAV.whatsapp,
]);

export function isAdminNavHrefActive(pathname: string, href: string): boolean {
  if (pathname === href) return true;
  if (href === '/admin/configuracoes') return false;
  if (href === '/admin/associados') return false;
  if (href === '/admin/financeiro') return pathname === href;
  if (INTEGRACOES_HUB_HREFS.has(href)) return false;
  return pathname.startsWith(`${href}/`);
}

export function adminNavNodeHasActiveDescendant(node: AdminNavNode, pathname: string): boolean {
  if (node.href && isAdminNavHrefActive(pathname, node.href)) return true;
  return node.children?.some((child) => adminNavNodeHasActiveDescendant(child, pathname)) ?? false;
}

export function collectExpandedAdminNavKeys(
  nodes: AdminNavNode[],
  pathname: string,
  prefix = '',
): string[] {
  const keys: string[] = [];
  for (const node of nodes) {
    const key = prefix ? `${prefix}::${node.label}` : node.label;
    if (node.children?.length && adminNavNodeHasActiveDescendant(node, pathname)) {
      keys.push(key);
      keys.push(...collectExpandedAdminNavKeys(node.children, pathname, key));
    }
  }
  return keys;
}
