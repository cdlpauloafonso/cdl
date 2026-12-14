import { Router, type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { requireAdminAuth, type AdminAuthInfo } from '../lib/admin-auth.js';
import { requireTenantAccess } from '../lib/tenant-access.js';
import { resolveTenantId } from '../lib/tenant.js';
import {
  createBroadcast,
  deleteBroadcastDraft,
  getBroadcast,
  listBroadcasts,
  setBroadcastAudience,
  setBroadcastNextEligible,
  setBroadcastStatus,
  updateBroadcastDraft,
} from '../modules/whatsapp-broadcasts/broadcast-repository.js';
import {
  listBroadcastRecipients,
  replaceBroadcastRecipients,
} from '../modules/whatsapp-broadcasts/recipient-repository.js';
import { extractVariableTokensFromBlocks } from '../modules/whatsapp-broadcasts/message-template.js';
import { broadcastMediaDir, deleteBroadcastMediaDir } from '../modules/whatsapp-broadcasts/media-cleanup.js';
import type { BroadcastMessageBlock } from '../modules/whatsapp-broadcasts/types.js';
import {
  resolveAssociadosAudience,
  resolveCsvAudience,
  type CsvColumnMapping,
} from '../modules/whatsapp-broadcasts/audience-resolver.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 } });

const mediaUpload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, cb) => {
      try {
        const dir = broadcastMediaDir(req.params.id);
        fs.mkdirSync(dir, { recursive: true });
        cb(null, dir);
      } catch (err) {
        // Nunca deixar isso escapar como exceção síncrona — multer/Express não tratariam
        // direito e a conexão cairia sem resposta (o navegador reporta isso como erro de
        // CORS, mascarando o problema real).
        cb(err instanceof Error ? err : new Error('Falha ao preparar diretório de upload.'), '');
      }
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname);
      const safeBase = path
        .basename(file.originalname, ext)
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 60);
      cb(null, `${Date.now()}-${safeBase}${ext}`);
    },
  }),
  limits: { fileSize: 64 * 1024 * 1024 },
});

/** Multer joga erro de tamanho como exceção do middleware — normaliza pra uma mensagem clara. */
function handleMediaUpload(req: Request, res: Response, next: NextFunction): void {
  mediaUpload.single('file')(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ error: 'Arquivo muito grande (limite: 64MB).' });
      return;
    }
    res.status(400).json({ error: err instanceof Error ? err.message : 'Falha no upload.' });
  });
}

router.use(requireAdminAuth, requireTenantAccess);

function adminIdentity(req: Request): string {
  const admin = (req as Request & { admin?: AdminAuthInfo }).admin;
  return admin?.email ?? admin?.uid ?? 'admin';
}

function publicBaseUrl(req: Request): string {
  const configured = process.env.BACKEND_PUBLIC_URL?.trim().replace(/\/$/, '');
  if (configured) return configured;
  return `${req.protocol}://${req.get('host')}`;
}

function validateMessageBlocks(blocks: unknown): BroadcastMessageBlock[] | null {
  if (!Array.isArray(blocks) || blocks.length === 0) return null;
  const parsed: BroadcastMessageBlock[] = [];
  for (const b of blocks) {
    if (!b || typeof b !== 'object') return null;
    const block = b as Record<string, unknown>;
    switch (block.type) {
      case 'text':
        if (typeof block.text !== 'string' || !block.text.trim()) return null;
        parsed.push({ type: 'text', text: block.text });
        break;
      case 'image':
      case 'video': {
        if (typeof block.url !== 'string' || !block.url.trim()) return null;
        const caption = typeof block.caption === 'string' && block.caption.trim() ? block.caption : null;
        // Firestore rejeita `undefined` como valor — a chave só entra no objeto se houver legenda.
        parsed.push(
          caption
            ? { type: block.type, url: block.url, caption }
            : { type: block.type, url: block.url },
        );
        break;
      }
      case 'audio':
        if (typeof block.url !== 'string' || !block.url.trim()) return null;
        parsed.push({ type: 'audio', url: block.url });
        break;
      case 'document':
        if (typeof block.url !== 'string' || !block.url.trim()) return null;
        if (typeof block.fileName !== 'string' || !block.fileName.trim()) return null;
        parsed.push({ type: 'document', url: block.url, fileName: block.fileName });
        break;
      default:
        return null;
    }
  }
  return parsed;
}

router.get('/', async (req, res) => {
  const tenantId = resolveTenantId(req);
  const broadcasts = await listBroadcasts(tenantId);
  res.json({ broadcasts });
});

