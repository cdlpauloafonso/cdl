import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSpcBasicAuthHeader,
  consultaUrlForEnvironment,
  runSpcConsulta,
  SPC_CONSULTA_URL_HOMOLOG,
  SPC_CONSULTA_URL_PROD,
  type FetchLike,
} from './client.js';

describe('SPC client', () => {
  it('selects homolog and prod URLs', () => {
    assert.equal(consultaUrlForEnvironment('homolog'), SPC_CONSULTA_URL_HOMOLOG);
    assert.equal(consultaUrlForEnvironment('prod'), SPC_CONSULTA_URL_PROD);
  });

  it('builds Basic Auth header', () => {
    const header = buildSpcBasicAuthHeader('user', 'pass');
    const expected = `Basic ${Buffer.from('user:pass', 'utf8').toString('base64')}`;
    assert.equal(header, expected);
  });

  it('posts JSON with Authorization to the correct URL', async () => {
    let capturedUrl = '';
    let capturedInit: { method?: string; headers?: Record<string, string>; body?: string } = {};

    const fetchMock: FetchLike = async (url, init) => {
      capturedUrl = url;
      capturedInit = init ?? {};
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ protocolo: '123' }),
      };
    };

    const result = await runSpcConsulta(
      { environment: 'homolog', username: 'ws-user', password: 'ws-secret' },
      {
        codigoProduto: '325',
        tipoConsumidor: 'F',
        documentoConsumidor: '12345678901',
        codigoInsumoOpcional: [5180],
      },
      fetchMock
    );

    assert.equal(capturedUrl, SPC_CONSULTA_URL_HOMOLOG);
    assert.equal(capturedInit.method, 'POST');
    assert.equal(capturedInit.headers?.Authorization, buildSpcBasicAuthHeader('ws-user', 'ws-secret'));
    assert.equal(capturedInit.headers?.['Content-Type'], 'application/json');

    const body = JSON.parse(capturedInit.body ?? '{}') as Record<string, unknown>;
    assert.equal(body.codigoProduto, '325');
    assert.deepEqual(body.codigoInsumoOpcional, [5180]);

    assert.deepEqual(result, { protocolo: '123' });
  });

  it('uses prod URL when environment is prod', async () => {
    let capturedUrl = '';
    const fetchMock: FetchLike = async (url) => {
      capturedUrl = url;
      return { ok: true, status: 200, text: async () => '{}' };
    };

    await runSpcConsulta(
      { environment: 'prod', username: 'u', password: 'p' },
      {
        codigoProduto: '1',
        tipoConsumidor: 'J',
        documentoConsumidor: '12345678000199',
        codigoInsumoOpcional: [],
      },
      fetchMock
    );

    assert.equal(capturedUrl, SPC_CONSULTA_URL_PROD);
  });
});