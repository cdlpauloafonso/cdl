import { getApps } from 'firebase/app';
import { onlyDigitsCnpj } from './brasil-api-cnpj';
import { parseInscriptionWebCountField, parsePositiveInscriptionLimit } from './inscription-limit';
import { normalizeVoucherCodeInput } from './event-vouchers-admin';
import {
  eventRequiresUniqueCpfInscription,
  normalizeInscriptionCpfDigits,
} from './event-registration-fields';
import { initFirebase } from './firebase';
import { getTenantId } from './tenant';
import {
  getFirestore,
  collection,
  getDocs,
  getDoc,
  onSnapshot,
  doc,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  runTransaction,
  writeBatch,
  deleteField,
  query,
  orderBy,
  where,
  limit,
  getCountFromServer,
  getAggregateFromServer,
  count as firestoreCount,
  sum as firestoreSum,
  increment,
  type QueryDocumentSnapshot,
  type DocumentData,
  type UpdateData,
} from 'firebase/firestore';

export function getDb() {
  if (typeof window === 'undefined') throw new Error('Firestore is client-side only');
  initFirebase();
  return getFirestore();
}

/** ISO string a partir de string, Timestamp do Firestore ou { seconds }. */
function isoFromFirestoreDate(v: unknown): string {
  if (v == null || v === '') return new Date().toISOString();
  if (typeof v === 'string') return v;
  if (typeof v === 'object' && v !== null && typeof (v as { toDate?: () => Date }).toDate === 'function') {
    return (v as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof v === 'object' && v !== null && typeof (v as { seconds?: number }).seconds === 'number') {
    return new Date((v as { seconds: number }).seconds * 1000).toISOString();
  }
  return new Date().toISOString();
}

function millisFromFirestore(v: unknown): number {
  if (v == null) return 0;
  if (typeof v === 'string') return new Date(v).getTime() || 0;
  if (typeof v === 'object' && v !== null && typeof (v as { toDate?: () => Date }).toDate === 'function') {
    return (v as { toDate: () => Date }).toDate().getTime();
  }
  if (typeof v === 'object' && v !== null && typeof (v as { seconds?: number }).seconds === 'number') {
    return (v as { seconds: number }).seconds * 1000;
  }
  return 0;
}

/** Como o participante se identifica na inscrição por formulário. */
export type InscriptionDocumentMode = 'cnpj_only' | 'cpf_allowed';

/** Inscrição em evento: link externo ou formulário com campos do cadastro de associados. */
export type CampaignRegistrationConfig =
  | { type: 'external'; url: string }
  | {
      type: 'form';
      fieldKeys: string[];
      /** Obrigatório em novas configurações: CNPJ com validação inicial ou permite CPF sem essa etapa. */
      documentMode?: InscriptionDocumentMode;
      observationText?: string;
      associadosOnly?: boolean;
      /** Máximo de inscrições aceitas pelo site; ausente ou inválido = sem limite. */
      inscriptionLimit?: number;
    };

export type CampaignPaymentProvider = 'manual_pix' | 'asaas';

/** Pagamento na inscrição do evento: PIX manual ou cobrança Asaas. */
export type CampaignPaymentConfig = {
  provider?: CampaignPaymentProvider;
  /** Valor em reais (não associado / padrão). */
  amount?: number;
  /** Valor em reais para CNPJ cadastrado como associado CDL (opcional). */
  amountAssociado?: number;
  /** Descrição na fatura Asaas. */
  description?: string;
  /** PIX manual: imagem (ex.: QR no ImgBB) + código copia e cola. */
  pixImageUrl?: string;
  pixCopyPaste?: string;
  pixObservationText?: string;
};

export type EventVoucherDiscountType = 'percent' | 'fixed';

/** Voucher de desconto configurável por evento (admin). */
export type EventVoucher = {
  id: string;
  /** Código que o participante digita (normalizado em maiúsculas, sem espaços). */
  code: string;
  /** Rótulo interno opcional (ex.: «Parceiro X»). */
  label?: string;
  discountType: EventVoucherDiscountType;
  /** `percent`: 1–100; `fixed`: valor em reais. */
  discountValue: number;
  /** Limite de utilizações; ausente = ilimitado. */
  maxUses?: number;
  /** Contador de utilizações confirmadas (pagamento). */
  usedCount?: number;
  active?: boolean;
  /** Validade inclusive (YYYY-MM-DD). */
  expiresAt?: string;
};

export type Campaign = {
  id?: string;
  createdAt?: string;
  title: string;
  description: string;
  fullDescription?: string;
  image?: string;
  date?: string;
  category?: string;
  highlights?: string[];
  benefits?: string[];
  howToParticipate?: string;
  contact?: string;
  /** Preferencial. Legado: só `registrationUrl`. */
  registrationConfig?: CampaignRegistrationConfig;
  /** @deprecated usar registrationConfig.type === 'external' */
  registrationUrl?: string;
  /** Pagamento PIX opcional (eventos). */
  paymentConfig?: CampaignPaymentConfig;
  /** Vouchers de desconto na inscrição (eventos). */
  vouchers?: EventVoucher[];
  /** @deprecated Ignorado. Limite de vagas: apenas `registrationConfig.inscriptionLimit`. */
  inscriptionWebCount?: number;
  /** Controle manual no admin para ocultar inscrição pública do evento. */
  registrationClosed?: boolean;
  /**
   * Quando `false`, o evento não aparece nas listagens públicas nem na página de detalhe.
   * Ausente ou `true` = publicado (compatível com registros antigos).
   */
  published?: boolean;
  /**
   * Quando `true`, o evento aparece na home do app (/m/…) na área de check-in do inscrito.
   * Requer inscrição por formulário e evento publicado.
   */
  checkInOnApp?: boolean;
  /** @deprecated usar `checkInOnApp` */
  credentialingOnApp?: boolean;
  /** Mensagem do e-mail de certificado (por evento). */
  certificateEmailConfig?: {
    message?: string;
    linkUrl?: string;
    linkLabel?: string;
  };
};

/** Informativos: comunicados e avisos importantes */
export type InformativoLink = { label: string; url: string; type: 'download' | 'external' };

export type Informativo = {
  id?: string;
  createdAt?: string;
  updatedAt?: string;
  titulo: string;
  descricao: string;
  tipo: 'sistema' | 'aviso' | 'manutencao' | 'evento';
  status: 'ativo' | 'inativo' | 'agendado';
  data_publicacao?: string;
  data_expiracao?: string;
  autor?: string;
  links?: InformativoLink[] | null;
};

export async function getInformativos(maxResults = 10): Promise<Informativo[]> {
  const db = getDb();
  const col = collection(db, 'informativos');
  // Só `where` evita índice composto (status + createdAt). Ordenação e limite no cliente.
  const q = query(col, where('status', '==', 'ativo'));
  const snap = await getDocs(q);
  const items = snap.docs.map(
    (docSnap) =>
      ({
        id: docSnap.id,
        ...docSnap.data(),
      }) as Informativo
  );
  items.sort((a, b) => millisFromFirestore(b.createdAt) - millisFromFirestore(a.createdAt));
  return items.slice(0, maxResults);
}

export async function listCampaigns(): Promise<Campaign[]> {
  const db = getDb();
  const col = collection(db, 'campaigns');
  const q = query(col, orderBy('title'));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...(d.data() as any), id: d.id }));
}

export async function getCampaign(id: string): Promise<Campaign | null> {
  const db = getDb();
  const ref = doc(db, 'campaigns', id);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  return { ...(snap.data() as any), id: snap.id };
}

export async function createCampaign(data: Campaign) {
  const db = getDb();
  const col = collection(db, 'campaigns');
  // remove undefined fields to avoid Firestore errors
  const payload: Record<string, any> = { createdAt: data.createdAt ?? new Date().toISOString() };
  Object.entries(data).forEach(([k, v]) => {
    if (v !== undefined) payload[k] = v;
  });
  const ref = await addDoc(col, payload);
  return ref.id;
}

export async function listCampaignsByCreatedAtDesc(): Promise<Campaign[]> {
  const db = getDb();
  const col = collection(db, 'campaigns');
  const snap = await getDocs(col);
  return snap.docs
    .map((d) => ({ ...(d.data() as any), id: d.id }))
    .filter((c) => (c as Campaign).published !== false)
    .sort((a, b) => {
      // Mais recentes primeiro (mesma ideia da lista de notícias por publishedAt).
      const ma = millisFromFirestore(a.createdAt);
      const mb = millisFromFirestore(b.createdAt);
      if (ma !== mb) return mb - ma;
      return (a.title || '').localeCompare(b.title || '', 'pt-BR');
    });
}

export async function updateCampaign(
  id: string,
  data: Partial<Omit<Campaign, 'registrationUrl' | 'registrationConfig' | 'paymentConfig' | 'vouchers'>> & {
    registrationUrl?: string | null;
    registrationConfig?: CampaignRegistrationConfig | null;
    paymentConfig?: CampaignPaymentConfig | null;
    vouchers?: EventVoucher[] | null;
  }
) {
  const db = getDb();
  const ref = doc(db, 'campaigns', id);
  const payload: Record<string, any> = {};
  Object.entries(data as Record<string, any>).forEach(([k, v]) => {
    if (v === undefined) return;
    if (
      v === null &&
      (k === 'registrationConfig' || k === 'registrationUrl' || k === 'paymentConfig' || k === 'vouchers')
    ) {
      payload[k] = deleteField();
      return;
    }
    if (k === 'registrationUrl' && v === '') {
      payload[k] = deleteField();
    } else {
      payload[k] = v;
    }
  });
  await updateDoc(ref, payload as any);
}

