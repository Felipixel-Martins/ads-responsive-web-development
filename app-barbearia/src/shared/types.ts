export type ServiceCategory = 'cabelo' | 'barba' | 'sobrancelha' | 'combo' | 'outro';

export interface ServiceItem {
  id: string;
  name: string;
  description: string;
  category: ServiceCategory;
  isCombo: boolean;
  comboServiceIds: string[];
  durationMinutes: number;
  priceCents: number;
  active: boolean;
  archived: boolean;
  displayOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessHour {
  dayOfWeek: number; // 0 = Domingo .. 6 = Sábado
  dayLabel: string;
  isOpen: boolean;
  openTime: string; // HH:mm
  closeTime: string; // HH:mm
  breakStart: string; // HH:mm or ''
  breakEnd: string; // HH:mm or ''
  updatedAt: string;
}

export interface TimeBlock {
  id: string;
  dateKey: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  reason: string;
  createdAt: string;
}

export interface BusinessSettings {
  id: string;
  businessName: string;
  tagline: string;
  phone: string;
  address: string;
  publicInfo: string;
  logoUrl: string;
  accentColor: string;
  minLeadTimeMinutes: number;
  maxAdvanceDays: number;
  slotStepMinutes: number;
  bufferMinutes: number;
  approvalExpirationMinutes: number | null; // null = pendente de definição
  cancellationMinHours: number | null; // null = pendente de definição
  isConfigured: boolean;
  updatedAt: string;
}

export interface Customer {
  id: string;
  name: string;
  phoneNormalized: string;
  phoneDisplay: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export type AppointmentStatus =
  | 'pending_approval'
  | 'confirmed'
  | 'in_progress'
  | 'completed'
  | 'rejected'
  | 'cancelled'
  | 'no_show'
  | 'expired';

export type PaymentMethod = 'cash' | 'pix' | 'debit' | 'credit';

export type AppointmentPaymentStatus = 'pending' | 'paid' | 'refunded';

export interface Appointment {
  id: string;
  customerId: string;
  customerName: string;
  customerPhoneNormalized: string;
  customerPhoneDisplay: string;
  serviceId: string;
  serviceName: string;
  servicePriceCents: number;
  serviceDurationMinutes: number;
  dateKey: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  startAtIso: string;
  endAtIso: string;
  status: AppointmentStatus;
  source: 'public' | 'admin';
  paymentStatus: AppointmentPaymentStatus;
  paymentMethod: PaymentMethod | '';
  amountPaidCents: number;
  notes: string;
  rejectionReason: string;
  expiresAtIso: string | null;
  cancelTokenHash: string;
  createdAt: string;
  updatedAt: string;
}

export type ProductStatus = 'active' | 'archived';

export interface Product {
  id: string;
  name: string;
  sku: string;
  description: string;
  imageUrl: string;
  priceCents: number;
  costCents: number;
  stockQuantity: number;
  minStock: number;
  status: ProductStatus;
  hasSalesHistory: boolean;
  createdAt: string;
  updatedAt: string;
}

export type StockMovementType =
  | 'entry'
  | 'sale'
  | 'internal_consumption'
  | 'loss'
  | 'adjustment'
  | 'sale_refund';

export interface StockMovement {
  id: string;
  productId: string;
  productName: string;
  type: StockMovementType;
  quantityDelta: number;
  previousStock: number;
  newStock: number;
  reason: string;
  saleId: string;
  actorEmail: string;
  createdAt: string;
}

export interface SaleItem {
  productId: string;
  productName: string;
  sku: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
}

export type SaleStatus = 'completed' | 'refunded' | 'cancelled';

export interface Sale {
  id: string;
  idempotencyKey: string;
  customerId: string;
  customerName: string;
  items: SaleItem[];
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  paymentMethod: PaymentMethod;
  status: SaleStatus;
  refundReason: string;
  createdAt: string;
  updatedAt: string;
}

export interface Payment {
  id: string;
  sourceType: 'appointment' | 'sale';
  sourceId: string;
  category: string;
  description: string;
  amountCents: number;
  paymentMethod: PaymentMethod;
  status: 'paid' | 'refunded';
  paidAt: string;
  dateKey: string;
  notes: string;
  createdAt: string;
}

export type ExpenseStatus = 'pending' | 'paid' | 'cancelled';

export interface Expense {
  id: string;
  description: string;
  category: string;
  amountCents: number;
  expenseDate: string; // YYYY-MM-DD
  dueDate: string;
  paidAt: string;
  paymentMethod: PaymentMethod | '';
  status: ExpenseStatus;
  notes: string;
  receiptUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface FinancialCategory {
  id: string;
  name: string;
  kind: 'revenue' | 'expense';
  active: boolean;
  createdAt: string;
}

export interface NotificationSettings {
  id: string;
  enabled: boolean;
  mode: 'test' | 'production';
  barberPhone: string;
  remindersEnabled: boolean;
  reminderLeadMinutes: number | null; // null = pendente de definição
  notifyBarberOnNewRequest: boolean;
  notifyBarberOnCancellation: boolean;
  notifyBarberOnSale: boolean;
  notifyBarberOnLowStock: boolean;
  notifyClientOnRequest: boolean;
  notifyClientOnApproval: boolean;
  notifyClientOnRejection: boolean;
  notifyClientOnCancellation: boolean;
  updatedAt: string;
}

export type NotificationJobStatus = 'pending' | 'sent' | 'simulated' | 'failed' | 'cancelled';

export interface NotificationJob {
  id: string;
  appointmentId: string;
  event: string;
  recipientRole: 'barber' | 'client';
  recipientPhone: string;
  templateName: string;
  messageBody: string;
  scheduledForIso: string;
  attempts: number;
  status: NotificationJobStatus;
  lastError: string;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationLog {
  id: string;
  jobId: string;
  event: string;
  recipientPhone: string;
  mode: 'test' | 'production';
  outcome: 'sent' | 'simulated' | 'failed' | 'cancelled';
  detail: string;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  actorUid: string;
  actorEmail: string;
  summary: string;
  createdAt: string;
}

export interface FinancialSummary {
  periodStart: string;
  periodEnd: string;
  serviceRevenueRecordedCents: number; // Atendimentos concluídos (receita registrada)
  serviceReceivedCents: number; // Dinheiro efetivamente recebido de serviços
  servicePendingCents: number; // Atendimentos concluídos/confirmados com pagamento pendente
  productSalesCents: number; // Vendas presenciais líquidas (excluindo estornadas)
  productReceivedCents: number; // Recebimentos efetivos de vendas
  totalReceivedCents: number; // Total efetivamente recebido (serviços + produtos - estornos)
  totalRefundedCents: number;
  expensesAccruedCents: number; // Despesas lançadas (não canceladas)
  expensesPaidCents: number; // Despesas efetivamente pagas
  expensesPendingCents: number; // Despesas pendentes
  cashBalanceCents: number; // Saldo de caixa (Recebido - Despesas Pagas)
  byPaymentMethod: Record<PaymentMethod, number>;
  dailySeries: Array<{
    dateKey: string;
    receivedCents: number;
    expensesPaidCents: number;
  }>;
}

export interface BusySlot {
  id: string;
  kind: 'appointment' | 'time_block';
  refId: string;
  dateKey: string;
  startTime: string;
  endTime: string;
  status: AppointmentStatus | 'blocked';
  expiresAtIso: string | null;
  cancelledByTokenHash?: string;
}

export interface PublicProduct {
  id: string;
  name: string;
  description: string;
  priceCents: number;
  imageUrl: string;
  inStock: boolean;
  active: boolean;
  updatedAt: string;
}

export interface AuthorizedAdmin {
  email: string;
  name: string;
  addedByEmail: string;
  createdAt: string;
}

