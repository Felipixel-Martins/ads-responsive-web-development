import crypto from 'node:crypto';
import { getNowSaoPauloParts } from '../../shared/datetime.ts';
import { formatBRL } from '../../shared/format.ts';
import type {
  Payment,
  PaymentMethod,
  Product,
  PublicProduct,
  Sale,
  SaleItem,
  StockMovement,
  StockMovementType,
} from '../../shared/types.ts';

export function toPublicProduct(product: Product): PublicProduct {
  return {
    id: product.id,
    name: product.name,
    description: product.description,
    priceCents: product.priceCents,
    imageUrl: product.imageUrl,
    inStock: product.stockQuantity > 0,
    active: product.status === 'active',
    updatedAt: product.updatedAt,
  };
}
import { adminDb } from '../firebaseAdmin.ts';
import { DomainError } from './appointmentsService.ts';
import { writeAuditLog } from './audit.ts';
import {
  enqueueNotificationJob,
  getNotificationSettings,
  processNotificationQueue,
} from './notifications.ts';

export async function adjustProductStockTransactional(params: {
  productId: string;
  type: Exclude<StockMovementType, 'sale' | 'sale_refund'>;
  quantity: number; // positive integer for entry/loss/internal_consumption; signed delta or target for adjustment
  reason: string;
  actorUid: string;
  actorEmail: string;
}): Promise<{ product: Product; movement: StockMovement }> {
  if (!params.reason.trim()) {
    throw new DomainError('Informe o motivo da movimentação de estoque.', 400);
  }
  if (!Number.isInteger(params.quantity) || params.quantity === 0) {
    throw new DomainError('A quantidade deve ser um número inteiro diferente de zero.', 400);
  }

  let delta = params.quantity;
  if (params.type === 'entry') {
    if (params.quantity < 0) throw new DomainError('Entrada deve ter quantidade positiva.', 400);
    delta = params.quantity;
  } else if (params.type === 'internal_consumption' || params.type === 'loss') {
    delta = -Math.abs(params.quantity);
  }

  const nowIso = new Date().toISOString();
  const movementId = crypto.randomUUID();

  const res = await adminDb.runTransaction(async (tx) => {
    const prodRef = adminDb.collection('products').doc(params.productId);
    const snap = await tx.get(prodRef);
    if (!snap.exists) {
      throw new DomainError('Produto não encontrado.', 404);
    }
    const product = snap.data() as Product;
    const newStock = product.stockQuantity + delta;
    if (newStock < 0) {
      throw new DomainError(
        `Estoque insuficiente para "${product.name}". Estoque atual: ${product.stockQuantity}.`,
        400
      );
    }

    const movement: StockMovement = {
      id: movementId,
      productId: product.id,
      productName: product.name,
      type: params.type,
      quantityDelta: delta,
      previousStock: product.stockQuantity,
      newStock,
      reason: params.reason.trim().slice(0, 300),
      saleId: '',
      actorEmail: params.actorEmail,
      createdAt: nowIso,
    };

    const updatedProduct: Product = {
      ...product,
      stockQuantity: newStock,
      updatedAt: nowIso,
    };

    tx.update(prodRef, { stockQuantity: newStock, updatedAt: nowIso });
    tx.set(adminDb.collection('public_products').doc(product.id), toPublicProduct(updatedProduct));
    tx.set(adminDb.collection('stock_movements').doc(movementId), movement);

    return { product: updatedProduct, movement };
  });

  await maybeNotifyLowStock(res.product);

  await writeAuditLog({
    action: `stock_${params.type}`,
    entityType: 'product',
    entityId: res.product.id,
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    summary: `${res.product.name}: ${res.movement.previousStock} -> ${res.movement.newStock} (${params.reason})`,
  });

  return res;
}