/** Inscrição em `campaigns/{campaignId}/inscricoes/{docId}` (o id do evento é o caminho). */
export type EventInscriptionPaymentStatus = 'pending' | 'paid' | 'gratis' | 'cancelled' | 'expired';

export type EventInscriptionRecord = {
  createdAt: string;
  /** Valores preenchidos (chaves = ids dos campos configurados). */
  fields: Record<string, string>;
  /** ISO — preenchido no credenciamento (check-in) do participante. */
  credentialedAt?: string | null;
  /** ISO — certificado enviado por e-mail (admin). */
  certificateEmailSentAt?: string | null;
  certificateEmailLastError?: string | null;
  paymentStatus?: EventInscriptionPaymentStatus;
  paymentProvider?: CampaignPaymentProvider;
  /** Valor efetivamente cobrado (Asaas), em reais. */
  paymentAmountApplied?: number;
  /** Tarifa aplicada na cobrança. */
  paymentAmountTier?: 'normal' | 'associado';
  voucherCode?: string;
  voucherId?: string;
  asaasPaymentId?: string;
  asaasInvoiceUrl?: string;
  asaasCustomerId?: string;
};

/** Limite atingido (UI e transação). */
export const INSCRIPTION_LIMIT_REACHED_ERROR = 'INSCRIPTION_LIMIT_REACHED';

export const CPF_ALREADY_REGISTERED_ERROR = 'CPF_ALREADY_REGISTERED';

export function isCpfAlreadyRegisteredError(err: unknown): boolean {
  if (err instanceof Error && err.message === CPF_ALREADY_REGISTERED_ERROR) return true;
  const s = err instanceof Error ? err.message : String(err);
  return s.includes(CPF_ALREADY_REGISTERED_ERROR);
}

/** Inscrição encerrada pelo admin (`registrationClosed`). */
export const REGISTRATION_CLOSED_ERROR = 'REGISTRATION_CLOSED';

/** Erro de transação / permissão ao incrementar contador (mensagem pode vir encapsulada pelo SDK). */
export function isInscriptionLimitReachedError(err: unknown): boolean {
  if (err instanceof Error && err.message === INSCRIPTION_LIMIT_REACHED_ERROR) return true;
  const s = err instanceof Error ? err.message : String(err);
  if (s.includes(INSCRIPTION_LIMIT_REACHED_ERROR)) return true;
  return false;
}

export function isRegistrationClosedError(err: unknown): boolean {
  if (err instanceof Error && err.message === REGISTRATION_CLOSED_ERROR) return true;
  const s = err instanceof Error ? err.message : String(err);
  if (s.includes(REGISTRATION_CLOSED_ERROR)) return true;
  return false;
}

export const INSCRIPTION_PERMISSION_DENIED_ERROR = 'INSCRIPTION_PERMISSION_DENIED';

export function isFirestorePermissionDenied(err: unknown): boolean {
  if (err instanceof Error && err.message === INSCRIPTION_PERMISSION_DENIED_ERROR) return true;
  if (typeof err === 'object' && err !== null && 'code' in err) {
    return String((err as { code?: unknown }).code) === 'permission-denied';
  }
  const s = err instanceof Error ? err.message : String(err);
  return s.includes('permission-denied') || s.includes('Missing or insufficient permissions');
}

async function createEventInscriptionViaApi(
  campaignId: string,
  fields: Record<string, string>,
  options?: {
    voucherCode?: string;
    allowUnpublished?: boolean;
  },
): Promise<string> {
  const { getApiBaseUrl, isApiConfiguredForClient } = await import('@/lib/api-base');
  if (!isApiConfiguredForClient()) {
    throw new Error('INSCRIPTION_PERMISSION_DENIED');
  }
  const base = getApiBaseUrl();
  let res: Response;
  try {
    res = await fetch(`${base}/api/public/event-inscription`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        campaignId,
        fields,
        voucherCode: options?.voucherCode,
        allowUnpublished: options?.allowUnpublished,
      }),
    });
  } catch {
    throw new Error('INSCRIPTION_PERMISSION_DENIED');
  }
  const data = (await res.json().catch(() => ({}))) as { inscriptionId?: string; error?: string };
  if (!res.ok) {
    const err = data.error ?? `Erro ${res.status}`;
    throw new Error(err);
  }
  if (!data.inscriptionId) throw new Error('Resposta inválida do servidor.');
  return data.inscriptionId;
}

export async function createEventInscription(
  campaignId: string,
  fields: Record<string, string>,
  options?: {
    paymentStatus?: EventInscriptionPaymentStatus;
    paymentProvider?: CampaignPaymentProvider;
    voucherCode?: string;
    /** Admin testando evento em rascunho (published === false). */
    allowUnpublished?: boolean;
  }
): Promise<string> {
  const { isApiConfiguredForClient } = await import('@/lib/api-base');
  if (isApiConfiguredForClient()) {
    return createEventInscriptionViaApi(campaignId, fields, {
      voucherCode: options?.voucherCode,
      allowUnpublished: options?.allowUnpublished,
    });
  }

  const db = getDb();
  const campaignRef = doc(db, 'campaigns', campaignId);
  const inscricoesCol = collection(db, 'campaigns', campaignId, 'inscricoes');

  const campSnap = await getDoc(campaignRef);
  if (!campSnap.exists()) {
    throw new Error('CAMPAIGN_NOT_FOUND');
  }
  const camp = campSnap.data() as Campaign;
  const allowUnpublished = Boolean(options?.allowUnpublished);
  if (camp.published === false && !allowUnpublished) {
    throw new Error('CAMPAIGN_NOT_PUBLISHED');
  }
  if (camp.registrationClosed === true) {
    throw new Error(REGISTRATION_CLOSED_ERROR);
  }
  const cfg = camp.registrationConfig;
  const limit = cfg?.type === 'form' ? parsePositiveInscriptionLimit(cfg.inscriptionLimit) : null;
  const actualCount = limit != null ? await countEventInscriptions(campaignId) : 0;

  if (!allowUnpublished && limit != null && actualCount >= limit) {
    throw new Error(INSCRIPTION_LIMIT_REACHED_ERROR);
  }

  const voucherCode = options?.voucherCode?.trim();
  const newInscRef = doc(inscricoesCol);
  const createdAt = new Date().toISOString();
  const record: EventInscriptionRecord = {
    createdAt,
    fields,
    ...(options?.paymentStatus ? { paymentStatus: options.paymentStatus } : {}),
    ...(options?.paymentProvider ? { paymentProvider: options.paymentProvider } : {}),
    ...(voucherCode ? { voucherCode: normalizeVoucherCodeInput(voucherCode) } : {}),
  };

  const enforceUniqueCpf = eventRequiresUniqueCpfInscription(camp);
  const cpfDigits = enforceUniqueCpf ? normalizeInscriptionCpfDigits(fields) : null;

  if (cpfDigits) {
    await clearOrphanCpfIndexIfNeeded(campaignId, cpfDigits);
  }

  try {
    if (cpfDigits) {
      const cpfRef = doc(db, 'campaigns', campaignId, 'inscricoesByCpf', cpfDigits);
      await runTransaction(db, async (tx) => {
        const cpfSnap = await tx.get(cpfRef);
        if (cpfSnap.exists()) {
          throw new Error(CPF_ALREADY_REGISTERED_ERROR);
        }
        tx.set(cpfRef, { inscriptionId: newInscRef.id, createdAt });
        tx.set(newInscRef, record);
      });
    } else {
      await setDoc(newInscRef, record);
    }
  } catch (err) {
    if (err instanceof Error && err.message === CPF_ALREADY_REGISTERED_ERROR) {
      throw err;
    }
    if (isFirestorePermissionDenied(err)) {
      throw new Error('INSCRIPTION_PERMISSION_DENIED');
    }
    throw err;
  }

  return newInscRef.id;
}

/** Localiza inscrição pelo CPF (índice `inscricoesByCpf` ou busca nos campos). */
export async function getEventInscriptionByCpf(
  campaignId: string,
  cpfRaw: string,
): Promise<(EventInscriptionRecord & { id: string }) | null> {
  const digits = cpfRaw.replace(/\D/g, '').slice(0, 11);
  if (digits.length !== 11) return null;

  const db = getDb();
  const cpfRef = doc(db, 'campaigns', campaignId, 'inscricoesByCpf', digits);
  const cpfSnap = await getDoc(cpfRef);
  if (cpfSnap.exists()) {
    const inscriptionId = (cpfSnap.data() as { inscriptionId?: string }).inscriptionId;
    if (typeof inscriptionId === 'string' && inscriptionId.trim()) {
      return getEventInscription(campaignId, inscriptionId.trim());
    }
  }

  const list = await listEventInscriptions(campaignId);
  return list.find((row) => normalizeInscriptionCpfDigits(row.fields ?? {}) === digits) ?? null;
}

/** Verifica se o CPF já possui inscrição neste evento (quando a opção CPF está ativa). */
export async function isCpfAlreadyRegisteredForEvent(
  campaignId: string,
  cpfRaw: string,
): Promise<boolean> {
  const digits = cpfRaw.replace(/\D/g, '').slice(0, 11);
  if (digits.length !== 11) return false;
  const db = getDb();
  const cpfRef = doc(db, 'campaigns', campaignId, 'inscricoesByCpf', digits);
  const snap = await getDoc(cpfRef);
  return snap.exists();
}

/** Uma inscrição do evento (credenciamento / retomar pagamento). */
export async function getEventInscription(
  campaignId: string,
  inscriptionId: string,
): Promise<(EventInscriptionRecord & { id: string }) | null> {
  const db = getDb();
  const ref = doc(db, 'campaigns', campaignId, 'inscricoes', inscriptionId);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  return { id: snap.id, ...(snap.data() as EventInscriptionRecord) };
}

