'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  createSpcBalconyProduct,
  formatCentsAsBrl,
  listSpcBalconyProducts,
  parseBrlInputToCents,
  updateSpcBalconyProduct,
  type SpcBalconyOptionalInsumo,
  type SpcBalconyProduct,
  type SpcConsumerType,
} from '@/lib/spc-api';
import { isApiConfiguredForClient } from '@/lib/api-base';

type FeedbackKind = 'ok' | 'err' | null;
type Feedback = { kind: FeedbackKind; text: string };
const EMPTY_FEEDBACK: Feedback = { kind: null, text: '' };

type InsumoDraft = {
  codigo: string;
  nome: string;
  salePrice: string;
  cost: string;
};

const EMPTY_INSUMO: InsumoDraft = { codigo: '', nome: '', salePrice: '', cost: '' };

type ProductDraft = {
  productCode: string;
  name: string;
  consumerF: boolean;
  consumerJ: boolean;
  salePrice: string;
  cost: string;
  active: boolean;
  insumos: InsumoDraft[];
};

function emptyProductDraft(): ProductDraft {
  return {
    productCode: '',
    name: '',
    consumerF: true,
    consumerJ: true,
    salePrice: '',
    cost: '',
    active: true,
    insumos: [],
  };
}

function centsToInput(cents: number): string {
  if (!Number.isFinite(cents)) return '';
  return (cents / 100).toFixed(2).replace('.', ',');
}

function draftFromProduct(p: SpcBalconyProduct): ProductDraft {
  return {
    productCode: p.productCode,
    name: p.name,
    consumerF: p.consumerTypes.includes('F'),
    consumerJ: p.consumerTypes.includes('J'),
    salePrice: centsToInput(p.salePriceCents),
    cost: centsToInput(p.costCents),
    active: p.active,
    insumos: p.optionalInsumos.map((i) => ({
      codigo: String(i.codigo),
      nome: i.nome,
      salePrice: centsToInput(i.salePriceCents),
      cost: centsToInput(i.costCents),
    })),
  };
}

function parseInsumos(insumos: InsumoDraft[]): SpcBalconyOptionalInsumo[] | { error: string } {
  const out: SpcBalconyOptionalInsumo[] = [];
  for (const row of insumos) {
    const codigo = Number.parseInt(row.codigo.trim(), 10);
    const nome = row.nome.trim();
    if (!row.codigo.trim() && !nome && !row.salePrice.trim() && !row.cost.trim()) continue;
    if (!Number.isFinite(codigo)) return { error: 'Código de insumo opcional inválido.' };
    if (!nome) return { error: 'Nome do insumo opcional é obrigatório.' };
    const salePriceCents = parseBrlInputToCents(row.salePrice);
    const costCents = parseBrlInputToCents(row.cost);
    if (salePriceCents === null || costCents === null) {
      return { error: 'Preço/custo de insumo inválido.' };
    }
    if (salePriceCents < costCents) {
      return { error: 'Preço de venda do insumo não pode ficar abaixo do custo.' };
    }
    out.push({ codigo, nome, salePriceCents, costCents });
  }
  return out;
}

function draftToPayload(draft: ProductDraft): { payload: Parameters<typeof createSpcBalconyProduct>[0] } | { error: string } {
  const consumerTypes: SpcConsumerType[] = [];
  if (draft.consumerF) consumerTypes.push('F');
  if (draft.consumerJ) consumerTypes.push('J');
  if (consumerTypes.length === 0) {
    return { error: 'Selecione ao menos um tipo de consumidor (PF ou PJ).' };
  }
  const productCode = draft.productCode.trim();
  const name = draft.name.trim();
  if (!productCode || !name) {
    return { error: 'Código e nome do produto são obrigatórios.' };
  }
  const salePriceCents = parseBrlInputToCents(draft.salePrice);
  const costCents = parseBrlInputToCents(draft.cost);
  if (salePriceCents === null || costCents === null) {
    return { error: 'Preço de venda ou custo inválido.' };
  }
  if (salePriceCents < costCents) {
    return { error: 'Preço de venda não pode ficar abaixo do custo SPC.' };
  }
  const insumos = parseInsumos(draft.insumos);
  if ('error' in insumos) return { error: insumos.error };

  return {
    payload: {
      productCode,
      name,
      consumerTypes,
      salePriceCents,
      costCents,
      optionalInsumos: insumos,
      active: draft.active,
    },
  };
}