export async function createSaleTransactional(params: {
  idempotencyKey: string;
  customerId?: string;
  customerName?: string;
  items: Array<{ productId: string; quantity: number }>;
  discountCents?: number;
  paymentMethod: PaymentMethod;
  actorUid: string;
  actorEmail: string;
}): Promise<Sale> {
  if (!params.items.length) {
    throw new DomainError('Selecione ao menos um produto para concluir a venda.', 400);
  }
  const discountCents = Math.max(0, Math.round(params.discountCents || 0));

  // Idempotency guard against duplicate sales
  if (params.idempotencyKey) {
    const dupSnap = await adminDb
      .collection('sales')
      .where('idempotencyKey', '==', params.idempotencyKey)
      .limit(1)
      .get();
    if (!dupSnap.empty) {
      return dupSnap.docs[0].data() as Sale;
    }
  }

  // Merge duplicate productIds in cart cleanly
  const merged = new Map<string, number>();
  for (const item of params.items) {
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new DomainError('A quantidade de cada produto deve ser maior que zero.', 400);
    }
    merged.set(item.productId, (merged.get(item.productId) || 0) + item.quantity);
  }

  const nowIso = new Date().toISOString();
  const dateKey = getNowSaoPauloParts().dateKey;
  const saleId = crypto.randomUUID();
  const paymentId = crypto.randomUUID();

  const { sale, updatedProducts } = await adminDb.runTransaction(async (tx) => {
    const productIds = Array.from(merged.keys());
    const prodRefs = productIds.map((id) => adminDb.collection('products').doc(id));
    const prodSnaps = await Promise.all(prodRefs.map((ref) => tx.get(ref)));

    const saleItems: SaleItem[] = [];
    const movements: StockMovement[] = [];
    const productsAfter: Product[] = [];
    let subtotalCents = 0;

    for (let i = 0; i < productIds.length; i++) {
      const snap = prodSnaps[i];
      if (!snap.exists) {
        throw new DomainError(`Produto ${productIds[i]} não encontrado.`, 404);
      }
      const prod = snap.data() as Product;
      if (prod.status !== 'active') {
        throw new DomainError(`O produto "${prod.name}" está arquivado e não pode ser vendido.`, 400);
      }

      const qty = merged.get(prod.id)!;
      if (prod.stockQuantity < qty) {
        throw new DomainError(
          `Estoque insuficiente para "${prod.name}". Disponível: ${prod.stockQuantity}, solicitado: ${qty}.`,
          400
        );
      }

      const lineTotalCents = prod.priceCents * qty;
      subtotalCents += lineTotalCents;

      saleItems.push({
        productId: prod.id,
        productName: prod.name,
        sku: prod.sku,
        quantity: qty,
        unitPriceCents: prod.priceCents,
        lineTotalCents,
      });

      const newStock = prod.stockQuantity - qty;
      movements.push({
        id: crypto.randomUUID(),
        productId: prod.id,
        productName: prod.name,
        type: 'sale',
        quantityDelta: -qty,
        previousStock: prod.stockQuantity,
        newStock,
        reason: `Venda presencial #${saleId.slice(0, 8)}`,
        saleId,
        actorEmail: params.actorEmail,
        createdAt: nowIso,
      });

      productsAfter.push({
        ...prod,
        stockQuantity: newStock,
        hasSalesHistory: true,
        updatedAt: nowIso,
      });
    }

    if (discountCents > subtotalCents) {
      throw new DomainError('O desconto não pode ser maior que o subtotal da venda.', 400);
    }

    const totalCents = subtotalCents - discountCents;

    const newSale: Sale = {
      id: saleId,
      idempotencyKey: params.idempotencyKey || saleId,
      customerId: params.customerId || '',
      customerName: (params.customerName || '').trim(),
      items: saleItems,
      subtotalCents,
      discountCents,
      totalCents,
      paymentMethod: params.paymentMethod,
      status: 'completed',
      refundReason: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const payment: Payment = {
      id: paymentId,
      sourceType: 'sale',
      sourceId: saleId,
      category: 'Venda de Produtos',
      description: `Venda #${saleId.slice(0, 8)}${newSale.customerName ? ` — ${newSale.customerName}` : ''}`,
      amountCents: totalCents,
      paymentMethod: params.paymentMethod,
      status: 'paid',
      paidAt: nowIso,
      dateKey,
      notes: '',
      createdAt: nowIso,
    };

    // Perform atomic writes
    for (let i = 0; i < prodRefs.length; i++) {
      tx.update(prodRefs[i], {
        stockQuantity: productsAfter[i].stockQuantity,
        hasSalesHistory: true,
        updatedAt: nowIso,
      });
      tx.set(
        adminDb.collection('public_products').doc(productsAfter[i].id),
        toPublicProduct(productsAfter[i])
      );
    }
    for (const mov of movements) {
      tx.set(adminDb.collection('stock_movements').doc(mov.id), mov);
    }
    tx.set(adminDb.collection('sales').doc(saleId), newSale);
    tx.set(adminDb.collection('payments').doc(paymentId), payment);

    return { sale: newSale, updatedProducts: productsAfter };
  });

  for (const prod of updatedProducts) {
    await maybeNotifyLowStock(prod);
  }

  const notifSettings = await getNotificationSettings();
  if (notifSettings.enabled && notifSettings.notifyBarberOnSale && notifSettings.barberPhone) {
    await enqueueNotificationJob({
      event: 'sale_completed',
      recipientRole: 'barber',
      recipientPhone: notifSettings.barberPhone,
      templateName: 'barber_sale_completed',
      messageBody: `Venda registrada (${formatBRL(sale.totalCents)}): ${sale.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')}.`,
    });
    await processNotificationQueue(5);
  }

  await writeAuditLog({
    action: 'sale_completed',
    entityType: 'sale',
    entityId: sale.id,
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    summary: `Venda presencial #${sale.id.slice(0, 8)} no valor de ${formatBRL(sale.totalCents)}`,
  });

  return sale;
}

