'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  createFinanceAccountApi,
  createFinanceCategoryApi,
  createFinanceContactApi,
  createFinanceCostCenterApi,
  createFinanceTransactionApi,
  listFinanceAccountsApi,
  listFinanceCategoriesApi,
  listFinanceContactsApi,
  listFinanceCostCentersApi,
  uploadFinanceAttachmentApi,
  type FinanceAccount,
  type FinanceCategory,
  type FinanceContact,
  type FinanceCostCenter,
} from '@/lib/finance-admin-api';

type MovementType = 'income' | 'expense' | 'transfer';
type ScheduleKind = 'single' | 'installment' | 'recurring';
type Settlement = 'settled' | 'pending' | 'partial';

function todayInput(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

function centsToInput(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function moneyToCents(value: string): number {
  const text = value.trim();
  if (!text) return 0;
  const normalized = text.replace(/[R$\s]/g, '').replace(/\./g, '').replace(',', '.');
  const amount = Number(normalized);
  if (!Number.isFinite(amount) || amount < 0) throw new Error('Valor inválido.');
  return Math.round(amount * 100);
}

export type TransactionFormInitial = {
  type?: MovementType;
  description?: string;
  amountCents?: number;
  date?: string;
  paymentMethod?: string;
  settlement?: Settlement;
};

export default function TransactionFormModal({
  open,
  onClose,
  onSaved,
  initial,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (transaction: { id: string }) => void;
  initial?: TransactionFormInitial;
}) {
  const [type, setType] = useState<MovementType>('expense');
  const [description, setDescription] = useState('');
  const [categories, setCategories] = useState<FinanceCategory[]>([]);
  const [accounts, setAccounts] = useState<FinanceAccount[]>([]);
  const [costCenters, setCostCenters] = useState<FinanceCostCenter[]>([]);
  const [contacts, setContacts] = useState<FinanceContact[]>([]);
  const [categoryId, setCategoryId] = useState('');
  const [subcategoryId, setSubcategoryId] = useState('');
  const [costCenterId, setCostCenterId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [destinationAccountId, setDestinationAccountId] = useState('');
  const [contactId, setContactId] = useState('');
  const [contactQuery, setContactQuery] = useState('');
  const [amount, setAmount] = useState('');
  const [discount, setDiscount] = useState('');
  const [surcharge, setSurcharge] = useState('');
  const [interest, setInterest] = useState('');
  const [fine, setFine] = useState('');
  const [paidAmount, setPaidAmount] = useState('');
  const [competenceDate, setCompetenceDate] = useState(todayInput());
  const [dueDate, setDueDate] = useState(todayInput());
  const [paymentDate, setPaymentDate] = useState(todayInput());
  const [paymentMethod, setPaymentMethod] = useState('pix');
  const [settlement, setSettlement] = useState<Settlement>('pending');
  const [scheduleKind, setScheduleKind] = useState<ScheduleKind>('single');
  const [installmentCount, setInstallmentCount] = useState('2');
  const [recurrenceFrequency, setRecurrenceFrequency] = useState('monthly');
  const [recurrenceEndDate, setRecurrenceEndDate] = useState('');
  const [notes, setNotes] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [attachmentKind, setAttachmentKind] = useState('other');
  const [accountKind, setAccountKind] = useState<'bank' | 'cash' | 'wallet'>('bank');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quickName, setQuickName] = useState('');

  const roots = useMemo(() => categories.filter((item) => !item.parentId), [categories]);
  const children = useMemo(
    () => categories.filter((item) => item.parentId === categoryId),
    [categories, categoryId],
  );

  async function reloadSupport() {
    const [nextCategories, nextAccounts, nextCenters, nextContacts] = await Promise.all([
      listFinanceCategoriesApi(),
      listFinanceAccountsApi(),
      listFinanceCostCentersApi(),
      listFinanceContactsApi(contactQuery),
    ]);
    setCategories(nextCategories);
    setAccounts(nextAccounts);
    setCostCenters(nextCenters);
    setContacts(nextContacts);
  }

  useEffect(() => {
    if (!open) return;
    const today = todayInput();
    const date = initial?.date?.slice(0, 10) || today;
    setType(initial?.type ?? 'expense');
    setDescription(initial?.description ?? '');
    setCategoryId('');
    setSubcategoryId('');
    setCostCenterId('');
    setAccountId('');
    setDestinationAccountId('');
    setContactId('');
    setContactQuery('');
    setAmount(initial?.amountCents ? centsToInput(initial.amountCents) : '');
    setDiscount('');
    setSurcharge('');
    setInterest('');
    setFine('');
    setPaidAmount('');
    setCompetenceDate(date);
    setDueDate(date);
    setPaymentDate(date);
    setPaymentMethod(initial?.paymentMethod || 'pix');
    setSettlement(initial?.settlement ?? 'pending');
    setScheduleKind('single');
    setInstallmentCount('2');
    setRecurrenceFrequency('monthly');
    setRecurrenceEndDate('');
    setNotes('');
    setFiles([]);
    setAttachmentKind('other');
    setQuickName('');
    setError(null);
    void reloadSupport().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : 'Erro ao carregar cadastros.');
    });
  }, [open]);

  if (!open) return null;

  async function quickCreate(action: () => Promise<unknown>) {
    setError(null);
    try {
      if (!quickName.trim()) throw new Error('Informe o nome para cadastrar.');
      await action();
      setQuickName('');
      await reloadSupport();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao cadastrar.');
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const originalAmountCents = moneyToCents(amount);
      if (originalAmountCents <= 0) throw new Error('Informe o valor.');
      const discountCents = moneyToCents(discount);
      const surchargeCents = moneyToCents(surcharge);
      const interestCents = moneyToCents(interest);
      const fineCents = moneyToCents(fine);
      const totalAmountCents = originalAmountCents - discountCents + surchargeCents + interestCents + fineCents;
      if (totalAmountCents <= 0) throw new Error('Valor total precisa ser maior que zero.');
      const effectiveSettlement = scheduleKind === 'installment' ? 'pending' : settlement;
      const paidAmountCents =
        effectiveSettlement === 'settled' ? totalAmountCents : effectiveSettlement === 'partial' ? moneyToCents(paidAmount) : 0;
      if (effectiveSettlement === 'partial' && (paidAmountCents <= 0 || paidAmountCents >= totalAmountCents)) {
        throw new Error('No pagamento parcial, informe um valor maior que zero e menor que o total.');
      }
      const transaction = await createFinanceTransactionApi({
        type,
        description,
        categoryId: type === 'transfer' ? undefined : categoryId,
        subcategoryId: subcategoryId || undefined,
        costCenterId: costCenterId || undefined,
        originalAmountCents,
        discountCents,
        surchargeCents,
        interestCents,
        fineCents,
        competenceDate,
        dueDate,
        paymentDate: effectiveSettlement === 'pending' ? undefined : paymentDate,
        paidAmountCents,
        contactId: contactId || undefined,
        accountId,
        destinationAccountId: type === 'transfer' ? destinationAccountId : undefined,
        paymentMethod,
        scheduleKind,
        installmentCount: scheduleKind === 'installment' ? Number(installmentCount) : undefined,
        recurrenceFrequency: scheduleKind === 'recurring' ? recurrenceFrequency : undefined,
        recurrenceEndDate: scheduleKind === 'recurring' && recurrenceEndDate ? recurrenceEndDate : undefined,
        notes,
      });
      for (const file of files) {
        await uploadFinanceAttachmentApi(transaction.id, file, attachmentKind);
      }
      onSaved(transaction);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar transação.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-3 sm:items-center sm:p-4">
      <form onSubmit={(event) => void handleSubmit(event)} className="my-4 w-full max-w-3xl rounded-xl bg-white p-4 sm:p-6">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-gray-900">{initial ? 'Registrar transação' : 'Nova transação'}</h3>
            <p className="text-sm text-gray-500">Receita, despesa ou transferência com competência, vencimento e conta.</p>
          </div>
          <button type="button" onClick={onClose} className="text-sm text-gray-500">Fechar</button>
        </div>

        <div className="mb-4 grid grid-cols-3 gap-2">
          {([
            ['income', 'Receita'],
            ['expense', 'Despesa'],
            ['transfer', 'Transferência'],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setType(value)}
              className={`rounded-lg border px-3 py-2 text-sm ${type === value ? 'border-cdl-blue bg-blue-50 text-cdl-blue' : 'border-gray-200'}`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="sm:col-span-2 text-sm">
            Descrição
            <input required value={description} onChange={(e) => setDescription(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" placeholder="Ex.: Pagamento de fornecedor" />
          </label>

          {type !== 'transfer' && (
            <>
              <label className="text-sm">
                Categoria
                <select required value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setSubcategoryId(''); }} className="mt-1 w-full rounded-lg border px-3 py-2">
                  <option value="">Selecione</option>
                  {roots.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
                <span className="mt-1 block text-xs text-gray-500">
                  Lista da{' '}
                  <Link href="/admin/financeiro/caixa/categorias" className="text-cdl-blue underline">
                    gestão de categorias
                  </Link>
                  .
                </span>
                {roots.length === 0 && (
                  <span className="mt-1 block text-xs text-amber-800">Cadastre uma categoria antes de salvar a transação.</span>
                )}
              </label>
              <label className="text-sm">
                Subcategoria
                <select value={subcategoryId} onChange={(e) => setSubcategoryId(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2">
                  <option value="">Opcional</option>
                  {children.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
            </>
          )}

          <label className="text-sm">
            Valor original
            <input required value={amount} onChange={(e) => setAmount(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" placeholder="0,00" />
          </label>
          <label className="text-sm">
            Competência
            <input required type="date" value={competenceDate} onChange={(e) => setCompetenceDate(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" />
          </label>
          <label className="text-sm">
            Vencimento
            <input required type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" />
          </label>
          <label className="text-sm">
            Forma de pagamento
            <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2">
              <option value="pix">PIX</option>
              <option value="cartao">Cartão</option>
              <option value="dinheiro">Dinheiro</option>
              <option value="boleto">Boleto</option>
              <option value="transferencia">Transferência</option>
            </select>
          </label>
          <label className="text-sm">
            Desconto
            <input value={discount} onChange={(e) => setDiscount(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" placeholder="0,00" />
          </label>
          <label className="text-sm">
            Acréscimo
            <input value={surcharge} onChange={(e) => setSurcharge(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" placeholder="0,00" />
          </label>
          <label className="text-sm">
            Juros
            <input value={interest} onChange={(e) => setInterest(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" placeholder="0,00" />
          </label>
          <label className="text-sm">
            Multa
            <input value={fine} onChange={(e) => setFine(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" placeholder="0,00" />
          </label>
          <label className="text-sm">
            Centro de custo
            <select value={costCenterId} onChange={(e) => setCostCenterId(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2">
              <option value="">Opcional</option>
              {costCenters.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label className="text-sm">
            Conta {type === 'transfer' ? 'de origem' : 'financeira'}
            <select required value={accountId} onChange={(e) => setAccountId(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2">
              <option value="">Selecione</option>
              {accounts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          {type === 'transfer' && (
            <label className="text-sm">
              Conta de destino
              <select required value={destinationAccountId} onChange={(e) => setDestinationAccountId(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2">
                <option value="">Selecione</option>
                {accounts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
          )}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="text-sm">
            Cliente / fornecedor
            <input value={contactQuery} onChange={(e) => setContactQuery(e.target.value)} onBlur={() => void listFinanceContactsApi(contactQuery).then(setContacts)} className="mt-1 w-full rounded-lg border px-3 py-2" placeholder="Buscar pessoa ou empresa" />
          </label>
          <label className="text-sm">
            Contato vinculado
            <select value={contactId} onChange={(e) => setContactId(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2">
              <option value="">Opcional</option>
              {contacts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input value={quickName} onChange={(e) => setQuickName(e.target.value)} className="rounded-lg border px-3 py-2 text-sm" placeholder="Cadastrar agora" />
          <select value={accountKind} onChange={(e) => setAccountKind(e.target.value as 'bank' | 'cash' | 'wallet')} className="rounded-lg border px-3 py-2 text-sm">
            <option value="bank">Banco</option>
            <option value="cash">Caixa físico</option>
            <option value="wallet">Carteira</option>
          </select>
          <button type="button" className="rounded-lg border px-3 py-2 text-sm" onClick={() => void quickCreate(() => createFinanceCategoryApi({ name: quickName }))}>Nova categoria</button>
          <button type="button" className="rounded-lg border px-3 py-2 text-sm" onClick={() => void quickCreate(() => {
            if (!categoryId) throw new Error('Selecione a categoria para criar a subcategoria.');
            return createFinanceCategoryApi({ name: quickName, parentId: categoryId });
          })}>Nova subcategoria</button>
          <button type="button" className="rounded-lg border px-3 py-2 text-sm" onClick={() => void quickCreate(() => createFinanceAccountApi({ name: quickName, kind: accountKind }))}>Nova conta</button>
          <button type="button" className="rounded-lg border px-3 py-2 text-sm" onClick={() => void quickCreate(() => createFinanceCostCenterApi(quickName))}>Novo centro</button>
          <button type="button" className="rounded-lg border px-3 py-2 text-sm" onClick={() => void quickCreate(async () => {
            const contact = await createFinanceContactApi({ kind: type === 'income' ? 'customer' : 'supplier', name: quickName });
            setContactId(contact.id);
          })}>Novo contato</button>
        </div>

        {scheduleKind !== 'installment' && (
        <fieldset className="mt-4">
          <legend className="text-sm font-medium">Situação financeira</legend>
          <div className="mt-2 flex flex-wrap gap-4 text-sm">
            <label><input type="radio" checked={settlement === 'settled'} onChange={() => setSettlement('settled')} /> Pago / recebido</label>
            <label><input type="radio" checked={settlement === 'pending'} onChange={() => setSettlement('pending')} /> Pendente</label>
            <label><input type="radio" checked={settlement === 'partial'} onChange={() => setSettlement('partial')} /> Parcial</label>
          </div>
          {settlement !== 'pending' && (
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <label className="text-sm">Data de pagamento<input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
              {settlement === 'partial' && (
                <label className="text-sm">Valor pago / recebido<input value={paidAmount} onChange={(e) => setPaidAmount(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
              )}
            </div>
          )}
        </fieldset>
        )}

        <fieldset className="mt-4">
          <legend className="text-sm font-medium">Recorrência</legend>
          <div className="mt-2 flex flex-wrap gap-4 text-sm">
            <label><input type="radio" checked={scheduleKind === 'single'} onChange={() => setScheduleKind('single')} /> Única</label>
            <label><input type="radio" checked={scheduleKind === 'installment'} onChange={() => setScheduleKind('installment')} /> Parcelada</label>
            <label><input type="radio" checked={scheduleKind === 'recurring'} onChange={() => setScheduleKind('recurring')} /> Recorrente</label>
          </div>
          {scheduleKind === 'installment' && (
            <label className="mt-2 block text-sm">Parcelas<input type="number" min={2} max={120} value={installmentCount} onChange={(e) => setInstallmentCount(e.target.value)} className="mt-1 w-32 rounded-lg border px-3 py-2" /></label>
          )}
          {scheduleKind === 'recurring' && (
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">Frequência
                <select value={recurrenceFrequency} onChange={(e) => setRecurrenceFrequency(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2">
                  <option value="daily">Diária</option>
                  <option value="weekly">Semanal</option>
                  <option value="biweekly">Quinzenal</option>
                  <option value="monthly">Mensal</option>
                  <option value="quarterly">Trimestral</option>
                  <option value="yearly">Anual</option>
                </select>
              </label>
              <label className="block text-sm">Encerramento
                <input type="date" value={recurrenceEndDate} onChange={(e) => setRecurrenceEndDate(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" />
              </label>
            </div>
          )}
        </fieldset>

        <label className="mt-4 block text-sm">
          Observações
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2" rows={2} />
        </label>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            Tipo do anexo
            <select value={attachmentKind} onChange={(e) => setAttachmentKind(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2">
              <option value="invoice">Nota fiscal</option>
              <option value="receipt">Recibo</option>
              <option value="payment_proof">Comprovante</option>
              <option value="boleto">Boleto</option>
              <option value="contract">Contrato</option>
              <option value="other">Outro</option>
            </select>
          </label>
          <label className="block text-sm">
            Anexos PDF, JPG ou PNG
            <input type="file" multiple accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => setFiles(Array.from(e.target.files ?? []))} className="mt-1 block w-full text-sm" />
          </label>
        </div>

        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border px-4 py-2 text-sm">Cancelar</button>
          <button type="submit" disabled={saving} className="rounded-lg bg-cdl-blue px-4 py-2 text-sm text-white disabled:opacity-50">{saving ? 'Salvando…' : 'Salvar transação'}</button>
        </div>
      </form>
    </div>
  );
}
