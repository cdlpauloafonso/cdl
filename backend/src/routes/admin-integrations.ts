import { Router } from 'express';

import { requireAdminAuth, type AdminAuthInfo } from '../lib/admin-auth.js';

import { getAsaasConfigEffective } from '../lib/asaas/config.js';

import { buildIntegrationPublic, readAsaasIntegrationDoc } from '../lib/asaas/integration-store.js';

import { getCertificateEmailEffectiveConfig } from '../lib/certificate-email/effective-config.js';

import { getComunicaChatEffectiveConfig } from '../lib/comunicachat/effective-config.js';

import {

  buildResendIntegrationPublic,

  readResendIntegrationDoc,

} from '../lib/certificate-email/resend-integration-store.js';

import {
  buildComunicaChatIntegrationPublic,
  readComunicaChatIntegrationDoc,
} from '../lib/comunicachat/integration-store.js';

import {

  buildPlaceholderPublic,

  readPlaceholderModule,

  writePlaceholderModule,

} from '../lib/integrations/placeholder-module-store.js';

import { INTEGRATION_MODULES, getModuleDefinition } from '../lib/integrations/module-registry.js';

import { isIntegrationEncryptionEnabled } from '../lib/integrations/secret-crypto.js';

import { resolveTenantId } from '../lib/tenant.js';

import { isTenantIntegrationModuleEnabled } from '../lib/integrations/tenant-module-store.js';



const router = Router();



router.use(requireAdminAuth);



function getAdmin(req: import('express').Request) {

  return (req as import('express').Request & { admin?: AdminAuthInfo }).admin;

}



/** Lista módulos e status (sem segredos). Ativação = superadmin da plataforma. */

router.get('/modules', async (req, res) => {

  const tenantId = resolveTenantId(req);

  const asaasCfg = await getAsaasConfigEffective(tenantId);

  const emailCfg = await getCertificateEmailEffectiveConfig();

  const whatsappCfg = await getComunicaChatEffectiveConfig(tenantId);



  const modules = await Promise.all(

    INTEGRATION_MODULES.map(async (def) => {

      const platformEnabled = await isTenantIntegrationModuleEnabled(tenantId, def.id);

      let configured = false;



      if (def.id === 'asaas') {

        configured = Boolean(asaasCfg.apiKey);

      } else if (def.id === 'resend') {

        configured = emailCfg.providerReady;

      } else if (def.id === 'comunicachat') {

        configured = whatsappCfg.providerReady;

      } else {

        const doc = await readPlaceholderModule(def.firestoreDocId);

        configured = buildPlaceholderPublic(def.id, doc).configured;

      }



      return {

        id: def.id,

        label: def.label,

        category: def.category,

        group: def.group,

        description: def.description,

        implemented: def.implemented,

        platformEnabled,

        enabled: platformEnabled,

        configured,

        operational: platformEnabled && configured,

        href: moduleAdminPath(def.id),

      };

    }),

  );



  res.json({

    tenantId,

    encryptionAtRest: isIntegrationEncryptionEnabled(),

    modules,

  });

});



function moduleAdminPath(id: string): string {

  switch (id) {

    case 'asaas':

      return '/admin/configuracoes/integracoes/bancos/asaas';

    case 'sicoob':

      return '/admin/configuracoes/integracoes/bancos/sicoob';

    case 'sicredi':

      return '/admin/configuracoes/integracoes/bancos/sicredi';

    case 'bb':

      return '/admin/configuracoes/integracoes/bancos/bb';

    case 'caixa':

      return '/admin/configuracoes/integracoes/bancos/caixa';

    case 'resend':

      return '/admin/configuracoes/integracoes/ferramentas/email/resend';

    case 'smtp':

      return '/admin/configuracoes/integracoes/ferramentas/email/smtp';

    case 'comunicachat':

      return '/admin/configuracoes/integracoes/ferramentas/whatsapp/comunicachat';

    default:

      return '/admin/configuracoes/integracoes';

  }

}