/** Lista inscrições de um evento (painel admin / relatórios). */
export async function listEventInscriptions(campaignId: string): Promise<(EventInscriptionRecord & { id: string })[]> {
  const db = getDb();
  const col = collection(db, 'campaigns', campaignId, 'inscricoes');
  const q = query(col, orderBy('createdAt', 'desc'));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as EventInscriptionRecord) }));
}

/** Atualização em tempo real (ex.: webhook Asaas grava paymentStatus no Firestore). */
/** Listener em uma inscrição (checkout aguardando pagamento Asaas). */
export function subscribeEventInscription(
  campaignId: string,
  inscriptionId: string,
  onData: (row: (EventInscriptionRecord & { id: string }) | null) => void,
  onError?: (error: Error) => void,
): () => void {
  const db = getDb();
  const ref = doc(db, 'campaigns', campaignId, 'inscricoes', inscriptionId);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData({ id: snap.id, ...(snap.data() as EventInscriptionRecord) });
    },
    (err) => {
      onError?.(err instanceof Error ? err : new Error(String(err)));
    },
  );
}

export function subscribeEventInscriptions(
  campaignId: string,
  onData: (rows: (EventInscriptionRecord & { id: string })[]) => void,
  onError?: (error: Error) => void,
): () => void {
  const db = getDb();
  const col = collection(db, 'campaigns', campaignId, 'inscricoes');
  const q = query(col, orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...(d.data() as EventInscriptionRecord) })));
    },
    (err) => {
      onError?.(err instanceof Error ? err : new Error(String(err)));
    },
  );
}

export async function updateEventInscriptionPaymentStatus(
  campaignId: string,
  inscriptionId: string,
  status: EventInscriptionPaymentStatus
): Promise<void> {
  const db = getDb();
  const ref = doc(db, 'campaigns', campaignId, 'inscricoes', inscriptionId);
  await updateDoc(ref, { paymentStatus: status });
}

/** Marca ou remove credenciamento (check-in) de um inscrito. */
export async function setEventInscriptionCredentialed(
  campaignId: string,
  inscriptionId: string,
  credentialed: boolean,
): Promise<void> {
  const db = getDb();
  const ref = doc(db, 'campaigns', campaignId, 'inscricoes', inscriptionId);
  await updateDoc(ref, {
    credentialedAt: credentialed ? new Date().toISOString() : deleteField(),
  });
}

const CREDENTIALING_SECRET_DOC_ID = 'credentialing';

/** Token do link público de credenciamento (somente admin lê/grava). */
export async function getCredentialingAccessToken(campaignId: string): Promise<string | null> {
  const db = getDb();
  const ref = doc(db, 'campaigns', campaignId, 'adminSecrets', CREDENTIALING_SECRET_DOC_ID);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  const token = (snap.data() as { accessToken?: string }).accessToken;
  return typeof token === 'string' && token.trim() ? token.trim() : null;
}

export async function ensureCredentialingAccessToken(campaignId: string): Promise<string> {
  const existing = await getCredentialingAccessToken(campaignId);
  if (existing) return existing;
  const { generateCredentialingAccessToken } = await import('@/lib/event-credentialing-access');
  const token = generateCredentialingAccessToken();
  const db = getDb();
  const ref = doc(db, 'campaigns', campaignId, 'adminSecrets', CREDENTIALING_SECRET_DOC_ID);
  await setDoc(ref, { accessToken: token, createdAt: new Date().toISOString() });
  return token;
}

export async function regenerateCredentialingAccessToken(campaignId: string): Promise<string> {
  const { generateCredentialingAccessToken } = await import('@/lib/event-credentialing-access');
  const token = generateCredentialingAccessToken();
  const db = getDb();
  const ref = doc(db, 'campaigns', campaignId, 'adminSecrets', CREDENTIALING_SECRET_DOC_ID);
  await setDoc(ref, { accessToken: token, createdAt: new Date().toISOString() });
  return token;
}

export async function updateEventInscriptionFields(
  campaignId: string,
  inscriptionId: string,
  fields: Record<string, string>
): Promise<void> {
  const db = getDb();
  const ref = doc(db, 'campaigns', campaignId, 'inscricoes', inscriptionId);
  await updateDoc(ref, { fields });
}

export async function deleteEventInscription(campaignId: string, inscriptionId: string): Promise<void> {
  const db = getDb();
  const ref = doc(db, 'campaigns', campaignId, 'inscricoes', inscriptionId);
  const snap = await getDoc(ref);
  const cpfDigits = snap.exists()
    ? normalizeInscriptionCpfDigits((snap.data() as EventInscriptionRecord).fields ?? {})
    : null;
  const batch = writeBatch(db);
  batch.delete(ref);
  if (cpfDigits) {
    batch.delete(doc(db, 'campaigns', campaignId, 'inscricoesByCpf', cpfDigits));
  }
  await batch.commit();
  try {
    await syncCampaignInscriptionWebCount(campaignId);
  } catch {
    /* admin sync opcional */
  }
}

/**
 * Limite esgotado.
 *
 * Usa o campo `inscriptionWebCount` (mantido sincronizado pela API a cada inscrição),
 * que já vem no documento da campanha — custo zero de leitura. Evita a query de
 * agregação (`getCountFromServer` → runAggregationQuery), que consome cota do Firestore
 * em cada visualização pública e pode causar `resource-exhausted`/"Quota exceeded".
 *
 * A contagem real continua autoritativa no backend (Admin SDK) ao criar a inscrição.
 */
export async function isInscriptionSoldOutForCampaign(
  _campaignId: string,
  camp: Pick<Campaign, 'registrationConfig' | 'inscriptionWebCount'>,
): Promise<boolean> {
  const limit =
    camp.registrationConfig?.type === 'form'
      ? parsePositiveInscriptionLimit(camp.registrationConfig.inscriptionLimit)
      : null;
  if (limit == null) return false;
  const known = parseInscriptionWebCountField(camp.inscriptionWebCount);
  return known >= limit;
}

export async function countEventInscriptions(campaignId: string): Promise<number> {
  const db = getDb();
  const col = collection(db, 'campaigns', campaignId, 'inscricoes');
  const snap = await getCountFromServer(col);
  return snap.data().count;
}

/**
 * Alinha `inscriptionWebCount` no documento da campanha com a contagem real em `inscricoes`.
 * Necessário após limpar inscrições de teste se as regras Firestore no Firebase ainda forem antigas
 * (bloqueiam create quando inscriptionWebCount >= limite).
 */
export async function syncCampaignInscriptionWebCount(campaignId: string): Promise<number> {
  const db = getDb();
  const count = await countEventInscriptions(campaignId);
  await updateDoc(doc(db, 'campaigns', campaignId), { inscriptionWebCount: count });
  return count;
}

/** Remove índice CPF sem inscrição correspondente (órfão após exclusão incompleta). */
async function clearOrphanCpfIndexIfNeeded(campaignId: string, cpfDigits: string): Promise<void> {
  const db = getDb();
  const cpfRef = doc(db, 'campaigns', campaignId, 'inscricoesByCpf', cpfDigits);
  const cpfSnap = await getDoc(cpfRef);
  if (!cpfSnap.exists()) return;

  const inscriptionId = String(cpfSnap.data()?.inscriptionId ?? '').trim();
  if (!inscriptionId) {
    try {
      await deleteDoc(cpfRef);
    } catch {
      /* ignore */
    }
    return;
  }

  const inscRef = doc(db, 'campaigns', campaignId, 'inscricoes', inscriptionId);
  const inscSnap = await getDoc(inscRef);
  if (!inscSnap.exists()) {
    try {
      await deleteDoc(cpfRef);
    } catch {
      /* ignore */
    }
  }
}

export async function setCampaign(id: string, data: Campaign) {
  const db = getDb();
  const ref = doc(db, 'campaigns', id);
  const payload: Record<string, any> = {};
  Object.entries(data).forEach(([k, v]) => {
    if (v !== undefined) payload[k] = v;
  });
  await setDoc(ref, payload as any);
}

export async function deleteCampaignById(id: string) {
  const db = getDb();
  const ref = doc(db, 'campaigns', id);
  await deleteDoc(ref);
}

// ---- News (Firestore) ----
export type NewsLink = { label: string; url: string; type: 'download' | 'external' };

export type NewsItemFirestore = {
  id?: string;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  image: string | null;
  links: NewsLink[] | null;
  published: boolean;
  publishedAt: string;
  createdAt?: string;
  /** Contagem de aberturas da página da notícia no site (incremento público +1). */
  viewCount?: number;
};

function newsToPayload(data: Partial<NewsItemFirestore>): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  // `viewCount` é só via incremento público — nunca gravar pelo formulário admin.
  const keys: (keyof NewsItemFirestore)[] = [
    'title',
    'slug',
    'excerpt',
    'content',
    'image',
    'links',
    'published',
    'publishedAt',
    'createdAt',
  ];
  keys.forEach((k) => {
    const v = data[k];
    if (v !== undefined) payload[k] = v;
  });
  return payload;
}

function parseNewsViewCount(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.max(0, Math.floor(v));
  return 0;
}

export async function listNews(onlyPublished: boolean, limitCount: number = 100): Promise<NewsItemFirestore[]> {
  const db = getDb();
  const col = collection(db, 'news');
  // Com `published`: só `where` evita índice composto (published + publishedAt). Ordenação no cliente.
  const q = onlyPublished
    ? query(col, where('published', '==', true))
    : query(col, orderBy('publishedAt', 'desc'), limit(limitCount));
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      title: data.title ?? '',
      slug: data.slug ?? '',
      excerpt: data.excerpt ?? '',
      content: data.content ?? '',
      image: data.image ?? null,
      links: data.links ?? null,
      published: data.published ?? false,
      publishedAt: isoFromFirestoreDate(data.publishedAt),
      createdAt: isoFromFirestoreDate(data.createdAt ?? data.publishedAt),
      viewCount: parseNewsViewCount(data.viewCount),
    };
  });
  if (onlyPublished) {
    items.sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());
    return items.slice(0, limitCount);
  }
  return items;
}

