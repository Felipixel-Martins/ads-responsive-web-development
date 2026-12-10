import { CheckCircle2, Plus, Receipt } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import {
  addDaysToDateKey,
  formatDateBR,
  getNowSaoPauloParts,
} from '../../../shared/datetime.ts';
import {
  formatBRL,
  parseBRLToCents,
  PAYMENT_METHOD_LABELS,
} from '../../../shared/format.ts';
import type {
  Expense,
  ExpenseStatus,
  FinancialCategory,
  FinancialSummary,
  Payment,
  PaymentMethod,
} from '../../../shared/types.ts';
import { AlertBanner, Modal } from '../../components/ui.tsx';
import { apiAdmin } from '../../lib/api.ts';

export const AdminFinanceTab: React.FC = () => {
  const today = getNowSaoPauloParts().dateKey;
  const [preset, setPreset] = useState<'day' | 'week' | 'month' | 'custom'>('month');
  const [startDate, setStartDate] = useState(`${today.slice(0, 7)}-01`);
  const [endDate, setEndDate] = useState(today);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [methodFilter, setMethodFilter] = useState('');

  const [summary, setSummary] = useState<FinancialSummary | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [categories, setCategories] = useState<FinancialCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Expense Modal
  const [expModal, setExpModal] = useState(false);
  const [editingExp, setEditingExp] = useState<Expense | null>(null);
  const [expForm, setExpForm] = useState({
    description: '',
    category: 'Insumos e Descartáveis',
    amountReais: '0,00',
    expenseDate: today,
    dueDate: '',
    paymentMethod: 'pix' as PaymentMethod | '',
    status: 'paid' as ExpenseStatus,
    notes: '',
  });

  const applyPreset = (p: 'day' | 'week' | 'month' | 'custom') => {
    setPreset(p);
    if (p === 'day') {
      setStartDate(today);
      setEndDate(today);
    } else if (p === 'week') {
      setStartDate(addDaysToDateKey(today, -6));
      setEndDate(today);
    } else if (p === 'month') {
      setStartDate(`${today.slice(0, 7)}-01`);
      setEndDate(today);
    }
  };

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({
        startDate,
        endDate,
        category: categoryFilter,
        paymentMethod: methodFilter,
      }).toString();

      const [sum, exps, pays, cats] = await Promise.all([
        apiAdmin<FinancialSummary>(`/finance/summary?${qs}`),
        apiAdmin<Expense[]>('/expenses'),
        apiAdmin<Payment[]>('/payments'),
        apiAdmin<FinancialCategory[]>('/financial-categories'),
      ]);
      setSummary(sum);
      setExpenses(exps);
      setPayments(pays);
      setCategories(cats);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar dados financeiros.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [startDate, endDate, categoryFilter, methodFilter]);

  const openCreateExpense = () => {
    setEditingExp(null);
    const firstExpCat =
      categories.find((c) => c.kind === 'expense')?.name || 'Outras Despesas Operacionais';
    setExpForm({
      description: '',
      category: firstExpCat,
      amountReais: '0,00',
      expenseDate: today,
      dueDate: '',
      paymentMethod: 'pix',
      status: 'paid',
      notes: '',
    });
    setExpModal(true);
  };

  const openEditExpense = (exp: Expense) => {
    setEditingExp(exp);
    setExpForm({
      description: exp.description,
      category: exp.category,
      amountReais: (exp.amountCents / 100).toFixed(2).replace('.', ','),
      expenseDate: exp.expenseDate,
      dueDate: exp.dueDate || '',
      paymentMethod: exp.paymentMethod || '',
      status: exp.status,
      notes: exp.notes || '',
    });
    setExpModal(true);
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const payload = {
      description: expForm.description,
      category: expForm.category,
      amountCents: parseBRLToCents(expForm.amountReais),
      expenseDate: expForm.expenseDate,
      dueDate: expForm.dueDate,
      paymentMethod: expForm.paymentMethod,
      status: expForm.status,
      notes: expForm.notes,
    };

    try {
      if (editingExp) {
        await apiAdmin(`/expenses/${editingExp.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setFeedback('Despesa atualizada.');
      } else {
        await apiAdmin('/expenses', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setFeedback('Despesa lançada.');
      }
      setExpModal(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar despesa.');
    }
  };

  const markExpensePaid = async (exp: Expense) => {
    try {
      await apiAdmin(`/expenses/${exp.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          description: exp.description,
          category: exp.category,
          amountCents: exp.amountCents,
          expenseDate: exp.expenseDate,
          dueDate: exp.dueDate,
          paymentMethod: exp.paymentMethod || 'pix',
          status: 'paid',
          notes: exp.notes,
        }),
      });
      setFeedback(`Despesa "${exp.description}" marcada como paga.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar despesa.');
    }
  };

  const maxChartValue = summary
    ? Math.max(
        100,
        ...summary.dailySeries.map((d) =>
          Math.max(d.receivedCents, d.expensesPaidCents)
        )
      )
    : 100;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-zinc-900">
            Financeiro e Relatórios
          </h1>
          <p className="text-xs text-zinc-500">
            Separação clara entre receita registrada, dinheiro efetivamente recebido, valores pendentes e fluxo de caixa pago.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateExpense}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#141416] px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          Nova Despesa
        </button>
      </div>

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {feedback && (
        <AlertBanner type="success" message={feedback} onDismiss={() => setFeedback('')} />
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-zinc-200 bg-white p-4">
        <div className="inline-flex rounded-lg bg-zinc-100 p-1">
          {[
            { key: 'day', label: 'Hoje' },
            { key: 'week', label: '7 dias' },
            { key: 'month', label: 'Mês atual' },
            { key: 'custom', label: 'Personalizado' },
          ].map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => applyPreset(t.key as any)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                preset === t.key
                  ? 'bg-white text-zinc-900 shadow-sm'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <input
          type="date"
          value={startDate}
          onChange={(e) => {
            setPreset('custom');
            setStartDate(e.target.value);
          }}
          className="rounded-lg border border-zinc-300 px-3 py-1.5 font-mono text-xs"
        />
        <span className="text-xs text-zinc-400">até</span>
        <input
          type="date"
          value={endDate}
          onChange={(e) => {
            setPreset('custom');
            setEndDate(e.target.value);
          }}
          className="rounded-lg border border-zinc-300 px-3 py-1.5 font-mono text-xs"
        />

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs"
        >
          <option value="">Todas as categorias</option>
          {categories.map((c) => (
            <option key={c.id} value={c.name}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={methodFilter}
          onChange={(e) => setMethodFilter(e.target.value)}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs"
        >
          <option value="">Todas as formas</option>
          <option value="pix">Pix</option>
          <option value="cash">Dinheiro</option>
          <option value="debit">Débito</option>
          <option value="credit">Crédito</option>
        </select>
      </div>

      {/* Financial KPI Grid */}
      {summary && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-zinc-200 bg-white p-5">
            <div className="text-xs text-zinc-500">Efetivamente Recebido</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
              {formatBRL(summary.totalReceivedCents)}
            </div>
            <div className="mt-1 text-[11px] text-zinc-500 tabular-nums">
              Serviços: {formatBRL(summary.serviceReceivedCents)} · Produtos:{' '}
              {formatBRL(summary.productReceivedCents)}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-white p-5">
            <div className="text-xs text-zinc-500">Receita Registrada / Pendente</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold text-zinc-900 tabular-nums">
              {formatBRL(summary.serviceRevenueRecordedCents + summary.productSalesCents)}
            </div>
            <div className="mt-1 text-[11px] text-amber-700 tabular-nums">
              A receber (serviços): {formatBRL(summary.servicePendingCents)}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-white p-5">
            <div className="text-xs text-zinc-500">Despesas Efetivamente Pagas</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold text-red-700 tabular-nums">
              {formatBRL(summary.expensesPaidCents)}
            </div>
            <div className="mt-1 text-[11px] text-zinc-500 tabular-nums">
              Lançadas: {formatBRL(summary.expensesAccruedCents)} · Pendentes:{' '}
              {formatBRL(summary.expensesPendingCents)}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-white p-5">
            <div className="text-xs text-zinc-500">Saldo de Caixa do Período</div>
            <div
              className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${
                summary.cashBalanceCents >= 0 ? 'text-zinc-900' : 'text-red-700'
              }`}
            >
              {formatBRL(summary.cashBalanceCents)}
            </div>
            <div className="mt-1 text-[11px] text-zinc-500">
              Recebido líquido menos despesas pagas
            </div>
          </div>
        </div>
      )}

      {/* Daily Cash Flow Bar Chart + Payment Method Breakdown */}
      {summary && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="rounded-xl border border-zinc-200 bg-white p-5 lg:col-span-8">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-zinc-900">
                Fluxo Diário (Recebido vs. Despesas Pagas)
              </h2>
              <div className="flex items-center gap-4 text-xs text-zinc-600">
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-emerald-700" />
                  Recebido
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-red-600" />
                  Despesa Paga
                </span>
              </div>
            </div>

            {summary.dailySeries.length === 0 ? (
              <div className="py-12 text-center text-xs text-zinc-500">
                Sem movimentações financeiras registradas neste intervalo.
              </div>
            ) : (
              <div className="flex items-end gap-3 overflow-x-auto pb-2 pt-4 h-52">
                {summary.dailySeries.map((day) => {
                  const recH = Math.max(
                    day.receivedCents > 0 ? 4 : 0,
                    Math.round((day.receivedCents / maxChartValue) * 140)
                  );
                  const expH = Math.max(
                    day.expensesPaidCents > 0 ? 4 : 0,
                    Math.round((day.expensesPaidCents / maxChartValue) * 140)
                  );
                  return (
                    <div
                      key={day.dateKey}
                      className="flex flex-col items-center gap-1.5 min-w-[44px]"
                    >
                      <div className="flex items-end gap-1 h-36">
                        <div
                          title={`Recebido: ${formatBRL(day.receivedCents)}`}
                          style={{ height: `${recH}px` }}
                          className="w-4 rounded-t bg-emerald-700"
                        />
                        <div
                          title={`Despesa paga: ${formatBRL(day.expensesPaidCents)}`}
                          style={{ height: `${expH}px` }}
                          className="w-4 rounded-t bg-red-600"
                        />
                      </div>
                      <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
                        {day.dateKey.slice(5)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-zinc-200 bg-white p-5 lg:col-span-4">
            <h2 className="text-sm font-semibold text-zinc-900 mb-4">
              Recebimentos por Meio
            </h2>
            <div className="divide-y divide-zinc-200 text-xs">
              {(['pix', 'cash', 'debit', 'credit'] as PaymentMethod[]).map((m) => (
                <div key={m} className="flex items-center justify-between py-3">
                  <span className="text-zinc-700">{PAYMENT_METHOD_LABELS[m]}</span>
                  <span className="font-mono font-semibold text-zinc-900 tabular-nums">
                    {formatBRL(summary.byPaymentMethod[m] || 0)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Expenses List */}
      <div className="rounded-xl border border-zinc-200 bg-white">
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
            <Receipt className="h-4 w-4" />
            <span>Despesas Lançadas</span>
          </div>
        </div>
        {loading ? (
          <div className="p-6 h-24 animate-pulse bg-zinc-50" />
        ) : expenses.length === 0 ? (
          <div className="p-8 text-center text-xs text-zinc-500">
            Nenhuma despesa cadastrada. Clique em "Nova Despesa" para registrar gastos operacionais.
          </div>
        ) : (
          <div className="divide-y divide-zinc-200">
            {expenses.map((exp) => (
              <div
                key={exp.id}
                className="flex flex-col justify-between gap-3 px-5 py-3.5 text-xs sm:flex-row sm:items-center"
              >
                <div>
                  <div className="font-semibold text-zinc-900">{exp.description}</div>
                  <div className="mt-0.5 text-zinc-500 tabular-nums">
                    {exp.category} · Data: {formatDateBR(exp.expenseDate)} ·{' '}
                    <span
                      className={
                        exp.status === 'paid'
                          ? 'text-emerald-700 font-medium'
                          : exp.status === 'pending'
                            ? 'text-amber-700 font-medium'
                            : 'text-zinc-400'
                      }
                    >
                      {exp.status === 'paid'
                        ? 'Paga'
                        : exp.status === 'pending'
                          ? 'Pendente'
                          : 'Cancelada'}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-sm font-semibold text-zinc-900 tabular-nums">
                    {formatBRL(exp.amountCents)}
                  </span>
                  {exp.status === 'pending' && (
                    <button
                      type="button"
                      onClick={() => markExpensePaid(exp)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Marcar Paga
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditExpense(exp)}
                    className="rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                  >
                    Editar
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Payments Ledger */}
      <div className="rounded-xl border border-zinc-200 bg-white">
        <div className="border-b border-zinc-200 px-5 py-4 text-sm font-semibold text-zinc-900">
          Registro de Recebimentos e Estornos
        </div>
        {payments.length === 0 ? (
          <div className="p-8 text-center text-xs text-zinc-500">
            Nenhum recebimento registrado ainda.
          </div>
        ) : (
          <div className="divide-y divide-zinc-200 max-h-72 overflow-y-auto">
            {payments.slice(0, 50).map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between px-5 py-3 text-xs"
              >
                <div>
                  <div className="font-medium text-zinc-900">{p.description}</div>
                  <div className="text-zinc-500 tabular-nums">
                    {formatDateBR(p.dateKey)} · {p.category} ·{' '}
                    {PAYMENT_METHOD_LABELS[p.paymentMethod]}
                  </div>
                </div>
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    p.status === 'paid' ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {p.status === 'paid' ? '+' : '-'}
                  {formatBRL(p.amountCents)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Expense Modal */}
      <Modal
        open={expModal}
        onClose={() => setExpModal(false)}
        title={editingExp ? 'Editar Despesa' : 'Lançar Despesa'}
      >
        <form onSubmit={handleSaveExpense} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-700">Descrição</label>
            <input
              type="text"
              required
              value={expForm.description}
              onChange={(e) => setExpForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Ex.: Conta de energia, reposição de pomadas..."
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700">Categoria</label>
              <select
                value={expForm.category}
                onChange={(e) => setExpForm((f) => ({ ...f, category: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              >
                {categories
                  .filter((c) => c.kind === 'expense')
                  .map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700">Valor (R$)</label>
              <input
                type="text"
                required
                value={expForm.amountReais}
                onChange={(e) => setExpForm((f) => ({ ...f, amountReais: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700">
                Data da despesa
              </label>
              <input
                type="date"
                required
                value={expForm.expenseDate}
                onChange={(e) => setExpForm((f) => ({ ...f, expenseDate: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700">Status</label>
              <select
                value={expForm.status}
                onChange={(e) =>
                  setExpForm((f) => ({ ...f, status: e.target.value as ExpenseStatus }))
                }
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              >
                <option value="paid">Paga</option>
                <option value="pending">Pendente</option>
                <option value="cancelled">Cancelada</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700">
                Vencimento (opcional)
              </label>
              <input
                type="date"
                value={expForm.dueDate}
                onChange={(e) => setExpForm((f) => ({ ...f, dueDate: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700">
                Forma de pagamento
              </label>
              <select
                value={expForm.paymentMethod}
                onChange={(e) =>
                  setExpForm((f) => ({
                    ...f,
                    paymentMethod: e.target.value as PaymentMethod | '',
                  }))
                }
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              >
                <option value="">Não informada</option>
                <option value="pix">Pix</option>
                <option value="cash">Dinheiro</option>
                <option value="debit">Débito</option>
                <option value="credit">Crédito</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-700">Observações</label>
            <textarea
              rows={2}
              value={expForm.notes}
              onChange={(e) => setExpForm((f) => ({ ...f, notes: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setExpModal(false)}
              className="rounded-lg border border-zinc-300 px-4 py-2 text-xs font-medium text-zinc-700 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#141416] px-4 py-2 text-xs font-medium text-white cursor-pointer"
            >
              Salvar Despesa
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
