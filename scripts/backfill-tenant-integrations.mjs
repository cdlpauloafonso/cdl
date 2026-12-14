/**
 * Copia credenciais de integração do doc global legado para o novo doc por tenant.
 *
 * Antes:  integrations/{provider}
 * Depois: integrations/{tenantId}__{provider}
 *
 * Não apaga o doc legado (mantém para rollback até confirmar que tudo funciona com o novo path).
 *
 * Uso:
 *   node scripts/backfill-tenant-integrations.mjs [--dry-run] [--tenant=cdl-paulo-afonso]
 */

import { createRequire } from 'module';
import { existsSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const DEFAULT_TENANT_ID = 'cdl-paulo-afonso';
const PROVIDERS = ['asaas', 'sicoob', 'comunicachat'];

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const require = createRequire(join(root, 'frontend/node_modules/firebase-admin/package.json'));
const admin = require('firebase-admin');

const dryRun = process.argv.includes('--dry-run');
const credFileArg = process.argv.find((a) => a.endsWith('.json') && !a.startsWith('--'));
const tenantArg = process.argv.find((a) => a.startsWith('--tenant='));
const tenantId = tenantArg ? tenantArg.split('=')[1] : (process.env.TENANT_ID?.trim() || DEFAULT_TENANT_ID);

function initAdmin() {
  if (admin.apps.length) return;
  if (credFileArg && existsSync(credFileArg)) {
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(readFileSync(credFileArg, 'utf8'))) });
    return;
  }
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (raw) {
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)) });
    return;
  }
  admin.initializeApp();
}

async function main() {
  initAdmin();
  const db = admin.firestore();

  console.log(`Backfill de credenciais por tenant · tenant=${tenantId}${dryRun ? ' (dry-run)' : ''}`);

  let copied = 0;
  let skipped = 0;

  for (const provider of PROVIDERS) {
    const legacyRef = db.collection('integrations').doc(provider);
    const newRef = db.collection('integrations').doc(`${tenantId}__${provider}`);

    const [legacySnap, newSnap] = await Promise.all([legacyRef.get(), newRef.get()]);

    if (!legacySnap.exists) {
      console.log(`[${provider}] sem doc legado — nada a copiar.`);
      skipped += 1;
      continue;
    }
    if (newSnap.exists) {
      console.log(`[${provider}] doc novo já existe (${tenantId}__${provider}) — não sobrescrevo.`);
      skipped += 1;
      continue;
    }

    const data = { ...legacySnap.data(), tenantId };

    if (dryRun) {
      console.log(`[dry-run] [${provider}] copiaria integrations/${provider} → integrations/${tenantId}__${provider}`);
      copied += 1;
      continue;
    }

    await newRef.set(data);
    console.log(`[${provider}] copiado: integrations/${provider} → integrations/${tenantId}__${provider}`);
    copied += 1;
  }

  console.log(`Concluído: ${copied} copiado(s)/planejado(s), ${skipped} ignorado(s)${dryRun ? ' (dry-run)' : ''}.`);
  console.log('Docs legados NÃO foram apagados — remova manualmente depois de confirmar que tudo funciona.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