/**
 * Contagem + soma de views para o dashboard admin.
 * Usa agregação (~1 leitura faturável) em vez de baixar N documentos.
 */
export async function getNewsDashboardStats(): Promise<{ count: number; totalViews: number }> {
  const db = getDb();
  const col = collection(db, 'news');
  try {
    const snap = await getAggregateFromServer(col, {
      countOfDocs: firestoreCount(),
      totalViews: firestoreSum('viewCount'),
    });
    const data = snap.data();
    return {
      count: Number(data.countOfDocs ?? 0),
      totalViews: Number(data.totalViews ?? 0),
    };
  } catch {
    // Fallback: amostra pequena se agregação falhar (índice/campo ausente).
    const sample = await listNews(false, 40);
    return {
      count: sample.length,
      totalViews: sample.reduce((acc, n) => acc + (n.viewCount ?? 0), 0),
    };
  }
}

/** Top notícias por `viewCount` (índice de campo único automático; docs sem o campo ficam de fora). */
export async function listTopNewsByViews(
  max = 5,
): Promise<{ id: string; title: string; viewCount: number; published: boolean }[]> {
  const db = getDb();
  const q = query(collection(db, 'news'), orderBy('viewCount', 'desc'), limit(max));
  const snap = await getDocs(q);
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      title: data.title ?? '',
      viewCount: parseNewsViewCount(data.viewCount),
      published: data.published !== false,
    };
  });
}

export async function getNewsById(id: string): Promise<NewsItemFirestore | null> {
  const db = getDb();
  const ref = doc(db, 'news', id);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  const data = snap.data();
  return {
    id: snap.id,
    title: data.title ?? '',
    slug: data.slug ?? '',
    excerpt: data.excerpt ?? '',
    content: data.content ?? '',
    image: data.image ?? null,
    links: data.links ?? null,
    published: data.published ?? false,
    publishedAt: data.publishedAt ?? new Date().toISOString(),
    createdAt: data.createdAt ?? new Date().toISOString(),
    viewCount: parseNewsViewCount(data.viewCount),
  };
}

export async function getNewsBySlug(slug: string): Promise<NewsItemFirestore | null> {
  const db = getDb();
  const col = collection(db, 'news');
  const q = query(col, where('slug', '==', slug), where('published', '==', true), limit(1));
  const snap = await getDocs(q);
  if (snap.empty) return null;
  const d = snap.docs[0];
  const data = d.data();
  return {
    id: d.id,
    title: data.title ?? '',
    slug: data.slug ?? '',
    excerpt: data.excerpt ?? '',
    content: data.content ?? '',
    image: data.image ?? null,
    links: data.links ?? null,
    published: data.published ?? false,
    publishedAt: data.publishedAt ?? new Date().toISOString(),
    createdAt: data.createdAt ?? new Date().toISOString(),
    viewCount: parseNewsViewCount(data.viewCount),
  };
}

export async function createNews(data: NewsItemFirestore): Promise<string> {
  const db = getDb();
  const col = collection(db, 'news');
  const createdAt = new Date().toISOString();
  const payload = { ...newsToPayload(data), createdAt, viewCount: 0 };
  const ref = await addDoc(col, payload);
  return ref.id;
}

export async function updateNews(id: string, data: Partial<NewsItemFirestore>): Promise<void> {
  const db = getDb();
  const ref = doc(db, 'news', id);
  await updateDoc(ref, newsToPayload(data) as Record<string, unknown>);
}

export async function deleteNews(id: string): Promise<void> {
  const db = getDb();
  const ref = doc(db, 'news', id);
  await deleteDoc(ref);
}

/** Incrementa visualizações ao abrir a página pública da notícia (publicado). */
export async function incrementNewsViewCount(id: string): Promise<void> {
  const db = getDb();
  const ref = doc(db, 'news', id);
  await updateDoc(ref, { viewCount: increment(1) });
}

// ---- Histórias (Firestore) — mesmo esquema que notícias, coleção `historias` ----

export type HistoriaItemFirestore = NewsItemFirestore;

function historiaToPayload(data: Partial<HistoriaItemFirestore>): Record<string, unknown> {
  return newsToPayload(data);
}

export async function listHistorias(onlyPublished: boolean, limitCount: number = 100): Promise<HistoriaItemFirestore[]> {
  const db = getDb();
  const col = collection(db, 'historias');
  const q = onlyPublished
    ? query(col, where('published', '==', true))
    : query(col, orderBy('publishedAt', 'desc'), limit(limitCount));
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      title: data.title ?? '',
      slug: data.slug ?? '',
      excerpt: data.excerpt ?? '',
      content: data.content ?? '',
      image: data.image ?? null,
      links: data.links ?? null,
      published: data.published ?? false,
      publishedAt: isoFromFirestoreDate(data.publishedAt),
      createdAt: isoFromFirestoreDate(data.createdAt ?? data.publishedAt),
      viewCount: parseNewsViewCount(data.viewCount),
    };
  });
  if (onlyPublished) {
    items.sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());
    return items.slice(0, limitCount);
  }
  return items;
}

export async function getHistoriaById(id: string): Promise<HistoriaItemFirestore | null> {
  const db = getDb();
  const ref = doc(db, 'historias', id);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  const data = snap.data();
  return {
    id: snap.id,
    title: data.title ?? '',
    slug: data.slug ?? '',
    excerpt: data.excerpt ?? '',
    content: data.content ?? '',
    image: data.image ?? null,
    links: data.links ?? null,
    published: data.published ?? false,
    publishedAt: data.publishedAt ?? new Date().toISOString(),
    createdAt: data.createdAt ?? new Date().toISOString(),
    viewCount: parseNewsViewCount(data.viewCount),
  };
}

export async function getHistoriaBySlug(slug: string): Promise<HistoriaItemFirestore | null> {
  const db = getDb();
  const col = collection(db, 'historias');
  const q = query(col, where('slug', '==', slug), where('published', '==', true), limit(1));
  const snap = await getDocs(q);
  if (snap.empty) return null;
  const d = snap.docs[0];
  const data = d.data();
  return {
    id: d.id,
    title: data.title ?? '',
    slug: data.slug ?? '',
    excerpt: data.excerpt ?? '',
    content: data.content ?? '',
    image: data.image ?? null,
    links: data.links ?? null,
    published: data.published ?? false,
    publishedAt: data.publishedAt ?? new Date().toISOString(),
    createdAt: data.createdAt ?? new Date().toISOString(),
    viewCount: parseNewsViewCount(data.viewCount),
  };
}

export async function createHistoria(data: HistoriaItemFirestore): Promise<string> {
  const db = getDb();
  const col = collection(db, 'historias');
  const createdAt = new Date().toISOString();
  const payload = { ...historiaToPayload(data), createdAt, viewCount: 0 };
  const ref = await addDoc(col, payload);
  return ref.id;
}

export async function updateHistoria(id: string, data: Partial<HistoriaItemFirestore>): Promise<void> {
  const db = getDb();
  const ref = doc(db, 'historias', id);
  await updateDoc(ref, historiaToPayload(data) as Record<string, unknown>);
}

export async function deleteHistoria(id: string): Promise<void> {
  const db = getDb();
  const ref = doc(db, 'historias', id);
  await deleteDoc(ref);
}

export async function incrementHistoriaViewCount(id: string): Promise<void> {
  const db = getDb();
  const ref = doc(db, 'historias', id);
  await updateDoc(ref, { viewCount: increment(1) });
}

// ---- Carousel / Hero slides (Firestore) ----
export type CarouselButton = { text: string; href: string };

export type CarouselSlide = {
  id?: string;
  title: string;
  description: string;
  photo: string | null;
  photoLink?: string | null;
  buttons: CarouselButton[];
  order: number;
  /** true = visível no site; false = oculto/desabilitado */
  enabled?: boolean;
};

export async function listCarouselSlides(): Promise<CarouselSlide[]> {
  const db = getDb();
  const col = collection(db, 'carousel');
  const q = query(col, orderBy('order', 'asc'));
  const snap = await getDocs(q);
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      title: data.title ?? '',
      description: data.description ?? '',
      photo: data.photo ?? null,
      photoLink: data.photoLink ?? null,
      buttons: Array.isArray(data.buttons) ? data.buttons : [],
      order: data.order ?? 0,
      enabled: data.enabled !== false,
    };
  });
}

/** Lista do admin: ativos primeiro (por ordem), desativados no final (por ordem). */
export function sortCarouselSlidesAdminList(slides: CarouselSlide[]): CarouselSlide[] {
  return [...slides].sort((a, b) => {
    const aOn = a.enabled !== false;
    const bOn = b.enabled !== false;
    if (aOn !== bOn) return aOn ? -1 : 1;
    return (a.order ?? 0) - (b.order ?? 0);
  });
}

export async function getCarouselSlide(id: string): Promise<CarouselSlide | null> {
  const db = getDb();
  const ref = doc(db, 'carousel', id);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  const data = snap.data();
  return {
    id: snap.id,
    title: data?.title ?? '',
    description: data?.description ?? '',
    photo: data?.photo ?? null,
    photoLink: data?.photoLink ?? null,
    buttons: Array.isArray(data?.buttons) ? data.buttons : [],
    order: data?.order ?? 0,
    enabled: data?.enabled !== false,
  };
}

