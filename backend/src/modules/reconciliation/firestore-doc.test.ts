import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { omitUndefinedFields } from './firestore-doc.js';

describe('omitUndefinedFields', () => {
  it('remove bankCode indefinido antes de gravar no Firestore', () => {
    const doc = omitUndefinedFields({
      tenantId: 'cdl-paulo-afonso',
      source: 'ofx',
      bankCode: undefined,
      fileName: 'extrato.ofx',
    });
    assert.equal('bankCode' in doc, false);
    assert.equal(doc.fileName, 'extrato.ofx');
  });

  it('preserva FieldValue e strings vazias', () => {
    const sentinel = { _methodName: 'serverTimestamp' };
    const doc = omitUndefinedFields({
      reason: '',
      created_at: sentinel,
      bankReference: undefined,
    });
    assert.equal(doc.reason, '');
    assert.equal(doc.created_at, sentinel);
    assert.equal('bankReference' in doc, false);
  });
});
