import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getNowSaoPauloParts, WEEKDAY_LABELS_PT } from '../../shared/datetime.ts';
import { formatPhoneBR, normalizePhone } from '../../shared/format.ts';
import type {
  Appointment,
  AuditLog,
  AuthorizedAdmin,
  BusinessHour,
  BusinessSettings,
  Customer,
  Expense,
  FinancialCategory,
  NotificationJob,
  NotificationLog,
  NotificationSettings,
  Payment,
  PaymentMethod,
  Product,
  Sale,
  ServiceItem,
  StockMovement,
  TimeBlock,
} from '../../shared/types.ts';
import { type AuthenticatedRequest, requireAdminAuth } from '../authMiddleware.ts';
import { adminDb } from '../firebaseAdmin.ts';
import {
  createAppointmentTransactional,
  DomainError,
  expireStalePendingAppointments,
  getBusinessHoursList,
  getBusinessSettings,
  recordAppointmentPaymentTransactional,
  syncPendingPublicSideEffects,
  toBusySlotFromBlock,
  transitionAppointmentStatus,
} from '../services/appointmentsService.ts';
import { writeAuditLog } from '../services/audit.ts';
import { ensureInitialSetup } from '../services/defaults.ts';
import { computeFinancialSummary } from '../services/financeService.ts';
import {
  enqueueNotificationJob,
  getNotificationSettings,
  isWhatsAppConfigured,
  processNotificationQueue,
} from '../services/notifications.ts';
import {
  adjustProductStockTransactional,
  createSaleTransactional,
  refundSaleTransactional,
  toPublicProduct,
} from '../services/salesService.ts';

export const adminRoutes = Router();

adminRoutes.use(requireAdminAuth);

function actorInfo(req: AuthenticatedRequest) {
  return {
    uid: req.adminUser?.uid || 'admin',
    email: req.adminUser?.email || 'admin',
  };
}

function handleRouteError(res: any, err: unknown, fallback: string) {
  if (err instanceof DomainError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  console.error(fallback, err);
  res.status(500).json({ error: fallback });
}

adminRoutes.get('/me', async (req: AuthenticatedRequest, res) => {
  await ensureInitialSetup();
  res.json({
    uid: req.adminUser?.uid,
    email: req.adminUser?.email,
    name: req.adminUser?.name || 'Barbeiro Administrador',
  });
});

adminRoutes.get('/dashboard', async (_req, res) => {
  try {
    await ensureInitialSetup();
    await syncPendingPublicSideEffects();
    await expireStalePendingAppointments();

    const nowSp = getNowSaoPauloParts();
    const today = nowSp.dateKey;
    const monthStart = `${today.slice(0, 7)}-01`;

    const [
      settings,
      hours,
      servicesSnap,
      apptsSnap,
      productsSnap,
      paymentsSnap,
      salesSnap,
      expensesSnap,
    ] = await Promise.all([
      getBusinessSettings(),
      getBusinessHoursList(),
      adminDb.collection('services').get(),
      adminDb.collection('appointments').get(),
      adminDb.collection('products').get(),
      adminDb.collection('payments').get(),
      adminDb.collection('sales').get(),
      adminDb.collection('expenses').get(),
    ]);

    const services = servicesSnap.docs.map((d) => d.data() as ServiceItem);
    const appointments = apptsSnap.docs.map((d) => d.data() as Appointment);
    const products = productsSnap.docs.map((d) => d.data() as Product);
    const payments = paymentsSnap.docs.map((d) => d.data() as Payment);
    const sales = salesSnap.docs.map((d) => d.data() as Sale);
    const expenses = expensesSnap.docs.map((d) => d.data() as Expense);

    const pendingApprovals = appointments
      .filter((a) => a.status === 'pending_approval')
      .sort((a, b) => `${a.dateKey} ${a.startTime}`.localeCompare(`${b.dateKey} ${b.startTime}`));

    const todayAppointments = appointments
      .filter((a) => a.dateKey === today)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));

    const upcomingConfirmed = appointments
      .filter((a) => a.status === 'confirmed' && a.dateKey >= today)
      .sort((a, b) => `${a.dateKey} ${a.startTime}`.localeCompare(`${b.dateKey} ${b.startTime}`))
      .slice(0, 8);

    const lowStockProducts = products.filter(
      (p) => p.status === 'active' && p.stockQuantity <= p.minStock
    );

    const todayFinance = computeFinancialSummary({
      payments,
      appointments,
      sales,
      expenses,
      periodStart: today,
      periodEnd: today,
    });

    const monthFinance = computeFinancialSummary({
      payments,
      appointments,
      sales,
      expenses,
      periodStart: monthStart,
      periodEnd: today,
    });

    const pendingConfigs: string[] = [];
    if (!hours.some((h) => h.isOpen)) {
      pendingConfigs.push('Definir dias e horários de expediente');
    }
    if (!services.some((s) => s.active && !s.archived)) {
      pendingConfigs.push('Cadastrar serviços ativos com preços e duração');
    }
    if (!settings.address || !settings.phone) {
      pendingConfigs.push('Informar telefone e endereço da barbearia');
    }
    if (settings.approvalExpirationMinutes === null) {
      pendingConfigs.push('Definir prazo de expiração para solicitações pendentes');
    }
    if (settings.cancellationMinHours === null) {
      pendingConfigs.push('Definir política de antecedência para cancelamento');
    }

    res.json({
      today,
      kpis: {
        todayTotal: todayAppointments.length,
        pendingApprovalCount: pendingApprovals.length,
        todayCompletedCount: todayAppointments.filter((a) => a.status === 'completed').length,
        todayCancelledCount: todayAppointments.filter((a) => a.status === 'cancelled').length,
        lowStockCount: lowStockProducts.length,
        todaySalesCount: sales.filter(
          (s) => s.status === 'completed' && s.createdAt.slice(0, 10) === today
        ).length,
      },
      pendingApprovals,
      todayAppointments,
      upcomingConfirmed,
      lowStockProducts,
      todayFinance,
      monthFinance,
      pendingConfigs,
      whatsappConfigured: isWhatsAppConfigured(),
    });
  } catch (err) {
    handleRouteError(res, err, 'Erro ao carregar painel administrativo.');
  }
});

