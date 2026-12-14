'use client';

import Link from 'next/link';
import {
  type AdminNavNode,
  isAdminNavHrefActive,
} from '@/lib/integration-modules-nav';

type AdminNavBranchProps = {
  nodes: AdminNavNode[];
  pathname: string;
  menuKeyPrefix: string;
  expandedMenus: Set<string>;
  onToggle: (menuKey: string) => void;
  depth?: number;
  variant?: 'root' | 'nested';
};

function indentClass(depth: number): string {
  if (depth <= 1) return 'ml-2.5';
  if (depth === 2) return 'ml-5';
  if (depth === 3) return 'ml-7';
  return 'ml-9';
}

function linkClass(pathname: string, href: string, depth: number, nested: boolean): string {
  const active = isAdminNavHrefActive(pathname, href);
  const base = `block rounded-xl border-l-2 py-1.5 text-[13px] transition-colors ${indentClass(depth)} px-2.5`;
  if (active) {
    return `${base} border-transparent bg-white font-medium text-cobalto shadow-[0_1px_3px_rgba(0,0,0,0.08)]`;
  }
  if (nested) {
    return `${base} border-transparent text-neutral-500 hover:bg-white/70 hover:text-neutral-900`;
  }
  return `${base} border-transparent text-neutral-600 hover:bg-white/70 hover:text-neutral-900`;
}

function groupButtonClass(expanded: boolean, depth: number, nested: boolean): string {
  const indent = indentClass(depth);
  const base = `flex w-full items-center justify-between gap-2 rounded-xl border-l-2 py-1.5 text-left text-[13px] transition-colors ${indent} px-2.5`;
  if (expanded) {
    return `${base} border-transparent bg-white/60 font-medium text-neutral-900`;
  }
  if (nested) {
    return `${base} border-transparent font-medium text-neutral-500 hover:bg-white/70 hover:text-neutral-900`;
  }
  return `${base} border-transparent font-medium text-neutral-600 hover:bg-white/70 hover:text-neutral-900`;
}

export function AdminNavBranch({
  nodes,
  pathname,
  menuKeyPrefix,
  expandedMenus,
  onToggle,
  depth = 1,
  variant = 'nested',
}: AdminNavBranchProps) {
  return (
    <div className="space-y-0.5">
      {nodes.map((node) => {
        const menuKey = menuKeyPrefix ? `${menuKeyPrefix}::${node.label}` : node.label;

        if (node.children?.length) {
          const expanded = expandedMenus.has(menuKey);
          return (
            <div key={menuKey}>
              <button
                type="button"
                onClick={() => onToggle(menuKey)}
                className={groupButtonClass(expanded, depth, variant === 'nested')}
                aria-expanded={expanded}
              >
                <span className="min-w-0 flex-1 truncate">{node.label}</span>
                <svg
                  className={`h-3.5 w-3.5 shrink-0 transition-transform ${expanded ? 'rotate-90' : ''}`}
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  aria-hidden
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                </svg>
              </button>
              {expanded && (
                <AdminNavBranch
                  nodes={node.children}
                  pathname={pathname}
                  menuKeyPrefix={menuKey}
                  expandedMenus={expandedMenus}
                  onToggle={onToggle}
                  depth={depth + 1}
                  variant="nested"
                />
              )}
            </div>
          );
        }

        if (!node.href) return null;

        return (
          <Link key={menuKey} href={node.href} className={linkClass(pathname, node.href, depth, variant === 'nested')}>
            {node.label}
          </Link>
        );
      })}
    </div>
  );
}
