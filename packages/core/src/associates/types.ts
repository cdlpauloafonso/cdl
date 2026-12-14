/** Domínio associados — tipos conceituais multi-tenant (Etapa 8). */

export type AssociateStatus =
  | 'prospect'
  | 'negotiation'
  | 'active'
  | 'suspended'
  | 'cancelled';

export type AssociateSource = 'website' | 'admin' | 'import';

export interface TenantScoped {
  tenantId: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
  updatedBy?: string;
  deletedAt?: string | null;
}

export interface AssociateAddress {
  zipCode: string;
  street: string;
  city: string;
  state: string;
  complement?: string;
}

export interface Associate extends TenantScoped {
  id: string;
  status: AssociateStatus;
  source: AssociateSource;
  legalName: string;
  tradeName: string;
  cnpj: string;
  email: string;
  phone: string;
  responsiblePhone?: string;
  responsibleBirthDate?: string;
  employeeCount?: string;
  address: AssociateAddress;
  spcCode?: string;
  categoryId?: string;
  notes?: string;
}

export interface AssociateContact extends TenantScoped {
  id: string;
  associateId: string;
  name: string;
  email?: string;
  phone?: string;
  role?: 'owner' | 'financial' | 'hr' | 'other';
  birthday?: string;
  photoUrl?: string;
}

export interface AssociateCategory extends TenantScoped {
  id: string;
  name: string;
  description?: string;
}

export type PlanPeriodicity = 'monthly' | 'quarterly' | 'yearly';

export interface AssociatePlan extends TenantScoped {
  id: string;
  name: string;
  description: string;
  amountCents: number;
  periodicity: PlanPeriodicity;
  benefits: string[];
  active: boolean;
}

export type MembershipStatus = 'pending' | 'active' | 'paused' | 'cancelled';

export interface Membership extends TenantScoped {
  id: string;
  associateId: string;
  planId: string;
  status: MembershipStatus;
  startedAt: string;
  endedAt?: string | null;
  /** Próxima competência a faturar (YYYY-MM). */
  nextBillingPeriod?: string;
}

export interface AssociateDocument extends TenantScoped {
  id: string;
  associateId: string;
  label: string;
  storagePath: string;
  mimeType?: string;
}

/** Mapeamento status legado Firestore → domínio. */
export function mapLegacyAssociateStatus(
  legacy?: 'ativo' | 'desativado' | 'em_negociacao'
): AssociateStatus {
  switch (legacy) {
    case 'ativo':
      return 'active';
    case 'desativado':
      return 'suspended';
    case 'em_negociacao':
      return 'negotiation';
    default:
      return 'prospect';
  }
}