// ================= SETTINGS & HOURS =================

adminRoutes.get('/settings', async (_req, res) => {
  try {
    await ensureInitialSetup();
    const [settings, businessHours] = await Promise.all([
      getBusinessSettings(),
      getBusinessHoursList(),
    ]);
    res.json({ settings, businessHours });
  } catch (err) {
    handleRouteError(res, err, 'Erro ao carregar configurações.');
  }
});

const settingsSchema = z.object({
  businessName: z.string().trim().min(1).max(120),
  tagline: z.string().trim().max(200),
  phone: z.string().trim().max(32),
  address: z.string().trim().max(240),
  publicInfo: z.string().trim().max(800),
  accentColor: z.string().trim().max(20).optional(),
  minLeadTimeMinutes: z.number().int().min(0).max(1440),
  maxAdvanceDays: z.number().int().min(1).max(365),
  slotStepMinutes: z.number().int().min(5).max(120),
  bufferMinutes: z.number().int().min(0).max(120),
  approvalExpirationMinutes: z.number().int().min(5).max(10080).nullable(),
  cancellationMinHours: z.number().int().min(0).max(168).nullable(),
});

adminRoutes.put('/settings', async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = settingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Configurações inválidas.' });
      return;
    }

    const now = new Date().toISOString();
    const existing = await getBusinessSettings();
    const updated: BusinessSettings = {
      ...existing,
      ...parsed.data,
      isConfigured: true,
      updatedAt: now,
    };

    await adminDb.collection('business_settings').doc('main').set(updated);
    const actor = actorInfo(req);
    await writeAuditLog({
      action: 'settings_updated',
      entityType: 'business_settings',
      entityId: 'main',
      actorUid: actor.uid,
      actorEmail: actor.email,
      summary: `Configurações comerciais atualizadas (${updated.businessName}).`,
    });
    res.json(updated);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao salvar configurações.');
  }
});

const hoursArraySchema = z.array(
  z.object({
    dayOfWeek: z.number().int().min(0).max(6),
    isOpen: z.boolean(),
    openTime: z.string().max(5),
    closeTime: z.string().max(5),
    breakStart: z.string().max(5),
    breakEnd: z.string().max(5),
  })
);

adminRoutes.put('/business-hours', async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = hoursArraySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Formato de expediente inválido.' });
      return;
    }

    const now = new Date().toISOString();
    const batch = adminDb.batch();
    const result: BusinessHour[] = [];

    for (const item of parsed.data) {
      if (item.isOpen && (!/^\d{2}:\d{2}$/.test(item.openTime) || !/^\d{2}:\d{2}$/.test(item.closeTime))) {
        res.status(400).json({
          error: `Informe abertura e fechamento válidos para ${WEEKDAY_LABELS_PT[item.dayOfWeek]}.`,
        });
        return;
      }
      const docData: BusinessHour = {
        dayOfWeek: item.dayOfWeek,
        dayLabel: WEEKDAY_LABELS_PT[item.dayOfWeek],
        isOpen: item.isOpen,
        openTime: item.isOpen ? item.openTime : '',
        closeTime: item.isOpen ? item.closeTime : '',
        breakStart: item.isOpen ? item.breakStart : '',
        breakEnd: item.isOpen ? item.breakEnd : '',
        updatedAt: now,
      };
      batch.set(adminDb.collection('business_hours').doc(String(item.dayOfWeek)), docData);
      result.push(docData);
    }
    await batch.commit();

    const actor = actorInfo(req);
    await writeAuditLog({
      action: 'business_hours_updated',
      entityType: 'business_hours',
      entityId: 'weekly',
      actorUid: actor.uid,
      actorEmail: actor.email,
      summary: 'Expediente semanal atualizado.',
    });

    res.json(result.sort((a, b) => a.dayOfWeek - b.dayOfWeek));
  } catch (err) {
    handleRouteError(res, err, 'Erro ao atualizar expediente.');
  }
});

