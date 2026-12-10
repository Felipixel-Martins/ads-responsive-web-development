import { describe, expect, it } from 'vitest';
import { computeFinancialSummary } from '../src/server/services/financeService.ts';
import type { Appointment, Expense, Payment, Sale } from '../src/shared/types.ts';

describe('Módulo Financeiro — Apuração de Caixa vs. Competência', () => {
  it('calcula corretamente receitas recebidas, pendentes, estornos e despesas pagas vs lançadas', () => {
    const appointments: Appointment[] = [
      {
        id: 'a1',
        customerId: 'c1',
        customerName: 'João',
        customerPhoneNormalized: '11999990000',
        customerPhoneDisplay: '(11) 99999-0000',
        serviceId: 's1',
        serviceName: 'Corte',
        servicePriceCents: 5000,
        serviceDurationMinutes: 45,
        dateKey: '2026-11-12',
        startTime: '09:00',
        endTime: '09:45',
        startAtIso: '2026-11-12T09:00:00-03:00',
        endAtIso: '2026-11-12T09:45:00-03:00',
        status: 'completed',
        source: 'public',
        paymentStatus: 'paid',
        paymentMethod: 'pix',
        amountPaidCents: 5000,
        notes: '',
        rejectionReason: '',
        expiresAtIso: null,
        cancelTokenHash: 'h1',
        createdAt: '2026-11-12T08:00:00Z',
        updatedAt: '2026-11-12T10:00:00Z',
      },
      {
        id: 'a2',
        customerId: 'c2',
        customerName: 'Pedro',
        customerPhoneNormalized: '11988887777',
        customerPhoneDisplay: '(11) 98888-7777',
        serviceId: 's1',
        serviceName: 'Barba',
        servicePriceCents: 4000,
        serviceDurationMinutes: 30,
        dateKey: '2026-11-12',
        startTime: '11:00',
        endTime: '11:30',
        startAtIso: '2026-11-12T11:00:00-03:00',
        endAtIso: '2026-11-12T11:30:00-03:00',
        status: 'completed',
        source: 'admin',
        paymentStatus: 'pending',
        paymentMethod: '',
        amountPaidCents: 0,
        notes: '',
        rejectionReason: '',
        expiresAtIso: null,
        cancelTokenHash: 'h2',
        createdAt: '2026-11-12T08:00:00Z',
        updatedAt: '2026-11-12T11:30:00Z',
      },
    ];

    const sales: Sale[] = [
      {
        id: 'sale1',
        idempotencyKey: 'k1',
        customerId: '',
        customerName: '',
        items: [
          {
            productId: 'p1',
            productName: 'Pomada',
            sku: 'POM-1',
            quantity: 1,
            unitPriceCents: 4500,
            lineTotalCents: 4500,
          },
        ],
        subtotalCents: 4500,
        discountCents: 500,
        totalCents: 4000,
        paymentMethod: 'cash',
        status: 'completed',
        refundReason: '',
        createdAt: '2026-11-12T12:00:00Z',
        updatedAt: '2026-11-12T12:00:00Z',
      },
    ];

    const payments: Payment[] = [
      {
        id: 'pay1',
        sourceType: 'appointment',
        sourceId: 'a1',
        category: 'Serviços de Barbearia',
        description: 'Corte — João',
        amountCents: 5000,
        paymentMethod: 'pix',
        status: 'paid',
        paidAt: '2026-11-12T10:00:00Z',
        dateKey: '2026-11-12',
        notes: '',
        createdAt: '2026-11-12T10:00:00Z',
      },
      {
        id: 'pay2',
        sourceType: 'sale',
        sourceId: 'sale1',
        category: 'Venda de Produtos',
        description: 'Venda #sale1',
        amountCents: 4000,
        paymentMethod: 'cash',
        status: 'paid',
        paidAt: '2026-11-12T12:00:00Z',
        dateKey: '2026-11-12',
        notes: '',
        createdAt: '2026-11-12T12:00:00Z',
      },
    ];

    const expenses: Expense[] = [
      {
        id: 'e1',
        description: 'Energia',
        category: 'Energia Elétrica',
        amountCents: 2500,
        expenseDate: '2026-11-12',
        dueDate: '2026-11-15',
        paidAt: '2026-11-12T14:00:00Z',
        paymentMethod: 'pix',
        status: 'paid',
        notes: '',
        receiptUrl: '',
        createdAt: '2026-11-12T09:00:00Z',
        updatedAt: '2026-11-12T14:00:00Z',
      },
      {
        id: 'e2',
        description: 'Aluguel',
        category: 'Aluguel',
        amountCents: 100000,
        expenseDate: '2026-11-12',
        dueDate: '2026-11-20',
        paidAt: '',
        paymentMethod: '',
        status: 'pending',
        notes: '',
        receiptUrl: '',
        createdAt: '2026-11-12T09:00:00Z',
        updatedAt: '2026-11-12T09:00:00Z',
      },
      {
        id: 'e3',
        description: 'Despesa cancelada',
        category: 'Insumos',
        amountCents: 3000,
        expenseDate: '2026-11-12',
        dueDate: '',
        paidAt: '',
        paymentMethod: '',
        status: 'cancelled',
        notes: '',
        receiptUrl: '',
        createdAt: '2026-11-12T09:00:00Z',
        updatedAt: '2026-11-12T09:00:00Z',
      },
    ];

    const summary = computeFinancialSummary({
      payments,
      appointments,
      sales,
      expenses,
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
    });

    expect(summary.serviceRevenueRecordedCents).toBe(9000); // R$ 50 + R$ 40
    expect(summary.serviceReceivedCents).toBe(5000); // Only João paid
    expect(summary.servicePendingCents).toBe(4000); // Pedro pending
    expect(summary.productSalesCents).toBe(4000);
    expect(summary.totalReceivedCents).toBe(9000); // 5000 + 4000
    expect(summary.expensesAccruedCents).toBe(102500); // excludes cancelled e3
    expect(summary.expensesPaidCents).toBe(2500);
    expect(summary.expensesPendingCents).toBe(100000);
    expect(summary.cashBalanceCents).toBe(6500); // 9000 received - 2500 paid
    expect(summary.byPaymentMethod.pix).toBe(5000);
    expect(summary.byPaymentMethod.cash).toBe(4000);
  });
});
