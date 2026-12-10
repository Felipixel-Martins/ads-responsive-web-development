import {
  AlertTriangle,
  ArrowDownUp,
  Edit3,
  Package,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { formatDateTimeBR } from '../../../shared/datetime.ts';
import { formatBRL, parseBRLToCents } from '../../../shared/format.ts';
import type { Product, StockMovement, StockMovementType } from '../../../shared/types.ts';
import { AlertBanner, Modal } from '../../components/ui.tsx';
import { apiAdmin } from '../../lib/api.ts';

const MOVEMENT_LABELS: Record<StockMovementType, string> = {
  entry: 'Entrada / Reposição',
  sale: 'Saída por Venda',
  internal_consumption: 'Consumo Interno',
  loss: 'Perda ou Avaria',
  adjustment: 'Ajuste de Inventário',
  sale_refund: 'Estorno de Venda',
};

export const AdminInventoryTab: React.FC = () => {
  const [products, setProducts] = useState<Product[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'low' | 'archived'>('active');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Product Modal
  const [prodModal, setProdModal] = useState(false);
  const [editingProd, setEditingProd] = useState<Product | null>(null);
  const [prodForm, setProdForm] = useState({
    name: '',
    sku: '',
    description: '',
    priceReais: '45,00',
    costReais: '22,00',
    stockQuantity: 10,
    minStock: 3,
    status: 'active' as 'active' | 'archived',
  });

  // Movement Modal
  const [movTarget, setMovTarget] = useState<Product | null>(null);
  const [movForm, setMovForm] = useState({
    type: 'entry' as Exclude<StockMovementType, 'sale' | 'sale_refund'>,
    quantity: 1,
    reason: '',
  });

  const load = async () => {
    setLoading(true);
    try {
      const [prods, movs] = await Promise.all([
        apiAdmin<Product[]>('/products'),
        apiAdmin<StockMovement[]>('/stock-movements'),
      ]);
      setProducts(prods);
      setMovements(movs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar produtos e estoque.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (statusFilter === 'active' && p.status !== 'active') return false;
      if (statusFilter === 'archived' && p.status !== 'archived') return false;
      if (
        statusFilter === 'low' &&
        !(p.status === 'active' && p.stockQuantity <= p.minStock)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
      );
    });
  }, [products, search, statusFilter]);

  const openCreate = () => {
    setEditingProd(null);
    setProdForm({
      name: '',
      sku: '',
      description: '',
      priceReais: '45,00',
      costReais: '20,00',
      stockQuantity: 0,
      minStock: 2,
      status: 'active',
    });
    setProdModal(true);
  };

  const openEdit = (p: Product) => {
    setEditingProd(p);
    setProdForm({
      name: p.name,
      sku: p.sku,
      description: p.description,
      priceReais: (p.priceCents / 100).toFixed(2).replace('.', ','),
      costReais: (p.costCents / 100).toFixed(2).replace('.', ','),
      stockQuantity: p.stockQuantity,
      minStock: p.minStock,
      status: p.status,
    });
    setProdModal(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const payload = {
      name: prodForm.name,
      sku: prodForm.sku,
      description: prodForm.description,
      priceCents: parseBRLToCents(prodForm.priceReais),
      costCents: parseBRLToCents(prodForm.costReais),
      stockQuantity: Number(prodForm.stockQuantity),
      minStock: Number(prodForm.minStock),
      status: prodForm.status,
    };

    try {
      if (editingProd) {
        await apiAdmin(`/products/${editingProd.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setFeedback('Produto atualizado.');
      } else {
        await apiAdmin('/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setFeedback('Produto cadastrado com sucesso.');
      }
      setProdModal(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar produto.');
    }
  };

  const handleDeleteOrArchive = async (p: Product) => {
    try {
      const res = await apiAdmin<{ archived: boolean; deleted: boolean }>(
        `/products/${p.id}`,
        { method: 'DELETE' }
      );
      setFeedback(
        res.archived
          ? `"${p.name}" foi arquivado por possuir histórico de vendas.`
          : `"${p.name}" removido.`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao arquivar/excluir produto.');
    }
  };

  const handleCreateMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!movTarget) return;
    setError('');
    try {
      await apiAdmin('/stock-movements', {
        method: 'POST',
        body: JSON.stringify({
          productId: movTarget.id,
          type: movForm.type,
          quantity: Number(movForm.quantity),
          reason: movForm.reason,
        }),
      });
      setMovTarget(null);
      setMovForm({ type: 'entry', quantity: 1, reason: '' });
      setFeedback('Movimentação de estoque registrada.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro na movimentação.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-zinc-900">
            Produtos e Estoque
          </h1>
          <p className="text-xs text-zinc-500">
            Movimentações rastreadas, bloqueio contra estoque negativo e alertas de reposição.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#141416] px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          Novo Produto
        </button>
      </div>

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {feedback && (
        <AlertBanner type="success" message={feedback} onDismiss={() => setFeedback('')} />
      )}

      {/* Search & Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
          <input
            type="text"
            placeholder="Buscar por nome ou SKU..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-lg border border-zinc-300 bg-white py-2 pl-9 pr-3 text-sm"
          />
        </div>
        <div className="inline-flex rounded-lg bg-zinc-200/70 p-1 self-start">
          {[
            { key: 'active', label: 'Ativos' },
            { key: 'low', label: 'Estoque Baixo' },
            { key: 'archived', label: 'Arquivados' },
            { key: 'all', label: 'Todos' },
          ].map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setStatusFilter(t.key as any)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                statusFilter === t.key
                  ? 'bg-white text-zinc-900 shadow-sm'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Products Table */}
      <div className="rounded-xl border border-zinc-200 bg-white overflow-x-auto">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 animate-pulse rounded-lg bg-zinc-100" />
            ))}
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="p-10 text-center text-sm text-zinc-500">
            <Package className="mx-auto mb-2 h-6 w-6 text-zinc-400" />
            Nenhum produto encontrado para o filtro selecionado.
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Produto / SKU</th>
                <th className="px-4 py-3 font-semibold text-right">Custo</th>
                <th className="px-4 py-3 font-semibold text-right">Venda</th>
                <th className="px-4 py-3 font-semibold text-right">Estoque</th>
                <th className="px-4 py-3 font-semibold text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200">
              {filteredProducts.map((p) => {
                const isLow = p.status === 'active' && p.stockQuantity <= p.minStock;
                return (
                  <tr key={p.id} className="hover:bg-zinc-50/70">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-zinc-900">{p.name}</div>
                      <div className="font-mono text-[11px] text-zinc-500">
                        {p.sku} · {p.status === 'active' ? 'Ativo' : 'Arquivado'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-zinc-600">
                      {formatBRL(p.costCents)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-medium tabular-nums text-zinc-900">
                      {formatBRL(p.priceCents)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          isLow ? 'text-red-700' : 'text-zinc-900'
                        }`}
                      >
                        {isLow && <AlertTriangle className="h-3.5 w-3.5" />}
                        {p.stockQuantity} un.
                      </span>
                      <div className="text-[11px] text-zinc-400">mín. {p.minStock}</div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setMovTarget(p);
                            setMovForm({ type: 'entry', quantity: 1, reason: '' });
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100 cursor-pointer"
                        >
                          <ArrowDownUp className="h-3 w-3" />
                          Movimentar
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(p)}
                          className="rounded-lg border border-zinc-300 p-1.5 text-zinc-700 hover:bg-zinc-100 cursor-pointer"
                          aria-label="Editar produto"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteOrArchive(p)}
                          className="rounded-lg border border-red-200 p-1.5 text-red-700 hover:bg-red-50 cursor-pointer"
                          aria-label="Arquivar ou excluir"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Stock Movement Ledger */}
      <div className="rounded-xl border border-zinc-200 bg-white">
        <div className="border-b border-zinc-200 px-5 py-3.5 text-sm font-semibold text-zinc-900">
          Histórico de Movimentações de Estoque
        </div>
        {movements.length === 0 ? (
          <div className="p-8 text-center text-xs text-zinc-500">
            Nenhuma movimentação registrada ainda.
          </div>
        ) : (
          <div className="divide-y divide-zinc-200 max-h-80 overflow-y-auto">
            {movements.map((m) => (
              <div
                key={m.id}
                className="flex flex-col justify-between gap-2 px-5 py-3 text-xs sm:flex-row sm:items-center"
              >
                <div>
                  <span className="font-semibold text-zinc-900">{m.productName}</span>
                  <span className="mx-2 text-zinc-400">·</span>
                  <span className="text-zinc-700">{MOVEMENT_LABELS[m.type]}</span>
                  <div className="mt-0.5 text-zinc-500">
                    {m.reason} ({m.actorEmail})
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <div
                    className={`font-semibold ${
                      m.quantityDelta >= 0 ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta} un. (saldo:{' '}
                    {m.newStock})
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    {formatDateTimeBR(m.createdAt)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Product Modal */}
      <Modal
        open={prodModal}
        onClose={() => setProdModal(false)}
        title={editingProd ? 'Editar Produto' : 'Cadastrar Produto'}
      >
        <form onSubmit={handleSaveProduct} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700">Nome</label>
              <input
                type="text"
                required
                value={prodForm.name}
                onChange={(e) => setProdForm((f) => ({ ...f, name: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700">SKU / Código</label>
              <input
                type="text"
                value={prodForm.sku}
                onChange={(e) => setProdForm((f) => ({ ...f, sku: e.target.value }))}
                placeholder="Opcional"
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-700">Descrição</label>
            <textarea
              rows={2}
              value={prodForm.description}
              onChange={(e) => setProdForm((f) => ({ ...f, description: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700">
                Preço de venda (R$)
              </label>
              <input
                type="text"
                required
                value={prodForm.priceReais}
                onChange={(e) =>
                  setProdForm((f) => ({ ...f, priceReais: e.target.value }))
                }
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700">
                Custo unitário (R$)
              </label>
              <input
                type="text"
                required
                value={prodForm.costReais}
                onChange={(e) =>
                  setProdForm((f) => ({ ...f, costReais: e.target.value }))
                }
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {!editingProd && (
              <div>
                <label className="block text-xs font-medium text-zinc-700">
                  Estoque inicial
                </label>
                <input
                  type="number"
                  min={0}
                  value={prodForm.stockQuantity}
                  onChange={(e) =>
                    setProdForm((f) => ({
                      ...f,
                      stockQuantity: Number(e.target.value),
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-zinc-700">
                Estoque mínimo (alerta)
              </label>
              <input
                type="number"
                min={0}
                value={prodForm.minStock}
                onChange={(e) =>
                  setProdForm((f) => ({ ...f, minStock: Number(e.target.value) }))
                }
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setProdModal(false)}
              className="rounded-lg border border-zinc-300 px-4 py-2 text-xs font-medium text-zinc-700 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#141416] px-4 py-2 text-xs font-medium text-white cursor-pointer"
            >
              Salvar Produto
            </button>
          </div>
        </form>
      </Modal>

      {/* Movement Modal */}
      <Modal
        open={Boolean(movTarget)}
        onClose={() => setMovTarget(null)}
        title={`Movimentar Estoque — ${movTarget?.name || ''}`}
      >
        <form onSubmit={handleCreateMovement} className="space-y-4">
          <div className="rounded-lg bg-zinc-50 p-3 text-xs text-zinc-700">
            Estoque atual: <strong className="font-mono">{movTarget?.stockQuantity}</strong> un.
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-700">
              Tipo de movimentação
            </label>
            <select
              value={movForm.type}
              onChange={(e) =>
                setMovForm((f) => ({ ...f, type: e.target.value as any }))
              }
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            >
              <option value="entry">Entrada por compra / reposição</option>
              <option value="internal_consumption">Consumo interno</option>
              <option value="loss">Perda ou avaria</option>
              <option value="adjustment">Ajuste manual (+/-)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-700">
              {movForm.type === 'adjustment'
                ? 'Variação (ex.: +5 ou -2)'
                : 'Quantidade'}
            </label>
            <input
              type="number"
              required
              value={movForm.quantity}
              onChange={(e) =>
                setMovForm((f) => ({ ...f, quantity: Number(e.target.value) }))
              }
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-700">Motivo</label>
            <input
              type="text"
              required
              placeholder="Ex.: Reposição fornecedor, frasco danificado..."
              value={movForm.reason}
              onChange={(e) => setMovForm((f) => ({ ...f, reason: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setMovTarget(null)}
              className="rounded-lg border border-zinc-300 px-4 py-2 text-xs font-medium text-zinc-700 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#141416] px-4 py-2 text-xs font-medium text-white cursor-pointer"
            >
              Confirmar Movimentação
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