// Explicit onboarding helper triggered ONLY when barber clicks "Aplicar modelo sugerido"
adminRoutes.post('/apply-suggested-setup', async (req: AuthenticatedRequest, res) => {
  try {
    const now = new Date().toISOString();
    const batch = adminDb.batch();

    // Suggested baseline hours (Tue-Sat 09:00-19:00, lunch 12:00-13:00) — fully editable by barber
    for (let day = 0; day <= 6; day++) {
      const isOpen = day >= 2 && day <= 6;
      const docData: BusinessHour = {
        dayOfWeek: day,
        dayLabel: WEEKDAY_LABELS_PT[day],
        isOpen,
        openTime: isOpen ? '09:00' : '',
        closeTime: isOpen ? '19:00' : '',
        breakStart: isOpen ? '12:00' : '',
        breakEnd: isOpen ? '13:00' : '',
        updatedAt: now,
      };
      batch.set(adminDb.collection('business_hours').doc(String(day)), docData);
    }

    const existingServices = await adminDb.collection('services').limit(1).get();
    if (existingServices.empty) {
      const suggested: ServiceItem[] = [
        {
          id: 'srv-corte',
          name: 'Corte de Cabelo',
          description: 'Corte social, degradê ou tesoura com finalização.',
          category: 'cabelo',
          isCombo: false,
          comboServiceIds: [],
          durationMinutes: 45,
          priceCents: 5000,
          active: true,
          archived: false,
          displayOrder: 1,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'srv-barba',
          name: 'Barba',
          description: 'Modelagem e alinhamento de barba com toalha quente.',
          category: 'barba',
          isCombo: false,
          comboServiceIds: [],
          durationMinutes: 30,
          priceCents: 4000,
          active: true,
          archived: false,
          displayOrder: 2,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'srv-sobrancelha',
          name: 'Sobrancelha',
          description: 'Alinhamento e limpeza na navalha ou pinça.',
          category: 'sobrancelha',
          isCombo: false,
          comboServiceIds: [],
          durationMinutes: 15,
          priceCents: 2000,
          active: true,
          archived: false,
          displayOrder: 3,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'srv-combo-corte-barba',
          name: 'Combo Corte + Barba',
          description: 'Atendimento completo de cabelo e barba com valor promocional.',
          category: 'combo',
          isCombo: true,
          comboServiceIds: ['srv-corte', 'srv-barba'],
          durationMinutes: 75,
          priceCents: 8000,
          active: true,
          archived: false,
          displayOrder: 4,
          createdAt: now,
          updatedAt: now,
        },
      ];
      for (const s of suggested) {
        batch.set(adminDb.collection('services').doc(s.id), s);
      }
    }

    await batch.commit();
    const actor = actorInfo(req);
    await writeAuditLog({
      action: 'suggested_setup_applied',
      entityType: 'business_settings',
      entityId: 'onboarding',
      actorUid: actor.uid,
      actorEmail: actor.email,
      summary: 'Modelo sugerido de expediente e serviços aplicado pelo administrador para personalização.',
    });

    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Erro ao aplicar modelo sugerido.');
  }
});

// ================= SERVICES & COMBOS =================

adminRoutes.get('/services', async (_req, res) => {
  try {
    const snap = await adminDb.collection('services').get();
    const list = snap.docs
      .map((d) => d.data() as ServiceItem)
      .filter((s) => !s.archived)
      .sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));
    res.json(list);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao listar serviços.');
  }
});

const serviceSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500),
  category: z.enum(['cabelo', 'barba', 'sobrancelha', 'combo', 'outro']),
  isCombo: z.boolean(),
  comboServiceIds: z.array(z.string()).max(10).optional(),
  durationMinutes: z.number().int().min(5).max(480),
  priceCents: z.number().int().min(0),
  active: z.boolean(),
  displayOrder: z.number().int().min(0).max(9999),
});

adminRoutes.post('/services', async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = serviceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' });
      return;
    }

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const item: ServiceItem = {
      id,
      name: parsed.data.name,
      description: parsed.data.description,
      category: parsed.data.category,
      isCombo: parsed.data.isCombo,
      comboServiceIds: parsed.data.comboServiceIds || [],
      durationMinutes: parsed.data.durationMinutes,
      priceCents: parsed.data.priceCents,
      active: parsed.data.active,
      archived: false,
      displayOrder: parsed.data.displayOrder,
      createdAt: now,
      updatedAt: now,
    };

    await adminDb.collection('services').doc(id).set(item);
    const actor = actorInfo(req);
    await writeAuditLog({
      action: 'service_created',
      entityType: 'service',
      entityId: id,
      actorUid: actor.uid,
      actorEmail: actor.email,
      summary: `Serviço criado: ${item.name} (${item.durationMinutes} min)`,
    });
    res.status(201).json(item);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao criar serviço.');
  }
});

adminRoutes.put('/services/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = serviceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' });
      return;
    }

    const ref = adminDb.collection('services').doc(req.params.id);
    const snap = await ref.get();
    if (!snap.exists) {
      res.status(404).json({ error: 'Serviço não encontrado.' });
      return;
    }

    const prev = snap.data() as ServiceItem;
    const updated: ServiceItem = {
      ...prev,
      ...parsed.data,
      comboServiceIds: parsed.data.comboServiceIds || [],
      updatedAt: new Date().toISOString(),
    };
    await ref.set(updated);

    const actor = actorInfo(req);
    await writeAuditLog({
      action: 'service_updated',
      entityType: 'service',
      entityId: updated.id,
      actorUid: actor.uid,
      actorEmail: actor.email,
      summary: `Serviço atualizado: ${updated.name} (preço/duração/status)`,
    });
    res.json(updated);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao atualizar serviço.');
  }
});

adminRoutes.delete('/services/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const ref = adminDb.collection('services').doc(req.params.id);
    const snap = await ref.get();
    if (!snap.exists) {
      res.status(404).json({ error: 'Serviço não encontrado.' });
      return;
    }
    const srv = snap.data() as ServiceItem;

    // Check historical dependency in appointments
    const depSnap = await adminDb
      .collection('appointments')
      .where('serviceId', '==', srv.id)
      .limit(1)
      .get();

    const actor = actorInfo(req);
    if (!depSnap.empty) {
      await ref.update({
        active: false,
        archived: true,
        updatedAt: new Date().toISOString(),
      });
      await writeAuditLog({
        action: 'service_archived',
        entityType: 'service',
        entityId: srv.id,
        actorUid: actor.uid,
        actorEmail: actor.email,
        summary: `Serviço arquivado (possui histórico): ${srv.name}`,
      });
      res.json({ archived: true, deleted: false });
      return;
    }

    await ref.delete();
    await writeAuditLog({
      action: 'service_deleted',
      entityType: 'service',
      entityId: srv.id,
      actorUid: actor.uid,
      actorEmail: actor.email,
      summary: `Serviço excluído: ${srv.name}`,
    });
    res.json({ archived: false, deleted: true });
  } catch (err) {
    handleRouteError(res, err, 'Erro ao excluir/arquivar serviço.');
  }
});