export async function refundSaleTransactional(params: {
  saleId: string;
  reason: string;
  actorUid: string;
  actorEmail: string;
}): Promise<Sale> {
  if (!params.reason.trim()) {
    throw new DomainError('Informe o motivo do estorno da venda.', 400);
  }

  const nowIso = new Date().toISOString();
  const dateKey = getNowSaoPauloParts().dateKey;
  const refundPaymentId = crypto.randomUUID();

  const updatedSale = await adminDb.runTransaction(async (tx) => {
    const saleRef = adminDb.collection('sales').doc(params.saleId);
    const saleSnap = await tx.get(saleRef);
    if (!saleSnap.exists) {
      throw new DomainError('Venda não encontrada.', 404);
    }
    const sale = saleSnap.data() as Sale;
    if (sale.status !== 'completed') {
      throw new DomainError('Somente vendas concluídas podem ser estornadas.', 400);
    }

    const prodRefs = sale.items.map((item) =>
      adminDb.collection('products').doc(item.productId)
    );
    const prodSnaps = await Promise.all(prodRefs.map((ref) => tx.get(ref)));

    for (let i = 0; i < sale.items.length; i++) {
      const item = sale.items[i];
      const pSnap = prodSnaps[i];
      if (!pSnap.exists) continue;
      const prod = pSnap.data() as Product;
      const newStock = prod.stockQuantity + item.quantity;

      tx.update(prodRefs[i], {
        stockQuantity: newStock,
        updatedAt: nowIso,
      });
      tx.set(
        adminDb.collection('public_products').doc(prod.id),
        toPublicProduct({ ...prod, stockQuantity: newStock, updatedAt: nowIso })
      );

      const mov: StockMovement = {
        id: crypto.randomUUID(),
        productId: prod.id,
        productName: prod.name,
        type: 'sale_refund',
        quantityDelta: item.quantity,
        previousStock: prod.stockQuantity,
        newStock,
        reason: `Estorno da venda #${sale.id.slice(0, 8)}: ${params.reason.trim()}`,
        saleId: sale.id,
        actorEmail: params.actorEmail,
        createdAt: nowIso,
      };
      tx.set(adminDb.collection('stock_movements').doc(mov.id), mov);
    }

    const refundPayment: Payment = {
      id: refundPaymentId,
      sourceType: 'sale',
      sourceId: sale.id,
      category: 'Estorno de Venda',
      description: `Estorno venda #${sale.id.slice(0, 8)} — ${params.reason.trim()}`,
      amountCents: sale.totalCents,
      paymentMethod: sale.paymentMethod,
      status: 'refunded',
      paidAt: nowIso,
      dateKey,
      notes: params.reason.trim(),
      createdAt: nowIso,
    };

    const nextSale: Sale = {
      ...sale,
      status: 'refunded',
      refundReason: params.reason.trim().slice(0, 300),
      updatedAt: nowIso,
    };

    tx.update(saleRef, {
      status: 'refunded',
      refundReason: nextSale.refundReason,
      updatedAt: nowIso,
    });
    tx.set(adminDb.collection('payments').doc(refundPaymentId), refundPayment);

    return nextSale;
  });

  await writeAuditLog({
    action: 'sale_refunded',
    entityType: 'sale',
    entityId: updatedSale.id,
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    summary: `Estorno da venda #${updatedSale.id.slice(0, 8)} (${formatBRL(updatedSale.totalCents)}): ${params.reason}`,
  });

  return updatedSale;
}

async function maybeNotifyLowStock(product: Product): Promise<void> {
  if (product.status !== 'active' || product.stockQuantity > product.minStock) {
    return;
  }
  const notifSettings = await getNotificationSettings();
  if (
    notifSettings.enabled &&
    notifSettings.notifyBarberOnLowStock &&
    notifSettings.barberPhone
  ) {
    await enqueueNotificationJob({
      event: 'low_stock_alert',
      recipientRole: 'barber',
      recipientPhone: notifSettings.barberPhone,
      templateName: 'barber_low_stock',
      messageBody: `Alerta de estoque baixo: "${product.name}" está com ${product.stockQuantity} unidade(s) (mínimo configurado: ${product.minStock}).`,
    });
    await processNotificationQueue(5);
  }
}
