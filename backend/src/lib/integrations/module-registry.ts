/** Catálogo de módulos de integração por entidade (tenant). */

export type IntegrationCategory = 'bancos' | 'ferramentas';
export type IntegrationGroup = 'email' | 'whatsapp';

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

export type IntegrationModuleDefinition = {
  id: IntegrationModuleId;
  label: string;
  category: IntegrationCategory;
  group?: IntegrationGroup;
  description: string;
  /** Integração implementada (credenciais + teste). */
  implemented: boolean;
  firestoreDocId: string;
};

export const INTEGRATION_MODULES: IntegrationModuleDefinition[] = [
  {
    id: 'asaas',
    label: 'Asaas',
    category: 'bancos',
    description: 'Pagamentos Pix, boleto e cartão (eventos e mensalidades).',
    implemented: true,
    firestoreDocId: 'asaas',
  },
  {
    id: 'sicoob',
    label: 'SICOOB',
    category: 'bancos',
    description: 'Cobrança de mensalidades via Pix e boleto (conta principal).',
    implemented: true,
    firestoreDocId: 'sicoob',
  },
  {
    id: 'sicredi',
    label: 'Sicredi',
    category: 'bancos',
    description: 'API bancária e conciliação (em desenvolvimento).',
    implemented: false,
    firestoreDocId: 'sicredi',
  },
  {
    id: 'bb',
    label: 'Banco do Brasil',
    category: 'bancos',
    description: 'API BB e CNAB (em desenvolvimento).',
    implemented: false,
    firestoreDocId: 'bb',
  },
  {
    id: 'caixa',
    label: 'Caixa',
    category: 'bancos',
    description: 'API Caixa Econômica (em desenvolvimento).',
    implemented: false,
    firestoreDocId: 'caixa',
  },
  {
    id: 'resend',
    label: 'Resend',
    category: 'ferramentas',
    group: 'email',
    description: 'Envio de e-mails transacionais (certificados, cobrança).',
    implemented: true,
    firestoreDocId: 'resend',
  },
  {
    id: 'smtp',
    label: 'SMTP',
    category: 'ferramentas',
    group: 'email',
    description: 'Servidor SMTP próprio (em desenvolvimento).',
    implemented: false,
    firestoreDocId: 'smtp',
  },
  {
    id: 'comunicachat',
    label: 'ComunicaChat',
    category: 'ferramentas',
    group: 'whatsapp',
    description: 'WhatsApp para cobrança e comunicações (bot QR Code).',
    implemented: true,
    firestoreDocId: 'comunicachat',
  },
  {
    id: 'spc',
    label: 'SPC Brasil',
    category: 'ferramentas',
    description: 'Consulta PF/PJ no balcão (crédito comercial).',
    implemented: false,
    firestoreDocId: 'spc',
  },
];

export function getModuleDefinition(id: string): IntegrationModuleDefinition | undefined {
  return INTEGRATION_MODULES.find((m) => m.id === id);
}
