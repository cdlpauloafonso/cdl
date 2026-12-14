import { redirect } from 'next/navigation';

/** Legado — redireciona para nova estrutura. */
export default function LegacyApisPage() {
  redirect('/admin/configuracoes/integracoes/bancos/asaas');
}