// ================= TIME BLOCKS & APPOINTMENTS =================

adminRoutes.get('/time-blocks', async (req, res) => {
  try {
    const dateKey = String(req.query.dateKey || '');
    const snap = dateKey
      ? await adminDb.collection('time_blocks').where('dateKey', '==', dateKey).get()
      : await adminDb.collection('time_blocks').get();
    const list = snap.docs
      .map((d) => d.data() as TimeBlock)
      .sort((a, b) => `${a.dateKey} ${a.startTime}`.localeCompare(`${b.dateKey} ${b.startTime}`));
    res.json(list);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao listar bloqueios de horário.');
  }
});

const timeBlockSchema = z.object({
  dateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  reason: z.string().trim().max(200),
});

adminRoutes.post('/time-blocks', async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = timeBlockSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados do bloqueio inválidos.' });
      return;
    }
    if (parsed.data.endTime <= parsed.data.startTime) {
      res.status(400).json({ error: 'O horário final deve ser posterior ao inicial.' });
      return;
    }
    const id = crypto.randomUUID();
    const block: TimeBlock = {
      id,
      ...parsed.data,
      createdAt: new Date().toISOString(),
    };
    await adminDb.collection('time_blocks').doc(id).set(block);
    await adminDb.collection('busy_slots').doc(`block_${id}`).set(toBusySlotFromBlock(block));
    const actor = actorInfo(req);
    await writeAuditLog({
      action: 'time_block_created',
      entityType: 'time_block',
      entityId: id,
      actorUid: actor.uid,
      actorEmail: actor.email,
      summary: `Bloqueio criado em ${block.dateKey} (${block.startTime}-${block.endTime}): ${block.reason || 'Sem descrição'}`,
    });
    res.status(201).json(block);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao criar bloqueio.');
  }
});

adminRoutes.delete('/time-blocks/:id', async (req: AuthenticatedRequest, res) => {
  try {
    await adminDb.collection('time_blocks').doc(req.params.id).delete();
    await adminDb.collection('busy_slots').doc(`block_${req.params.id}`).delete();
    const actor = actorInfo(req);
    await writeAuditLog({
      action: 'time_block_deleted',
      entityType: 'time_block',
      entityId: req.params.id,
      actorUid: actor.uid,
      actorEmail: actor.email,
      summary: 'Bloqueio de horário removido.',
    });
    res.json({ deleted: true });
  } catch (err) {
    handleRouteError(res, err, 'Erro ao remover bloqueio.');
  }
});

adminRoutes.get('/appointments', async (req, res) => {
  try {
    await syncPendingPublicSideEffects();
    await expireStalePendingAppointments();
    const dateKey = String(req.query.dateKey || '');
    const startDate = String(req.query.startDate || '');
    const endDate = String(req.query.endDate || '');
    const status = String(req.query.status || '');

    const snap = dateKey
      ? await adminDb.collection('appointments').where('dateKey', '==', dateKey).get()
      : await adminDb.collection('appointments').get();

    let list = snap.docs.map((d) => d.data() as Appointment);
    if (startDate) list = list.filter((a) => a.dateKey >= startDate);
    if (endDate) list = list.filter((a) => a.dateKey <= endDate);
    if (status) list = list.filter((a) => a.status === status);

    list.sort((a, b) =>
      `${a.dateKey} ${a.startTime}`.localeCompare(`${b.dateKey} ${b.startTime}`)
    );
    res.json(list);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao listar agendamentos.');
  }
});

const createAdminApptSchema = z.object({
  serviceId: z.string().min(1),
  dateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  customerName: z.string().trim().min(2).max(120),
  customerPhone: z.string().trim().min(10).max(32),
  notes: z.string().max(500).optional(),
  autoConfirm: z.boolean().optional(),
});

adminRoutes.post('/appointments', async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = createAdminApptSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' });
      return;
    }
    const actor = actorInfo(req);
    const { appointment } = await createAppointmentTransactional({
      ...parsed.data,
      source: 'admin',
      autoConfirm: parsed.data.autoConfirm ?? true,
      actorUid: actor.uid,
      actorEmail: actor.email,
    });
    res.status(201).json(appointment);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao criar agendamento.');
  }
});

const statusUpdateSchema = z.object({
  status: z.enum([
    'confirmed',
    'in_progress',
    'completed',
    'rejected',
    'cancelled',
    'no_show',
  ]),
  reason: z.string().max(300).optional(),
});

adminRoutes.patch('/appointments/:id/status', async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = statusUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Status inválido.' });
      return;
    }
    const actor = actorInfo(req);
    const updated = await transitionAppointmentStatus({
      appointmentId: req.params.id,
      nextStatus: parsed.data.status,
      reason: parsed.data.reason,
      actorUid: actor.uid,
      actorEmail: actor.email,
    });
    res.json(updated);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao atualizar status do agendamento.');
  }
});

adminRoutes.put('/appointments/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({ notes: z.string().max(500) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Observações inválidas.' });
      return;
    }
    const ref = adminDb.collection('appointments').doc(req.params.id);
    const snap = await ref.get();
    if (!snap.exists) {
      res.status(404).json({ error: 'Agendamento não encontrado.' });
      return;
    }
    const now = new Date().toISOString();
    await ref.update({ notes: parsed.data.notes.trim(), updatedAt: now });
    res.json({ ...snap.data(), notes: parsed.data.notes.trim(), updatedAt: now });
  } catch (err) {
    handleRouteError(res, err, 'Erro ao editar agendamento.');
  }
});

