import { Plus, RotateCcw, Search, ShoppingBag, Trash2 } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { formatDateTimeBR } from '../../../shared/datetime.ts';
import {
  formatBRL,
  parseBRLToCents,
  PAYMENT_METHOD_LABELS,
} from '../../../shared/format.ts';
import type { Customer, PaymentMethod, Product, Sale } from '../../../shared/types.ts';
import { AlertBanner, Modal } from '../../components/ui.tsx';
import { apiAdmin } from '../../lib/api.ts';

interface CartItem {
  product: Product;
  quantity: number;
}

export const AdminSalesTab: React.FC = () => {
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [discountReais, setDiscountReais] = useState('0,00');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('pix');
  const [customerId, setCustomerId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Refund modal
  const [refundTarget, setRefundTarget] = useState<Sale | null>(null);
  const [refundReason, setRefundReason] = useState('');

  const load = async () => {
    try {
      const [prods, custs, sls] = await Promise.all([
        apiAdmin<Product[]>('/products'),
        apiAdmin<Customer[]>('/customers'),
        apiAdmin<Sale[]>('/sales'),
      ]);
      setProducts(prods.filter((p) => p.status === 'active'));
      setCustomers(custs);
      setSales(sls);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar PDV.');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q)
    );
  }, [products, search]);

  const addToCart = (prod: Product) => {
    if (prod.stockQuantity <= 0) return;
    setCart((prev) => {
      const existing = prev.find((i) => i.product.id === prod.id);
      if (existing) {
        if (existing.quantity >= prod.stockQuantity) return prev;
        return prev.map((i) =>
          i.product.id === prod.id ? { ...i, quantity: i.quantity + 1 } : i
        );
      }
      return [...prev, { product: prod, quantity: 1 }];
    });
  };

  const updateCartQty = (productId: string, qty: number) => {
    setCart((prev) =>
      prev
        .map((i) => {
          if (i.product.id !== productId) return i;
          const clamped = Math.max(0, Math.min(i.product.stockQuantity, qty));
          return { ...i, quantity: clamped };
        })
        .filter((i) => i.quantity > 0)
    );
  };

  const subtotalCents = useMemo(
    () => cart.reduce((sum, i) => sum + i.product.priceCents * i.quantity, 0),
    [cart]
  );
  const discountCents = parseBRLToCents(discountReais);
  const totalCents = Math.max(0, subtotalCents - discountCents);

  const handleConfirmSale = async () => {
    if (cart.length === 0) return;
    setError('');
    setSubmitting(true);
    try {
      const selectedCust = customers.find((c) => c.id === customerId);
      const idempotencyKey = crypto.randomUUID();
      await apiAdmin('/sales', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey,
          customerId: selectedCust?.id || '',
          customerName: selectedCust?.name || '',
          items: cart.map((c) => ({
            productId: c.product.id,
            quantity: c.quantity,
          })),
          discountCents,
          paymentMethod,
        }),
      });
      setCart([]);
      setDiscountReais('0,00');
      setCustomerId('');
      setFeedback('Venda concluída e estoque atualizado atomicamente.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao registrar venda.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget) return;
    setError('');
    try {
      await apiAdmin(`/sales/${refundTarget.id}/refund`, {
        method: 'POST',
        body: JSON.stringify({ reason: refundReason }),
      });
      setRefundTarget(null);
      setRefundReason('');
      setFeedback('Estorno registrado com reposição de estoque e preservação do histórico.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao estornar venda.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-zinc-900">
          Vendas Presenciais (PDV)
        </h1>
        <p className="text-xs text-zinc-500">
          Cada venda baixa o estoque e registra o recebimento na mesma transação.
        </p>
      </div>

      {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}
      {feedback && (
        <AlertBanner type="success" message={feedback} onDismiss={() => setFeedback('')} />
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Product Picker */}
        <div className="rounded-xl border border-zinc-200 bg-white p-5 lg:col-span-7 space-y-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
            <input
              type="text"
              placeholder="Pesquisar produto para adicionar..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-lg border border-zinc-300 bg-white py-2 pl-9 pr-3 text-sm"
            />
          </div>

          {filteredProducts.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-500">
              Nenhum produto ativo encontrado. Cadastre produtos na aba Produtos e Estoque.
            </div>
          ) : (
            <div className="divide-y divide-zinc-200 max-h-96 overflow-y-auto">
              {filteredProducts.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-3 py-3 text-sm"
                >
                  <div>
                    <div className="font-medium text-zinc-900">{p.name}</div>
                    <div className="font-mono text-xs text-zinc-500 tabular-nums">
                      {formatBRL(p.priceCents)} · Estoque: {p.stockQuantity} un.
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={p.stockQuantity <= 0}
                    onClick={() => addToCart(p)}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-900 hover:bg-zinc-100 disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Adicionar
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Cart Summary */}
        <div className="rounded-xl border border-zinc-200 bg-white p-5 lg:col-span-5 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
              <ShoppingBag className="h-4 w-4" />
              <span>Resumo da Venda</span>
            </div>

            {cart.length === 0 ? (
              <div className="rounded-lg border border-dashed border-zinc-200 p-6 text-center text-xs text-zinc-500">
                Selecione produtos ao lado para iniciar a venda.
              </div>
            ) : (
              <div className="divide-y divide-zinc-200">
                {cart.map((item) => (
                  <div
                    key={item.product.id}
                    className="flex items-center justify-between gap-2 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-zinc-900">
                        {item.product.name}
                      </div>
                      <div className="font-mono text-zinc-500 tabular-nums">
                        {formatBRL(item.product.priceCents)} un.
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        type="number"
                        min={1}
                        max={item.product.stockQuantity}
                        value={item.quantity}
                        onChange={(e) =>
                          updateCartQty(item.product.id, Number(e.target.value))
                        }
                        className="w-14 rounded border border-zinc-300 px-2 py-1 text-center font-mono text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => updateCartQty(item.product.id, 0)}
                        className="p-1 text-zinc-400 hover:text-red-700 cursor-pointer"
                        aria-label="Remover item"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 pt-2">
              <div>
                <label className="block text-xs font-medium text-zinc-700">
                  Desconto (R$)
                </label>
                <input
                  type="text"
                  value={discountReais}
                  onChange={(e) => setDiscountReais(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700">
                  Forma de pagamento
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs"
                >
                  <option value="pix">Pix</option>
                  <option value="cash">Dinheiro</option>
                  <option value="debit">Débito</option>
                  <option value="credit">Crédito</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700">
                Cliente (opcional)
              </label>
              <select
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs"
              >
                <option value="">Venda avulsa no balcão</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.phoneDisplay})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="border-t border-zinc-200 pt-4 space-y-3">
            <div className="flex justify-between text-xs text-zinc-600 tabular-nums">
              <span>Subtotal</span>
              <span className="font-mono">{formatBRL(subtotalCents)}</span>
            </div>
            <div className="flex justify-between text-base font-semibold text-zinc-900 tabular-nums">
              <span>Total</span>
              <span className="font-mono">{formatBRL(totalCents)}</span>
            </div>
            <button
              type="button"
              disabled={submitting || cart.length === 0}
              onClick={handleConfirmSale}
              className="w-full rounded-lg bg-[#141416] px-4 py-2.5 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
            >
              {submitting ? 'Processando venda...' : 'Confirmar Venda'}
            </button>
          </div>
        </div>
      </div>

      {/* Sales History */}
      <div className="rounded-xl border border-zinc-200 bg-white">
        <div className="border-b border-zinc-200 px-5 py-3.5 text-sm font-semibold text-zinc-900">
          Histórico de Vendas
        </div>
        {sales.length === 0 ? (
          <div className="p-8 text-center text-xs text-zinc-500">
            Nenhuma venda presencial registrada ainda.
          </div>
        ) : (
          <div className="divide-y divide-zinc-200">
            {sales.map((s) => (
              <div
                key={s.id}
                className="flex flex-col justify-between gap-3 px-5 py-4 sm:flex-row sm:items-center text-xs"
              >
                <div>
                  <div className="font-semibold text-zinc-900">
                    Venda #{s.id.slice(0, 8)} ·{' '}
                    {s.customerName || 'Cliente avulso'} ·{' '}
                    <span
                      className={
                        s.status === 'completed' ? 'text-emerald-700' : 'text-red-700'
                      }
                    >
                      {s.status === 'completed' ? 'Concluída' : 'Estornada'}
                    </span>
                  </div>
                  <div className="mt-0.5 text-zinc-600">
                    {s.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')}
                  </div>
                  <div className="mt-0.5 font-mono text-zinc-500 tabular-nums">
                    {formatDateTimeBR(s.createdAt)} ·{' '}
                    {PAYMENT_METHOD_LABELS[s.paymentMethod]}
                    {s.refundReason ? ` · Estorno: ${s.refundReason}` : ''}
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-mono text-sm font-semibold text-zinc-900 tabular-nums">
                    {formatBRL(s.totalCents)}
                  </span>
                  {s.status === 'completed' && (
                    <button
                      type="button"
                      onClick={() => {
                        setRefundTarget(s);
                        setRefundReason('');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Estornar
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Refund Modal */}
      <Modal
        open={Boolean(refundTarget)}
        onClose={() => setRefundTarget(null)}
        title="Estornar Venda"
      >
        <form onSubmit={handleRefund} className="space-y-4">
          <p className="text-xs text-zinc-600">
            O registro original será preservado. Será criado um lançamento compensatório e os itens retornarão ao estoque automaticamente.
          </p>
          <div>
            <label className="block text-xs font-medium text-zinc-700">
              Motivo do estorno
            </label>
            <input
              type="text"
              required
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="Ex.: Devolução ou erro de lançamento"
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRefundTarget(null)}
              className="rounded-lg border border-zinc-300 px-4 py-2 text-xs font-medium text-zinc-700 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-red-700 px-4 py-2 text-xs font-medium text-white cursor-pointer"
            >
              Confirmar Estorno
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
