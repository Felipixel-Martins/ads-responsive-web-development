import type {
  Appointment,
  Expense,
  FinancialSummary,
  Payment,
  PaymentMethod,
  Sale,
} from '../../shared/types.ts';

export function computeFinancialSummary(params: {
  payments: Payment[];
  appointments: Appointment[];
  sales: Sale[];
  expenses: Expense[];
  periodStart: string;
  periodEnd: string;
  categoryFilter?: string;
  paymentMethodFilter?: PaymentMethod | '';
}): FinancialSummary {
  const {
    payments,
    appointments,
    sales,
    expenses,
    periodStart,
    periodEnd,
    categoryFilter = '',
    paymentMethodFilter = '',
  } = params;

  const inRange = (dateKey: string) =>
    Boolean(dateKey) && dateKey >= periodStart && dateKey <= periodEnd;

  let serviceRevenueRecordedCents = 0;
  let servicePendingCents = 0;

  for (const appt of appointments) {
    if (!inRange(appt.dateKey)) continue;
    if (categoryFilter && categoryFilter !== 'Serviços de Barbearia') continue;
    if (appt.status === 'completed') {
      serviceRevenueRecordedCents += appt.servicePriceCents;
      if (appt.paymentStatus === 'pending') {
        servicePendingCents += appt.servicePriceCents;
      }
    } else if (
      (appt.status === 'confirmed' || appt.status === 'in_progress') &&
      appt.paymentStatus === 'pending'
    ) {
      servicePendingCents += appt.servicePriceCents;
    }
  }

  let productSalesCents = 0;
  for (const sale of sales) {
    const saleDateKey = sale.createdAt.slice(0, 10);
    if (!inRange(saleDateKey)) continue;
    if (categoryFilter && categoryFilter !== 'Venda de Produtos') continue;
    if (paymentMethodFilter && sale.paymentMethod !== paymentMethodFilter) continue;
    if (sale.status === 'completed') {
      productSalesCents += sale.totalCents;
    }
  }

  let serviceReceivedCents = 0;
  let productReceivedCents = 0;
  let totalRefundedCents = 0;
  const byPaymentMethod: Record<PaymentMethod, number> = {
    cash: 0,
    pix: 0,
    debit: 0,
    credit: 0,
  };

  const dailyMap = new Map<string, { receivedCents: number; expensesPaidCents: number }>();
  const touchDay = (dateKey: string) => {
    if (!dailyMap.has(dateKey)) {
      dailyMap.set(dateKey, { receivedCents: 0, expensesPaidCents: 0 });
    }
    return dailyMap.get(dateKey)!;
  };

  for (const pay of payments) {
    if (!inRange(pay.dateKey)) continue;
    if (categoryFilter && pay.category !== categoryFilter) continue;
    if (paymentMethodFilter && pay.paymentMethod !== paymentMethodFilter) continue;

    if (pay.status === 'paid') {
      if (pay.sourceType === 'appointment') {
        serviceReceivedCents += pay.amountCents;
      } else {
        productReceivedCents += pay.amountCents;
      }
      byPaymentMethod[pay.paymentMethod] =
        (byPaymentMethod[pay.paymentMethod] || 0) + pay.amountCents;
      touchDay(pay.dateKey).receivedCents += pay.amountCents;
    } else if (pay.status === 'refunded') {
      totalRefundedCents += pay.amountCents;
      touchDay(pay.dateKey).receivedCents -= pay.amountCents;
    }
  }

  const totalReceivedCents = serviceReceivedCents + productReceivedCents - totalRefundedCents;

  let expensesAccruedCents = 0;
  let expensesPaidCents = 0;
  let expensesPendingCents = 0;

  for (const exp of expenses) {
    if (exp.status === 'cancelled') continue;
    if (!inRange(exp.expenseDate)) continue;
    if (categoryFilter && exp.category !== categoryFilter) continue;
    if (paymentMethodFilter && exp.paymentMethod !== paymentMethodFilter) continue;

    expensesAccruedCents += exp.amountCents;
    if (exp.status === 'paid') {
      expensesPaidCents += exp.amountCents;
      const paidKey = exp.paidAt ? exp.paidAt.slice(0, 10) : exp.expenseDate;
      if (inRange(paidKey)) {
        touchDay(paidKey).expensesPaidCents += exp.amountCents;
      }
    } else if (exp.status === 'pending') {
      expensesPendingCents += exp.amountCents;
    }
  }

  const cashBalanceCents = totalReceivedCents - expensesPaidCents;

  const dailySeries = Array.from(dailyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dateKey, vals]) => ({
      dateKey,
      receivedCents: vals.receivedCents,
      expensesPaidCents: vals.expensesPaidCents,
    }));

  return {
    periodStart,
    periodEnd,
    serviceRevenueRecordedCents,
    serviceReceivedCents,
    servicePendingCents,
    productSalesCents,
    productReceivedCents,
    totalReceivedCents,
    totalRefundedCents,
    expensesAccruedCents,
    expensesPaidCents,
    expensesPendingCents,
    cashBalanceCents,
    byPaymentMethod,
    dailySeries,
  };
}