const recordPaymentSchema = z.object({
  paymentMethod: z.enum(['cash', 'pix', 'debit', 'credit']),
  amountCents: z.number().int().positive(),
  markCompleted: z.boolean().optional(),
});

adminRoutes.post('/appointments/:id/payment', async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = recordPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados de pagamento inválidos.' });
      return;
    }
    const actor = actorInfo(req);
    const result = await recordAppointmentPaymentTransactional({
      appointmentId: req.params.id,
      paymentMethod: parsed.data.paymentMethod,
      amountCents: parsed.data.amountCents,
      markCompleted: parsed.data.markCompleted ?? true,
      actorUid: actor.uid,
      actorEmail: actor.email,
    });
    res.json(result);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao registrar recebimento.');
  }
});

// ================= CUSTOMERS =================

adminRoutes.get('/customers', async (req, res) => {
  try {
    await syncPendingPublicSideEffects();
    const q = String(req.query.q || '').trim().toLowerCase();
    const snap = await adminDb.collection('customers').get();
    let list = snap.docs.map((d) => d.data() as Customer);
    if (q) {
      const digits = q.replace(/\D/g, '');
      list = list.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          (digits && c.phoneNormalized.includes(digits)) ||
          c.phoneDisplay.toLowerCase().includes(q)
      );
    }
    list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    res.json(list);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao listar clientes.');
  }
});

adminRoutes.put('/customers/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().trim().min(2).max(120),
      phone: z.string().trim().min(10).max(32),
      notes: z.string().max(500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados do cliente inválidos.' });
      return;
    }
    const phoneNormalized = normalizePhone(parsed.data.phone);
    if (phoneNormalized.length < 10 || phoneNormalized.length > 11) {
      res.status(400).json({ error: 'Telefone inválido (use DDD + número).' });
      return;
    }

    const ref = adminDb.collection('customers').doc(req.params.id);
    const snap = await ref.get();
    if (!snap.exists) {
      res.status(404).json({ error: 'Cliente não encontrado.' });
      return;
    }

    const updated: Customer = {
      ...(snap.data() as Customer),
      name: parsed.data.name,
      phoneNormalized,
      phoneDisplay: formatPhoneBR(phoneNormalized),
      notes: (parsed.data.notes || '').trim(),
      updatedAt: new Date().toISOString(),
    };
    await ref.set(updated);
    res.json(updated);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao atualizar cliente.');
  }
});

adminRoutes.get('/customers/:id/history', async (req, res) => {
  try {
    const [apptsSnap, salesSnap] = await Promise.all([
      adminDb.collection('appointments').where('customerId', '==', req.params.id).get(),
      adminDb.collection('sales').where('customerId', '==', req.params.id).get(),
    ]);
    const appointments = apptsSnap.docs
      .map((d) => d.data() as Appointment)
      .sort((a, b) => `${b.dateKey} ${b.startTime}`.localeCompare(`${a.dateKey} ${a.startTime}`));
    const sales = salesSnap.docs
      .map((d) => d.data() as Sale)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    res.json({ appointments, sales });
  } catch (err) {
    handleRouteError(res, err, 'Erro ao buscar histórico do cliente.');
  }
});

// ================= PRODUCTS & INVENTORY =================

adminRoutes.get('/products', async (_req, res) => {
  try {
    const snap = await adminDb.collection('products').get();
    const list = snap.docs
      .map((d) => d.data() as Product)
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    res.json(list);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao listar produtos.');
  }
});

const productSchema = z.object({
  name: z.string().trim().min(1).max(120),
  sku: z.string().trim().max(64),
  description: z.string().trim().max(500),
  imageUrl: z.string().trim().max(500).optional(),
  priceCents: z.number().int().min(0),
  costCents: z.number().int().min(0),
  stockQuantity: z.number().int().min(0).optional(),
  minStock: z.number().int().min(0),
  status: z.enum(['active', 'archived']).optional(),
});

adminRoutes.post('/products', async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = productSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Produto inválido.' });
      return;
    }

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const initialStock = parsed.data.stockQuantity ?? 0;
    const product: Product = {
      id,
      name: parsed.data.name,
      sku: parsed.data.sku || `SKU-${id.slice(0, 6).toUpperCase()}`,
      description: parsed.data.description,
      imageUrl: parsed.data.imageUrl || '',
      priceCents: parsed.data.priceCents,
      costCents: parsed.data.costCents,
      stockQuantity: initialStock,
      minStock: parsed.data.minStock,
      status: parsed.data.status || 'active',
      hasSalesHistory: false,
      createdAt: now,
      updatedAt: now,
    };

    const actor = actorInfo(req);
    await adminDb.collection('products').doc(id).set(product);
    await adminDb.collection('public_products').doc(id).set(toPublicProduct(product));

    if (initialStock > 0) {
      const movId = crypto.randomUUID();
      const mov: StockMovement = {
        id: movId,
        productId: id,
        productName: product.name,
        type: 'entry',
        quantityDelta: initialStock,
        previousStock: 0,
        newStock: initialStock,
        reason: 'Saldo inicial no cadastro do produto',
        saleId: '',
        actorEmail: actor.email,
        createdAt: now,
      };
      await adminDb.collection('stock_movements').doc(movId).set(mov);
    }

    await writeAuditLog({
      action: 'product_created',
      entityType: 'product',
      entityId: id,
      actorUid: actor.uid,
      actorEmail: actor.email,
      summary: `Produto cadastrado: ${product.name} (estoque inicial: ${initialStock})`,
    });

    res.status(201).json(product);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao cadastrar produto.');
  }
});

