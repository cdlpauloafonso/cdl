'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  createBroadcast,
  updateBroadcast,
  setAudienceFromAssociados,
  setAudienceFromCsv,
  startBroadcast,
  parseCsvPreview,
  uploadBroadcastMedia,
  type BroadcastMessageBlock,
} from '@/lib/whatsapp-broadcast-admin-api';
import { listAssociadosForAdmin } from '@/lib/associates-admin-api';
import type { Associado } from '@/lib/firestore';

function downloadCsvTemplate() {
  const content = 'telefone,nome,empresa\n5575999999999,Maria Silva,Loja da Maria\n';
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'modelo-campanha-whatsapp.csv';
  a.click();
  URL.revokeObjectURL(url);
}

const TOKEN_PATTERN = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

function extractTokens(text: string): string[] {
  const tokens = new Set<string>();
  for (const match of text.matchAll(TOKEN_PATTERN)) tokens.add(match[1]);
  return [...tokens];
}

type BlockType = 'text' | 'image' | 'video' | 'audio' | 'document';

type UploadStatus = 'idle' | 'uploading' | 'done' | 'error';

type ComposerBlock = {
  id: string;
  type: BlockType;
  text: string;
  caption: string;
  fileName: string;
  mode: 'upload' | 'url';
  file: File | null;
  url: string;
  uploadStatus: UploadStatus;
  uploadError: string;
};

const BLOCK_LABEL: Record<BlockType, string> = {
  text: 'Texto',
  image: 'Imagem',
  video: 'Vídeo',
  audio: 'Áudio',
  document: 'Documento',
};

const MEDIA_ACCEPT: Record<Exclude<BlockType, 'text'>, string> = {
  image: 'image/*',
  video: 'video/*',
  audio: 'audio/*',
  document: '.pdf,.doc,.docx,.xls,.xlsx',
};

function newBlock(type: BlockType): ComposerBlock {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    type,
    text: '',
    caption: '',
    fileName: '',
    mode: 'upload',
    file: null,
    url: '',
    uploadStatus: 'idle',
    uploadError: '',
  };
}

function blocksToTokenSource(blocks: ComposerBlock[]): string {
  return blocks
    .map((b) => (b.type === 'text' ? b.text : b.type === 'image' || b.type === 'video' ? b.caption : ''))
    .join(' ');
}

