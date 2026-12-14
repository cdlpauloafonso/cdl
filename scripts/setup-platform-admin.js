#!/usr/bin/env node
/**
 * Concede claim platformAdmin + documento /platformAdmins/{uid}.
 *
 * Uso:
 *   node scripts/setup-platform-admin.js --serviceAccount=./service-account.json corevostartup@gmail.com
 *   GOOGLE_APPLICATION_CREDENTIALS=./service-account.json node scripts/setup-platform-admin.js corevostartup@gmail.com
 *
 * Também aceita FIREBASE_SERVICE_ACCOUNT_JSON no ambiente ou em backend/.env
 */
const path = require('path');
const fs = require('fs');

function loadBackendEnv() {
  const envPath = path.join(__dirname, '..', 'backend', '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (m && !process.env[m[1].trim()]) {
      let v = m[2].trim();
      if ((v.startsWith("'") && v.endsWith("'")) || (v.startsWith('"') && v.endsWith('"'))) {
        v = v.slice(1, -1);
      }
      process.env[m[1].trim()] = v;
    }
  }
}

async function main() {
  loadBackendEnv();
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv.includes('--help')) {
    console.log('Uso: node scripts/setup-platform-admin.js [--serviceAccount=./service-account.json] email@exemplo.com');
    process.exit(0);
  }

  let serviceAccountPath;
  const email = argv.find((a) => !a.startsWith('--'));
  for (const a of argv) {
    if (a.startsWith('--serviceAccount=')) serviceAccountPath = a.split('=')[1];
  }

  if (!email) {
    console.error('Informe o e-mail do superadmin.');
    process.exit(1);
  }

  if (!serviceAccountPath && process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    serviceAccountPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  }

  let serviceAccount;
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (!serviceAccountPath && rawJson) {
    try {
      serviceAccount = JSON.parse(rawJson);
    } catch {
      console.error('FIREBASE_SERVICE_ACCOUNT_JSON inválido no .env');
      process.exit(1);
    }
  }

  if (!serviceAccount && serviceAccountPath) {
    const fullPath = path.resolve(serviceAccountPath);
    if (!fs.existsSync(fullPath)) {
      console.error('Arquivo não encontrado:', fullPath);
      process.exit(1);
    }
    serviceAccount = require(fullPath);
  }

  if (!serviceAccount) {
    console.error(
      'Credencial Firebase ausente. Use --serviceAccount=./service-account.json ou defina FIREBASE_SERVICE_ACCOUNT_JSON em backend/.env',
    );
    process.exit(1);
  }

  const admin = require(path.join(__dirname, '..', 'backend', 'node_modules', 'firebase-admin'));
  if (!admin.apps.length) {
    admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
  }

  console.log('Buscando usuário:', email);
  const user = await admin.auth().getUserByEmail(email);
  const existing = (await admin.auth().getUser(user.uid)).customClaims ?? {};

  await admin.auth().setCustomUserClaims(user.uid, {
    ...existing,
    platformAdmin: true,
    admin: existing.admin ?? true,
  });

  await admin.firestore().collection('platformAdmins').doc(user.uid).set(
    {
      email,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      isActive: true,
    },
    { merge: true },
  );

  await admin.auth().revokeRefreshTokens(user.uid);

  console.log(`✅ Superadmin configurado: ${email}`);
  console.log(`   UID: ${user.uid}`);
  console.log('   Faça logout/login no admin e acesse /platform');
}

main().catch((err) => {
  console.error('Erro:', err.message || err);
  process.exit(1);
});
