/**
 * ESLint raiz — configuração unificada planejada (Etapa 13).
 *
 * Hoje:
 *   - frontend: eslint-config-next (npm run lint --prefix frontend)
 *   - backend: sem ESLint dedicado
 *
 * Não executar este arquivo até migração; evita conflito com Next.js.
 */
export default [
  {
    ignores: ['**/node_modules/**', '**/dist/**', '**/.next/**', '**/out/**'],
  },
];
