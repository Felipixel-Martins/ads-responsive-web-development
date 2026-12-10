import { Clock, Save, Shield, Trash2, UserCheck } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { formatDateTimeBR } from '../../../shared/datetime.ts';
import { formatPhoneBR } from '../../../shared/format.ts';
import type {
  AuditLog,
  AuthorizedAdmin,
  BusinessHour,
  BusinessSettings,
} from '../../../shared/types.ts';
import { AlertBanner } from '../../components/ui.tsx';
import { apiAdmin } from '../../lib/api.ts';

export const AdminSettingsTab: React.FC = () => {
  const [settings, setSettings] = useState<BusinessSettings | null>(null);
  const [hours, setHours] = useState<BusinessHour[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [bootstrapEmail, setBootstrapEmail] = useState('');
  const [authorizedAdmins, setAuthorizedAdmins] = useState<AuthorizedAdmin[]>([]);
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminName, setNewAdminName] = useState('');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const load = async () => {
    try {
      const [cfg, logs, adminsData] = await Promise.all([
        apiAdmin<{ settings: BusinessSettings; businessHours: BusinessHour[] }>('/settings'),
        apiAdmin<AuditLog[]>('/audit-logs'),
        apiAdmin<{ bootstrapEmail: string; list: AuthorizedAdmin[] }>('/authorized-admins'),
      ]);
      setSettings(cfg.settings);
      setHours(cfg.businessHours);
      setAuditLogs(logs);
      setBootstrapEmail(adminsData.bootstrapEmail);
      setAuthorizedAdmins(adminsData.list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar configurações.');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setError('');
    try {
      await apiAdmin('/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      setFeedback('Dados comerciais e políticas de agendamento salvos.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar configurações.');
    }
  };

  const handleSaveHours = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiAdmin('/business-hours', {
        method: 'PUT',
        body: JSON.stringify(hours),
      });
      setFeedback('Expediente semanal atualizado.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar expediente.');
    }
  };

  const updateHour = (dayOfWeek: number, patch: Partial<BusinessHour>) => {
    setHours((prev) =>
      prev.map((h) => (h.dayOfWeek === dayOfWeek ? { ...h, ...patch } : h))
    );
  };

  const handleAuthorizeAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiAdmin('/authorized-admins', {
        method: 'POST',
        body: JSON.stringify({
          email: newAdminEmail.trim(),
          name: newAdminName.trim(),
        }),
      });
      setNewAdminEmail('');
      setNewAdminName('');
      setFeedback('Conta Google autorizada para acessar o painel administrativo (/admin).');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao autorizar conta.');
    }
  };

  const handleRevokeAdmin = async (email: string) => {
    setError('');
    try {
      await apiAdmin(`/authorized-admins/${encodeURIComponent(email)}`, {
        method: 'DELETE',
      });
      setFeedback(`Acesso administrativo removido para ${email}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao remover acesso.');
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-semibold text-zinc-900">
          Configurações e Auditoria
        </h1>
        <p className="text-xs text-zinc-500">
          Defina identidade comercial, expediente semanal, políticas de expiração/cancelamento e consulte a auditoria.
        </p>
      </div>

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {feedback && (
        <AlertBanner type="success" message={feedback} onDismiss={() => setFeedback('')} />
      )}

      {/* Commercial Profile & Appointment Policies */}
      {settings && (
        <form
          onSubmit={handleSaveSettings}
          className="rounded-xl border border-zinc-200 bg-white p-6 space-y-5"
        >
          <h2 className="text-sm font-semibold text-zinc-900">
            Dados Comerciais e Regras de Agendamento
          </h2>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-zinc-700">
                Nome da Barbearia
              </label>
              <input
                type="text"
                required
                value={settings.businessName}
                onChange={(e) =>
                  setSettings({ ...settings, businessName: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700">
                Telefone Público
              </label>
              <input
                type="tel"
                placeholder="(11) 99999-8888"
                value={formatPhoneBR(settings.phone)}
                onChange={(e) => setSettings({ ...settings, phone: e.target.value })}
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700">Endereço</label>
            <input
              type="text"
              placeholder="Rua, número, bairro, cidade"
              value={settings.address}
              onChange={(e) => setSettings({ ...settings, address: e.target.value })}
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700">
              Apresentação Pública
            </label>
            <textarea
              rows={2}
              value={settings.publicInfo}
              onChange={(e) =>
                setSettings({ ...settings, publicInfo: e.target.value })
              }
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700">
                Antecedência mínima (min)
              </label>
              <input
                type="number"
                min={0}
                value={settings.minLeadTimeMinutes}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    minLeadTimeMinutes: Number(e.target.value),
                  })
                }
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700">
                Limite de dias futuros
              </label>
              <input
                type="number"
                min={1}
                max={365}
                value={settings.maxAdvanceDays}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    maxAdvanceDays: Number(e.target.value),
                  })
                }
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700">
                Intervalo entre atendimentos (min)
              </label>
              <input
                type="number"
                min={0}
                max={120}
                value={settings.bufferMinutes}
                onChange={(e) =>
                  setSettings({ ...settings, bufferMinutes: Number(e.target.value) })
                }
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700">
                Grade de horários (min)
              </label>
              <select
                value={settings.slotStepMinutes}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    slotStepMinutes: Number(e.target.value),
                  })
                }
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
              >
                <option value={15}>15 min</option>
                <option value={30}>30 min</option>
                <option value={45}>45 min</option>
                <option value={60}>60 min</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700">
                Expiração de solicitação (min) — vazio = pendente
              </label>
              <input
                type="number"
                min={5}
                placeholder="Pendente de definição"
                value={settings.approvalExpirationMinutes ?? ''}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    approvalExpirationMinutes: e.target.value
                      ? Number(e.target.value)
                      : null,
                  })
                }
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700">
                Antecedência p/ cancelamento (horas) — vazio = pendente
              </label>
              <input
                type="number"
                min={0}
                placeholder="Pendente de definição"
                value={settings.cancellationMinHours ?? ''}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    cancellationMinHours: e.target.value
                      ? Number(e.target.value)
                      : null,
                  })
                }
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>

          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#141416] px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            Salvar Dados e Políticas
          </button>
        </form>
      )}

      {/* Weekly Business Hours */}
      <form
        onSubmit={handleSaveHours}
        className="rounded-xl border border-zinc-200 bg-white p-6 space-y-4"
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
          <Clock className="h-4 w-4" />
          <span>Expediente Semanal</span>
        </div>

        <div className="divide-y divide-zinc-200">
          {hours.map((h) => (
            <div
              key={h.dayOfWeek}
              className="grid gap-3 py-3 sm:grid-cols-12 sm:items-center text-xs"
            >
              <div className="sm:col-span-3 flex items-center gap-2 font-medium text-zinc-900">
                <input
                  type="checkbox"
                  checked={h.isOpen}
                  onChange={(e) =>
                    updateHour(h.dayOfWeek, {
                      isOpen: e.target.checked,
                      openTime: e.target.checked ? h.openTime || '09:00' : '',
                      closeTime: e.target.checked ? h.closeTime || '19:00' : '',
                    })
                  }
                />
                <span>{h.dayLabel}</span>
              </div>

              {h.isOpen ? (
                <>
                  <div className="sm:col-span-2">
                    <label className="text-[10px] text-zinc-500">Abertura</label>
                    <input
                      type="time"
                      value={h.openTime}
                      onChange={(e) =>
                        updateHour(h.dayOfWeek, { openTime: e.target.value })
                      }
                      className="w-full rounded border border-zinc-300 px-2 py-1 font-mono"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-[10px] text-zinc-500">Fechamento</label>
                    <input
                      type="time"
                      value={h.closeTime}
                      onChange={(e) =>
                        updateHour(h.dayOfWeek, { closeTime: e.target.value })
                      }
                      className="w-full rounded border border-zinc-300 px-2 py-1 font-mono"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-[10px] text-zinc-500">Início intervalo</label>
                    <input
                      type="time"
                      value={h.breakStart}
                      onChange={(e) =>
                        updateHour(h.dayOfWeek, { breakStart: e.target.value })
                      }
                      className="w-full rounded border border-zinc-300 px-2 py-1 font-mono"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-[10px] text-zinc-500">Fim intervalo</label>
                    <input
                      type="time"
                      value={h.breakEnd}
                      onChange={(e) =>
                        updateHour(h.dayOfWeek, { breakEnd: e.target.value })
                      }
                      className="w-full rounded border border-zinc-300 px-2 py-1 font-mono"
                    />
                  </div>
                </>
              ) : (
                <div className="sm:col-span-9 text-zinc-400">Fechado neste dia</div>
              )}
            </div>
          ))}
        </div>

        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#141416] px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer"
        >
          <Save className="h-3.5 w-3.5" />
          Salvar Expediente
        </button>
      </form>

      {/* Authorized Admins */}
      <div className="rounded-xl border border-zinc-200 bg-white p-6 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
          <UserCheck className="h-4 w-4" />
          <span>Contas Autorizadas no Painel Administrativo</span>
        </div>
        <p className="text-xs text-zinc-600">
          Adicione o e-mail Google do barbeiro responsável para que ele possa entrar em{' '}
          <span className="font-mono text-zinc-900">/admin</span> usando a própria conta Google.
        </p>

        <form onSubmit={handleAuthorizeAdmin} className="grid gap-3 sm:grid-cols-12">
          <input
            type="email"
            required
            placeholder="E-mail Google do barbeiro (ex.: barbeiro@gmail.com)"
            value={newAdminEmail}
            onChange={(e) => setNewAdminEmail(e.target.value)}
            className="sm:col-span-5 rounded-lg border border-zinc-300 px-3 py-2 text-xs"
          />
          <input
            type="text"
            placeholder="Nome (ex.: João Barbeiro)"
            value={newAdminName}
            onChange={(e) => setNewAdminName(e.target.value)}
            className="sm:col-span-4 rounded-lg border border-zinc-300 px-3 py-2 text-xs"
          />
          <button
            type="submit"
            className="sm:col-span-3 rounded-lg bg-[#141416] px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer"
          >
            Autorizar Conta
          </button>
        </form>

        <div className="divide-y divide-zinc-200 rounded-lg border border-zinc-200">
          {bootstrapEmail && (
            <div className="flex items-center justify-between px-4 py-2.5 text-xs">
              <div>
                <span className="font-mono font-medium text-zinc-900">{bootstrapEmail}</span>
                <span className="ml-2 text-zinc-500">(Conta principal de implantação)</span>
              </div>
              <span className="text-[11px] font-medium text-zinc-500">Fixa</span>
            </div>
          )}
          {authorizedAdmins.map((item) => (
            <div
              key={item.email}
              className="flex items-center justify-between px-4 py-2.5 text-xs"
            >
              <div>
                <span className="font-mono font-medium text-zinc-900">{item.email}</span>
                <span className="ml-2 text-zinc-500">· {item.name}</span>
              </div>
              <button
                type="button"
                onClick={() => handleRevokeAdmin(item.email)}
                className="inline-flex items-center gap-1 rounded border border-red-200 px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50 cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                Revogar
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Audit Logs */}
      <div className="rounded-xl border border-zinc-200 bg-white">
        <div className="flex items-center gap-2 border-b border-zinc-200 px-5 py-3.5 text-sm font-semibold text-zinc-900">
          <Shield className="h-4 w-4" />
          <span>Registro de Auditoria ({auditLogs.length})</span>
        </div>
        {auditLogs.length === 0 ? (
          <div className="p-8 text-center text-xs text-zinc-500">
            Nenhum evento de auditoria registrado.
          </div>
        ) : (
          <div className="divide-y divide-zinc-200 max-h-80 overflow-y-auto">
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="flex flex-col justify-between gap-1 px-5 py-3 text-xs sm:flex-row sm:items-center"
              >
                <div>
                  <span className="font-mono font-semibold text-zinc-800">
                    {log.action}
                  </span>
                  <span className="mx-2 text-zinc-400">·</span>
                  <span className="text-zinc-700">{log.summary}</span>
                </div>
                <div className="font-mono text-[11px] text-zinc-400 shrink-0 tabular-nums">
                  {log.actorEmail} · {formatDateTimeBR(log.createdAt)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
