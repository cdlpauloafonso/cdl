import { waitForFirebaseAuthUser, hasAdminSessionHint } from '@/lib/admin-auth';

/** Superadmin da plataforma SaaS (claim `platformAdmin` ou doc platformAdmins). */
export async function isCurrentUserPlatformAdmin(): Promise<boolean> {
  if (!hasAdminSessionHint()) return false;
  const user = await waitForFirebaseAuthUser();
  if (!user) return false;
  try {
    const idTokenResult = await user.getIdTokenResult();
    const claims = idTokenResult.claims ?? {};
    if (claims.platformAdmin === true || claims.platformAdmin === 'true') return true;
    const roles = claims.roles;
    if (Array.isArray(roles) && (roles.includes('platform_admin') || roles.includes('platformAdmin'))) {
      return true;
    }
    const { getFirestore, doc, getDoc } = await import('firebase/firestore');
    const db = getFirestore();
    const snap = await getDoc(doc(db, 'platformAdmins', user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}