type SpcBalconyCatalogPanelProps = {
  disabled?: boolean;
};

export function SpcBalconyCatalogPanel({ disabled = false }: SpcBalconyCatalogPanelProps) {
  const apiConfigured = isApiConfiguredForClient();
  const [products, setProducts] = useState<SpcBalconyProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(EMPTY_FEEDBACK);
  const [showInactive, setShowInactive] = useState(true);
  const [createDraft, setCreateDraft] = useState<ProductDraft | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<ProductDraft | null>(null);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setFeedback(EMPTY_FEEDBACK);
    try {
      const list = await listSpcBalconyProducts();
      setProducts(list);
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Não foi possível carregar o catálogo.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!apiConfigured) {
      setLoading(false);
      return;
    }
    void loadProducts();
  }, [apiConfigured, loadProducts]);

  const visible = showInactive ? products : products.filter((p) => p.active);

  async function handleCreate() {
    if (!createDraft) return;
    const built = draftToPayload(createDraft);
    if ('error' in built) {
      setFeedback({ kind: 'err', text: built.error });
      return;
    }
    setSaving(true);
    setFeedback(EMPTY_FEEDBACK);
    try {
      await createSpcBalconyProduct(built.payload);
      setCreateDraft(null);
      setFeedback({ kind: 'ok', text: 'Produto criado.' });
      await loadProducts();
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Não foi possível criar o produto.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEdit(id: string) {
    if (!editDraft) return;
    const built = draftToPayload(editDraft);
    if ('error' in built) {
      setFeedback({ kind: 'err', text: built.error });
      return;
    }
    setSaving(true);
    setFeedback(EMPTY_FEEDBACK);
    try {
      await updateSpcBalconyProduct(id, built.payload);
      setEditingId(null);
      setEditDraft(null);
      setFeedback({ kind: 'ok', text: 'Produto atualizado.' });
      await loadProducts();
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Não foi possível salvar.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(product: SpcBalconyProduct) {
    setSaving(true);
    setFeedback(EMPTY_FEEDBACK);
    try {
      await updateSpcBalconyProduct(product.id, { active: !product.active });
      await loadProducts();
      setFeedback({
        kind: 'ok',
        text: product.active ? 'Produto desativado.' : 'Produto reativado.',
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Não foi possível alterar status.',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mt-6">
      <p className="text-sm text-cdl-gray-text">
        Produtos oferecidos no balcão: código SPC, preço de venda e custo (snapshots em centavos no
        servidor). Valores abaixo do custo SPC são rejeitados pela API.
      </p>

      {feedback.kind && (
        <div
          className={`mt-4 rounded-lg border px-4 py-2 text-sm ${
            feedback.kind === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input
            type="checkbox"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
          />
          Mostrar inativos
        </label>
        <button
          type="button"
          disabled={disabled || saving || !apiConfigured || createDraft !== null}
          onClick={() => setCreateDraft(emptyProductDraft())}
          className="btn-primary text-sm disabled:opacity-50"
        >
          Novo produto
        </button>
        <button
          type="button"
          disabled={loading || !apiConfigured}
          onClick={() => void loadProducts()}
          className="btn-secondary text-sm disabled:opacity-50"
        >
          Atualizar lista
        </button>
      </div>

      {createDraft && (
        <section className="mt-6 rounded-xl border border-sky-200 bg-sky-50/50 p-5 shadow-sm">
          <h3 className="text-sm font-semibold text-sky-900">Novo produto balcão</h3>
          <ProductForm
            draft={createDraft}
            onChange={setCreateDraft}
            disabled={saving || disabled}
          />
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => void handleCreate()}
              disabled={saving || disabled}
              className="btn-primary text-sm disabled:opacity-50"
            >
              {saving ? 'Salvando...' : 'Criar'}
            </button>
            <button
              type="button"
              onClick={() => setCreateDraft(null)}
              disabled={saving}
              className="btn-secondary text-sm"
            >
              Cancelar
            </button>
          </div>
        </section>
      )}

      <section className="mt-6 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">
          Catálogo balcão
        </h2>
        {loading ? (
          <p className="mt-3 text-sm text-cdl-gray-text">Carregando produtos...</p>
        ) : visible.length === 0 ? (
          <p className="mt-3 text-sm text-cdl-gray-text">Nenhum produto cadastrado.</p>
        ) : (
          <ul className="mt-4 divide-y divide-gray-100">
            {visible.map((product) => {
              const isEditing = editingId === product.id && editDraft !== null;
              return (
                <li key={product.id} className="py-4">
                  {isEditing && editDraft ? (
                    <>
                      <ProductForm
                        draft={editDraft}
                        onChange={setEditDraft}
                        disabled={saving || disabled}
                      />
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void handleSaveEdit(product.id)}
                          disabled={saving || disabled}
                          className="btn-primary text-sm disabled:opacity-50"
                        >
                          {saving ? 'Salvando...' : 'Salvar alterações'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(null);
                            setEditDraft(null);
                          }}
                          disabled={saving}
                          className="btn-secondary text-sm"
                        >
                          Cancelar
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-gray-900">{product.name}</span>
                          <code className="rounded bg-gray-100 px-1.5 py-0.5 text-xs">
                            {product.productCode}
                          </code>
                          {!product.active && (
                            <span className="rounded-full bg-gray-200 px-2 py-0.5 text-xs text-gray-700">
                              Inativo
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-sm text-gray-600">
                          Tipos:{' '}
                          {product.consumerTypes.map((t) => (t === 'F' ? 'PF' : 'PJ')).join(', ')}
                          {' · '}
                          Venda: <strong>{formatCentsAsBrl(product.salePriceCents)}</strong>
                          {' · '}
                          Custo: <strong>{formatCentsAsBrl(product.costCents)}</strong>
                        </p>
                        {product.optionalInsumos.length > 0 && (
                          <ul className="mt-2 text-xs text-gray-500">
                            {product.optionalInsumos.map((ins) => (
                              <li key={`${product.id}-${ins.codigo}`}>
                                Insumo {ins.codigo} — {ins.nome}: venda{' '}
                                {formatCentsAsBrl(ins.salePriceCents)}, custo{' '}
                                {formatCentsAsBrl(ins.costCents)}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={disabled || saving}
                          onClick={() => {
                            setEditingId(product.id);
                            setEditDraft(draftFromProduct(product));
                          }}
                          className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-50"
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          disabled={disabled || saving}
                          onClick={() => void toggleActive(product)}
                          className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-50"
                        >
                          {product.active ? 'Desativar' : 'Reativar'}
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

type ProductFormProps = {
  draft: ProductDraft;
  onChange: (d: ProductDraft) => void;
  disabled: boolean;
};

function ProductForm({ draft, onChange, disabled }: ProductFormProps) {
  function patch(partial: Partial<ProductDraft>) {
    onChange({ ...draft, ...partial });
  }

  function updateInsumo(index: number, partial: Partial<InsumoDraft>) {
    const next = draft.insumos.map((row, i) => (i === index ? { ...row, ...partial } : row));
    patch({ insumos: next });
  }

  function addInsumo() {
    patch({ insumos: [...draft.insumos, { ...EMPTY_INSUMO }] });
  }

  function removeInsumo(index: number) {
    patch({ insumos: draft.insumos.filter((_, i) => i !== index) });
  }

  return (
    <div className="mt-4 grid gap-4 sm:grid-cols-2">
      <Field label="Código produto SPC" id="spc-prod-code">
        <input
          id="spc-prod-code"
          value={draft.productCode}
          onChange={(e) => patch({ productCode: e.target.value })}
          disabled={disabled}
          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
        />
      </Field>
      <Field label="Nome exibido no balcão" id="spc-prod-name">
        <input
          id="spc-prod-name"
          value={draft.name}
          onChange={(e) => patch({ name: e.target.value })}
          disabled={disabled}
          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
        />
      </Field>
      <Field label="Preço de venda (R$)" id="spc-prod-sale">
        <input
          id="spc-prod-sale"
          inputMode="decimal"
          placeholder="0,00"
          value={draft.salePrice}
          onChange={(e) => patch({ salePrice: e.target.value })}
          disabled={disabled}
          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
        />
      </Field>
      <Field label="Custo SPC (R$)" id="spc-prod-cost">
        <input
          id="spc-prod-cost"
          inputMode="decimal"
          placeholder="0,00"
          value={draft.cost}
          onChange={(e) => patch({ cost: e.target.value })}
          disabled={disabled}
          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
        />
      </Field>
      <div className="sm:col-span-2 flex flex-wrap items-center gap-4 text-sm">
        <span className="font-medium text-gray-700">Consumidor:</span>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={draft.consumerF}
            onChange={(e) => patch({ consumerF: e.target.checked })}
            disabled={disabled}
          />
          Pessoa física
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={draft.consumerJ}
            onChange={(e) => patch({ consumerJ: e.target.checked })}
            disabled={disabled}
          />
          Pessoa jurídica
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={draft.active}
            onChange={(e) => patch({ active: e.target.checked })}
            disabled={disabled}
          />
          Ativo no balcão
        </label>
      </div>

      <div className="sm:col-span-2">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-gray-700">Insumos opcionais</span>
          <button
            type="button"
            onClick={addInsumo}
            disabled={disabled}
            className="text-sm text-cdl-blue hover:underline disabled:opacity-50"
          >
            + Insumo
          </button>
        </div>
        {draft.insumos.length === 0 ? (
          <p className="mt-1 text-xs text-gray-500">Nenhum insumo opcional.</p>
        ) : (
          <ul className="mt-2 space-y-3">
            {draft.insumos.map((row, index) => (
              <li
                key={index}
                className="grid gap-2 rounded-lg border border-gray-200 bg-gray-50/80 p-3 sm:grid-cols-5"
              >
                <input
                  placeholder="Código"
                  value={row.codigo}
                  onChange={(e) => updateInsumo(index, { codigo: e.target.value })}
                  disabled={disabled}
                  className="rounded border border-gray-300 px-2 py-1.5 text-sm"
                />
                <input
                  placeholder="Nome"
                  value={row.nome}
                  onChange={(e) => updateInsumo(index, { nome: e.target.value })}
                  disabled={disabled}
                  className="rounded border border-gray-300 px-2 py-1.5 text-sm sm:col-span-2"
                />
                <input
                  placeholder="Venda R$"
                  value={row.salePrice}
                  onChange={(e) => updateInsumo(index, { salePrice: e.target.value })}
                  disabled={disabled}
                  className="rounded border border-gray-300 px-2 py-1.5 text-sm"
                />
                <div className="flex gap-1">
                  <input
                    placeholder="Custo R$"
                    value={row.cost}
                    onChange={(e) => updateInsumo(index, { cost: e.target.value })}
                    disabled={disabled}
                    className="min-w-0 flex-1 rounded border border-gray-300 px-2 py-1.5 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => removeInsumo(index)}
                    disabled={disabled}
                    className="rounded border border-red-200 px-2 text-xs text-red-700"
                  >
                    ×
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Field({
  label,
  id,
  children,
}: {
  label: string;
  id: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700" htmlFor={id}>
        {label}
      </label>
      <div className="mt-1">{children}</div>
    </div>
  );
}