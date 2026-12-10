import { Router } from 'express';
import { z } from 'zod';
import { calculateAvailableSlots } from '../../shared/appointments.ts';
import { saoPauloDateTimeToIso } from '../../shared/datetime.ts';
import type {
  AppointmentStatus,
  BusySlot,
  PublicProduct,
  ServiceItem,
} from '../../shared/types.ts';
import { adminDb } from '../firebaseAdmin.ts';
import {
  cancelAppointmentByClientToken,
  type CancelTokenDoc,
  createAppointmentTransactional,
  DomainError,
  getBusinessHoursList,
  getBusinessSettings,
  hashCancelToken,
} from '../services/appointmentsService.ts';

export const publicRoutes = Router();

const createPublicAppointmentSchema = z.object({
  serviceId: z.string().min(1).max(128),
  dateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  customerName: z.string().trim().min(2, 'Informe seu nome completo').max(120),
  customerPhone: z.string().trim().min(10, 'Informe seu telefone com DDD').max(32),
  notes: z.string().max(500).optional(),
});

const cancelTokenSchema = z.object({
  token: z.string().min(16).max(200),
});

publicRoutes.get('/bootstrap', async (_req, res) => {
  try {
    const [settings, businessHours, servicesSnap, productsSnap] = await Promise.all([
      getBusinessSettings(),
      getBusinessHoursList(),
      adminDb.collection('services').where('active', '==', true).get(),
      adminDb.collection('public_products').where('active', '==', true).get(),
    ]);

    const services = servicesSnap.docs
      .map((d) => d.data() as unknown as ServiceItem)
      .filter((s) => s.active && !s.archived)
      .sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));

    const products = productsSnap.docs
      .map((d) => d.data() as unknown as PublicProduct)
      .filter((p) => p.active)
      .map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        priceCents: p.priceCents,
        imageUrl: p.imageUrl,
        inStock: p.inStock,
      }));

    res.json({
      settings: {
        businessName: settings.businessName,
        tagline: settings.tagline,
        phone: settings.phone,
        address: settings.address,
        publicInfo: settings.publicInfo,
        logoUrl: settings.logoUrl,
        accentColor: settings.accentColor,
        minLeadTimeMinutes: settings.minLeadTimeMinutes,
        maxAdvanceDays: settings.maxAdvanceDays,
        slotStepMinutes: settings.slotStepMinutes,
        approvalExpirationMinutes: settings.approvalExpirationMinutes,
        cancellationMinHours: settings.cancellationMinHours,
        isConfigured: settings.isConfigured,
      },
      businessHours,
      services,
      products,
    });
  } catch (err) {
    console.error('Erro em /api/public/bootstrap:', err);
    res.status(500).json({ error: 'Não foi possível carregar os dados da barbearia.' });
  }
});

publicRoutes.get('/availability', async (req, res) => {
  try {
    const dateKey = String(req.query.date || '');
    const serviceId = String(req.query.serviceId || '');

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !serviceId) {
      res.status(400).json({ error: 'Parâmetros date e serviceId são obrigatórios.' });
      return;
    }

    const serviceSnap = await adminDb.collection('services').doc(serviceId).get();
    if (!serviceSnap.exists) {
      res.status(404).json({ error: 'Serviço não encontrado.' });
      return;
    }
    const service = serviceSnap.data() as unknown as ServiceItem;
    if (!service.active || service.archived) {
      res.status(400).json({ error: 'Serviço indisponível.' });
      return;
    }

    const [settings, businessHours, busySnap] = await Promise.all([
      getBusinessSettings(),
      getBusinessHoursList(),
      adminDb.collection('busy_slots').where('dateKey', '==', dateKey).get(),
    ]);

    const busySlots = busySnap.docs.map((d) => d.data() as unknown as BusySlot);
    const appointmentSlots = busySlots
      .filter((s) => s.kind === 'appointment')
      .map((s) => ({
        dateKey: s.dateKey,
        startTime: s.startTime,
        endTime: s.endTime,
        status: s.status as AppointmentStatus,
        expiresAtIso: s.expiresAtIso,
      }));
    const timeBlocks = busySlots
      .filter((s) => s.kind === 'time_block')
      .map((s) => ({
        dateKey: s.dateKey,
        startTime: s.startTime,
        endTime: s.endTime,
      }));

    const slots = calculateAvailableSlots({
      dateKey,
      serviceDurationMinutes: service.durationMinutes,
      businessHours,
      appointments: appointmentSlots,
      timeBlocks,
      settings,
    });

    res.json({ dateKey, serviceId, durationMinutes: service.durationMinutes, slots });
  } catch (err) {
    console.error('Erro em /api/public/availability:', err);
    res.status(500).json({ error: 'Erro ao calcular horários disponíveis.' });
  }
});