router.post('/', async (req, res) => {
  const tenantId = resolveTenantId(req);
  const body = (req.body ?? {}) as { name?: string; messageBlocks?: unknown; delayMinSec?: number; delayMaxSec?: number };

  const name = String(body.name ?? '').trim();
  const messageBlocks = validateMessageBlocks(body.messageBlocks);
  if (!name || !messageBlocks) {
    res.status(400).json({ error: 'Nome e ao menos um bloco de mensagem válido são obrigatórios.' });
    return;
  }

  const delayMinSec = Number(body.delayMinSec) || 20;
  const delayMaxSec = Number(body.delayMaxSec) || 60;
  if (delayMinSec < 5 || delayMaxSec < delayMinSec) {
    res.status(400).json({ error: 'Intervalo de envio inválido (mínimo 5s, máximo ≥ mínimo).' });
    return;
  }

  const broadcast = await createBroadcast({
    tenantId,
    name,
    messageBlocks,
    variableTokens: extractVariableTokensFromBlocks(messageBlocks),
    delayMinSec,
    delayMaxSec,
    createdBy: adminIdentity(req),
  });
  res.status(201).json({ broadcast });
});

router.get('/:id', async (req, res) => {
  const tenantId = resolveTenantId(req);
  const broadcast = await getBroadcast(tenantId, req.params.id);
  if (!broadcast) {
    res.status(404).json({ error: 'Campanha não encontrada.' });
    return;
  }
  res.json({ broadcast });
});

router.patch('/:id', async (req, res) => {
  const tenantId = resolveTenantId(req);
  const body = (req.body ?? {}) as {
    name?: string;
    messageBlocks?: unknown;
    delayMinSec?: number;
    delayMaxSec?: number;
  };

  try {
    const patch: Record<string, unknown> = {};
    if (typeof body.name === 'string' && body.name.trim()) patch.name = body.name.trim();
    if (body.messageBlocks !== undefined) {
      const messageBlocks = validateMessageBlocks(body.messageBlocks);
      if (!messageBlocks) {
        res.status(400).json({ error: 'Blocos de mensagem inválidos.' });
        return;
      }
      patch.messageBlocks = messageBlocks;
      patch.variableTokens = extractVariableTokensFromBlocks(messageBlocks);
    }
    if (typeof body.delayMinSec === 'number') patch.delayMinSec = body.delayMinSec;
    if (typeof body.delayMaxSec === 'number') patch.delayMaxSec = body.delayMaxSec;

    await updateBroadcastDraft(tenantId, req.params.id, patch);
    const broadcast = await getBroadcast(tenantId, req.params.id);
    res.json({ broadcast });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao atualizar campanha.' });
  }
});

router.delete('/:id', async (req, res) => {
  const tenantId = resolveTenantId(req);
  try {
    await deleteBroadcastDraft(tenantId, req.params.id);
    res.status(204).end();
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao excluir campanha.' });
  }
});

router.get('/:id/recipients', async (req, res) => {
  const tenantId = resolveTenantId(req);
  const recipients = await listBroadcastRecipients(tenantId, req.params.id);
  res.json({ recipients });
});

/** Upload temporário de imagem/vídeo/áudio/documento — retido algumas horas após a campanha. */
router.post('/:id/media', handleMediaUpload, async (req, res) => {
  const tenantId = resolveTenantId(req);
  const broadcast = await getBroadcast(tenantId, req.params.id);
  if (!broadcast) {
    res.status(404).json({ error: 'Campanha não encontrada.' });
    return;
  }
  if (broadcast.status !== 'draft') {
    res.status(400).json({ error: 'Só é possível anexar mídia em campanhas em rascunho.' });
    return;
  }
  if (!req.file) {
    res.status(400).json({ error: 'Nenhum arquivo enviado.' });
    return;
  }

  const url = `${publicBaseUrl(req)}/uploads/whatsapp-broadcasts/${broadcast.id}/${req.file.filename}`;
  res.json({ url, fileName: req.file.originalname });
});

