import {
  AlertTriangle,
  CalendarCheck,
  Check,
  Clock,
  Package,
  RefreshCw,
  Settings,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { formatDateBR } from '../../../shared/datetime.ts';
import { formatBRL } from '../../../shared/format.ts';
import type { Appointment, FinancialSummary, Product } from '../../../shared/types.ts';
import { AlertBanner, Modal, StatusLabel } from '../../components/ui.tsx';
import { apiAdmin } from '../../lib/api.ts';

interface DashboardData {
  today: string;
  kpis: {
    todayTotal: number;
    pendingApprovalCount: number;
    todayCompletedCount: number;
    todayCancelledCount: number;
    lowStockCount: number;
    todaySalesCount: number;
  };
  pendingApprovals: Appointment[];
  todayAppointments: Appointment[];
  upcomingConfirmed: Appointment[];
  lowStockProducts: Product[];
  todayFinance: FinancialSummary;
  monthFinance: FinancialSummary;
  pendingConfigs: string[];
  whatsappConfigured: boolean;
}

export const AdminDashboardTab: React.FC<{
  onNavigateTab: (tab: string) => void;
}> = ({ onNavigateTab }) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busyId, setBusyId] = useState('');
  const [rejectTarget, setRejectTarget] = useState<Appointment | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [applyingDefaults, setApplyingDefaults] = useState(false);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiAdmin<DashboardData>('/dashboard');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar indicadores.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleApprove = async (appt: Appointment) => {
    setBusyId(appt.id);
    setError('');
    try {
      await apiAdmin(`/appointments/${appt.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'confirmed' }),
      });
      setFeedback(`Agendamento de ${appt.customerName} aprovado.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao aprovar.');
    } finally {
      setBusyId('');
    }
  };

  const handleReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setBusyId(rejectTarget.id);
    setError('');
    try {
      await apiAdmin(`/appointments/${rejectTarget.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'rejected', reason: rejectReason }),
      });
      setFeedback(`Solicitação de ${rejectTarget.customerName} recusada.`);
      setRejectTarget(null);
      setRejectReason('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao recusar.');
    } finally {
      setBusyId('');
    }
  };

  const handleApplySuggestedSetup = async () => {
    setApplyingDefaults(true);
    setError('');
    try {
      await apiAdmin('/apply-suggested-setup', { method: 'POST' });
      setFeedback(
        'Modelo sugerido de serviços e expediente aplicado. Revise e personalize valores e horários em Serviços e Configurações.'
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao aplicar modelo.');
    } finally {
      setApplyingDefaults(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl bg-zinc-200/70" />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-xl bg-zinc-200/70" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-zinc-900">
            Visão Geral da Operação
          </h1>
          <p className="text-xs text-zinc-500">
            Dados consolidados do banco · {data ? formatDateBR(data.today) : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50 cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Atualizar
        </button>
      </div>

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {feedback && (
        <AlertBanner type="success" message={feedback} onDismiss={() => setFeedback('')} />
      )}

      {/* Pending Onboarding Checklist */}
      {data && data.pendingConfigs.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-5">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-950">
                <Settings className="h-4 w-4 text-amber-700" />
                <span>Configurações pendentes de definição</span>
              </div>
              <ul className="mt-2 list-disc pl-5 text-xs text-amber-900 space-y-1">
                {data.pendingConfigs.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <button
                type="button"
                disabled={applyingDefaults}
                onClick={handleApplySuggestedSetup}
                className="rounded-lg bg-[#141416] px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
              >
                {applyingDefaults ? 'Aplicando...' : 'Aplicar modelo inicial sugerido'}
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('settings')}
                className="rounded-lg border border-amber-300 bg-white px-3.5 py-2 text-xs font-medium text-amber-950 hover:bg-amber-100 cursor-pointer"
              >
                Abrir Configurações
              </button>
            </div>
          </div>
        </div>
      )}

      {/* KPI Cards */}
      {data && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-zinc-200 bg-white p-5">
            <div className="text-xs font-medium text-zinc-500">Agendamentos Hoje</div>
            <div className="mt-2 font-mono text-2xl font-semibold text-zinc-900 tabular-nums">
              {data.kpis.todayTotal}
            </div>
            <div className="mt-1 text-xs text-zinc-500 tabular-nums">
              {data.kpis.todayCompletedCount} concluídos · {data.kpis.todayCancelledCount} cancelados
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-white p-5">
            <div className="text-xs font-medium text-zinc-500">Aprovações Pendentes</div>
            <div className="mt-2 font-mono text-2xl font-semibold text-amber-700 tabular-nums">
              {data.kpis.pendingApprovalCount}
            </div>
            <div className="mt-1 text-xs text-zinc-500">
              Aguardando decisão do barbeiro
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-white p-5">
            <div className="text-xs font-medium text-zinc-500">Recebido Hoje (Caixa)</div>
            <div className="mt-2 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
              {formatBRL(data.todayFinance.totalReceivedCents)}
            </div>
            <div className="mt-1 text-xs text-zinc-500 tabular-nums">
              Mês: {formatBRL(data.monthFinance.totalReceivedCents)} · {data.kpis.todaySalesCount} venda(s) hoje
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-white p-5">
            <div className="text-xs font-medium text-zinc-500">Despesas Pagas (Mês)</div>
            <div className="mt-2 font-mono text-2xl font-semibold text-zinc-900 tabular-nums">
              {formatBRL(data.monthFinance.expensesPaidCents)}
            </div>
            <div className="mt-1 text-xs text-zinc-500 tabular-nums">
              Estoque baixo: {data.kpis.lowStockCount} item(ns)
            </div>
          </div>
        </div>
      )}

      {/* Pending Approvals Queue */}
      <div className="rounded-xl border border-zinc-200 bg-white">
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-amber-700" />
            <h2 className="text-sm font-semibold text-zinc-900">
              Solicitações Aguardando Aprovação
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('agenda')}
            className="text-xs font-medium text-[#855A22] hover:underline cursor-pointer"
          >
            Ver agenda completa
          </button>
        </div>

        {!data || data.pendingApprovals.length === 0 ? (
          <div className="p-8 text-center text-sm text-zinc-500">
            Nenhuma solicitação pendente de aprovação no momento.
          </div>
        ) : (
          <div className="divide-y divide-zinc-200">
            {data.pendingApprovals.map((appt) => (
              <div
                key={appt.id}
                className="flex flex-col justify-between gap-4 px-5 py-4 sm:flex-row sm:items-center"
              >
                <div>
                  <div className="font-medium text-zinc-900">
                    {appt.customerName}{' '}
                    <span className="font-mono text-xs font-normal text-zinc-500">
                      · {appt.customerPhoneDisplay}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-zinc-600 tabular-nums">
                    {appt.serviceName} ({appt.serviceDurationMinutes} min ·{' '}
                    {formatBRL(appt.servicePriceCents)}) —{' '}
                    <strong>
                      {formatDateBR(appt.dateKey)} às {appt.startTime}
                    </strong>
                  </div>
                  {appt.notes && (
                    <div className="mt-1 text-xs text-zinc-500">Obs.: {appt.notes}</div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busyId === appt.id}
                    onClick={() => handleApprove(appt)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Aprovar
                  </button>
                  <button
                    type="button"
                    disabled={busyId === appt.id}
                    onClick={() => setRejectTarget(appt)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 py-2 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                    Recusar
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Today's Appointments & Low Stock Split */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-zinc-200 bg-white lg:col-span-7">
          <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4">
            <div className="flex items-center gap-2">
              <CalendarCheck className="h-4 w-4 text-zinc-700" />
              <h2 className="text-sm font-semibold text-zinc-900">Agenda de Hoje</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('agenda')}
              className="text-xs font-medium text-[#855A22] hover:underline cursor-pointer"
            >
              Gerenciar agenda
            </button>
          </div>
          {!data || data.todayAppointments.length === 0 ? (
            <div className="p-8 text-center text-sm text-zinc-500">
              Nenhum agendamento registrado para hoje.
            </div>
          ) : (
            <div className="divide-y divide-zinc-200">
              {data.todayAppointments.map((appt) => (
                <div key={appt.id} className="flex items-center justify-between gap-4 px-5 py-3.5">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-zinc-900 tabular-nums">
                        {appt.startTime}–{appt.endTime}
                      </span>
                      <span className="text-sm font-medium text-zinc-900">
                        {appt.customerName}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-500">
                      {appt.serviceName} · {formatBRL(appt.servicePriceCents)}
                    </div>
                  </div>
                  <StatusLabel status={appt.status} />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white lg:col-span-5">
          <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-700" />
              <h2 className="text-sm font-semibold text-zinc-900">Alertas de Estoque</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('inventory')}
              className="text-xs font-medium text-[#855A22] hover:underline cursor-pointer"
            >
              Abrir estoque
            </button>
          </div>
          {!data || data.lowStockProducts.length === 0 ? (
            <div className="p-8 text-center text-sm text-zinc-500">
              <Package className="mx-auto mb-2 h-5 w-5 text-zinc-400" />
              Nenhum produto abaixo do estoque mínimo.
            </div>
          ) : (
            <div className="divide-y divide-zinc-200">
              {data.lowStockProducts.map((p) => (
                <div key={p.id} className="flex items-center justify-between px-5 py-3.5 text-sm">
                  <div>
                    <div className="font-medium text-zinc-900">{p.name}</div>
                    <div className="text-xs text-zinc-500">Mínimo: {p.minStock} un.</div>
                  </div>
                  <span className="font-mono text-xs font-semibold text-red-700 tabular-nums">
                    {p.stockQuantity} un.
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Reject Modal */}
      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="Recusar Solicitação"
      >
        <form onSubmit={handleReject} className="space-y-4">
          <p className="text-sm text-zinc-600">
            Deseja recusar o horário de{' '}
            <strong>{rejectTarget?.customerName}</strong> para{' '}
            {rejectTarget ? formatDateBR(rejectTarget.dateKey) : ''} às{' '}
            {rejectTarget?.startTime}? O horário será liberado na agenda.
          </p>
          <div>
            <label className="block text-xs font-medium text-zinc-700">
              Motivo (opcional, será enviado ao cliente se notificação ativa)
            </label>
            <input
              type="text"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Ex.: Horário indisponível por imprevisto"
              className="mt-1.5 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRejectTarget(null)}
              className="rounded-lg border border-zinc-300 px-4 py-2 text-xs font-medium text-zinc-700 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={Boolean(busyId)}
              className="rounded-lg bg-red-700 px-4 py-2 text-xs font-medium text-white hover:bg-red-800 cursor-pointer"
            >
              Confirmar Recusa
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
