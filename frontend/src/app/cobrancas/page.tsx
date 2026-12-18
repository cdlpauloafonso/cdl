'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import {
  createPublicPixAgrupado,
  fetchPublicCobrancaPdf,
  fetchPublicCobrancas,
  fetchPublicPixAgrupado,
  formatCentsBRL,
  type PublicCobrancaPacote,
  type PublicCobrancaTitulo,
  type PublicPixAgrupado,
} from '@/lib/billing-pay-api';
import { openPdf } from '@/lib/open-pdf';

const PIX_POLL_MS = 5000;

function formatBrDate(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split('-');
  if (!year || !month || !day) return iso;
  return `${day}/${month}/${year}`;
}

function formatBrDateTime(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function sameIds(left: string[], right: Set<string>): boolean {
  return left.length === right.size && left.every((id) => right.has(id));
}

function CobrancasContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get('t')?.trim() ?? '';
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pacote, setPacote] = useState<PublicCobrancaPacote | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [openingPdf, setOpeningPdf] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bundle, setBundle] = useState<PublicPixAgrupado | null>(null);
  const [generating, setGenerating] = useState(false);
  const [bundleError, setBundleError] = useState<string | null>(null);

  const applyPacote = useCallback((data: PublicCobrancaPacote) => {
    setPacote(data);
    const active = data.pixAgrupado ?? null;
    const openIds = new Set(data.titles.map((titulo) => titulo.invoiceId));
    setBundle((current) => (current?.status === 'paid' ? current : active));
    setSelected(
      active && active.invoiceIds.every((id) => openIds.has(id)) ? new Set(active.invoiceIds) : openIds,
    );
  }, []);

  useEffect(() => {
    if (!bundle || bundle.status !== 'pending' || !token) return;
    const bundleId = bundle.id;
    const timer = window.setInterval(() => {
      fetchPublicPixAgrupado(token, bundleId)
        .then((latest) => {
          setBundle(latest);
          if (latest.status === 'paid') {
            void fetchPublicCobrancas(token).then(applyPacote).catch(() => undefined);
          }
        })
        .catch(() => undefined);
    }, PIX_POLL_MS);
    return () => window.clearInterval(timer);
  }, [bundle, token, applyPacote]);

  useEffect(() => {
    if (searchParams.get('preview') === '1' && process.env.NODE_ENV !== 'production') {
      applyPacote({
        associateName: 'CFC BTN PAULO AFONSO',
        document: '12.348.353/0001-66',
        url: '',
        titles: [
          {
            invoiceId: 'a',
            faturaLabel: 'Fatura setembro/2026',
            dueDate: '2026-09-15',
            amountCents: 4182,
            nossoNumero: '207850',
            linhaDigitavel: '75691301770104136310002078500010315700000004182',
            pixPayload: '00020101021226950014br.gov.bcb.pix2573pix.sicoob.com.br/qr/payload/v2/cobv/exemplo',
            atrasado: true,
          },
          {
            invoiceId: 'b',
            faturaLabel: 'Fatura agosto/2026',
            dueDate: '2026-08-15',
            amountCents: 4182,
            nossoNumero: '207100',
            linhaDigitavel: '75691301770104136310002071000010312600000004182',
            pixPayload: '00020101021226950014br.gov.bcb.pix2573pix.sicoob.com.br/qr/payload/v2/cobv/exemplo2',
            atrasado: true,
          },
        ],
      });
      setLoading(false);
      return;
    }
    if (!token) {
      setError('Link inválido.');
      setLoading(false);
      return;
    }
    fetchPublicCobrancas(token)
      .then(applyPacote)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Erro ao carregar.'))
      .finally(() => setLoading(false));
  }, [token, searchParams, applyPacote]);

  function toggleTitulo(invoiceId: string) {
    setBundleError(null);
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(invoiceId)) next.delete(invoiceId);
      else next.add(invoiceId);
      return next;
    });
  }

  function toggleTodos(titles: PublicCobrancaTitulo[]) {
    setBundleError(null);
    setSelected((current) =>
      current.size === titles.length ? new Set() : new Set(titles.map((titulo) => titulo.invoiceId)),
    );
  }

  async function gerarPixAgrupado() {
    if (selected.size === 0) return;
    setGenerating(true);
    setBundleError(null);
    try {
      setBundle(await createPublicPixAgrupado(token, [...selected]));
    } catch (err) {
      setBundleError(err instanceof Error ? err.message : 'Não foi possível gerar o Pix.');
    } finally {
      setGenerating(false);
    }
  }

  async function copyText(id: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(id);
      window.setTimeout(() => setCopied((current) => (current === id ? null : current)), 1600);
    } catch {
      setCopied(null);
    }
  }

  async function openBoleto(titulo: PublicCobrancaTitulo) {
    setOpeningPdf(titulo.invoiceId);
    try {
      const result = await fetchPublicCobrancaPdf(token, titulo.invoiceId);
      openPdf(result.pdf, `boleto-${result.nossoNumero}.pdf`);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Falha ao abrir o boleto.');
    } finally {
      setOpeningPdf(null);
    }
  }

  if (loading) {
    return <p className="px-4 py-16 text-center text-slate-500">Carregando cobranças…</p>;
  }

  if (error || !pacote) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="text-lg font-semibold text-slate-900">Cobrança indisponível</h1>
        <p className="mt-2 text-sm text-slate-600">{error ?? 'Não foi possível abrir os títulos.'}</p>
      </div>
    );
  }

  const total = pacote.titles.reduce((sum, titulo) => sum + titulo.amountCents, 0);
  const selectedTitles = pacote.titles.filter((titulo) => selected.has(titulo.invoiceId));
  const selectedTotal = selectedTitles.reduce((sum, titulo) => sum + titulo.amountCents, 0);
  const bundleForSelection = bundle?.status === 'pending' && sameIds(bundle.invoiceIds, selected) ? bundle : null;

  return (
    <div className="folha-root">
      <style>{`
        .folha-root {
          min-height: 100vh;
          background: #e8edf3;
          color: #172033;
        }
        .folha-miolo {
          width: min(100%, 210mm);
          margin: 0 auto;
          padding: 16px 12px 32px;
        }
        .folha {
          background: #fff;
          border-top: 8px solid #1e3a8a;
          margin-bottom: 16px;
          padding: 22px 18px 26px;
        }
        .folha-topo {
          display: flex;
          justify-content: space-between;
          gap: 16px;
          align-items: flex-start;
        }
        .folha-marca {
          margin: 0;
          color: #1e3a8a;
          font-size: 15px;
          font-weight: 700;
          line-height: 1.25;
        }
        .folha-sub {
          margin: 4px 0 0;
          color: #5c6b80;
          font-size: 13px;
        }
        .folha h1, .folha h2 {
          margin: 14px 0 0;
          font-size: 28px;
          line-height: 1.15;
          font-weight: 700;
        }
        .pagador {
          margin: 8px 0 0;
          font-size: 16px;
        }
        .aviso {
          margin: 16px 0 0;
          color: #9f1239;
          font-size: 13px;
          line-height: 1.45;
        }
        .indice {
          width: 100%;
          margin-top: 18px;
          border-collapse: collapse;
          font-size: 14px;
        }
        .indice th {
          text-align: left;
          font-weight: 600;
          color: #5c6b80;
          padding: 0 8px 8px 0;
          border-bottom: 1px solid #d5deea;
        }
        .indice td {
          padding: 10px 8px 10px 0;
          border-bottom: 1px solid #e6edf5;
          vertical-align: baseline;
        }
        .indice a { color: inherit; text-decoration: none; }
        .indice a:hover { text-decoration: underline; }
        .valor-forte { font-variant-numeric: tabular-nums; font-weight: 700; }
        .atrasado { color: #9f1239; }
        .valores {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 12px;
          margin-top: 18px;
        }
        .valores span {
          display: block;
          color: #5c6b80;
          font-size: 13px;
        }
        .valores strong {
          display: block;
          margin-top: 2px;
          font-size: 26px;
          font-weight: 700;
          font-variant-numeric: tabular-nums;
          line-height: 1.1;
        }
        .pix {
          margin-top: 22px;
          background: #e7f7f4;
          border: 1px solid #8fd9cc;
          padding: 16px 14px 18px;
        }
        .pix-marca {
          display: inline-block;
          background: #32bcad;
          color: #07352f;
          font-weight: 800;
          font-size: 13px;
          letter-spacing: 0.04em;
          padding: 3px 8px;
        }
        .pix h3 {
          margin: 10px 0 0;
          font-size: 22px;
          line-height: 1.2;
        }
        .pix p { margin: 6px 0 0; font-size: 14px; line-height: 1.45; }
        .qr {
          width: min(78vw, 280px);
          margin: 16px auto 0;
          background: #fff;
          padding: 12px;
          text-align: center;
        }
        .qr svg { width: 100% !important; height: auto !important; }
        .qr figcaption {
          margin-top: 8px;
          font-weight: 700;
          font-size: 15px;
        }
        .acoes, .barra {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }
        .acoes { margin-top: 14px; }
        .barra { justify-content: space-between; align-items: center; margin-bottom: 12px; }
        .btn {
          border: 0;
          background: #1e3a8a;
          color: #fff;
          font: inherit;
          font-size: 14px;
          font-weight: 600;
          padding: 12px 14px;
          cursor: pointer;
        }
        .btn-pix { background: #0f766e; width: 100%; }
        .btn-claro {
          background: #fff;
          color: #172033;
          border: 1px solid #c5d0de;
        }
        .btn:disabled { opacity: 0.6; cursor: wait; }
        .linha {
          margin-top: 18px;
          font-size: 13px;
          line-height: 1.5;
          word-break: break-all;
        }
        .linha b { display: block; margin-bottom: 4px; }
        .rodape { margin: 22px 0 0; color: #5c6b80; font-size: 12px; }
        .indice .sel { width: 28px; }
        .indice .sel input { width: 18px; height: 18px; cursor: pointer; accent-color: #0f766e; }
        .aguardando { color: #0f5132; font-size: 13px; }
        .erro { color: #9f1239; font-weight: 600; }
        @media (max-width: 640px) {
          .indice thead { display: none; }
          .indice, .indice tbody, .indice tr, .indice td { display: block; width: 100%; }
          .indice tr { padding: 8px 0; border-bottom: 1px solid #e6edf5; }
          .indice td { border: 0; padding: 2px 0; }
          .indice td.sel { width: 100%; display: flex; align-items: center; }
          .indice td::before {
            content: attr(data-label);
            display: inline-block;
            min-width: 92px;
            color: #5c6b80;
          }
        }
        @page { size: A4 portrait; margin: 12mm; }
        @media print {
          .no-print { display: none !important; }
          .folha-root, body { background: #fff !important; }
          .folha-miolo { width: auto; padding: 0; }
          .folha {
            break-after: page;
            page-break-after: always;
            margin: 0;
            min-height: 250mm;
          }
          .folha:last-child { break-after: auto; page-break-after: auto; }
          .qr { width: 78mm; }
        }
      `}</style>

      <div className="folha-miolo">
        <div className="barra no-print">
          <p className="folha-sub">Layout da CDL para pagar e imprimir. Cada título sai numa folha retrato.</p>
          <button type="button" className="btn" onClick={() => window.print()}>
            Imprimir
          </button>
        </div>

        <section className="folha">
          <div className="folha-topo">
            <div>
              <p className="folha-marca">Câmara de Dirigentes Lojistas de Paulo Afonso</p>
              <p className="folha-sub">CDL Paulo Afonso</p>
            </div>
            <p className="folha-sub">
              {pacote.titles.length === 0 ? 'Sem títulos em aberto' : `${pacote.titles.length} títulos · ${formatCentsBRL(total)}`}
            </p>
          </div>
          <h1>Cobranças em aberto</h1>
          <p className="pagador">{pacote.associateName}</p>
          {pacote.document && <p className="folha-sub">CPF/CNPJ {pacote.document}</p>}
          <p className="aviso">
            Confira no banco se o beneficiário é a Câmara de Dirigentes Lojistas de Paulo Afonso antes de pagar.
          </p>

          {pacote.titles.length > 0 && (
            <table className="indice">
              <thead>
                <tr>
                  <th className="no-print sel">
                    <input
                      type="checkbox"
                      aria-label="Selecionar todos os títulos"
                      checked={selected.size === pacote.titles.length}
                      onChange={() => toggleTodos(pacote.titles)}
                    />
                  </th>
                  <th>Vencimento</th>
                  <th>Valor</th>
                  <th>Fatura</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                {pacote.titles.map((titulo) => (
                  <tr key={titulo.invoiceId}>
                    <td data-label="Incluir no Pix" className="no-print sel">
                      <input
                        type="checkbox"
                        aria-label={`Incluir ${titulo.faturaLabel} no Pix único`}
                        checked={selected.has(titulo.invoiceId)}
                        onChange={() => toggleTitulo(titulo.invoiceId)}
                      />
                    </td>
                    <td data-label="Vencimento">
                      <a href={`#titulo-${titulo.invoiceId}`}>{formatBrDate(titulo.dueDate)}</a>
                    </td>
                    <td data-label="Valor" className="valor-forte">
                      {formatCentsBRL(titulo.amountCents)}
                    </td>
                    <td data-label="Fatura">{titulo.faturaLabel}</td>
                    <td data-label="Situação" className={titulo.atrasado ? 'atrasado' : undefined}>
                      {titulo.atrasado ? 'Vencido' : 'A vencer'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {bundle?.status === 'paid' && (
            <section className="pix no-print">
              <span className="pix-marca">PIX</span>
              <h3>Pagamento confirmado</h3>
              <p>
                Recebemos {formatCentsBRL(bundle.amountCents)}. {bundle.invoiceIds.length === 1 ? 'O título foi quitado.' : `Os ${bundle.invoiceIds.length} títulos foram quitados.`}
              </p>
            </section>
          )}

          {pacote.titles.length > 0 && (
            <section className="pix no-print">
              <span className="pix-marca">PIX</span>
              <h3>Pagar os títulos selecionados num Pix só</h3>
              <p>
                {selectedTitles.length === 0
                  ? 'Marque na lista os títulos que deseja pagar.'
                  : `${selectedTitles.length} ${selectedTitles.length === 1 ? 'título selecionado' : 'títulos selecionados'} · ${formatCentsBRL(selectedTotal)}`}
              </p>
              <p>
                Use esta opção se o QR Code de algum título vencido der erro no banco. Os títulos só são quitados
                quando o banco confirmar o pagamento deste Pix.
              </p>

              {bundleForSelection ? (
                <>
                  <figure className="qr">
                    <QRCodeSVG value={bundleForSelection.pixCopyPaste} size={280} level="M" includeMargin />
                    <figcaption>Pix único · {formatCentsBRL(bundleForSelection.amountCents)}</figcaption>
                  </figure>
                  <div className="acoes">
                    <button
                      type="button"
                      className="btn btn-pix"
                      onClick={() => void copyText('pix-agrupado', bundleForSelection.pixCopyPaste)}
                    >
                      {copied === 'pix-agrupado' ? 'Pix copiado' : 'Copiar código Pix'}
                    </button>
                  </div>
                  <p className="aguardando">
                    Válido até {formatBrDateTime(bundleForSelection.expiresAt)}. Aguardando pagamento… esta página
                    atualiza sozinha quando o banco confirmar.
                  </p>
                </>
              ) : (
                <div className="acoes">
                  <button
                    type="button"
                    className="btn btn-pix"
                    disabled={generating || selectedTitles.length === 0}
                    onClick={() => void gerarPixAgrupado()}
                  >
                    {generating
                      ? 'Gerando Pix…'
                      : selectedTitles.length === 0
                        ? 'Selecione ao menos um título'
                        : `Gerar Pix de ${formatCentsBRL(selectedTotal)}`}
                  </button>
                </div>
              )}
              {bundle && !bundleForSelection && bundle.status === 'pending' && (
                <p className="aguardando">Gerar um novo Pix cancela o QR anterior, que ainda não foi pago.</p>
              )}
              {bundle && (bundle.status === 'expired' || bundle.status === 'cancelled') && !bundleForSelection && (
                <p className="aguardando">O Pix anterior expirou ou foi cancelado. Gere um novo para pagar.</p>
              )}
              {bundleError && <p className="erro">{bundleError}</p>}
            </section>
          )}
        </section>

        {pacote.titles.map((titulo, index) => (
          <article key={titulo.invoiceId} id={`titulo-${titulo.invoiceId}`} className="folha">
            <div className="folha-topo">
              <div>
                <p className="folha-marca">CDL Paulo Afonso</p>
                <p className="folha-sub">
                  Título {index + 1} de {pacote.titles.length}
                  {titulo.nossoNumero ? ` · Nosso número ${titulo.nossoNumero}` : ''}
                </p>
              </div>
              <p className={titulo.atrasado ? 'atrasado' : 'folha-sub'}>{titulo.atrasado ? 'Vencido' : 'A vencer'}</p>
            </div>
            <h2>{titulo.faturaLabel}</h2>
            <p className="pagador">{pacote.associateName}</p>

            <div className="valores">
              <p>
                <span>Valor</span>
                <strong>{formatCentsBRL(titulo.amountCents)}</strong>
              </p>
              <p>
                <span>Vencimento</span>
                <strong>{formatBrDate(titulo.dueDate)}</strong>
              </p>
            </div>

            <section className="pix">
              <span className="pix-marca">PIX</span>
              <h3>Pague preferencialmente pelo Pix</h3>
              <p>Aponte a câmera do aplicativo do banco para o QR Code Pix. A confirmação chega na hora.</p>
              {titulo.pixPayload ? (
                <figure className="qr">
                  <QRCodeSVG value={titulo.pixPayload} size={280} level="M" includeMargin />
                  <figcaption>QR Code Pix</figcaption>
                </figure>
              ) : (
                <p>Este título ainda não tem QR Code Pix. Use a linha digitável ou o boleto do banco.</p>
              )}
              {titulo.pixPayload && (
                <div className="acoes no-print">
                  <button type="button" className="btn btn-pix" onClick={() => void copyText(`pix-${titulo.invoiceId}`, titulo.pixPayload)}>
                    {copied === `pix-${titulo.invoiceId}` ? 'Pix copiado' : 'Copiar código Pix'}
                  </button>
                </div>
              )}
              {titulo.atrasado && (
                <p className="no-print">
                  Se o banco recusar este QR Code, gere um Pix único na lista de cobranças no topo desta página.
                </p>
              )}
            </section>

            {titulo.linhaDigitavel && (
              <div className="linha">
                <b>Se preferir o boleto, use a linha digitável</b>
                {titulo.linhaDigitavel}
                <div className="acoes no-print">
                  <button type="button" className="btn btn-claro" onClick={() => void copyText(`linha-${titulo.invoiceId}`, titulo.linhaDigitavel)}>
                    {copied === `linha-${titulo.invoiceId}` ? 'Linha copiada' : 'Copiar linha'}
                  </button>
                  <button type="button" className="btn btn-claro" disabled={openingPdf === titulo.invoiceId} onClick={() => void openBoleto(titulo)}>
                    {openingPdf === titulo.invoiceId ? 'Abrindo…' : 'Boleto do banco'}
                  </button>
                </div>
              </div>
            )}

            <p className="rodape">Beneficiário: CDL de Paulo Afonso, Câmara de Dirigentes Lojistas.</p>
          </article>
        ))}
      </div>
    </div>
  );
}

export default function CobrancasPage() {
  return (
    <Suspense fallback={<p className="px-4 py-16 text-center text-slate-500">Carregando cobranças…</p>}>
      <CobrancasContent />
    </Suspense>
  );
}