publicRoutes.post('/appointments', async (req, res) => {
  try {
    const parsed = createPublicAppointmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Dados do agendamento inválidos.',
      });
      return;
    }

    const { appointment, cancelToken } = await createAppointmentTransactional({
      ...parsed.data,
      source: 'public',
      autoConfirm: false,
    });

    res.status(201).json({
      appointment: {
        id: appointment.id,
        serviceName: appointment.serviceName,
        servicePriceCents: appointment.servicePriceCents,
        serviceDurationMinutes: appointment.serviceDurationMinutes,
        dateKey: appointment.dateKey,
        startTime: appointment.startTime,
        endTime: appointment.endTime,
        status: appointment.status,
        expiresAtIso: appointment.expiresAtIso,
        customerName: appointment.customerName,
      },
      cancelToken,
      cancelUrl: `/?cancelToken=${cancelToken}`,
    });
  } catch (err) {
    if (err instanceof DomainError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    console.error('Erro em POST /api/public/appointments:', err);
    res.status(500).json({ error: 'Não foi possível registrar sua solicitação.' });
  }
});

publicRoutes.get('/cancel-info', async (req, res) => {
  try {
    const rawToken = String(req.query.token || '');
    if (rawToken.length < 16) {
      res.status(400).json({ error: 'Link de cancelamento inválido.' });
      return;
    }

    const tokenHash = hashCancelToken(rawToken);
    const tokenSnap = await adminDb.collection('cancellation_tokens').doc(tokenHash).get();
    if (!tokenSnap.exists) {
      res.status(404).json({ error: 'Solicitação de cancelamento não encontrada.' });
      return;
    }

    const tokenData = tokenSnap.data() as unknown as CancelTokenDoc;
    const settings = await getBusinessSettings();

    let canCancel =
      !tokenData.usedAt &&
      ['pending_approval', 'confirmed', 'in_progress'].includes(tokenData.status);
    let reason = '';
    if (tokenData.usedAt) {
      canCancel = false;
      reason = 'Este link já foi utilizado.';
    } else if (!canCancel) {
      reason = 'Este agendamento não está mais ativo para cancelamento.';
    } else if (settings.cancellationMinHours !== null && settings.cancellationMinHours > 0) {
      const startAtIso = saoPauloDateTimeToIso(tokenData.dateKey, tokenData.startTime);
      const diffHours = (Date.parse(startAtIso) - Date.now()) / 3_600_000;
      if (diffHours < settings.cancellationMinHours) {
        canCancel = false;
        reason = `Prazo mínimo de ${settings.cancellationMinHours}h de antecedência expirado. Entre em contato com a barbearia.`;
      }
    }

    res.json({
      appointment: {
        serviceName: tokenData.serviceName,
        dateKey: tokenData.dateKey,
        startTime: tokenData.startTime,
        endTime: tokenData.endTime,
        status: tokenData.status,
      },
      cancellationMinHours: settings.cancellationMinHours,
      canCancel,
      reason,
    });
  } catch (err) {
    console.error('Erro em /api/public/cancel-info:', err);
    res.status(500).json({ error: 'Erro ao consultar link de cancelamento.' });
  }
});

publicRoutes.post('/cancel', async (req, res) => {
  try {
    const parsed = cancelTokenSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Token de cancelamento inválido.' });
      return;
    }

    const result = await cancelAppointmentByClientToken(parsed.data.token);
    res.json({
      message: result.message,
      status: result.status,
    });
  } catch (err) {
    if (err instanceof DomainError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    console.error('Erro em POST /api/public/cancel:', err);
    res.status(500).json({ error: 'Erro ao cancelar agendamento.' });
  }
});