export async function createCarouselSlide(data: Omit<CarouselSlide, 'id'>): Promise<string> {
  const db = getDb();
  const col = collection(db, 'carousel');
  const snap = await getDocs(col);
  const batch = writeBatch(db);
  for (const d of snap.docs) {
    const cur = typeof d.data().order === 'number' ? d.data().order : 0;
    batch.update(d.ref, { order: cur + 1 });
  }
  const newRef = doc(col);
  batch.set(newRef, {
    title: data.title,
    description: data.description,
    photo: data.photo ?? null,
    photoLink: data.photoLink ?? null,
    buttons: data.buttons ?? [],
    order: 0,
    enabled: data.enabled !== false,
  });
  await batch.commit();
  return newRef.id;
}

export async function updateCarouselSlide(id: string, data: Partial<CarouselSlide>): Promise<void> {
  const db = getDb();
  const ref = doc(db, 'carousel', id);
  const payload: Record<string, unknown> = {};
  if (data.title !== undefined) payload.title = data.title;
  if (data.description !== undefined) payload.description = data.description;
  if (data.photo !== undefined) payload.photo = data.photo;
  if (data.photoLink !== undefined) payload.photoLink = data.photoLink;
  if (data.buttons !== undefined) payload.buttons = data.buttons;
  if (data.order !== undefined) payload.order = data.order;
  if (data.enabled !== undefined) payload.enabled = data.enabled;
  await updateDoc(ref, payload);
}

export async function deleteCarouselSlide(id: string): Promise<void> {
  const db = getDb();
  const ref = doc(db, 'carousel', id);
  await deleteDoc(ref);
}

// ---- Certificado Digital (Firestore: single doc) ----
const CERTIFICADO_DOC_ID = 'page';

export type CertificadoDigitalItem = {
  title: string;
  description: string;
  photo: string | null;
  section1Title: string;
  section1Content: string;
  section2Title: string;
  section2Content: string;
  section3Title: string;
  section3Content: string;
};

export async function getCertificadoDigital(): Promise<CertificadoDigitalItem> {
  const db = getDb();
  const ref = doc(db, 'certificadoDigital', CERTIFICADO_DOC_ID);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    return {
      title: '',
      description: '',
      photo: null,
      section1Title: '',
      section1Content: '',
      section2Title: '',
      section2Content: '',
      section3Title: '',
      section3Content: '',
    };
  }
  const data = snap.data();
  return {
    title: data?.title ?? '',
    description: data?.description ?? '',
    photo: data?.photo ?? null,
    section1Title: data?.section1Title ?? '',
    section1Content: data?.section1Content ?? '',
    section2Title: data?.section2Title ?? '',
    section2Content: data?.section2Content ?? '',
    section3Title: data?.section3Title ?? '',
    section3Content: data?.section3Content ?? '',
  };
}

export async function setCertificadoDigital(data: CertificadoDigitalItem): Promise<void> {
  const db = getDb();
  const ref = doc(db, 'certificadoDigital', CERTIFICADO_DOC_ID);
  await setDoc(ref, {
    title: data.title,
    description: data.description,
    photo: data.photo ?? null,
    section1Title: data.section1Title,
    section1Content: data.section1Content,
    section2Title: data.section2Title,
    section2Content: data.section2Content,
    section3Title: data.section3Title,
    section3Content: data.section3Content,
  });
}

// ---- Benefícios Associados (Firestore: single doc) ----
const BENEFICIOS_DOC_ID = 'page';

export type BeneficiosAssociadosItem = {
  title: string;
  description: string;
  photo: string | null;
};

export async function getBeneficiosAssociados(): Promise<BeneficiosAssociadosItem> {
  const db = getDb();
  const ref = doc(db, 'beneficiosAssociados', BENEFICIOS_DOC_ID);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    return {
      title: '',
      description: '',
      photo: null,
    };
  }
  const raw = snap.data();
  return {
    title: typeof raw.title === 'string' ? raw.title : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    photo: raw.photo != null && raw.photo !== '' ? String(raw.photo) : null,
  };
}

export async function setBeneficiosAssociados(data: BeneficiosAssociadosItem): Promise<void> {
  const db = getDb();
  const ref = doc(db, 'beneficiosAssociados', BENEFICIOS_DOC_ID);
  await setDoc(ref, {
    title: data.title,
    description: data.description,
    photo: data.photo ?? null,
  });
}

// ---- Benefícios — Parceiros e Convênios (coleção ordenada) ----
const BENEFICIOS_PARCEIROS_COLLECTION = 'beneficiosParceiros';

export type BeneficioParceiro = {
  id: string;
  name: string;
  description: string;
  /** Texto longo (condições, observações); pode ficar vazio. */
  details: string;
  photo: string | null;
  order: number;
  createdAt?: string;
  /** false = não aparece no site público. Ausente no Firestore = ativo. */
  active: boolean;
};

/** Lista inicial equivalente ao mock antigo do site (sem fotos). */
const BENEFICIOS_PARCEIROS_SEED: Omit<BeneficioParceiro, 'id' | 'createdAt'>[] = [
  { name: 'Unirios', description: 'Convênio especial para associados', details: '', photo: null, order: 0, active: true },
  {
    name: 'Colégio Sete',
    description: 'Descontos de 20% a 30% dependendo do curso',
    details: '',
    photo: null,
    order: 1,
    active: true,
  },
  { name: 'Stone', description: 'Condições especiais para associados', details: '', photo: null, order: 2, active: true },
  { name: 'Sicoob', description: 'Taxas diferenciadas para associados', details: '', photo: null, order: 3, active: true },
  {
    name: 'CNA',
    description: '50% de desconto para funcionários, filhos e cônjuges dos proprietários',
    details: '',
    photo: null,
    order: 4,
    active: true,
  },
  {
    name: 'Paulo Afonso TEM',
    description: 'Benefícios exclusivos para associados',
    details: '',
    photo: null,
    order: 5,
    active: true,
  },
  { name: '7ELLOS', description: 'Condições especiais para associados', details: '', photo: null, order: 6, active: true },
  {
    name: 'Laboratório Estrela',
    description: 'Convênio especial para associados',
    details: '',
    photo: null,
    order: 7,
    active: true,
  },
  { name: 'Auto Escola PA', description: 'Desconto para funcionários', details: '', photo: null, order: 8, active: true },
  {
    name: 'Rocha Menezes Advocacia',
    description: 'Convênio exclusivo para associados',
    details: '',
    photo: null,
    order: 9,
    active: true,
  },
  {
    name: 'LN Cursos e Concurso',
    description: 'Condições especiais para associados',
    details: '',
    photo: null,
    order: 10,
    active: true,
  },
  { name: 'Oralface', description: 'Convênio especial para associados', details: '', photo: null, order: 11, active: true },
];

function mapBeneficioParceiroData(id: string, data: DocumentData): BeneficioParceiro {
  const ord = data.order;
  return {
    id,
    name: typeof data.name === 'string' ? data.name : '',
    description: typeof data.description === 'string' ? data.description : '',
    details: typeof data.details === 'string' ? data.details : '',
    photo: data.photo != null && data.photo !== '' ? String(data.photo) : null,
    order: typeof ord === 'number' ? ord : Number(ord) || 0,
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
    active: data.active !== false,
  };
}

function mapBeneficioParceiroDoc(d: QueryDocumentSnapshot): BeneficioParceiro {
  return mapBeneficioParceiroData(d.id, d.data());
}

export async function getBeneficioParceiro(id: string): Promise<BeneficioParceiro | null> {
  const db = getDb();
  const snap = await getDoc(doc(db, BENEFICIOS_PARCEIROS_COLLECTION, id));
  if (!snap.exists()) return null;
  return mapBeneficioParceiroData(snap.id, snap.data() as DocumentData);
}

export async function listBeneficiosParceiros(): Promise<BeneficioParceiro[]> {
  const db = getDb();
  const col = collection(db, BENEFICIOS_PARCEIROS_COLLECTION);
  const q = query(col, orderBy('order', 'asc'));
  const snap = await getDocs(q);
  const items = snap.docs.map(mapBeneficioParceiroDoc);
  items.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'pt-BR'));
  return items;
}

/** Apenas parceiros visíveis no site público. */
export async function listBeneficiosParceirosPublic(): Promise<BeneficioParceiro[]> {
  const items = await listBeneficiosParceiros();
  return items.filter((p) => p.active !== false);
}

/** Preenche a coleção com a lista inicial se estiver vazia (admin). Retorna true se criou documentos. */
export async function seedBeneficiosParceirosIfEmpty(): Promise<boolean> {
  const db = getDb();
  const colRef = collection(db, BENEFICIOS_PARCEIROS_COLLECTION);
  const snap = await getDocs(colRef);
  if (!snap.empty) return false;

  const batch = writeBatch(db);
  const createdAt = new Date().toISOString();
  BENEFICIOS_PARCEIROS_SEED.forEach((row, i) => {
    const ref = doc(colRef);
    batch.set(ref, {
      name: row.name,
      description: row.description,
      details: row.details?.trim() ? row.details : '',
      photo: row.photo ?? null,
      order: i,
      active: row.active !== false,
      createdAt,
    });
  });
  await batch.commit();
  return true;
}

export async function addBeneficioParceiro(input: {
  name: string;
  description: string;
  details?: string;
  photo?: string | null;
  active?: boolean;
}): Promise<string> {
  const db = getDb();
  const existing = await listBeneficiosParceiros();
  const nextOrder =
    existing.length === 0 ? 0 : Math.max(...existing.map((p) => p.order), -1) + 1;
  const ref = await addDoc(collection(db, BENEFICIOS_PARCEIROS_COLLECTION), {
    name: input.name.trim(),
    description: input.description.trim(),
    details: (input.details ?? '').trim(),
    photo: input.photo ?? null,
    order: nextOrder,
    active: input.active !== false,
    createdAt: new Date().toISOString(),
  });
  return ref.id;
}