export default function NewWhatsAppBroadcastPage() {
  const router = useRouter();

  const [name, setName] = useState('');
  const [blocks, setBlocks] = useState<ComposerBlock[]>([newBlock('text')]);
  const [delayMinSec, setDelayMinSec] = useState(20);
  const [delayMaxSec, setDelayMaxSec] = useState(60);

  const [audienceTab, setAudienceTab] = useState<'associados' | 'csv'>('associados');
  const [associadoMode, setAssociadoMode] = useState<'all' | 'manual'>('all');
  const [associadoStatus, setAssociadoStatus] = useState('');

  const [allAssociados, setAllAssociados] = useState<Associado[] | null>(null);
  const [loadingAssociados, setLoadingAssociados] = useState(false);
  const [associadoSearch, setAssociadoSearch] = useState('');
  const [selectedAssociadoIds, setSelectedAssociadoIds] = useState<Set<string>>(new Set());

  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [csvPreview, setCsvPreview] = useState<{ headers: string[]; rows: string[][] } | null>(null);
  const [csvPhoneCol, setCsvPhoneCol] = useState('');
  const [csvNameCol, setCsvNameCol] = useState('');
  const [csvVarCols, setCsvVarCols] = useState<Record<string, string>>({});

  const [saving, setSaving] = useState(false);
  const [savingStep, setSavingStep] = useState('');
  const [error, setError] = useState('');

  // Mídia (imagem/vídeo/áudio/documento) sobe pro nosso servidor (URL pública estável).
  // ImgBB não serve aqui: o ComunicaChat/WhatsApp costuma falhar ao baixar i.ibb.co e ainda
  // assim responder OK no texto — a campanha marca "Enviada" sem a imagem chegar.
  // Criamos um rascunho no 1º upload e reaproveitamos o ID (draftCreationPromiseRef evita
  // dois rascunhos se uploads dispararem juntos).
  const draftIdRef = useRef<string | null>(null);
  const draftCreationPromiseRef = useRef<Promise<string> | null>(null);

  async function ensureDraftId(): Promise<string> {
    if (draftIdRef.current) return draftIdRef.current;
    if (!draftCreationPromiseRef.current) {
      draftCreationPromiseRef.current = createBroadcast({
        name: name.trim() || 'Rascunho sem título',
        messageBlocks: [{ type: 'text', text: name.trim() || 'Rascunho' }],
        delayMinSec,
        delayMaxSec,
      }).then((b) => {
        draftIdRef.current = b.id;
        return b.id;
      });
    }
    return draftCreationPromiseRef.current;
  }

  const tokens = useMemo(() => extractTokens(blocksToTokenSource(blocks)), [blocks]);
  const extraTokens = tokens.filter((t) => t !== 'nome' && t !== 'empresa');

  useEffect(() => {
    if (audienceTab !== 'associados' || associadoMode !== 'manual' || allAssociados !== null) return;
    setLoadingAssociados(true);
    listAssociadosForAdmin()
      .then(setAllAssociados)
      .catch(() => setAllAssociados([]))
      .finally(() => setLoadingAssociados(false));
  }, [audienceTab, associadoMode, allAssociados]);

  const filteredAssociados = useMemo(() => {
    const list = allAssociados ?? [];
    const term = associadoSearch.trim().toLowerCase();
    const active = list.filter((a) => a.status !== 'desativado');
    if (!term) return active;
    return active.filter(
      (a) => a.nome?.toLowerCase().includes(term) || a.empresa?.toLowerCase().includes(term),
    );
  }, [allAssociados, associadoSearch]);

  function toggleAssociadoSelected(id: string) {
    setSelectedAssociadoIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleCsvSelect(file: File) {
    setCsvFile(file);
    const text = await file.text();
    const preview = parseCsvPreview(text);
    setCsvPreview(preview);
    setCsvPhoneCol('');
    setCsvNameCol('');
    setCsvVarCols({});
  }

  function addBlock(type: BlockType) {
    setBlocks((prev) => [...prev, newBlock(type)]);
  }

  function updateBlockField<K extends keyof ComposerBlock>(id: string, field: K, value: ComposerBlock[K]) {
    setBlocks((prev) => prev.map((b) => (b.id === id ? { ...b, [field]: value } : b)));
  }

  function removeBlock(id: string) {
    setBlocks((prev) => prev.filter((b) => b.id !== id));
  }

  function moveBlock(id: string, dir: -1 | 1) {
    setBlocks((prev) => {
      const idx = prev.findIndex((b) => b.id === id);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  }

  async function handleBlockFile(id: string, file: File | null) {
    const block = blocks.find((b) => b.id === id);
    if (!block) return;
    if (!file) {
      setBlocks((prev) => prev.map((b) => (b.id === id ? { ...b, file: null } : b)));
      return;
    }

    setBlocks((prev) =>
      prev.map((b) =>
        b.id === id
          ? {
              ...b,
              file,
              fileName: b.type === 'document' ? file.name : b.fileName,
              uploadStatus: 'uploading',
              uploadError: '',
              url: '',
            }
          : b,
      ),
    );

    try {
      const broadcastId = await ensureDraftId();
      const url = (await uploadBroadcastMedia(broadcastId, file)).url;
      setBlocks((prev) => prev.map((b) => (b.id === id ? { ...b, url, uploadStatus: 'done' } : b)));
    } catch (err) {
      setBlocks((prev) =>
        prev.map((b) =>
          b.id === id
            ? {
                ...b,
                uploadStatus: 'error',
                uploadError: err instanceof Error ? err.message : 'Falha no upload.',
              }
            : b,
        ),
      );
    }
  }

  function validateBlocksStructurally(): string | null {
    if (blocks.length === 0) return 'Adicione ao menos um bloco de mensagem.';
    for (const b of blocks) {
      if (b.type === 'text') {
        if (!b.text.trim()) return 'Blocos de texto não podem ficar vazios.';
        continue;
      }
      if (b.mode === 'url') {
        if (!b.url.trim()) return `Bloco de ${BLOCK_LABEL[b.type]} precisa de uma URL.`;
      } else {
        if (b.uploadStatus === 'uploading') {
          return `Aguarde o upload do bloco de ${BLOCK_LABEL[b.type]} terminar.`;
        }
        if (b.uploadStatus === 'error') {
          return `Bloco de ${BLOCK_LABEL[b.type]} com erro: ${b.uploadError}`;
        }
        if (!b.url.trim()) return `Bloco de ${BLOCK_LABEL[b.type]} precisa de um arquivo.`;
      }
      if (b.type === 'document' && !b.fileName.trim()) {
        return 'Informe o nome do arquivo do documento.';
      }
    }
    return null;
  }

  function validateBeforeSubmit(): string | null {
    if (!name.trim()) return 'Informe um nome para a campanha.';
    const blocksError = validateBlocksStructurally();
    if (blocksError) return blocksError;
    if (delayMinSec < 5) return 'Intervalo mínimo é 5 segundos.';
    if (delayMaxSec < delayMinSec) return 'Intervalo máximo deve ser ≥ mínimo.';
    if (audienceTab === 'associados') {
      if (extraTokens.length) {
        return `Associados só suportam as variáveis {{nome}} e {{empresa}}. Remova ou troque para importação CSV: ${extraTokens.join(', ')}`;
      }
      if (associadoMode === 'manual' && selectedAssociadoIds.size === 0) {
        return 'Selecione pelo menos um associado.';
      }
    }
    if (audienceTab === 'csv') {
      if (!csvFile || !csvPreview) return 'Selecione um arquivo CSV.';
      if (!csvPhoneCol) return 'Selecione a coluna de telefone no CSV.';
      const unmapped = extraTokens.filter((t) => !csvVarCols[t]);
      if (unmapped.length) return `Mapeie as variáveis pendentes: ${unmapped.join(', ')}`;
    }
    return null;
  }

  /** Todos os blocos já chegam aqui com upload resolvido (feito na hora que o arquivo foi escolhido). */
  function blocksToMessageBlocks(): BroadcastMessageBlock[] {
    return blocks.map((b): BroadcastMessageBlock => {
      if (b.type === 'text') return { type: 'text', text: b.text.trim() };
      if (b.type === 'image' || b.type === 'video') {
        return b.caption.trim()
          ? { type: b.type, url: b.url.trim(), caption: b.caption.trim() }
          : { type: b.type, url: b.url.trim() };
      }
      if (b.type === 'audio') return { type: 'audio', url: b.url.trim() };
      return { type: 'document', url: b.url.trim(), fileName: b.fileName.trim() };
    });
  }

  async function handleCreateAndStart(startNow: boolean) {
    const validationError = validateBeforeSubmit();
    if (validationError) {
      setError(validationError);
      return;
    }

    setSaving(true);
    setError('');
    try {
      setSavingStep('Salvando campanha...');
      const messageBlocks = blocksToMessageBlocks();
      const broadcast = draftIdRef.current
        ? await updateBroadcast(draftIdRef.current, { name: name.trim(), messageBlocks, delayMinSec, delayMaxSec })
        : await createBroadcast({ name: name.trim(), messageBlocks, delayMinSec, delayMaxSec });

      setSavingStep('Definindo público...');
      if (audienceTab === 'associados') {
        if (associadoMode === 'manual') {
          await setAudienceFromAssociados(broadcast.id, { associateIds: [...selectedAssociadoIds] });
        } else {
          await setAudienceFromAssociados(broadcast.id, associadoStatus ? { status: associadoStatus } : undefined);
        }
      } else if (csvFile) {
        await setAudienceFromCsv(broadcast.id, csvFile, {
          telefone: csvPhoneCol,
          nome: csvNameCol || undefined,
          variables: csvVarCols,
        });
      }

      if (startNow) {
        setSavingStep('Iniciando envio...');
        await startBroadcast(broadcast.id);
      }

      router.push(`/admin/comunicacao/whatsapp/detalhe?id=${broadcast.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar campanha.');
      setSaving(false);
      setSavingStep('');
    }
  }

  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl font-bold text-gray-900">Nova campanha WhatsApp</h1>
      <p className="mt-1 text-sm text-cdl-gray-text">
        Envio em massa via ComunicaChat, com intervalo aleatório entre mensagens para reduzir
        risco de bloqueio do número.
      </p>

      {error && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800">
          {error}
        </div>
      )}

      <section className="mt-6 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-gray-500">Mensagem</h3>
        <div className="mt-4 space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700" htmlFor="bc-name">
              Nome da campanha (uso interno)
            </label>
            <input
              id="bc-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Aviso de feriado — julho/2026"
              className="mt-2 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-cdl-blue focus:outline-none focus:ring-2 focus:ring-cdl-blue/30"
            />
          </div>

          <p className="text-xs text-gray-500">
            Use <code>{'{{nome}}'}</code> e <code>{'{{empresa}}'}</code> em blocos de texto/legenda
            para personalizar. Outras variáveis exigem importação CSV.
          </p>

          <div className="space-y-3">
            {blocks.map((b, idx) => (
              <div key={b.id} className="rounded-lg border border-gray-200 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                    {BLOCK_LABEL[b.type]}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => moveBlock(b.id, -1)}
                      disabled={idx === 0}
                      className="rounded px-1.5 py-0.5 text-xs text-gray-500 hover:bg-gray-100 disabled:opacity-30"
                      title="Mover para cima"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      onClick={() => moveBlock(b.id, 1)}
                      disabled={idx === blocks.length - 1}
                      className="rounded px-1.5 py-0.5 text-xs text-gray-500 hover:bg-gray-100 disabled:opacity-30"
                      title="Mover para baixo"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      onClick={() => removeBlock(b.id)}
                      className="rounded px-1.5 py-0.5 text-xs text-red-600 hover:bg-red-50"
                      title="Remover bloco"
                    >
                      Remover
                    </button>
                  </div>
                </div>

                <div className="mt-2">
                  {b.type === 'text' ? (
                    <textarea
                      value={b.text}
                      onChange={(e) => updateBlockField(b.id, 'text', e.target.value)}
                      rows={4}
                      placeholder={'Olá, {{nome}}!\n\nAvisamos que...'}
                      className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-cdl-blue focus:outline-none focus:ring-2 focus:ring-cdl-blue/30"
                    />
                  ) : (
                    <div className="space-y-2">
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => updateBlockField(b.id, 'mode', 'upload')}
                          className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                            b.mode === 'upload'
                              ? 'border-cdl-blue bg-cdl-blue/10 text-cdl-blue'
                              : 'border-gray-300 text-gray-600 hover:bg-gray-50'
                          }`}
                        >
                          Enviar arquivo
                        </button>
                        <button
                          type="button"
                          onClick={() => updateBlockField(b.id, 'mode', 'url')}
                          className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                            b.mode === 'url'
                              ? 'border-cdl-blue bg-cdl-blue/10 text-cdl-blue'
                              : 'border-gray-300 text-gray-600 hover:bg-gray-50'
                          }`}
                        >
                          Colar URL
                        </button>
                      </div>

                      {b.mode === 'upload' ? (
                        <div>
                          <input
                            type="file"
                            accept={MEDIA_ACCEPT[b.type]}
                            disabled={b.uploadStatus === 'uploading'}
                            onChange={(e) => handleBlockFile(b.id, e.target.files?.[0] ?? null)}
                            className="block w-full text-sm text-gray-600 file:mr-3 file:rounded-lg file:border-0 file:bg-cdl-blue file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-white disabled:opacity-50"
                          />
                          {b.uploadStatus === 'uploading' && (
                            <p className="mt-1 text-xs text-blue-600">Enviando {b.file?.name}...</p>
                          )}
                          {b.uploadStatus === 'done' && (
                            <p className="mt-1 text-xs text-emerald-700">✓ Enviado: {b.file?.name}</p>
                          )}
                          {b.uploadStatus === 'error' && (
                            <p className="mt-1 text-xs text-red-700">Erro: {b.uploadError}</p>
                          )}
                        </div>
                      ) : (
                        <input
                          type="text"
                          value={b.url}
                          onChange={(e) => updateBlockField(b.id, 'url', e.target.value)}
                          placeholder="https://seu-servidor.com/arquivo.jpg"
                          className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                        />
                      )}
                      {b.mode === 'url' && (
                        <p className="text-[11px] text-amber-700">
                          Prefira &quot;Enviar arquivo&quot;. Links ImgBB (i.ibb.co) costumam falhar no
                          WhatsApp mesmo com a campanha marcada como enviada.
                        </p>
                      )}

                      {(b.type === 'image' || b.type === 'video') && (
                        <div>
                          <input
                            type="text"
                            value={b.caption}
                            onChange={(e) => updateBlockField(b.id, 'caption', e.target.value)}
                            placeholder="Legenda (opcional)"
                            className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                          />
                          <p className="mt-1 text-[11px] text-gray-500">
                            Enviada como uma mensagem de texto logo após a mídia — a API não
                            suporta legenda anexada à imagem/vídeo.
                          </p>
                        </div>
                      )}

                      {b.type === 'audio' && (
                        <p className="text-[11px] text-amber-700">
                          Enviado como arquivo de áudio — o ComunicaChat não suporta o efeito de
                          nota de voz gravada na hora.
                        </p>
                      )}

                      {b.type === 'document' && (
                        <input
                          type="text"
                          value={b.fileName}
                          onChange={(e) => updateBlockField(b.id, 'fileName', e.target.value)}
                          placeholder="Nome do arquivo (ex.: catalogo.pdf)"
                          className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                        />
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            {(['text', 'image', 'video', 'audio', 'document'] as BlockType[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => addBlock(t)}
                className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50"
              >
                + {BLOCK_LABEL[t]}
              </button>
            ))}
          </div>

          {tokens.length > 0 && (
            <p className="text-xs text-gray-500">
              Variáveis detectadas: <strong>{tokens.join(', ')}</strong>
            </p>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700" htmlFor="bc-delay-min">
                Intervalo mínimo (segundos)
              </label>
              <input
                id="bc-delay-min"
                type="number"
                min={5}
                value={delayMinSec}
                onChange={(e) => setDelayMinSec(Number(e.target.value))}
                className="mt-2 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-cdl-blue focus:outline-none focus:ring-2 focus:ring-cdl-blue/30"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700" htmlFor="bc-delay-max">
                Intervalo máximo (segundos)
              </label>
              <input
                id="bc-delay-max"
                type="number"
                min={5}
                value={delayMaxSec}
                onChange={(e) => setDelayMaxSec(Number(e.target.value))}
                className="mt-2 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-cdl-blue focus:outline-none focus:ring-2 focus:ring-cdl-blue/30"
              />
            </div>
          </div>
          <div className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
            Intervalos muito curtos (menos de 15–20s) aumentam o risco do número WhatsApp ser
            bloqueado por comportamento automatizado. Use com cautela.
          </div>
        </div>
      </section>

      <section className="mt-6 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-gray-500">Público</h3>

        <div className="mt-4 flex gap-2 border-b border-gray-200">
          <button
            type="button"
            onClick={() => setAudienceTab('associados')}
            className={`border-b-2 px-3 py-2 text-sm font-medium ${
              audienceTab === 'associados'
                ? 'border-cdl-blue text-cdl-blue'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            Associados
          </button>
          <button
            type="button"
            onClick={() => setAudienceTab('csv')}
            className={`border-b-2 px-3 py-2 text-sm font-medium ${
              audienceTab === 'csv'
                ? 'border-cdl-blue text-cdl-blue'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            Importar CSV
          </button>
        </div>

        {audienceTab === 'associados' ? (
          <div className="mt-4 space-y-3">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setAssociadoMode('all')}
                className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${
                  associadoMode === 'all'
                    ? 'border-cdl-blue bg-cdl-blue/10 text-cdl-blue'
                    : 'border-gray-300 text-gray-600 hover:bg-gray-50'
                }`}
              >
                Todos (com filtro)
              </button>
              <button
                type="button"
                onClick={() => setAssociadoMode('manual')}
                className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${
                  associadoMode === 'manual'
                    ? 'border-cdl-blue bg-cdl-blue/10 text-cdl-blue'
                    : 'border-gray-300 text-gray-600 hover:bg-gray-50'
                }`}
              >
                Selecionar associados
              </button>
            </div>

            {associadoMode === 'all' ? (
              <>
                <p className="text-sm text-gray-600">
                  Envia para todos os associados ativos com telefone WhatsApp válido, exceto quem
                  marcou &quot;não quero receber campanhas&quot; no cadastro.
                </p>
                <div>
                  <label className="block text-sm font-medium text-gray-700" htmlFor="bc-status">
                    Filtrar por status (opcional)
                  </label>
                  <select
                    id="bc-status"
                    value={associadoStatus}
                    onChange={(e) => setAssociadoStatus(e.target.value)}
                    className="mt-2 block w-full max-w-xs rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-cdl-blue focus:outline-none focus:ring-2 focus:ring-cdl-blue/30"
                  >
                    <option value="">Todos os ativos</option>
                    <option value="ativo">Somente &quot;ativo&quot;</option>
                    <option value="em_negociacao">Somente &quot;em negociação&quot;</option>
                  </select>
                </div>
              </>
            ) : (
              <>
                <p className="text-sm text-gray-600">
                  Busque e marque os associados que devem receber esta campanha.{' '}
                  <strong>{selectedAssociadoIds.size}</strong> selecionado(s).
                </p>
                <input
                  type="text"
                  value={associadoSearch}
                  onChange={(e) => setAssociadoSearch(e.target.value)}
                  placeholder="Buscar por nome ou empresa..."
                  className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-cdl-blue focus:outline-none focus:ring-2 focus:ring-cdl-blue/30"
                />
                <div className="max-h-72 overflow-y-auto rounded-lg border border-gray-200">
                  {loadingAssociados ? (
                    <p className="p-4 text-sm text-gray-500">Carregando associados...</p>
                  ) : filteredAssociados.length === 0 ? (
                    <p className="p-4 text-sm text-gray-500">Nenhum associado encontrado.</p>
                  ) : (
                    <ul className="divide-y divide-gray-100">
                      {filteredAssociados.map((a) => (
                        <li key={a.id}>
                          <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-gray-50">
                            <input
                              type="checkbox"
                              checked={selectedAssociadoIds.has(a.id)}
                              onChange={() => toggleAssociadoSelected(a.id)}
                              className="rounded border-gray-300"
                            />
                            <span className="flex-1">
                              <span className="block font-medium text-gray-800">{a.nome}</span>
                              <span className="block text-xs text-gray-500">
                                {a.empresa} · {a.telefone}
                              </span>
                            </span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <div>
              <div className="flex items-center justify-between">
                <label className="block text-sm font-medium text-gray-700">Arquivo CSV</label>
                <button
                  type="button"
                  onClick={downloadCsvTemplate}
                  className="text-xs font-medium text-cdl-blue hover:underline"
                >
                  Baixar modelo CSV
                </button>
              </div>
              <p className="mt-1 text-xs text-gray-500">
                Cabeçalho obrigatório: <code>telefone</code> (DDI+DDD+número, só dígitos). Colunas
                extras viram variáveis disponíveis para a mensagem.
              </p>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => e.target.files?.[0] && handleCsvSelect(e.target.files[0])}
                className="mt-2 block w-full text-sm text-gray-600 file:mr-3 file:rounded-lg file:border-0 file:bg-cdl-blue file:px-3 file:py-2 file:text-sm file:font-medium file:text-white"
              />
            </div>

            {csvPreview && csvPreview.headers.length > 0 && (
              <>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700">Coluna do telefone *</label>
                    <select
                      value={csvPhoneCol}
                      onChange={(e) => setCsvPhoneCol(e.target.value)}
                      className="mt-2 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    >
                      <option value="">Selecione...</option>
                      {csvPreview.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700">Coluna do nome</label>
                    <select
                      value={csvNameCol}
                      onChange={(e) => setCsvNameCol(e.target.value)}
                      className="mt-2 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    >
                      <option value="">(nenhuma)</option>
                      {csvPreview.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {extraTokens.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-sm font-medium text-gray-700">Mapear variáveis da mensagem</p>
                    {extraTokens.map((token) => (
                      <div key={token} className="flex items-center gap-2">
                        <code className="w-32 shrink-0 text-xs text-gray-600">{`{{${token}}}`}</code>
                        <select
                          value={csvVarCols[token] ?? ''}
                          onChange={(e) => setCsvVarCols((prev) => ({ ...prev, [token]: e.target.value }))}
                          className="block w-full max-w-xs rounded-lg border border-gray-300 px-3 py-2 text-sm"
                        >
                          <option value="">Selecione a coluna...</option>
                          {csvPreview.headers.map((h) => (
                            <option key={h} value={h}>
                              {h}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                )}

                <div className="overflow-x-auto rounded-lg border border-gray-200">
                  <table className="w-full text-xs">
                    <thead className="bg-gray-50">
                      <tr>
                        {csvPreview.headers.map((h) => (
                          <th key={h} className="px-3 py-2 text-left font-semibold text-gray-600">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {csvPreview.rows.map((row, i) => (
                        <tr key={i}>
                          {row.map((cell, j) => (
                            <td key={j} className="px-3 py-2 text-gray-700">
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="text-xs text-gray-500">Pré-visualização (até 5 linhas).</p>
              </>
            )}
          </div>
        )}
      </section>

      {saving && savingStep && (
        <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-sm text-blue-800">
          {savingStep}
        </div>
      )}

      <div className="mt-6 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => handleCreateAndStart(false)}
          disabled={saving}
          className="btn-secondary text-sm disabled:opacity-50"
        >
          {saving ? 'Salvando...' : 'Salvar como rascunho'}
        </button>
        <button
          type="button"
          onClick={() => handleCreateAndStart(true)}
          disabled={saving}
          className="btn-primary text-sm disabled:opacity-50"
        >
          {saving ? 'Salvando...' : 'Salvar e iniciar envio'}
        </button>
      </div>
    </div>
  );
}