/** Credenciais/notas de módulo placeholder (sem ativar/desativar — isso é do superadmin). */

router.put('/modules/:moduleId', async (req, res) => {

  const moduleId = String(req.params.moduleId ?? '').trim();

  const def = getModuleDefinition(moduleId);

  if (!def) {

    res.status(404).json({ error: 'Módulo não encontrado.' });

    return;

  }



  const admin = getAdmin(req);

  const body = req.body as {

    enabled?: boolean;

    notes?: string;

    apiKey?: string;

    clientId?: string;

    clientSecret?: string;

  };



  if (def.id === 'asaas' || def.id === 'resend' || def.id === 'comunicachat') {

    res.status(400).json({

      error: 'Use a página específica do provedor para credenciais deste módulo.',

    });

    return;

  }



  if (typeof body.enabled === 'boolean') {

    res.status(403).json({

      error: 'Ativação de módulos é feita pelo superadmin da plataforma.',

    });

    return;

  }



  const tenantId = resolveTenantId(req);

  const platformEnabled = await isTenantIntegrationModuleEnabled(tenantId, def.id);

  if (!platformEnabled) {

    res.status(403).json({

      error: 'Este módulo não está liberado para sua instituição. Contate o suporte da plataforma.',

    });

    return;

  }



  try {

    await writePlaceholderModule(def.firestoreDocId, {

      notes: body.notes,

      apiKey: body.apiKey,

      clientId: body.clientId,

      clientSecret: body.clientSecret,

      updatedBy: admin?.email ?? admin?.uid,

    });

    const doc = await readPlaceholderModule(def.firestoreDocId);

    res.json({ ok: true, module: buildPlaceholderPublic(def.id, doc) });

  } catch (err) {

    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao salvar.' });

  }

});



router.get('/modules/:moduleId', async (req, res) => {

  const moduleId = String(req.params.moduleId ?? '').trim();

  const def = getModuleDefinition(moduleId);

  if (!def) {

    res.status(404).json({ error: 'Módulo não encontrado.' });

    return;

  }



  const tenantId = resolveTenantId(req);

  const platformEnabled = await isTenantIntegrationModuleEnabled(tenantId, def.id);



  if (def.id === 'asaas') {

    const cfg = await getAsaasConfigEffective(tenantId);

    const doc = await readAsaasIntegrationDoc(tenantId);

    res.json({

      ...buildIntegrationPublic(doc, {

        environment: cfg.env,

        enabled: cfg.enabled,

        sandboxKey: cfg.env === 'sandbox' ? cfg.apiKey : '',

        productionKey: cfg.env === 'production' ? cfg.apiKey : '',

        webhookToken: cfg.webhookToken,

      }),

      platformEnabled,

    });

    return;

  }



  if (def.id === 'resend') {

    const cfg = await getCertificateEmailEffectiveConfig();

    const doc = await readResendIntegrationDoc();

    res.json({

      ...buildResendIntegrationPublic(doc, {

        environment: cfg.environment,

        enabled: cfg.enabled,

        sandboxKey: '',

        productionKey: '',

        fromAddressSandbox: cfg.fromAddress,

        fromAddressProduction: cfg.fromAddress,

      }),

      platformEnabled,

    });

    return;

  }



  if (def.id === 'comunicachat') {

    const cfg = await getComunicaChatEffectiveConfig(tenantId);

    const doc = await readComunicaChatIntegrationDoc(tenantId);

    res.json({

      ...buildComunicaChatIntegrationPublic(doc, {

        enabled: process.env.COMUNICACHAT_ENABLED === 'true',

        clientToken: '',

        channelId: cfg.channelId,

      }),

      platformEnabled,

      providerReady: cfg.providerReady,

    });

    return;

  }



  const doc = await readPlaceholderModule(def.firestoreDocId);

  res.json({

    ...buildPlaceholderPublic(def.id, doc),

    platformEnabled,

    enabled: platformEnabled,

  });

});



export default router;

