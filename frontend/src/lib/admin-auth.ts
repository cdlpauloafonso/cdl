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
    const { claims } = await user.getIdTokenResult();
    isInstitutionAdmin = Boolean(claims?.admin);
    isPlatformAdmin = claimsArePlatformAdmin(claims ?? {});
  } catch {
    failed = true;
  }

  if (!isInstitutionAdmin || !isPlatformAdmin) {
    const { getFirestore, doc, getDoc } = await import('firebase/firestore');
    const db = getFirestore();
    if (!isInstitutionAdmin) {
      try {
        isInstitutionAdmin = (await getDoc(doc(db, 'admins', user.uid))).exists();
      } catch {
        failed = true;
      }
    }
    if (!isPlatformAdmin) {
      try {
        isPlatformAdmin = (await getDoc(doc(db, 'platformAdmins', user.uid))).exists();
      } catch {
        /* rule `platformAdmins` pode não estar publicada: não é motivo para negar o admin da instituição */
        if (!isInstitutionAdmin) failed = true;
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
