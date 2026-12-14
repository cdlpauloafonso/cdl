/**
 * Validação local — Fase E (parsers + match engine offline).
 *
 * Uso: npx tsx scripts/validate-reconciliation.ts
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseOfxContent } from '../src/modules/reconciliation/parsers/ofx-parser.js';
import { parseCsvContent } from '../src/modules/reconciliation/parsers/csv-parser.js';
import { daysOffsetFromDue } from '../src/modules/collections/scheduler.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const fixtures = join(root, 'scripts', 'fixtures');

let passed = 0;
let failed = 0;

function assert(name: string, condition: boolean, detail?: string) {
  if (condition) {
    console.log(`  ✓ ${name}`);
    passed += 1;
  } else {
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
    failed += 1;
  }
}

console.log('\n=== Validação Fase E — Conciliação ===\n');

console.log('1. Parser OFX');
const ofxText = readFileSync(join(fixtures, 'extrato-sample.ofx'), 'utf-8');
const ofxLines = parseOfxContent(ofxText);
assert('OFX: extrai 2 créditos (ignora débito)', ofxLines.length === 2, `got ${ofxLines.length}`);
assert(
  'OFX: valor 15000 centavos',
  ofxLines.some((l) => l.amountCents === 15000),
  JSON.stringify(ofxLines.map((l) => l.amountCents)),
);
assert(
  'OFX: FITID como externalReference',
  ofxLines.some((l) => l.externalReference === 'PIX-E2E-ABC123'),
);
assert(
  'OFX: data 2026-07-05',
  ofxLines.some((l) => l.transactionDate === '2026-07-05'),
);
assert(
  'OFX: segundo crédito 200.00 → 20000',
  ofxLines.some((l) => l.amountCents === 20000),
);

console.log('\n2. Parser CSV');
const csvText = readFileSync(join(fixtures, 'extrato-sample.csv'), 'utf-8');
const csvLines = parseCsvContent(csvText);
assert('CSV: extrai 2 créditos (ignora débito)', csvLines.length === 2, `got ${csvLines.length}`);
assert(
  'CSV: valor 15000 centavos',
  csvLines.some((l) => l.amountCents === 15000),
);
assert(
  'CSV: data 10/07/2026 → 2026-07-10',
  csvLines.some((l) => l.transactionDate === '2026-07-10'),
);

console.log('\n3. Utilitários de data (match engine)');
assert('daysOffset: vencimento hoje = 0', daysOffsetFromDue('2026-07-10', '2026-07-10') === 0);
assert(
  'daysOffset: 3 dias após vencimento = 3',
  daysOffsetFromDue('2026-07-07', '2026-07-10') === 3,
);

console.log('\n4. API local');
try {
  const res = await fetch('http://localhost:4000/');
  const text = await res.text();
  assert('Backend responde em :4000', res.ok, `status ${res.status}`);
  assert('Backend identifica CDL API', text.includes('API CDL'), text.slice(0, 60));
} catch {
  console.log('  ⚠ Backend não está rodando em localhost:4000 (pule teste de API)');
}

console.log('\n--- Resultado ---');
console.log(`Passou: ${passed} · Falhou: ${failed}`);
if (failed > 0) {
  process.exit(1);
}
console.log('\nParsers OK. Para teste E2E completo (Firestore):');
console.log('  1. Configure FIREBASE_SERVICE_ACCOUNT_JSON no backend/.env');
console.log('  2. Admin → Conciliação bancária → importar extrato-sample.ofx');
console.log('  3. Confirme match com fatura em aberto do mesmo valor\n');