router.post('/:id/audience/associados', async (req, res) => {
  const tenantId = resolveTenantId(req);
  const broadcast = await getBroadcast(tenantId, req.params.id);
  if (!broadcast) {
    res.status(404).json({ error: 'Campanha não encontrada.' });
    return;
  }
  if (broadcast.status !== 'draft') {
    res.status(400).json({ error: 'Só é possível definir o público em campanhas em rascunho.' });
    return;
  }

  const body = (req.body ?? {}) as { status?: string; associateIds?: string[] };
  const associateIds = Array.isArray(body.associateIds)
    ? body.associateIds.filter((id) => typeof id === 'string' && id.trim())
    : undefined;

  const { recipients, skippedCount } = await resolveAssociadosAudience(tenantId, {
    status: body.status,
    associateIds,
  });

  await replaceBroadcastRecipients(tenantId, broadcast.id, recipients);
  await setBroadcastAudience(broadcast.id, {
    audienceSource: 'associados',
    audienceFilter: !associateIds?.length && body.status ? { status: body.status } : undefined,
    totalRecipients: recipients.length,
  });

  res.json({ totalRecipients: recipients.length, skippedCount });
});

router.post('/:id/audience/csv', upload.single('file'), async (req, res) => {
  const tenantId = resolveTenantId(req);
  const broadcast = await getBroadcast(tenantId, req.params.id);
  if (!broadcast) {
    res.status(404).json({ error: 'Campanha não encontrada.' });
    return;
  }
  if (broadcast.status !== 'draft') {
    res.status(400).json({ error: 'Só é possível definir o público em campanhas em rascunho.' });
    return;
  }
  if (!req.file) {
    res.status(400).json({ error: 'Nenhum arquivo CSV enviado.' });
    return;
  }

  let mapping: CsvColumnMapping;
  try {
    mapping = JSON.parse(String(req.body?.mapping ?? '{}')) as CsvColumnMapping;
  } catch {
    res.status(400).json({ error: 'Mapeamento de colunas inválido.' });
    return;
  }
  if (!mapping.telefone) {
    res.status(400).json({ error: 'Selecione a coluna de telefone.' });
    return;
  }

  const csvContent = req.file.buffer.toString('utf-8');
  const { recipients, skippedCount } = resolveCsvAudience(csvContent, mapping);

  await replaceBroadcastRecipients(tenantId, broadcast.id, recipients);
  await setBroadcastAudience(broadcast.id, {
    audienceSource: 'csv',
    totalRecipients: recipients.length,
  });

  res.json({ totalRecipients: recipients.length, skippedCount });
});

router.post('/:id/start', async (req, res) => {
  const tenantId = resolveTenantId(req);
  const broadcast = await getBroadcast(tenantId, req.params.id);
  if (!broadcast) {
    res.status(404).json({ error: 'Campanha não encontrada.' });
    return;
  }
  if (broadcast.status !== 'draft' && broadcast.status !== 'paused') {
    res.status(400).json({ error: 'Campanha não está em estado que permita iniciar/retomar.' });
    return;
  }
  if (broadcast.totalRecipients < 1) {
    res.status(400).json({ error: 'Defina o público da campanha antes de iniciar.' });
    return;
  }
  if (broadcast.variableTokens.length) {
    const missing = broadcast.variableTokens.filter((t) => t !== 'nome' && t !== 'empresa');
    if (missing.length && broadcast.audienceSource === 'associados') {
      res.status(400).json({
        error: `Variáveis não suportadas para associados: ${missing.join(', ')}. Disponíveis: nome, empresa.`,
      });
      return;
    }
  }

  await setBroadcastNextEligible(broadcast.id, null);
  await setBroadcastStatus(broadcast.id, 'sending');
  res.json({ ok: true });
});

router.post('/:id/pause', async (req, res) => {
  const tenantId = resolveTenantId(req);
  const broadcast = await getBroadcast(tenantId, req.params.id);
  if (!broadcast) {
    res.status(404).json({ error: 'Campanha não encontrada.' });
    return;
  }
  if (broadcast.status !== 'sending') {
    res.status(400).json({ error: 'Só é possível pausar campanhas em envio.' });
    return;
  }
  await setBroadcastStatus(broadcast.id, 'paused');
  res.json({ ok: true });
});

router.post('/:id/cancel', async (req, res) => {
  const tenantId = resolveTenantId(req);
  const broadcast = await getBroadcast(tenantId, req.params.id);
  if (!broadcast) {
    res.status(404).json({ error: 'Campanha não encontrada.' });
    return;
  }
  if (broadcast.status === 'completed' || broadcast.status === 'cancelled') {
    res.status(400).json({ error: 'Campanha já finalizada.' });
    return;
  }
  await setBroadcastStatus(broadcast.id, 'cancelled');
  await deleteBroadcastMediaDir(broadcast.id);
  res.json({ ok: true });
});

export default router;
