/** Documento legado Firestore `associados` + metadados SaaS. */
export type FirestoreAssociadoDoc = {
  id: string;
  tenantId?: string;
  status?: 'ativo' | 'desativado' | 'em_negociacao';
  origem?: 'site' | 'admin';
  nome: string;
  empresa: string;
  razao_social?: string;
  nome_fantasia?: string;
  cnpj: string;
  telefone: string;
  telefone_responsavel?: string;
  data_nascimento_responsavel?: string;
  email: string;
  quantidade_funcionarios?: string;
  cep: string;
  endereco: string;
  cidade: string;
  estado: string;
  plano: string;
  codigo_spc: string;
  aniversariantes?: Array<{ nome: string; data: string; foto?: string }>;
  observacoes?: string;
  created_at?: unknown;
  updated_at?: unknown;
};

export type FirestorePlanoDoc = {
  id: string;
  tenantId?: string;
  nome: string;
  descricao: string;
  preco: string;
  periodicidade: string;
  amountCents?: number;
  periodicity?: 'monthly' | 'quarterly' | 'yearly';
  beneficios: string[];
  ativo: boolean;
  created_at?: unknown;
  updated_at?: unknown;
};
