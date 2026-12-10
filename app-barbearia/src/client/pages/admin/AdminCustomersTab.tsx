import { Edit3, History, Search, Users } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { formatDateBR, formatDateTimeBR } from '../../../shared/datetime.ts';
import { formatBRL, formatPhoneBR } from '../../../shared/format.ts';
import type { Appointment, Customer, Sale } from '../../../shared/types.ts';
import { AlertBanner, Modal, StatusLabel } from '../../components/ui.tsx';
import { apiAdmin } from '../../lib/api.ts';

export const AdminCustomersTab: React.FC = () => {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const [editCustomer, setEditCustomer] = useState<Customer | null>(null);
  const [editForm, setEditForm] = useState({ name: '', phone: '', notes: '' });

  const [historyTarget, setHistoryTarget] = useState<Customer | null>(null);
  const [historyData, setHistoryData] = useState<{
    appointments: Appointment[];
    sales: Sale[];
  } | null>(null);

  const load = async (q = query) => {
    setLoading(true);
    try {
      const res = await apiAdmin<Customer[]>(
        `/customers?q=${encodeURIComponent(q)}`
      );
      setCustomers(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao listar clientes.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load('');
  }, []);

  const openEdit = (c: Customer) => {
    setEditCustomer(c);
    setEditForm({ name: c.name, phone: c.phoneDisplay, notes: c.notes || '' });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editCustomer) return;
    try {
      await apiAdmin(`/customers/${editCustomer.id}`, {
        method: 'PUT',
        body: JSON.stringify(editForm),
      });
      setEditCustomer(null);
      setFeedback('Cadastro do cliente atualizado.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar cliente.');
    }
  };

  const openHistory = async (c: Customer) => {
    setHistoryTarget(c);
    setHistoryData(null);
    try {
      const res = await apiAdmin<{ appointments: Appointment[]; sales: Sale[] }>(
        `/customers/${c.id}/history`
      );
      setHistoryData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar histórico.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-zinc-900">Clientes</h1>
        <p className="text-xs text-zinc-500">
          Cadastro automático a partir dos agendamentos, com identificador único independente do telefone.
        </p>
      </div>

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {feedback && (
        <AlertBanner type="success" message={feedback} onDismiss={() => setFeedback('')} />
      )}

      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
          <input
            type="text"
            placeholder="Pesquisar por nome ou telefone..."
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              void load(e.target.value);
            }}
            className="w-full rounded-lg border border-zinc-300 bg-white py-2 pl-9 pr-3 text-sm"
          />
        </div>
      </div>

      <div className="rounded-xl border border-zinc-200 bg-white">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-lg bg-zinc-100" />
            ))}
          </div>
        ) : customers.length === 0 ? (
          <div className="p-10 text-center text-sm text-zinc-500">
            <Users className="mx-auto mb-2 h-6 w-6 text-zinc-400" />
            Nenhum cliente encontrado.
          </div>
        ) : (
          <div className="divide-y divide-zinc-200">
            {customers.map((c) => (
              <div
                key={c.id}
                className="flex flex-col justify-between gap-3 px-5 py-4 sm:flex-row sm:items-center"
              >
                <div>
                  <div className="font-semibold text-zinc-900">{c.name}</div>
                  <div className="mt-0.5 font-mono text-xs text-zinc-600 tabular-nums">
                    {c.phoneDisplay} · Cadastro: {formatDateTimeBR(c.createdAt)}
                  </div>
                  {c.notes && (
                    <div className="mt-1 text-xs text-zinc-500">Obs.: {c.notes}</div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openHistory(c)}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 cursor-pointer"
                  >
                    <History className="h-3.5 w-3.5" />
                    Histórico
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(c)}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Editar
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <Modal
        open={Boolean(editCustomer)}
        onClose={() => setEditCustomer(null)}
        title="Editar Cadastro de Cliente"
      >
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-700">Nome</label>
            <input
              type="text"
              required
              value={editForm.name}
              onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-700">Telefone</label>
            <input
              type="tel"
              required
              value={editForm.phone}
              onChange={(e) =>
                setEditForm((f) => ({ ...f, phone: formatPhoneBR(e.target.value) }))
              }
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-700">
              Observações internas
            </label>
            <textarea
              rows={2}
              value={editForm.notes}
              onChange={(e) => setEditForm((f) => ({ ...f, notes: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditCustomer(null)}
              className="rounded-lg border border-zinc-300 px-4 py-2 text-xs font-medium text-zinc-700 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#141416] px-4 py-2 text-xs font-medium text-white cursor-pointer"
            >
              Salvar
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(historyTarget)}
        onClose={() => setHistoryTarget(null)}
        title={`Histórico — ${historyTarget?.name || ''}`}
        maxWidth="max-w-2xl"
      >
        {!historyData ? (
          <div className="h-32 animate-pulse rounded-lg bg-zinc-100" />
        ) : (
          <div className="space-y-6">
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
                Agendamentos e Atendimentos ({historyData.appointments.length})
              </h4>
              {historyData.appointments.length === 0 ? (
                <p className="mt-2 text-xs text-zinc-500">Nenhum agendamento registrado.</p>
              ) : (
                <div className="mt-2 divide-y divide-zinc-200 rounded-lg border border-zinc-200">
                  {historyData.appointments.map((a) => (
                    <div
                      key={a.id}
                      className="flex items-center justify-between px-3 py-2.5 text-xs"
                    >
                      <div>
                        <div className="font-medium text-zinc-900">{a.serviceName}</div>
                        <div className="font-mono text-zinc-500 tabular-nums">
                          {formatDateBR(a.dateKey)} {a.startTime} ·{' '}
                          {formatBRL(a.servicePriceCents)}
                        </div>
                      </div>
                      <StatusLabel status={a.status} />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
                Compras de Produtos ({historyData.sales.length})
              </h4>
              {historyData.sales.length === 0 ? (
                <p className="mt-2 text-xs text-zinc-500">Nenhuma compra registrada.</p>
              ) : (
                <div className="mt-2 divide-y divide-zinc-200 rounded-lg border border-zinc-200">
                  {historyData.sales.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between px-3 py-2.5 text-xs"
                    >
                      <div>
                        <div className="font-medium text-zinc-900">
                          {s.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')}
                        </div>
                        <div className="font-mono text-zinc-500 tabular-nums">
                          {formatDateTimeBR(s.createdAt)} · {s.status}
                        </div>
                      </div>
                      <span className="font-mono font-semibold text-zinc-900 tabular-nums">
                        {formatBRL(s.totalCents)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