export async function updateBeneficioParceiro(
  id: string,
  data: Partial<Pick<BeneficioParceiro, 'name' | 'description' | 'details' | 'photo' | 'order' | 'active'>>
): Promise<void> {
  const db = getDb();
  const ref = doc(db, BENEFICIOS_PARCEIROS_COLLECTION, id);
  const payload: Record<string, unknown> = {};
  if (data.name !== undefined) payload.name = data.name.trim();
  if (data.description !== undefined) payload.description = data.description.trim();
  if (data.details !== undefined) payload.details = data.details.trim();
  if (data.photo !== undefined) payload.photo = data.photo;
  if (data.order !== undefined) payload.order = data.order;
  if (data.active !== undefined) payload.active = data.active;
  if (Object.keys(payload).length === 0) return;
  await updateDoc(ref, payload);
}

export async function deleteBeneficioParceiro(id: string): Promise<void> {
  const db = getDb();
  await deleteDoc(doc(db, BENEFICIOS_PARCEIROS_COLLECTION, id));
}

export async function moveBeneficioParceiro(id: string, direction: 'up' | 'down'): Promise<void> {
  const db = getDb();
  const list = await listBeneficiosParceiros();
  const idx = list.findIndex((p) => p.id === id);
  if (idx < 0) return;
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (swapIdx < 0 || swapIdx >= list.length) return;
  const a = list[idx];
  const b = list[swapIdx];
  const batch = writeBatch(db);
  batch.update(doc(db, BENEFICIOS_PARCEIROS_COLLECTION, a.id), { order: b.order });
  batch.update(doc(db, BENEFICIOS_PARCEIROS_COLLECTION, b.id), { order: a.order });
  await batch.commit();
}

// ---- Auditorium (Firestore: single doc) ----
const AUDITORIUM_DOC_ID = 'page';

export type AuditoriumItem = {
  title: string;
  description: string;
  photo: string | null;
  infrastructureTitle: string;
  infrastructureItems: string[];
};

export async function getAuditorium(): Promise<AuditoriumItem> {
  const db = getDb();
  const ref = doc(db, 'auditorium', AUDITORIUM_DOC_ID);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    return {
      title: '',
      description: '',
      photo: null,
      infrastructureTitle: '',
      infrastructureItems: [],
    };
  }
  const data = snap.data();
  return {
    title: data?.title ?? '',
    description: data?.description ?? '',
    photo: data?.photo ?? null,
    infrastructureTitle: data?.infrastructureTitle ?? 'Infraestrutura',
    infrastructureItems: Array.isArray(data?.infrastructureItems) ? data.infrastructureItems : [],
  };
}

export async function setAuditorium(data: AuditoriumItem): Promise<void> {
  const db = getDb();
  const ref = doc(db, 'auditorium', AUDITORIUM_DOC_ID);
  await setDoc(ref, {
    title: data.title,
    description: data.description,
    photo: data.photo ?? null,
    infrastructureTitle: data.infrastructureTitle,
    infrastructureItems: data.infrastructureItems ?? [],
  });
}

// ---- About / CDL Paulo Afonso (Firestore: single doc) ----
const ABOUT_DOC_ID = 'cdl';

export type AboutItem = {
  title: string;
  description: string;
  photo: string | null;
};

export async function getAbout(): Promise<AboutItem> {
  const db = getDb();
  const ref = doc(db, 'about', ABOUT_DOC_ID);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    return { title: '', description: '', photo: null };
  }
  const data = snap.data();
  return {
    title: data?.title ?? '',
    description: data?.description ?? '',
    photo: data?.photo ?? null,
  };
}

export async function setAbout(data: AboutItem): Promise<void> {
  const db = getDb();
  const ref = doc(db, 'about', ABOUT_DOC_ID);
  await setDoc(ref, {
    title: data.title,
    description: data.description,
    photo: data.photo ?? null,
  });
}

// ---- Nossa Cidade / página institucional (Firestore: texto + pontos turísticos) ----
const NOSSA_CIDADE_DOC_ID = 'main';

export type PontoTuristicoIconKind =
  | 'church'
  | 'hydro'
  | 'bridge'
  | 'nature'
  | 'museum'
  | 'craft'
  | 'boat';

export type PontoTuristicoCMS = {
  id: string;
  nome: string;
  descricaoCurta: string;
  detalhes: string;
  iconKind: PontoTuristicoIconKind;
  imageSrc: string;
  imageAlt: string;
  order?: number;
};

export type NossaCidadeCMS = {
  excerpt: string;
  content: string;
  pontosTuristicos: PontoTuristicoCMS[];
};

export async function getNossaCidadeCMS(): Promise<NossaCidadeCMS | null> {
  const db = getDb();
  const ref = doc(db, 'nossaCidade', NOSSA_CIDADE_DOC_ID);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  const data = snap.data();
  const pontosRaw = data?.pontosTuristicos;
  const pontosTuristicos = Array.isArray(pontosRaw) ? (pontosRaw as PontoTuristicoCMS[]) : [];
  return {
    excerpt: typeof data?.excerpt === 'string' ? data.excerpt : '',
    content: typeof data?.content === 'string' ? data.content : '',
    pontosTuristicos,
  };
}

export async function setNossaCidadeCMS(data: NossaCidadeCMS): Promise<void> {
  const db = getDb();
  const ref = doc(db, 'nossaCidade', NOSSA_CIDADE_DOC_ID);
  await setDoc(ref, {
    excerpt: data.excerpt ?? '',
    content: data.content ?? '',
    pontosTuristicos: data.pontosTuristicos ?? [],
    updatedAt: serverTimestamp(),
  });
}

/** Índice público: id = 14 dígitos do CNPJ; permite checar inscrição sem expor `associados`. */
const ASSOCIADOS_CNPJ_INDEX = 'associadosCnpjIndex';

async function setAssociadoCnpjIndex(digits: string): Promise<void> {
  if (digits.length !== 14) return;
  const db = getDb();
  await setDoc(doc(db, ASSOCIADOS_CNPJ_INDEX, digits), {
    tenantId: getTenantId(),
    updatedAt: serverTimestamp(),
  });
}

async function removeAssociadoCnpjIndex(digits: string): Promise<void> {
  if (digits.length !== 14) return;
  const db = getDb();
  try {
    await deleteDoc(doc(db, ASSOCIADOS_CNPJ_INDEX, digits));
  } catch {
    /* doc pode não existir */
  }
}

async function syncAssociadosCnpjIndexBatch(cnpjs: string[]): Promise<void> {
  if (cnpjs.length === 0) return;
  const db = getDb();
  const uniqueDigits = Array.from(new Set(cnpjs.map((c) => onlyDigitsCnpj(c)).filter((d) => d.length === 14)));
  if (uniqueDigits.length === 0) return;

  const chunkSize = 450; // abaixo do limite de 500 writes por batch
  for (let i = 0; i < uniqueDigits.length; i += chunkSize) {
    const chunk = uniqueDigits.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    chunk.forEach((digits) => {
      batch.set(
        doc(db, ASSOCIADOS_CNPJ_INDEX, digits),
        { tenantId: getTenantId(), updatedAt: serverTimestamp() },
        { merge: true },
      );
    });
    await batch.commit();
  }
}

/** Leitura pública (regras Firestore): retorna true se o CNPJ está na base de associados. */
export async function isCnpjCadastradoComoAssociado(cnpjRaw: string): Promise<boolean> {
  const d = onlyDigitsCnpj(cnpjRaw);
  if (d.length !== 14) return false;
  const db = getDb();
  const snap = await getDoc(doc(db, ASSOCIADOS_CNPJ_INDEX, d));
  return snap.exists();
}

// ---- Associados (Firestore: collection) ----
export type Aniversariante = {
  nome: string;
  data: string;
  foto?: string;
};

export type Associado = {
  id: string;
  tenantId?: string;
  status?: 'ativo' | 'desativado' | 'em_negociacao';
  origem?: 'site' | 'admin';
  nome: string;
  empresa: string;
  /** Razão social (cadastro Receita); opcional em documentos antigos. */
  razao_social?: string;
  /** Nome fantasia (compatibilidade com registros antigos). */
  nome_fantasia?: string;
  cnpj: string;
  telefone: string;
  /** Opcional: telefone direto do responsável. */
  telefone_responsavel?: string;
  /** Opcional: data de nascimento do responsável. */
  data_nascimento_responsavel?: string;
  email: string;
  /** Opcional: quantidade de funcionários informada no cadastro. */
  quantidade_funcionarios?: string;
  cep: string;
  endereco: string;
  cidade: string;
  estado: string;
  plano: string;
  codigo_spc: string;
  aniversariantes: Aniversariante[];
  observacoes: string;
  created_at: any;
  updated_at: any;
};

export type SolicitacaoAssociacao = {
  status?: 'em_negociacao' | 'ativo' | 'desativado';
  nome: string;
  empresa: string;
  razao_social?: string;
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
  aniversariantes: Aniversariante[];
  observacoes: string;
};

