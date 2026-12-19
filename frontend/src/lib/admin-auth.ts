import { initFirebase } from '@/lib/firebase';
import { getAuth, onAuthStateChanged, signOut, type User } from 'firebase/auth';

const ADMIN_TOKEN_KEY = 'cdl_admin_token';

/** Aguarda o Firebase restaurar a sessão (evita falso negativo em nova aba). */
export async function waitForFirebaseAuthUser(): Promise<User | null> {
  if (typeof window === 'undefined') return null;

  initFirebase();
  const auth = getAuth();

  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
    if (auth.currentUser) return auth.currentUser;
  }

  return new Promise<User | null>((resolve) => {
    const unsub = onAuthStateChanged(auth, (user) => {
      unsub();
      resolve(user);
    });
  });
}

/** Destino após login admin (`?redirect=` na URL de login). */
export function resolveAdminPostLoginPath(redirectTo: string | null | undefined): string {
  const r = (redirectTo ?? '').trim();
  if (!r) return '/admin';
  if (r === 'agendamentos' || r === '/agendamentos') return '/agendamentos';
  if (r.startsWith('/') && !r.startsWith('//')) return r;
  return '/admin';
}

/** Indício de sessão admin (JWT no localStorage, definido no login). */
export function hasAdminSessionHint(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(localStorage.getItem(ADMIN_TOKEN_KEY)?.trim());
}

/** Persiste o ID token atual (após login ou refresh). */
export function setAdminSessionToken(idToken: string): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(ADMIN_TOKEN_KEY, idToken);
}

/** Limpa indício local de sessão (token expirado / logout). */
export function clearAdminSessionHint(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(ADMIN_TOKEN_KEY);
}

/** Verifica se o usuário logado é administrador (claim ou coleção `admins`). */
export async function isCurrentUserAdmin(): Promise<boolean> {
  if (!hasAdminSessionHint()) return false;

  const user = await waitForFirebaseAuthUser();
  if (!user) return false;

  try {
    const idTokenResult = await user.getIdTokenResult();
    if (idTokenResult.claims?.admin) return true;
    const { getFirestore, doc, getDoc } = await import('firebase/firestore');
    const db = getFirestore();
    const adminDoc = await getDoc(doc(db, 'admins', user.uid));
    return adminDoc.exists();
  } catch {
    return false;
  }
}

/**
 * Resultado da checagem de acesso ao painel.
 * `definitive = false` quando alguma leitura falhou (rede, Firestore offline, rule ainda não
 * publicada) — nesse caso NÃO tratamos como "deslogado": erro transitório não pode derrubar a sessão.
 */
export type AdminAccess = {
  isInstitutionAdmin: boolean;
  isPlatformAdmin: boolean;
  definitive: boolean;
};

const accessCache = new Map<string, AdminAccess>();

function claimsArePlatformAdmin(claims: Record<string, unknown>): boolean {
  if (claims.platformAdmin === true || claims.platformAdmin === 'true') return true;
  const roles = claims.roles;
  return Array.isArray(roles) && (roles.includes('platform_admin') || roles.includes('platformAdmin'));
}

const ACCESS_CHECK_TIMEOUT_MS = 4000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function isFirebaseNetworkError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code ?? '') : '';
  const message = 'message' in err ? String((err as { message?: unknown }).message ?? '') : '';
  return code === 'auth/network-request-failed' || message.includes('auth/network-request-failed');
}

/**
 * Obtém o ID token do usuário Firebase com 1 retry curto em falha transitória de rede
 * e mensagem amigável em português caso o erro persista.
 */
export async function getAdminIdToken(user: User): Promise<string> {
  try {
    return await user.getIdToken();
  } catch (firstErr) {
    if (!isFirebaseNetworkError(firstErr)) throw firstErr;
    await new Promise((r) => setTimeout(r, 600));
    try {
      return await user.getIdToken();
    } catch (secondErr) {
      if (isFirebaseNetworkError(secondErr)) {
        throw new Error(
          'Falha de rede ao validar sua sessão no Firebase. Verifique sua conexão, extensões do navegador ou a data/hora do computador e tente novamente.',
        );
      }
      throw secondErr;
    }
  }
}

/**
 * Fonte única para "este usuário Firebase pode usar o painel admin?" (claim `admin`/`platformAdmin`
 * ou docs `admins/{uid}` / `platformAdmins/{uid}`). Resultado definitivo fica em cache por uid,
 * então navegar entre menus não refaz as leituras.
 */
export async function getAdminAccess(user: User): Promise<AdminAccess> {
  const cached = accessCache.get(user.uid);
  if (cached) return cached;

  let failed = false;
  let isInstitutionAdmin = false;
  let isPlatformAdmin = false;

  try {
    const { claims } = await withTimeout(user.getIdTokenResult(), ACCESS_CHECK_TIMEOUT_MS);
    isInstitutionAdmin = Boolean(claims?.admin);
    isPlatformAdmin = claimsArePlatformAdmin(claims ?? {});
  } catch {
    failed = true;
  }

  if (!isInstitutionAdmin || !isPlatformAdmin) {
    const { getFirestore, doc, getDoc } = await import('firebase/firestore');
    const db = getFirestore();
    const checks = await Promise.all([
      !isInstitutionAdmin
        ? withTimeout(getDoc(doc(db, 'admins', user.uid)), ACCESS_CHECK_TIMEOUT_MS)
            .then((snap) => ({ ok: true as const, exists: snap.exists() }))
            .catch(() => ({ ok: false as const, exists: false }))
        : Promise.resolve({ ok: true as const, exists: true }),
      !isPlatformAdmin
        ? withTimeout(getDoc(doc(db, 'platformAdmins', user.uid)), ACCESS_CHECK_TIMEOUT_MS)
            .then((snap) => ({ ok: true as const, exists: snap.exists() }))
            .catch(() => ({ ok: false as const, exists: false }))
        : Promise.resolve({ ok: true as const, exists: true }),
    ]);

    if (!isInstitutionAdmin) {
      if (checks[0].ok) isInstitutionAdmin = checks[0].exists;
      else failed = true;
    }
    if (!isPlatformAdmin) {
      if (checks[1].ok) isPlatformAdmin = checks[1].exists;
      else if (!isInstitutionAdmin) {
        /* rule `platformAdmins` pode não estar publicada: não é motivo para negar o admin da instituição */
        failed = true;
      }
    }
  }

  const access: AdminAccess = {
    isInstitutionAdmin,
    isPlatformAdmin,
    definitive: !failed || isInstitutionAdmin || isPlatformAdmin,
  };
  if (access.definitive) accessCache.set(user.uid, access);
  return access;
}

/** Limpa o cache de acesso (logout / troca de usuário). */
export function clearAdminAccessCache(): void {
  accessCache.clear();
}

/** Logout do painel: limpa token local, cache e sessão Firebase. */
export async function signOutAdmin(): Promise<void> {
  clearAdminSessionHint();
  clearAdminAccessCache();
  if (typeof window === 'undefined') return;
  try {
    initFirebase();
    await signOut(getAuth());
  } catch {
    /* noop */
  }
}
