/**
 * Middleware que fecha a lacuna encontrada em resolveTenantId(): um header `x-tenant-id`
 * sozinho não bastava pra provar que o admin autenticado tem qualquer vínculo com aquele
 * tenant. Roda depois de requireAdminAuth (que já populou req.admin).
 *
 * Superadmin da plataforma (platformAdmins/{uid}) sempre passa — precisa acessar qualquer
 * tenant para suporte/operação. Admin comum só passa se tiver vínculo ativo em `tenantAdmins`.
 */
import type { NextFunction, Request, Response } from 'express';
import type { AdminAuthInfo } from './admin-auth.js';
import { isPlatformAdminUid } from './platform-auth.js';
import { isTenantAdmin } from './tenant-admin-store.js';
import { resolveTenantId } from './tenant.js';

export async function requireTenantAccess(req: Request, res: Response, next: NextFunction): Promise<void> {
  const admin = (req as Request & { admin?: AdminAuthInfo }).admin;
  if (!admin?.uid) {
    res.status(401).json({ error: 'Administrador não identificado.' });
    return;
  }

  const tenantId = resolveTenantId(req);

  const isPlatform = await isPlatformAdminUid(admin.uid);
  if (isPlatform) {
    next();
    return;
  }

  const allowed = await isTenantAdmin(tenantId, admin.uid);
  if (!allowed) {
    res.status(403).json({ error: `Sem acesso à instituição "${tenantId}".` });
    return;
  }

  next();
}