export async function getProximosAniversariantes(limit = 10): Promise<{ nome: string; empresa: string; data: string }[]> {
  const db = getDb();
  const col = collection(db, 'associados');
  const snap = await getDocs(col);
  
  const hoje = new Date();
  const proximosAniversariantes: { nome: string; empresa: string; data: string; diasAte: number }[] = [];
  
  snap.docs.forEach(doc => {
    const associado = doc.data() as Associado;
    if (associado.aniversariantes && associado.aniversariantes.length > 0) {
      associado.aniversariantes.forEach(aniversariante => {
        if (!aniversariante.data?.trim()) return;
        
        let dataAniversario: Date;
        const dataStr = aniversariante.data.trim();
        
        // Tentar diferentes formatos de data
        if (dataStr.includes('/')) {
          // Formato DD/MM ou DD/MM/YYYY
          const partes = dataStr.split('/');
          const dia = parseInt(partes[0]);
          const mes = parseInt(partes[1]) - 1; // Mês em JavaScript é 0-11
          const ano = partes[2] ? parseInt(partes[2]) : hoje.getFullYear();
          dataAniversario = new Date(ano, mes, dia);
        } else if (dataStr.includes('-')) {
          // Formato ISO YYYY-MM-DD
          dataAniversario = new Date(dataStr);
        } else {
          // Tentar parse direto
          dataAniversario = new Date(dataStr);
        }
        
        // Verificar se a data é válida
        if (isNaN(dataAniversario.getTime())) return;
        
        // Ajustar para o ano atual se não especificado
        if (dataStr.split('/').length === 2) {
          dataAniversario.setFullYear(hoje.getFullYear());
        }
        
        // Se o aniversário já passou este ano, considerar para o próximo ano
        if (dataAniversario < hoje) {
          dataAniversario.setFullYear(hoje.getFullYear() + 1);
        }
        
        // Calcular dias até o aniversário
        const diasAte = Math.ceil((dataAniversario.getTime() - hoje.getTime()) / (1000 * 60 * 60 * 24));
        
        // Incluir apenas aniversários dos próximos 90 dias
        if (diasAte >= 0 && diasAte <= 90) {
          proximosAniversariantes.push({
            nome: aniversariante.nome,
            empresa: associado.razao_social || associado.nome_fantasia || 'Empresa',
            data: dataAniversario.toLocaleDateString('pt-BR'),
            diasAte
          });
        }
      });
    }
  });
  
  // Ordenar por proximidade do aniversário
  proximosAniversariantes.sort((a, b) => a.diasAte - b.diasAte);
  
  return proximosAniversariantes.slice(0, limit).map(({ diasAte, ...rest }) => rest);
}

// Funções para categorias do Livro Caixa
export type CategoriaLivroCaixa = {
  id: string;
  nome: string;
  descricao?: string;
  created_at: any;
  updated_at: any;
};

export async function getCategoriasLivroCaixa(): Promise<CategoriaLivroCaixa[]> {
  const db = getDb();
  const col = collection(db, 'categorias_livro_caixa');
  const q = query(col, orderBy('nome', 'asc'));
  const snap = await getDocs(q);
  const list = snap.docs.map(doc => ({
    id: doc.id,
    ...doc.data()
  } as CategoriaLivroCaixa));
  return list;
}

export async function createCategoriaLivroCaixa(data: Omit<CategoriaLivroCaixa, 'id' | 'created_at' | 'updated_at'>): Promise<string> {
  const db = getDb();
  const col = collection(db, 'categorias_livro_caixa');
  const newRef = doc(col);
  const now = new Date();
  
  await setDoc(newRef, {
    ...data,
    created_at: now,
    updated_at: now
  });
  
  return newRef.id;
}

export async function updateCategoriaLivroCaixa(id: string, data: Partial<Omit<CategoriaLivroCaixa, 'id' | 'created_at'>>): Promise<void> {
  const db = getDb();
  const ref = doc(db, 'categorias_livro_caixa', id);
  
  await updateDoc(ref, {
    ...data,
    updated_at: new Date()
  });
}

export async function deleteCategoriaLivroCaixa(id: string): Promise<void> {
  const db = getDb();
  const ref = doc(db, 'categorias_livro_caixa', id);
  
  await deleteDoc(ref);
}

// Funções para transações do Livro Caixa
export type TransacaoLivroCaixa = {
  id: string;
  data: string; // formato DD/MM/YYYY
  descricao: string;
  categoria: string;
  tipo: 'entrada' | 'saida';
  valor: number;
  metodo_pagamento: 'pix' | 'cartao' | 'dinheiro';
  status: 'confirmado' | 'pendente';
  created_at: any;
  updated_at: any;
};

export async function getTransacoesLivroCaixa(): Promise<TransacaoLivroCaixa[]> {
  const db = getDb();
  const col = collection(db, 'transacoes_livro_caixa');
  const q = query(col, orderBy('created_at', 'desc'));
  const snap = await getDocs(q);
  const list = snap.docs.map(doc => ({
    id: doc.id,
    ...doc.data()
  } as TransacaoLivroCaixa));
  return list;
}

export async function createTransacaoLivroCaixa(data: Omit<TransacaoLivroCaixa, 'id' | 'created_at' | 'updated_at'>): Promise<string> {
  const db = getDb();
  const col = collection(db, 'transacoes_livro_caixa');
  const newRef = doc(col);
  const now = new Date();
  
  // Validações de segurança
  if (!data.descricao?.trim()) {
    throw new Error('Descrição é obrigatória');
  }
  if (!data.categoria?.trim()) {
    throw new Error('Categoria é obrigatória');
  }
  if (typeof data.valor !== 'number' || data.valor <= 0) {
    throw new Error('Valor deve ser um número positivo');
  }
  if (!['entrada', 'saida'].includes(data.tipo)) {
    throw new Error('Tipo deve ser "entrada" ou "saida"');
  }
  if (!['pix', 'cartao', 'dinheiro'].includes(data.metodo_pagamento)) {
    throw new Error('Método de pagamento inválido');
  }
  if (!['confirmado', 'pendente'].includes(data.status)) {
    throw new Error('Status inválido');
  }
  if (!data.data?.trim() || !/^\d{2}\/\d{2}\/\d{4}$/.test(data.data)) {
    throw new Error('Data deve estar no formato DD/MM/YYYY');
  }
  
  await setDoc(newRef, {
    ...data,
    created_at: now,
    updated_at: now
  });
  
  return newRef.id;
}

export async function updateTransacaoLivroCaixa(id: string, data: Partial<Omit<TransacaoLivroCaixa, 'id' | 'created_at'>>): Promise<void> {
  const db = getDb();
  const ref = doc(db, 'transacoes_livro_caixa', id);
  
  // Validações de segurança para atualização
  if (data.valor !== undefined && (typeof data.valor !== 'number' || data.valor <= 0)) {
    throw new Error('Valor deve ser um número positivo');
  }
  if (data.tipo !== undefined && !['entrada', 'saida'].includes(data.tipo)) {
    throw new Error('Tipo deve ser "entrada" ou "saida"');
  }
  if (data.metodo_pagamento !== undefined && !['pix', 'cartao', 'dinheiro'].includes(data.metodo_pagamento)) {
    throw new Error('Método de pagamento inválido');
  }
  if (data.status !== undefined && !['confirmado', 'pendente'].includes(data.status)) {
    throw new Error('Status inválido');
  }
  if (data.data !== undefined && (!data.data?.trim() || !/^\d{2}\/\d{2}\/\d{4}$/.test(data.data))) {
    throw new Error('Data deve estar no formato DD/MM/YYYY');
  }
  
  await updateDoc(ref, {
    ...data,
    updated_at: new Date()
  });
}

export async function deleteTransacaoLivroCaixa(id: string): Promise<void> {
  const db = getDb();
  const ref = doc(db, 'transacoes_livro_caixa', id);
  
  await deleteDoc(ref);
}

// Função auxiliar para converter valor monetário formatado para número
export function converterValorMonetario(valorFormatado: string): number {
  if (!valorFormatado || typeof valorFormatado !== 'string') {
    throw new Error('Valor monetário inválido');
  }
  
  // Remover R$, espaços e pontos, substituir vírgula por ponto
  const numeros = valorFormatado
    .replace(/[R$\s]/g, '')
    .replace(/\./g, '')
    .replace(',', '.');
  
  const valor = parseFloat(numeros);
  
  if (isNaN(valor) || valor <= 0) {
    throw new Error('Valor deve ser um número positivo');
  }
  
  return valor;
}

export async function getAssociados(): Promise<Associado[]> {
  const db = getDb();
  const col = collection(db, 'associados');
  const q = query(col, orderBy('created_at', 'desc'));
  const snap = await getDocs(q);
  const list = snap.docs.map(doc => ({
    id: doc.id,
    ...doc.data()
  } as Associado));
  return list;
}

export async function createAssociado(data: Omit<Associado, 'id' | 'created_at' | 'updated_at'>): Promise<string> {
  const db = getDb();
  const digits = onlyDigitsCnpj(data.cnpj);
  if (digits.length !== 14) {
    throw new Error('CNPJ inválido. Informe os 14 dígitos.');
  }
  const col = collection(db, 'associados');
  const newRef = doc(col);
  const indexRef = doc(db, ASSOCIADOS_CNPJ_INDEX, digits);

  await runTransaction(db, async (tx) => {
    const idx = await tx.get(indexRef);
    if (idx.exists()) {
      throw new Error('Já existe um associado cadastrado com este CNPJ.');
    }
    tx.set(newRef, {
      ...data,
      tenantId: getTenantId(),
      status: data.status ?? 'ativo',
      created_at: new Date(),
      updated_at: new Date(),
    });
    tx.set(indexRef, { updatedAt: serverTimestamp() });
  });

  return newRef.id;
}

/**
 * Fluxo de importação CSV: permite salvar mesmo com CNPJ vazio/inválido.
 * Quando o CNPJ tiver 14 dígitos, mantém as mesmas validações da criação padrão.
 */
