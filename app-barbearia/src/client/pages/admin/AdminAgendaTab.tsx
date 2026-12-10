import {
  Ban,
  Calendar,
  Check,
  DollarSign,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import {
  addDaysToDateKey,
  formatDateBR,
  getNowSaoPauloParts,
} from '../../../shared/datetime.ts';
import {
  formatBRL,
  formatPhoneBR,
  parseBRLToCents,
  PAYMENT_METHOD_LABELS,
} from '../../../shared/format.ts';
import type {
  Appointment,
  AppointmentStatus,
  PaymentMethod,
  ServiceItem,
  TimeBlock,
} from '../../../shared/types.ts';
import { AlertBanner, Modal, StatusLabel } from '../../components/ui.tsx';
import { apiAdmin } from '../../lib/api.ts';

export const AdminAgendaTab: React.FC = () => {
  const [viewMode, setViewMode] = useState<'day' | 'week' | 'month'>('day');
  const [selectedDate, setSelectedDate] = useState(() => getNowSaoPauloParts().dateKey);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [blocks, setBlocks] = useState<TimeBlock[]>([]);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Manual Booking Modal
  const [showNewAppt, setShowNewAppt] = useState(false);
  const [newApptForm, setNewApptForm] = useState({
    serviceId: '',
    dateKey: getNowSaoPauloParts().dateKey,
    startTime: '09:00',
    customerName: '',
    customerPhone: '',
    notes: '',
    autoConfirm: true,
  });

  // Block Modal
  const [showNewBlock, setShowNewBlock] = useState(false);
  const [blockForm, setBlockForm] = useState({
    dateKey: getNowSaoPauloParts().dateKey,
    startTime: '12:00',
    endTime: '13:00',
    reason: 'Bloqueio manual',
  });

  // Payment Modal
  const [payAppt, setPayAppt] = useState<Appointment | null>(null);
  const [payMethod, setPayMethod] = useState<PaymentMethod>('pix');
  const [payAmountInput, setPayAmountInput] = useState('');

  const dateRange = useMemo(() => {
    if (viewMode === 'day') {
      return { start: selectedDate, end: selectedDate };
    }
    if (viewMode === 'week') {
      return { start: selectedDate, end: addDaysToDateKey(selectedDate, 6) };
    }
    const monthPrefix = selectedDate.slice(0, 7);
    return { start: `${monthPrefix}-01`, end: `${monthPrefix}-31` };
  }, [viewMode, selectedDate]);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [appts, blks, srvs] = await Promise.all([
        apiAdmin<Appointment[]>(
          `/appointments?startDate=${dateRange.start}&endDate=${dateRange.end}`
        ),
        apiAdmin<TimeBlock[]>('/time-blocks'),
        apiAdmin<ServiceItem[]>('/services'),
      ]);
      setAppointments(appts);
      setBlocks(blks);
      setServices(srvs);
      if (srvs.length > 0 && !newApptForm.serviceId) {
        setNewApptForm((f) => ({ ...f, serviceId: srvs[0].id }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar agenda.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [dateRange.start, dateRange.end]);

  const filteredAppointments = useMemo(() => {
    if (statusFilter === 'all') return appointments;
    return appointments.filter((a) => a.status === statusFilter);
  }, [appointments, statusFilter]);

  const visibleBlocks = useMemo(
    () =>
      blocks.filter(
        (b) => b.dateKey >= dateRange.start && b.dateKey <= dateRange.end
      ),
    [blocks, dateRange]
  );

  const handleStatusChange = async (
    apptId: string,
    status: Exclude<AppointmentStatus, 'pending_approval' | 'expired'>
  ) => {
    setError('');
    try {
      await apiAdmin(`/appointments/${apptId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setFeedback('Status do agendamento atualizado.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao alterar status.');
    }
  };

  const handleCreateManualAppt = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiAdmin('/appointments', {
        method: 'POST',
        body: JSON.stringify(newApptForm),
      });
      setShowNewAppt(false);
      setNewApptForm((f) => ({ ...f, customerName: '', customerPhone: '', notes: '' }));
      setFeedback('Agendamento manual criado com sucesso.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar agendamento.');
    }
  };

  const handleCreateBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiAdmin('/time-blocks', {
        method: 'POST',
        body: JSON.stringify(blockForm),
      });
      setShowNewBlock(false);
      setFeedback('Bloqueio registrado na agenda.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao bloquear horário.');
    }
  };

  const handleDeleteBlock = async (id: string) => {
    try {
      await apiAdmin(`/time-blocks/${id}`, { method: 'DELETE' });
      setFeedback('Bloqueio removido.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao remover bloqueio.');
    }
  };

  const openPaymentModal = (appt: Appointment) => {
    setPayAppt(appt);
    setPayMethod('pix');
    setPayAmountInput((appt.servicePriceCents / 100).toFixed(2).replace('.', ','));
  };

  const handleConfirmPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payAppt) return;
    const cents = parseBRLToCents(payAmountInput);
    if (cents <= 0) {
      setError('Informe um valor válido maior que zero.');
      return;
    }
    try {
      await apiAdmin(`/appointments/${payAppt.id}/payment`, {
        method: 'POST',
        body: JSON.stringify({
          paymentMethod: payMethod,
          amountCents: cents,
          markCompleted: true,
        }),
      });
      setPayAppt(null);
      setFeedback('Atendimento concluído e recebimento registrado.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao registrar recebimento.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-display text-2xl font-semibold text-zinc-900">Agenda</h1>
          <p className="text-xs text-zinc-500">
            Visualização diária, semanal e mensal · Fuso America/Sao_Paulo
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowNewBlock(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50 cursor-pointer"
          >
            <Ban className="h-3.5 w-3.5" />
            Bloquear Horário
          </button>
          <button
            type="button"
            onClick={() => setShowNewAppt(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#141416] px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Novo Agendamento
          </button>
        </div>
      </div>

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {feedback && (
        <AlertBanner type="success" message={feedback} onDismiss={() => setFeedback('')} />
      )}

      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg bg-zinc-100 p-1">
            {[
              { key: 'day', label: 'Dia' },
              { key: 'week', label: 'Semana' },
              { key: 'month', label: 'Mês' },
            ].map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={() => setViewMode(m.key as any)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  viewMode === m.key
                    ? 'bg-white text-zinc-900 shadow-sm'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="rounded-lg border border-zinc-300 px-3 py-1.5 font-mono text-xs text-zinc-900"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-800"
        >
          <option value="all">Todos os status</option>
          <option value="pending_approval">Aguardando aprovação</option>
          <option value="confirmed">Confirmados</option>
          <option value="in_progress">Em atendimento</option>
          <option value="completed">Concluídos</option>
          <option value="cancelled">Cancelados</option>
          <option value="rejected">Recusados</option>
          <option value="expired">Expirados</option>
        </select>
      </div>

      {/* Appointments List */}
      <div className="rounded-xl border border-zinc-200 bg-white">
        <div className="border-b border-zinc-200 px-5 py-3.5 text-xs font-medium text-zinc-500">
          Período: {formatDateBR(dateRange.start)} até {formatDateBR(dateRange.end)} ·{' '}
          {filteredAppointments.length} agendamento(s)
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-lg bg-zinc-100" />
            ))}
          </div>
        ) : filteredAppointments.length === 0 ? (
          <div className="p-10 text-center text-sm text-zinc-500">
            <Calendar className="mx-auto mb-2 h-6 w-6 text-zinc-400" />
            Nenhum agendamento encontrado neste período.
          </div>
        ) : (
          <div className="divide-y divide-zinc-200">
            {filteredAppointments.map((appt) => (
              <div
                key={appt.id}
                className="flex flex-col justify-between gap-4 px-5 py-4 lg:flex-row lg:items-center"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-mono text-xs font-semibold text-zinc-900 tabular-nums">
                      {formatDateBR(appt.dateKey)} · {appt.startTime}–{appt.endTime}
                    </span>
                    <StatusLabel status={appt.status} />
                    <span className="text-xs text-zinc-500">
                      {appt.paymentStatus === 'paid'
                        ? `Pago (${PAYMENT_METHOD_LABELS[appt.paymentMethod as PaymentMethod] || appt.paymentMethod})`
                        : 'Pagamento pendente'}
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-zinc-900">
                    {appt.customerName}{' '}
                    <span className="font-mono text-xs font-normal text-zinc-500">
                      ({appt.customerPhoneDisplay})
                    </span>
                  </div>
                  <div className="text-xs text-zinc-600 tabular-nums">
                    {appt.serviceName} · {appt.serviceDurationMinutes} min ·{' '}
                    {formatBRL(appt.servicePriceCents)}
                    {appt.notes ? ` · Obs.: ${appt.notes}` : ''}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {appt.status === 'pending_approval' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleStatusChange(appt.id, 'confirmed')}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Aprovar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStatusChange(appt.id, 'rejected')}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                        Recusar
                      </button>
                    </>
                  )}

                  {appt.status === 'confirmed' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleStatusChange(appt.id, 'in_progress')}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 cursor-pointer"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Iniciar
                      </button>
                      <button
                        type="button"
                        onClick={() => openPaymentModal(appt)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#141416] px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer"
                      >
                        <DollarSign className="h-3.5 w-3.5" />
                        Concluir e Receber
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStatusChange(appt.id, 'no_show')}
                        className="rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs text-zinc-600 hover:bg-zinc-50 cursor-pointer"
                      >
                        Faltou
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStatusChange(appt.id, 'cancelled')}
                        className="rounded-lg border border-red-200 px-2.5 py-1.5 text-xs text-red-700 hover:bg-red-50 cursor-pointer"
                      >
                        Cancelar
                      </button>
                    </>
                  )}

                  {appt.status === 'in_progress' && (
                    <button
                      type="button"
                      onClick={() => openPaymentModal(appt)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#141416] px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer"
                    >
                      <DollarSign className="h-3.5 w-3.5" />
                      Concluir e Receber
                    </button>
                  )}

                  {appt.status === 'completed' && appt.paymentStatus === 'pending' && (
                    <button
                      type="button"
                      onClick={() => openPaymentModal(appt)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 cursor-pointer"
                    >
                      <DollarSign className="h-3.5 w-3.5" />
                      Registrar Recebimento
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Active Time Blocks */}
      {visibleBlocks.length > 0 && (
        <div className="rounded-xl border border-zinc-200 bg-white">
          <div className="border-b border-zinc-200 px-5 py-3 text-xs font-semibold text-zinc-800">
            Bloqueios de Horário no Período
          </div>
          <div className="divide-y divide-zinc-200">
            {visibleBlocks.map((b) => (
              <div
                key={b.id}
                className="flex items-center justify-between px-5 py-3 text-sm"
              >
                <div>
                  <span className="font-mono text-xs font-medium text-zinc-900 tabular-nums">
                    {formatDateBR(b.dateKey)} · {b.startTime}–{b.endTime}
                  </span>
                  <span className="ml-3 text-xs text-zinc-600">{b.reason}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteBlock(b.id)}
                  className="rounded-lg p-1.5 text-zinc-500 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                  aria-label="Remover bloqueio"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Manual Booking Modal */}
      <Modal
        open={showNewAppt}
        onClose={() => setShowNewAppt(false)}
        title="Novo Agendamento Manual"
      >
        <form onSubmit={handleCreateManualAppt} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-700">Serviço</label>
            <select
              required
              value={newApptForm.serviceId}
              onChange={(e) =>
                setNewApptForm((f) => ({ ...f, serviceId: e.target.value }))
              }
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            >
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.durationMinutes} min · {formatBRL(s.priceCents)})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700">Data</label>
              <input
                type="date"
                required
                value={newApptForm.dateKey}
                onChange={(e) =>
                  setNewApptForm((f) => ({ ...f, dateKey: e.target.value }))
                }
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700">Horário</label>
              <input
                type="time"
                required
                value={newApptForm.startTime}
                onChange={(e) =>
                  setNewApptForm((f) => ({ ...f, startTime: e.target.value }))
                }
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700">Nome</label>
              <input
                type="text"
                required
                value={newApptForm.customerName}
                onChange={(e) =>
                  setNewApptForm((f) => ({ ...f, customerName: e.target.value }))
                }
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700">Telefone</label>
              <input
                type="tel"
                required
                placeholder="(11) 99999-8888"
                value={newApptForm.customerPhone}
                onChange={(e) =>
                  setNewApptForm((f) => ({
                    ...f,
                    customerPhone: formatPhoneBR(e.target.value),
                  }))
                }
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-zinc-700">
            <input
              type="checkbox"
              checked={newApptForm.autoConfirm}
              onChange={(e) =>
                setNewApptForm((f) => ({ ...f, autoConfirm: e.target.checked }))
              }
            />
            Confirmar horário imediatamente
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowNewAppt(false)}
              className="rounded-lg border border-zinc-300 px-4 py-2 text-xs font-medium text-zinc-700 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#141416] px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer"
            >
              Salvar Agendamento
            </button>
          </div>
        </form>
      </Modal>

      {/* Time Block Modal */}
      <Modal
        open={showNewBlock}
        onClose={() => setShowNewBlock(false)}
        title="Bloquear Horário na Agenda"
      >
        <form onSubmit={handleCreateBlock} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-700">Data</label>
            <input
              type="date"
              required
              value={blockForm.dateKey}
              onChange={(e) =>
                setBlockForm((f) => ({ ...f, dateKey: e.target.value }))
              }
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700">Início</label>
              <input
                type="time"
                required
                value={blockForm.startTime}
                onChange={(e) =>
                  setBlockForm((f) => ({ ...f, startTime: e.target.value }))
                }
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700">Fim</label>
              <input
                type="time"
                required
                value={blockForm.endTime}
                onChange={(e) =>
                  setBlockForm((f) => ({ ...f, endTime: e.target.value }))
                }
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-700">Motivo</label>
            <input
              type="text"
              value={blockForm.reason}
              onChange={(e) =>
                setBlockForm((f) => ({ ...f, reason: e.target.value }))
              }
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowNewBlock(false)}
              className="rounded-lg border border-zinc-300 px-4 py-2 text-xs font-medium text-zinc-700 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#141416] px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer"
            >
              Confirmar Bloqueio
            </button>
          </div>
        </form>
      </Modal>

      {/* Record Payment Modal */}
      <Modal
        open={Boolean(payAppt)}
        onClose={() => setPayAppt(null)}
        title="Registrar Recebimento de Atendimento"
      >
        <form onSubmit={handleConfirmPayment} className="space-y-4">
          <div className="rounded-lg bg-zinc-50 p-3 text-xs text-zinc-700">
            <div>
              <strong>{payAppt?.customerName}</strong> — {payAppt?.serviceName}
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-700">
              Forma de pagamento
            </label>
            <select
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            >
              <option value="pix">Pix</option>
              <option value="cash">Dinheiro</option>
              <option value="debit">Cartão de Débito</option>
              <option value="credit">Cartão de Crédito</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-700">
              Valor recebido (R$)
            </label>
            <input
              type="text"
              required
              value={payAmountInput}
              onChange={(e) => setPayAmountInput(e.target.value)}
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPayAppt(null)}
              className="rounded-lg border border-zinc-300 px-4 py-2 text-xs font-medium text-zinc-700 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-800 cursor-pointer"
            >
              Confirmar Recebimento
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