adminRoutes.put('/products/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = productSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados do produto inválidos.' });
      return;
    }
    const ref = adminDb.collection('products').doc(req.params.id);
    const snap = await ref.get();
    if (!snap.exists) {
      res.status(404).json({ error: 'Produto não encontrado.' });
      return;
    }
    const prev = snap.data() as Product;
    const updated: Product = {
      ...prev,
      name: parsed.data.name,
      sku: parsed.data.sku || prev.sku,
      description: parsed.data.description,
      imageUrl: parsed.data.imageUrl ?? prev.imageUrl,
      priceCents: parsed.data.priceCents,
      costCents: parsed.data.costCents,
      minStock: parsed.data.minStock,
      status: parsed.data.status || prev.status,
      updatedAt: new Date().toISOString(),
    };
    await ref.set(updated);
    await adminDb.collection('public_products').doc(updated.id).set(toPublicProduct(updated));
    res.json(updated);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao atualizar produto.');
  }
});

adminRoutes.delete('/products/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const ref = adminDb.collection('products').doc(req.params.id);
    const snap = await ref.get();
    if (!snap.exists) {
      res.status(404).json({ error: 'Produto não encontrado.' });
      return;
    }
    const prod = snap.data() as Product;
    const actor = actorInfo(req);

    if (prod.hasSalesHistory) {
      const nowIso = new Date().toISOString();
      await ref.update({ status: 'archived', updatedAt: nowIso });
      await adminDb
        .collection('public_products')
        .doc(prod.id)
        .set(toPublicProduct({ ...prod, status: 'archived', updatedAt: nowIso }));
      await writeAuditLog({
        action: 'product_archived',
        entityType: 'product',
        entityId: prod.id,
        actorUid: actor.uid,
        actorEmail: actor.email,
        summary: `Produto arquivado (possui vendas registradas): ${prod.name}`,
      });
      res.json({ archived: true, deleted: false });
      return;
    }

    await ref.delete();
    await adminDb.collection('public_products').doc(prod.id).delete();
    res.json({ archived: false, deleted: true });
  } catch (err) {
    handleRouteError(res, err, 'Erro ao excluir/arquivar produto.');
  }
});

adminRoutes.get('/stock-movements', async (req, res) => {
  try {
    const productId = String(req.query.productId || '');
    const snap = productId
      ? await adminDb.collection('stock_movements').where('productId', '==', productId).get()
      : await adminDb.collection('stock_movements').get();
    const list = snap.docs
      .map((d) => d.data() as StockMovement)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 200);
    res.json(list);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao listar movimentações de estoque.');
  }
});

const stockMovementSchema = z.object({
  productId: z.string().min(1),
  type: z.enum(['entry', 'internal_consumption', 'loss', 'adjustment']),
  quantity: z.number().int().refine((n) => n !== 0, 'Quantidade deve ser diferente de zero'),
  reason: z.string().trim().min(2).max(300),
});

adminRoutes.post('/stock-movements', async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = stockMovementSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Movimentação inválida.' });
      return;
    }
    const actor = actorInfo(req);
    const result = await adjustProductStockTransactional({
      ...parsed.data,
      actorUid: actor.uid,
      actorEmail: actor.email,
    });
    res.status(201).json(result);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao registrar movimentação de estoque.');
  }
});

// ================= SALES (PDV) =================

adminRoutes.get('/sales', async (_req, res) => {
  try {
    const snap = await adminDb.collection('sales').get();
    const list = snap.docs
      .map((d) => d.data() as Sale)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json(list);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao listar vendas.');
  }
});

const createSaleSchema = z.object({
  idempotencyKey: z.string().min(4).max(128),
  customerId: z.string().max(128).optional(),
  customerName: z.string().max(120).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.number().int().positive(),
      })
    )
    .min(1),
  discountCents: z.number().int().min(0).optional(),
  paymentMethod: z.enum(['cash', 'pix', 'debit', 'credit']),
});

adminRoutes.post('/sales', async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = createSaleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Venda inválida.' });
      return;
    }
    const actor = actorInfo(req);
    const sale = await createSaleTransactional({
      ...parsed.data,
      actorUid: actor.uid,
      actorEmail: actor.email,
    });
    res.status(201).json(sale);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao concluir venda.');
  }
});