export async function createAssociadoFromImport(
  data: Omit<Associado, 'id' | 'created_at' | 'updated_at'>
): Promise<string> {
  const digits = onlyDigitsCnpj(data.cnpj);
  if (digits.length === 14) {
    return createAssociado(data);
  }

  const db = getDb();
  const col = collection(db, 'associados');
  const docRef = await addDoc(col, {
    ...data,
    tenantId: getTenantId(),
    status: data.status ?? 'ativo',
    created_at: new Date(),
    updated_at: new Date(),
  });
  return docRef.id;
}

/** Firestore rejeita valores `undefined`; remove chaves opcionais não definidas no payload de update. */
function sanitizeAssociadoFirestoreUpdate(data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(data)) {
    if (val === undefined) continue;
    if (key === 'aniversariantes' && Array.isArray(val)) {
      out[key] = val.map((item) => {
        if (item == null || typeof item !== 'object' || Array.isArray(item)) return item;
        const row: Record<string, unknown> = {};
        for (const [ik, iv] of Object.entries(item as Record<string, unknown>)) {
          if (iv !== undefined) row[ik] = iv;
        }
        return row;
      });
      continue;
    }
    out[key] = val;
  }
  return out;
}

export async function updateAssociado(id: string, data: Partial<Omit<Associado, 'id' | 'created_at'>>): Promise<void> {
  const db = getDb();
  const docRef = doc(db, 'associados', id);
  let prevCnpjDigits = '';
  if (data.cnpj !== undefined) {
    const prevSnap = await getDoc(docRef);
    if (prevSnap.exists() && prevSnap.data()?.cnpj) {
      prevCnpjDigits = onlyDigitsCnpj(String(prevSnap.data().cnpj));
    }
  }
  const payload = sanitizeAssociadoFirestoreUpdate({
    ...data,
    updated_at: new Date(),
  } as Record<string, unknown>);
  await updateDoc(docRef, payload as UpdateData<DocumentData>);
  if (data.cnpj !== undefined) {
    const newDigits = onlyDigitsCnpj(data.cnpj);
    if (prevCnpjDigits.length === 14 && prevCnpjDigits !== newDigits) {
      await removeAssociadoCnpjIndex(prevCnpjDigits);
    }
    if (newDigits.length === 14) {
      await setAssociadoCnpjIndex(newDigits);
    }
  }
}

export async function deleteAssociado(id: string): Promise<void> {
  const prev = await getAssociadoById(id);
  const db = getDb();
  if (prev?.cnpj) {
    const d = onlyDigitsCnpj(prev.cnpj);
    if (d.length === 14) {
      await removeAssociadoCnpjIndex(d);
    }
  }
  await deleteDoc(doc(db, 'associados', id));
}

export async function createSolicitacaoAssociacao(data: SolicitacaoAssociacao): Promise<string> {
  const db = getDb();
  const col = collection(db, 'solicitacoesAssociacao');
  const payload = {
    ...data,
    tenantId: getTenantId(),
    status: data.status ?? 'em_negociacao',
    created_at: new Date(),
    updated_at: new Date(),
    origem: 'site',
  };
  const ref = await addDoc(col, payload);
  return ref.id;
}

export async function createAssociadoFromSite(
  data: Omit<Associado, 'id' | 'created_at' | 'updated_at' | 'status' | 'origem'>
): Promise<string> {
  const db = getDb();
  const col = collection(db, 'associados');
  const ref = await addDoc(col, {
    ...data,
    tenantId: getTenantId(),
    status: 'em_negociacao',
    origem: 'site',
    created_at: new Date(),
    updated_at: new Date(),
  });
  return ref.id;
}

export async function getAssociadoById(id: string): Promise<Associado | null> {
  const db = getDb();
  const docRef = doc(db, 'associados', id);
  const snap = await getDoc(docRef);
  if (!snap.exists()) return null;
  return {
    id: snap.id,
    ...snap.data()
  } as Associado;
}

// ---- Settings (Firestore: single doc settings/site) ----
const SETTINGS_DOC_ID = 'site';
const SETTINGS_CACHE_TTL_MS = 5 * 60 * 1000;
let settingsCache: { value: Record<string, string>; expiresAt: number } | null = null;
let settingsInFlight: Promise<Record<string, string>> | null = null;

export async function getSettings(): Promise<Record<string, string>> {
  const now = Date.now();
  if (settingsCache && settingsCache.expiresAt > now) {
    return settingsCache.value;
  }
  if (settingsInFlight) {
    return settingsInFlight;
  }

  settingsInFlight = (async () => {
  const db = getDb();
  const ref = doc(db, 'settings', SETTINGS_DOC_ID);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    settingsCache = { value: {}, expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS };
    return {};
  }
  const data = snap.data();
  const out: Record<string, string> = {};
  if (data && typeof data === 'object') {
    Object.entries(data).forEach(([k, v]) => {
      if (typeof v === 'string') out[k] = v;
    });
  }
    settingsCache = { value: out, expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS };
  return out;
  })();
  try {
    return await settingsInFlight;
  } finally {
    settingsInFlight = null;
  }
}

export async function setSettings(settings: Record<string, string>): Promise<void> {
  const db = getDb();
  const ref = doc(db, 'settings', SETTINGS_DOC_ID);
  await setDoc(ref, settings);
  settingsCache = { value: settings, expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS };
}

// ---- Agendamentos Auditorio (Firestore: collection) ----

export type Agendamento = {
  id?: string;
  title: string;
  start: string; // ISO datetime
  end: string;   // ISO datetime
  extendedProps: {
    solicitante: string;
    contato: string;
    email: string;
    status: 'pendente' | 'confirmado' | 'cancelado';
    observacoes?: string;
    camposContrato?: Record<string, string>; // Campos personalizados do contrato
  };
  backgroundColor: string;
};

export async function listAgendamentos(): Promise<Agendamento[]> {
  const db = getDb();
  const col = collection(db, 'agendamentos');
  const q = query(col, orderBy('start', 'asc'));
  const snap = await getDocs(q);
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      title: data.title,
      start: data.start,
      end: data.end,
      extendedProps: data.extendedProps || {},
      backgroundColor: data.backgroundColor || '#3788d8',
    };
  });
}

export async function getAgendamento(id: string): Promise<Agendamento | null> {
  const db = getDb();
  const ref = doc(db, 'agendamentos', id);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  const data = snap.data();
  return {
    id: snap.id,
    title: data.title,
    start: data.start,
    end: data.end,
    extendedProps: data.extendedProps || {},
    backgroundColor: data.backgroundColor || '#3788d8',
  };
}

export async function createAgendamento(data: Omit<Agendamento, 'id'>): Promise<Agendamento> {
  const db = getDb();
  const col = collection(db, 'agendamentos');
  const ref = await addDoc(col, {
    title: data.title,
    start: data.start,
    end: data.end,
    extendedProps: data.extendedProps,
    backgroundColor: data.backgroundColor,
  });
  
  // Retornar o agendamento completo com o ID gerado
  return {
    id: ref.id,
    title: data.title,
    start: data.start,
    end: data.end,
    extendedProps: data.extendedProps,
    backgroundColor: data.backgroundColor,
  };
}

export async function updateAgendamento(id: string, data: Partial<Agendamento>): Promise<void> {
  const db = getDb();
  const ref = doc(db, 'agendamentos', id);
  const payload: Record<string, unknown> = {};
  if (data.title !== undefined) payload.title = data.title;
  if (data.start !== undefined) payload.start = data.start;
  if (data.end !== undefined) payload.end = data.end;
  if (data.extendedProps !== undefined) payload.extendedProps = data.extendedProps;
  if (data.backgroundColor !== undefined) payload.backgroundColor = data.backgroundColor;
  await updateDoc(ref, payload);
}

export async function deleteAgendamento(id: string): Promise<void> {
  const db = getDb();
  const ref = doc(db, 'agendamentos', id);
  await deleteDoc(ref);
}

// Função utilitária para definir cor baseada no status
export function getCorPorStatus(status: Agendamento['extendedProps']['status']): string {
  switch (status) {
    case 'confirmado': return '#22c55e'; // verde
    case 'cancelado': return '#ef4444'; // vermelho
    case 'pendente': return '#f59e0b'; // amarelo
    default: return '#3788d8'; // azul padrão
  }
}

// Tipos para Contratos
export interface Contrato {
  id?: string;
  nome: string;
  conteudo: string;
  rodape?: string;
  campos?: string[];
  imagens?: string[];
  criado_em: string;
}

// Funções para Contratos
export async function createContrato(contrato: Omit<Contrato, 'id'>) {
  const db = getFirestore();
  const docRef = await addDoc(collection(db, 'contratos'), contrato);
  return docRef.id;
}

export async function updateContrato(id: string, contrato: Partial<Contrato>) {
  const db = getFirestore();
  const docRef = doc(db, 'contratos', id);
  await updateDoc(docRef, contrato);
}

export async function deleteContrato(id: string) {
  const db = getFirestore();
  const docRef = doc(db, 'contratos', id);
  await deleteDoc(docRef);
}

export async function getContrato(id: string): Promise<Contrato | null> {
  const db = getFirestore();
  const docRef = doc(db, 'contratos', id);
  const docSnap = await getDoc(docRef);
  
  if (docSnap.exists()) {
    return { id: docSnap.id, ...docSnap.data() } as Contrato;
  }
  return null;
}

export async function listContratos(): Promise<Contrato[]> {
  const db = getFirestore();
  const q = query(collection(db, 'contratos'), orderBy('criado_em', 'desc'));
  const querySnapshot = await getDocs(q);
  
  return querySnapshot.docs.map(doc => ({
    id: doc.id,
    ...doc.data()
  })) as Contrato[];
}

