import { Edit3, Plus, Scissors, Trash2 } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { formatBRL, parseBRLToCents } from '../../../shared/format.ts';
import type { ServiceCategory, ServiceItem } from '../../../shared/types.ts';
import { AlertBanner, Modal } from '../../components/ui.tsx';
import { apiAdmin } from '../../lib/api.ts';

export const AdminServicesTab: React.FC = () => {
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ServiceItem | null>(null);

  const [form, setForm] = useState({
    name: '',
    description: '',
    category: 'cabelo' as ServiceCategory,
    isCombo: false,
    comboServiceIds: [] as string[],
    durationMinutes: 45,
    priceReais: '50,00',
    active: true,
    displayOrder: 1,
  });

  const load = async () => {
    setLoading(true);
    try {
      const list = await apiAdmin<ServiceItem[]>('/services');
      setServices(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar serviços.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setForm({
      name: '',
      description: '',
      category: 'cabelo',
      isCombo: false,
      comboServiceIds: [],
      durationMinutes: 45,
      priceReais: '50,00',
      active: true,
      displayOrder: services.length + 1,
    });
    setModalOpen(true);
  };

  const openEdit = (srv: ServiceItem) => {
    setEditing(srv);
    setForm({
      name: srv.name,
      description: srv.description,
      category: srv.category,
      isCombo: srv.isCombo,
      comboServiceIds: srv.comboServiceIds || [],
      durationMinutes: srv.durationMinutes,
      priceReais: (srv.priceCents / 100).toFixed(2).replace('.', ','),
      active: srv.active,
      displayOrder: srv.displayOrder,
    });
    setModalOpen(true);
  };

  const handleToggleComboPart = (id: string) => {
    setForm((prev) => {
      const exists = prev.comboServiceIds.includes(id);
      const nextIds = exists
        ? prev.comboServiceIds.filter((x) => x !== id)
        : [...prev.comboServiceIds, id];
      const suggestedDuration = nextIds.reduce((sum, cid) => {
        const found = services.find((s) => s.id === cid);
        return sum + (found?.durationMinutes || 0);
      }, 0);
      return {
        ...prev,
        comboServiceIds: nextIds,
        durationMinutes: suggestedDuration > 0 ? suggestedDuration : prev.durationMinutes,
      };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const payload = {
      name: form.name,
      description: form.description,
      category: form.isCombo ? 'combo' : form.category,
      isCombo: form.isCombo,
      comboServiceIds: form.isCombo ? form.comboServiceIds : [],
      durationMinutes: Number(form.durationMinutes),
      priceCents: parseBRLToCents(form.priceReais),
      active: form.active,
      displayOrder: Number(form.displayOrder),
    };

    try {
      if (editing) {
        await apiAdmin(`/services/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setFeedback('Serviço atualizado. Agendamentos anteriores preservam os valores originais.');
      } else {
        await apiAdmin('/services', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setFeedback('Serviço cadastrado com sucesso.');
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar serviço.');
    }
  };

  const handleDelete = async (srv: ServiceItem) => {
    try {
      const res = await apiAdmin<{ archived: boolean; deleted: boolean }>(
        `/services/${srv.id}`,
        { method: 'DELETE' }
      );
      setFeedback(
        res.archived
          ? `"${srv.name}" foi arquivado pois possui agendamentos históricos.`
          : `"${srv.name}" foi removido.`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao remover serviço.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-zinc-900">
            Serviços e Combos
          </h1>
          <p className="text-xs text-zinc-500">
            Alterações de preço não afetam agendamentos já registrados.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#141416] px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          Novo Serviço ou Combo
        </button>
      </div>

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {feedback && (
        <AlertBanner type="success" message={feedback} onDismiss={() => setFeedback('')} />
      )}

      <div className="rounded-xl border border-zinc-200 bg-white">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-lg bg-zinc-100" />
            ))}
          </div>
        ) : services.length === 0 ? (
          <div className="p-10 text-center text-sm text-zinc-500">
            <Scissors className="mx-auto mb-2 h-6 w-6 text-zinc-400" />
            Nenhum serviço cadastrado ainda. Clique em "Novo Serviço ou Combo" para começar.
          </div>
        ) : (
          <div className="divide-y divide-zinc-200">
            {services.map((srv) => (
              <div
                key={srv.id}
                className="flex flex-col justify-between gap-4 px-5 py-4 sm:flex-row sm:items-center"
              >
                <div>
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono text-xs text-zinc-400 tabular-nums">
                      #{srv.displayOrder}
                    </span>
                    <span className="font-semibold text-zinc-900">{srv.name}</span>
                    <span
                      className={`text-xs font-medium ${
                        srv.active ? 'text-emerald-700' : 'text-zinc-500'
                      }`}
                    >
                      {srv.active ? 'Ativo' : 'Inativo'}
                    </span>
                  </div>
                  {srv.description && (
                    <div className="mt-0.5 text-xs text-zinc-600">{srv.description}</div>
                  )}
                  <div className="mt-1 text-xs text-zinc-500 tabular-nums">
                    {srv.isCombo ? 'Combo' : srv.category} · {srv.durationMinutes} min ·{' '}
                    <span className="font-mono font-medium text-zinc-900">
                      {formatBRL(srv.priceCents)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEdit(srv)}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(srv)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Arquivar/Excluir
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar Serviço' : 'Novo Serviço ou Combo'}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-700">Nome</label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="Ex.: Corte de Cabelo"
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-700">Descrição</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700">Categoria</label>
              <select
                value={form.isCombo ? 'combo' : form.category}
                disabled={form.isCombo}
                onChange={(e) =>
                  setForm((f) => ({ ...f, category: e.target.value as ServiceCategory }))
                }
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              >
                <option value="cabelo">Cabelo</option>
                <option value="barba">Barba</option>
                <option value="sobrancelha">Sobrancelha</option>
                <option value="combo">Combo</option>
                <option value="outro">Outro</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700">
                Ordem de exibição
              </label>
              <input
                type="number"
                min={0}
                value={form.displayOrder}
                onChange={(e) =>
                  setForm((f) => ({ ...f, displayOrder: Number(e.target.value) }))
                }
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-zinc-800">
            <input
              type="checkbox"
              checked={form.isCombo}
              onChange={(e) => setForm((f) => ({ ...f, isCombo: e.target.checked }))}
            />
            Este item é um combo de serviços
          </label>

          {form.isCombo && services.filter((s) => !s.isCombo && s.id !== editing?.id).length > 0 && (
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
              <div className="text-xs font-medium text-zinc-700 mb-2">
                Serviços incluídos no combo (calcula duração sugerida):
              </div>
              <div className="space-y-1.5">
                {services
                  .filter((s) => !s.isCombo && s.id !== editing?.id)
                  .map((s) => (
                    <label key={s.id} className="flex items-center gap-2 text-xs text-zinc-700">
                      <input
                        type="checkbox"
                        checked={form.comboServiceIds.includes(s.id)}
                        onChange={() => handleToggleComboPart(s.id)}
                      />
                      <span>
                        {s.name} ({s.durationMinutes} min)
                      </span>
                    </label>
                  ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700">
                Duração (minutos)
              </label>
              <input
                type="number"
                required
                min={5}
                max={480}
                value={form.durationMinutes}
                onChange={(e) =>
                  setForm((f) => ({ ...f, durationMinutes: Number(e.target.value) }))
                }
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700">Preço (R$)</label>
              <input
                type="text"
                required
                value={form.priceReais}
                onChange={(e) => setForm((f) => ({ ...f, priceReais: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-zinc-800">
            <input
              type="checkbox"
              checked={form.active}
              onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))}
            />
            Serviço ativo para novos agendamentos
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-zinc-300 px-4 py-2 text-xs font-medium text-zinc-700 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#141416] px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer"
            >
              Salvar
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
