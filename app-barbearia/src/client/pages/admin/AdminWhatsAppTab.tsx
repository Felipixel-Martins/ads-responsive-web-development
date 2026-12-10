import { MessageSquare, Play, Send } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { formatDateTimeBR } from '../../../shared/datetime.ts';
import { formatPhoneBR } from '../../../shared/format.ts';
import type {
  NotificationJob,
  NotificationLog,
  NotificationSettings,
} from '../../../shared/types.ts';
import { AlertBanner } from '../../components/ui.tsx';
import { apiAdmin } from '../../lib/api.ts';

interface OverviewResponse {
  settings: NotificationSettings;
  whatsappCredentialsConfigured: boolean;
  jobs: NotificationJob[];
  logs: NotificationLog[];
}

export const AdminWhatsAppTab: React.FC = () => {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [form, setForm] = useState<NotificationSettings | null>(null);
  const [testPhone, setTestPhone] = useState('');
  const [testMessage, setTestMessage] = useState(
    'Teste de fila de notificação da barbearia.'
  );
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const load = async () => {
    try {
      const res = await apiAdmin<OverviewResponse>('/notifications/overview');
      setData(res);
      setForm(res.settings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar notificações.');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setError('');
    try {
      await apiAdmin('/notifications/settings', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      setFeedback('Configurações de notificações e lembretes salvas.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar configurações.');
    }
  };

  const handleProcessQueue = async () => {
    setError('');
    try {
      const res = await apiAdmin<{
        processed: number;
        sent: number;
        simulated: number;
        failed: number;
      }>('/notifications/process', { method: 'POST' });
      setFeedback(
        `Fila processada: ${res.processed} item(ns) (${res.sent} enviado(s), ${res.simulated} simulado(s), ${res.failed} falha(s)).`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao processar fila.');
    }
  };

  const handleSendTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiAdmin('/notifications/test', {
        method: 'POST',
        body: JSON.stringify({ phone: testPhone, message: testMessage }),
      });
      setFeedback(
        data?.whatsappCredentialsConfigured && form?.mode === 'production'
          ? 'Mensagem de teste enviada via WhatsApp Business Cloud API.'
          : 'Simulação registrada na fila (Modo de Teste — nenhuma mensagem real foi disparada).'
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao testar notificação.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-zinc-900">
            WhatsApp e Notificações
          </h1>
          <p className="text-xs text-zinc-500">
            Fila persistente com retentativas e cancelamento automático de lembretes quando a reserva é cancelada.
          </p>
        </div>
        <button
          type="button"
          onClick={handleProcessQueue}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50 cursor-pointer"
        >
          <Play className="h-3.5 w-3.5" />
          Processar Fila Agora
        </button>
      </div>

      {data && !data.whatsappCredentialsConfigured && (
        <AlertBanner
          type="warning"
          message="Integração WhatsApp Business oficial pendente de credenciais no servidor (WHATSAPP_ACCESS_TOKEN e WHATSAPP_PHONE_NUMBER_ID). Operando em Modo de Teste seguro: os eventos são enfileirados e auditados sem alegar envio real."
        />
      )}

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {feedback && (
        <AlertBanner type="success" message={feedback} onDismiss={() => setFeedback('')} />
      )}

      {form && (
        <div className="grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleSave}
            className="rounded-xl border border-zinc-200 bg-white p-5 lg:col-span-7 space-y-4"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
              <MessageSquare className="h-4 w-4" />
              <span>Regras de Envio e Lembretes</span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-zinc-700">
                  Telefone do Barbeiro (WhatsApp)
                </label>
                <input
                  type="tel"
                  placeholder="(11) 99999-8888"
                  value={formatPhoneBR(form.barberPhone)}
                  onChange={(e) =>
                    setForm({ ...form, barberPhone: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700">
                  Modo de Operação
                </label>
                <select
                  value={form.mode}
                  onChange={(e) =>
                    setForm({ ...form, mode: e.target.value as 'test' | 'production' })
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                >
                  <option value="test">Modo de Teste (Simulação)</option>
                  <option
                    value="production"
                    disabled={!data?.whatsappCredentialsConfigured}
                  >
                    Produção (WhatsApp Cloud API)
                  </option>
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex items-center gap-2 text-xs font-medium text-zinc-800">
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
                />
                Sistema de notificações habilitado
              </label>

              <label className="flex items-center gap-2 text-xs font-medium text-zinc-800">
                <input
                  type="checkbox"
                  checked={form.remindersEnabled}
                  onChange={(e) =>
                    setForm({ ...form, remindersEnabled: e.target.checked })
                  }
                />
                Ativar lembretes automáticos
              </label>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700">
                Antecedência do lembrete (minutos) — deixe vazio se pendente
              </label>
              <input
                type="number"
                min={15}
                max={10080}
                placeholder="Ex.: 120 (2h), 720 (12h), 1440 (24h)"
                value={form.reminderLeadMinutes ?? ''}
                onChange={(e) =>
                  setForm({
                    ...form,
                    reminderLeadMinutes: e.target.value
                      ? Number(e.target.value)
                      : null,
                  })
                }
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
              />
            </div>

            <div className="grid gap-2 pt-2 sm:grid-cols-2 text-xs text-zinc-700">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.notifyBarberOnNewRequest}
                  onChange={(e) =>
                    setForm({ ...form, notifyBarberOnNewRequest: e.target.checked })
                  }
                />
                Barbeiro: nova solicitação
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.notifyBarberOnCancellation}
                  onChange={(e) =>
                    setForm({ ...form, notifyBarberOnCancellation: e.target.checked })
                  }
                />
                Barbeiro: cancelamento
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.notifyBarberOnSale}
                  onChange={(e) =>
                    setForm({ ...form, notifyBarberOnSale: e.target.checked })
                  }
                />
                Barbeiro: venda concluída
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.notifyBarberOnLowStock}
                  onChange={(e) =>
                    setForm({ ...form, notifyBarberOnLowStock: e.target.checked })
                  }
                />
                Barbeiro: estoque baixo
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.notifyClientOnRequest}
                  onChange={(e) =>
                    setForm({ ...form, notifyClientOnRequest: e.target.checked })
                  }
                />
                Cliente: solicitação recebida
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.notifyClientOnApproval}
                  onChange={(e) =>
                    setForm({ ...form, notifyClientOnApproval: e.target.checked })
                  }
                />
                Cliente: agendamento aprovado
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.notifyClientOnRejection}
                  onChange={(e) =>
                    setForm({ ...form, notifyClientOnRejection: e.target.checked })
                  }
                />
                Cliente: solicitação recusada
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.notifyClientOnCancellation}
                  onChange={(e) =>
                    setForm({ ...form, notifyClientOnCancellation: e.target.checked })
                  }
                />
                Cliente: cancelamento confirmado
              </label>
            </div>

            <button
              type="submit"
              className="rounded-lg bg-[#141416] px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer"
            >
              Salvar Preferências
            </button>
          </form>

          {/* Manual Test Panel */}
          <form
            onSubmit={handleSendTest}
            className="rounded-xl border border-zinc-200 bg-white p-5 lg:col-span-5 space-y-4"
          >
            <div className="text-sm font-semibold text-zinc-900">
              Testar Enfileiramento / Disparo
            </div>
            <p className="text-xs text-zinc-600">
              {data?.whatsappCredentialsConfigured && form.mode === 'production'
                ? 'Enviará uma mensagem de teste real via WhatsApp Cloud API.'
                : 'Executará uma simulação completa na fila persistente, registrando log sem envio real.'}
            </p>
            <div>
              <label className="block text-xs font-medium text-zinc-700">
                Telefone de destino
              </label>
              <input
                type="tel"
                required
                placeholder="(11) 99999-8888"
                value={testPhone}
                onChange={(e) => setTestPhone(formatPhoneBR(e.target.value))}
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700">Mensagem</label>
              <textarea
                rows={3}
                required
                value={testMessage}
                onChange={(e) => setTestMessage(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-4 py-2 text-xs font-medium text-zinc-900 hover:bg-zinc-50 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              Executar Teste
            </button>
          </form>
        </div>
      )}

      {/* Persistent Queue & Logs */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-zinc-200 bg-white">
          <div className="border-b border-zinc-200 px-5 py-3.5 text-sm font-semibold text-zinc-900">
            Fila Persistente ({data?.jobs.length || 0})
          </div>
          {!data || data.jobs.length === 0 ? (
            <div className="p-8 text-center text-xs text-zinc-500">
              Nenhum item na fila ainda.
            </div>
          ) : (
            <div className="divide-y divide-zinc-200 max-h-80 overflow-y-auto">
              {data.jobs.map((j) => (
                <div key={j.id} className="px-5 py-3 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-zinc-900">
                      {j.event} ({j.recipientRole})
                    </span>
                    <span className="font-mono text-zinc-600">{j.status}</span>
                  </div>
                  <div className="text-zinc-600">{j.messageBody}</div>
                  <div className="font-mono text-[11px] text-zinc-400">
                    Para: {j.recipientPhone} · Programado: {formatDateTimeBR(j.scheduledForIso)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white">
          <div className="border-b border-zinc-200 px-5 py-3.5 text-sm font-semibold text-zinc-900">
            Logs de Entrega / Simulação ({data?.logs.length || 0})
          </div>
          {!data || data.logs.length === 0 ? (
            <div className="p-8 text-center text-xs text-zinc-500">
              Nenhum log registrado ainda.
            </div>
          ) : (
            <div className="divide-y divide-zinc-200 max-h-80 overflow-y-auto">
              {data.logs.map((l) => (
                <div key={l.id} className="px-5 py-3 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-zinc-900">
                      {l.event} · {l.mode === 'test' ? 'Modo Teste' : 'Produção'}
                    </span>
                    <span className="font-mono text-zinc-600">{l.outcome}</span>
                  </div>
                  <div className="text-zinc-600">{l.detail}</div>
                  <div className="font-mono text-[11px] text-zinc-400">
                    {formatDateTimeBR(l.createdAt)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