adminRoutes.post('/sales/:id/refund', async (req: AuthenticatedRequest, res) => {
  try {
    const schema = z.object({ reason: z.string().trim().min(2).max(300) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Informe o motivo do estorno.' });
      return;
    }
    const actor = actorInfo(req);
    const updated = await refundSaleTransactional({
      saleId: req.params.id,
      reason: parsed.data.reason,
      actorUid: actor.uid,
      actorEmail: actor.email,
    });
    res.json(updated);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao estornar venda.');
  }
});

// ================= FINANCE & EXPENSES =================

adminRoutes.get('/finance/summary', async (req, res) => {
  try {
    const nowSp = getNowSaoPauloParts();
    const today = nowSp.dateKey;
    const defaultStart = `${today.slice(0, 7)}-01`;
    const periodStart = String(req.query.startDate || defaultStart);
    const periodEnd = String(req.query.endDate || today);
    const categoryFilter = String(req.query.category || '');
    const paymentMethodFilter = String(req.query.paymentMethod || '') as PaymentMethod | '';

    const [paymentsSnap, apptsSnap, salesSnap, expensesSnap] = await Promise.all([
      adminDb.collection('payments').get(),
      adminDb.collection('appointments').get(),
      adminDb.collection('sales').get(),
      adminDb.collection('expenses').get(),
    ]);

    const summary = computeFinancialSummary({
      payments: paymentsSnap.docs.map((d) => d.data() as Payment),
      appointments: apptsSnap.docs.map((d) => d.data() as Appointment),
      sales: salesSnap.docs.map((d) => d.data() as Sale),
      expenses: expensesSnap.docs.map((d) => d.data() as Expense),
      periodStart,
      periodEnd,
      categoryFilter,
      paymentMethodFilter,
    });

    res.json(summary);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao calcular resumo financeiro.');
  }
});

adminRoutes.get('/payments', async (_req, res) => {
  try {
    const snap = await adminDb.collection('payments').get();
    const list = snap.docs
      .map((d) => d.data() as Payment)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json(list);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao listar recebimentos.');
  }
});

adminRoutes.get('/expenses', async (_req, res) => {
  try {
    const snap = await adminDb.collection('expenses').get();
    const list = snap.docs
      .map((d) => d.data() as Expense)
      .sort((a, b) => b.expenseDate.localeCompare(a.expenseDate));
    res.json(list);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao listar despesas.');
  }
});

const expenseSchema = z.object({
  description: z.string().trim().min(2).max(200),
  category: z.string().trim().min(1).max(80),
  amountCents: z.number().int().positive(),
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dueDate: z.string().max(10).optional(),
  paidAt: z.string().max(40).optional(),
  paymentMethod: z.enum(['cash', 'pix', 'debit', 'credit', '']).optional(),
  status: z.enum(['pending', 'paid', 'cancelled']),
  notes: z.string().max(400).optional(),
  receiptUrl: z.string().max(500).optional(),
});

adminRoutes.post('/expenses', async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = expenseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Despesa inválida.' });
      return;
    }

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const expense: Expense = {
      id,
      description: parsed.data.description,
      category: parsed.data.category,
      amountCents: parsed.data.amountCents,
      expenseDate: parsed.data.expenseDate,
      dueDate: parsed.data.dueDate || '',
      paidAt:
        parsed.data.status === 'paid'
          ? parsed.data.paidAt || now
          : '',
      paymentMethod: parsed.data.paymentMethod || '',
      status: parsed.data.status,
      notes: (parsed.data.notes || '').trim(),
      receiptUrl: (parsed.data.receiptUrl || '').trim(),
      createdAt: now,
      updatedAt: now,
    };

    await adminDb.collection('expenses').doc(id).set(expense);
    const actor = actorInfo(req);
    await writeAuditLog({
      action: 'expense_created',
      entityType: 'expense',
      entityId: id,
      actorUid: actor.uid,
      actorEmail: actor.email,
      summary: `Despesa lançada: ${expense.description} (${expense.status})`,
    });
    res.status(201).json(expense);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao cadastrar despesa.');
  }
});

adminRoutes.put('/expenses/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = expenseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados da despesa inválidos.' });
      return;
    }
    const ref = adminDb.collection('expenses').doc(req.params.id);
    const snap = await ref.get();
    if (!snap.exists) {
      res.status(404).json({ error: 'Despesa não encontrada.' });
      return;
    }
    const prev = snap.data() as Expense;
    const now = new Date().toISOString();
    const updated: Expense = {
      ...prev,
      ...parsed.data,
      dueDate: parsed.data.dueDate || '',
      paidAt:
        parsed.data.status === 'paid'
          ? parsed.data.paidAt || prev.paidAt || now
          : '',
      paymentMethod: parsed.data.paymentMethod || '',
      notes: (parsed.data.notes || '').trim(),
      receiptUrl: (parsed.data.receiptUrl || '').trim(),
      updatedAt: now,
    };
    await ref.set(updated);
    const actor = actorInfo(req);
    await writeAuditLog({
      action: 'expense_updated',
      entityType: 'expense',
      entityId: updated.id,
      actorUid: actor.uid,
      actorEmail: actor.email,
      summary: `Despesa atualizada: ${updated.description} (${updated.status})`,
    });
    res.json(updated);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao atualizar despesa.');
  }
});

adminRoutes.get('/financial-categories', async (_req, res) => {
  try {
    await ensureInitialSetup();
    const snap = await adminDb.collection('financial_categories').get();
    const list = snap.docs
      .map((d) => d.data() as FinancialCategory)
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    res.json(list);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao listar categorias.');
  }
});

adminRoutes.post('/financial-categories', async (req, res) => {
  try {
    const schema = z.object({
      name: z.string().trim().min(2).max(80),
      kind: z.enum(['revenue', 'expense']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Categoria inválida.' });
      return;
    }
    const id = crypto.randomUUID();
    const cat: FinancialCategory = {
      id,
      name: parsed.data.name,
      kind: parsed.data.kind,
      active: true,
      createdAt: new Date().toISOString(),
    };
    await adminDb.collection('financial_categories').doc(id).set(cat);
    res.status(201).json(cat);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao criar categoria.');
  }
});

// ================= WHATSAPP & NOTIFICATIONS =================

adminRoutes.get('/notifications/overview', async (_req, res) => {
  try {
    await ensureInitialSetup();
    const [settings, jobsSnap, logsSnap] = await Promise.all([
      getNotificationSettings(),
      adminDb.collection('notification_jobs').get(),
      adminDb.collection('notification_logs').get(),
    ]);

    const jobs = jobsSnap.docs
      .map((d) => d.data() as NotificationJob)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 100);
    const logs = logsSnap.docs
      .map((d) => d.data() as NotificationLog)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 100);

    res.json({
      settings,
      whatsappCredentialsConfigured: isWhatsAppConfigured(),
      jobs,
      logs,
    });
  } catch (err) {
    handleRouteError(res, err, 'Erro ao carregar módulo de notificações.');
  }
});

