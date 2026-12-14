/**
 * Autenticação do operador SaaS (superadmin / platform admin).
 *
 * Aceita Bearer Firebase ID Token com:
 *   - custom claim `platformAdmin == true`, OU
 *   - documento /platformAdmins/{uid} no Firestore.
 */
import type { NextFunction, Request, Response } from 'express';
import admin from 'firebase-admin';
import { getAdminFirestore, initFirebaseAdmin } from './firebase-admin.js';
import type { AdminAuthInfo } from './admin-auth.js';

export type PlatformAuthInfo = AdminAuthInfo;

export async function isPlatformAdminUid(uid: string, decoded?: admin.auth.DecodedIdToken): Promise<boolean> {
  const isClaim =
    decoded?.platformAdmin === true ||
    decoded?.platformAdmin === 'true' ||
    (decoded?.roles &&
      Array.isArray(decoded.roles) &&
      (decoded.roles.includes('platform_admin') || decoded.roles.includes('platformAdmin')));

  if (isClaim) return true;

  const db = getAdminFirestore();
  if (!db) return false;
  try {
    const snap = await db.collection('platformAdmins').doc(uid).get();
    return snap.exists;
  } catch {
    return false;
  }
}

export async function requirePlatformAdmin(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Token de autenticação não informado.' });
    return;
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken) {
    res.status(401).json({ error: 'Token de autenticação vazio.' });
    return;
  }

  initFirebaseAdmin();
  if (!admin.apps.length) {
    res.status(503).json({ error: 'Firebase Admin não configurado no servidor.' });
    return;
  }

  let decoded: admin.auth.DecodedIdToken;
  try {
    decoded = await admin.auth().verifyIdToken(idToken);
  } catch {
    res.status(401).json({ error: 'Token inválido ou expirado.' });
    return;
  }

  const isPlatform = await isPlatformAdminUid(decoded.uid, decoded);
  if (!isPlatform) {
    res.status(403).json({ error: 'Acesso restrito ao superadmin da plataforma.' });
    return;
  }

  (req as Request & { platformAdmin?: PlatformAuthInfo }).platformAdmin = {
    uid: decoded.uid,
    email: decoded.email,
  };

  next();
}