const notifSettingsSchema = z.object({
  enabled: z.boolean(),
  mode: z.enum(['test', 'production']),
  barberPhone: z.string().trim().max(32),
  remindersEnabled: z.boolean(),
  reminderLeadMinutes: z.number().int().min(15).max(10080).nullable(),
  notifyBarberOnNewRequest: z.boolean(),
  notifyBarberOnCancellation: z.boolean(),
  notifyBarberOnSale: z.boolean(),
  notifyBarberOnLowStock: z.boolean(),
  notifyClientOnRequest: z.boolean(),
  notifyClientOnApproval: z.boolean(),
  notifyClientOnRejection: z.boolean(),
  notifyClientOnCancellation: z.boolean(),
});

adminRoutes.put('/notifications/settings', async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = notifSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Configurações de notificação inválidas.' });
      return;
    }

    if (parsed.data.mode === 'production' && !isWhatsAppConfigured()) {
      res.status(400).json({
        error:
          'Modo de produção requer WHATSAPP_ACCESS_TOKEN e WHATSAPP_PHONE_NUMBER_ID configurados no servidor.',
      });
      return;
    }

    const updated: NotificationSettings = {
      id: 'main',
      ...parsed.data,
      barberPhone: normalizePhone(parsed.data.barberPhone),
      updatedAt: new Date().toISOString(),
    };
    await adminDb.collection('notification_settings').doc('main').set(updated);

    const actor = actorInfo(req);
    await writeAuditLog({
      action: 'notification_settings_updated',
      entityType: 'notification_settings',
      entityId: 'main',
      actorUid: actor.uid,
      actorEmail: actor.email,
      summary: `Preferências de WhatsApp atualizadas (modo: ${updated.mode}).`,
    });

    res.json(updated);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao salvar configurações de WhatsApp.');
  }
});

adminRoutes.post('/notifications/process', async (_req, res) => {
  try {
    const result = await processNotificationQueue(25);
    res.json(result);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao processar fila de notificações.');
  }
});

adminRoutes.post('/notifications/test', async (req, res) => {
  try {
    const schema = z.object({
      phone: z.string().trim().min(10).max(32),
      message: z.string().trim().min(2).max(500),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Informe um telefone válido e uma mensagem de teste.' });
      return;
    }

    await enqueueNotificationJob({
      event: 'manual_test',
      recipientRole: 'barber',
      recipientPhone: normalizePhone(parsed.data.phone),
      templateName: 'manual_test',
      messageBody: parsed.data.message,
    });

    const outcome = await processNotificationQueue(5);
    res.json({ ok: true, outcome });
  } catch (err) {
    handleRouteError(res, err, 'Erro ao executar teste de notificação.');
  }
});

// ================= AUDIT LOGS =================

adminRoutes.get('/audit-logs', async (_req, res) => {
  try {
    const snap = await adminDb.collection('audit_logs').get();
    const list = snap.docs
      .map((d) => d.data() as AuditLog)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 150);
    res.json(list);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao listar logs de auditoria.');
  }
});

// ================= AUTHORIZED ADMINS =================

adminRoutes.get('/authorized-admins', async (_req, res) => {
  try {
    const [invitesSnap, adminsSnap] = await Promise.all([
      adminDb.collection('authorized_admins').get(),
      adminDb.collection('admins').get(),
    ]);
    const list = invitesSnap.docs
      .map((d) => d.data() as AuthorizedAdmin)
      .sort((a, b) => a.email.localeCompare(b.email));

    const activeUids = adminsSnap.docs.map((d) => {
      const data = d.data() as { uid: string; email: string; name?: string; createdAt: string };
      return {
        uid: data.uid,
        email: data.email,
        name: data.name || '',
        createdAt: data.createdAt,
      };
    });

    res.json({
      bootstrapEmail: 'felipe.gios@hotmail.com',
      list,
      activeUids,
    });
  } catch (err) {
    handleRouteError(res, err, 'Erro ao listar administradores autorizados.');
  }
});

const authorizeAdminSchema = z.object({
  email: z.string().trim().email('Informe um e-mail Google válido.').max(200),
  name: z.string().trim().max(120).optional(),
});

adminRoutes.post('/authorized-admins', async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = authorizeAdminSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'E-mail inválido.' });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const actor = actorInfo(req);
    const entry: AuthorizedAdmin = {
      email,
      name: (parsed.data.name || '').trim() || 'Barbeiro Responsável',
      addedByEmail: actor.email,
      createdAt: new Date().toISOString(),
    };

    await adminDb.collection('authorized_admins').doc(email).set(entry);

    await writeAuditLog({
      action: 'admin_authorized',
      entityType: 'authorized_admin',
      entityId: email,
      actorUid: actor.uid,
      actorEmail: actor.email,
      summary: `Conta Google autorizada para o painel administrativo: ${email} (${entry.name})`,
    });

    res.status(201).json(entry);
  } catch (err) {
    handleRouteError(res, err, 'Erro ao autorizar conta administrativa.');
  }
});

adminRoutes.delete('/authorized-admins/:email', async (req: AuthenticatedRequest, res) => {
  try {
    const email = decodeURIComponent(req.params.email || '').trim().toLowerCase();
    if (!email) {
      res.status(400).json({ error: 'E-mail obrigatório.' });
      return;
    }
    const actor = actorInfo(req);
    if (email === (actor.email || '').toLowerCase() || email === 'felipe.gios@hotmail.com') {
      res.status(400).json({
        error: 'Não é permitido revogar a própria conta em uso ou a conta principal de configuração.',
      });
      return;
    }

    await adminDb.collection('authorized_admins').doc(email).delete();

    await writeAuditLog({
      action: 'admin_revoked',
      entityType: 'authorized_admin',
      entityId: email,
      actorUid: actor.uid,
      actorEmail: actor.email,
      summary: `Acesso administrativo revogado para ${email}`,
    });

    res.json({ deleted: true });
  } catch (err) {
    handleRouteError(res, err, 'Erro ao remover administrador autorizado.');
  }
});
