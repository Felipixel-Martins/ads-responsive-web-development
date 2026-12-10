import crypto from 'node:crypto';
import {
  canTransitionAppointmentStatus,
  intervalsOverlap,
  isAppointmentOccupyingSlot,
} from '../../shared/appointments.ts';
import {
  formatDateBR,
  minutesToTimeStr,
  parseDateKeyToDayOfWeek,
  saoPauloDateTimeToIso,
  timeStrToMinutes,
} from '../../shared/datetime.ts';
import { formatBRL, formatPhoneBR, normalizePhone } from '../../shared/format.ts';
import type {
  Appointment,
  AppointmentStatus,
  BusinessHour,
  BusinessSettings,
  BusySlot,
  Customer,
  Payment,
  PaymentMethod,
  ServiceItem,
  TimeBlock,
} from '../../shared/types.ts';
import { adminDb, hasCurrentAuthToken } from '../firebaseAdmin.ts';
import { writeAuditLog } from './audit.ts';
import { getDefaultBusinessHours, getDefaultBusinessSettings } from './defaults.ts';
import {
  cancelAppointmentNotifications,
  enqueueNotificationJob,
  getNotificationSettings,
  processNotificationQueue,
} from './notifications.ts';

export class DomainError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function hashCancelToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function deterministicCustomerId(phoneNormalized: string): string {
  const hash = crypto.createHash('sha256').update(`cust:${phoneNormalized}`).digest('hex').slice(0, 24);
  return `cust_${hash}`;
}

export function toBusySlotFromAppointment(appt: Appointment): BusySlot {
  return {
    id: `appt_${appt.id}`,
    kind: 'appointment',
    refId: appt.id,
    dateKey: appt.dateKey,
    startTime: appt.startTime,
    endTime: appt.endTime,
    status: appt.status,
    expiresAtIso: appt.expiresAtIso,
  };
}

export function toBusySlotFromBlock(block: TimeBlock): BusySlot {
  return {
    id: `block_${block.id}`,
    kind: 'time_block',
    refId: block.id,
    dateKey: block.dateKey,
    startTime: block.startTime,
    endTime: block.endTime,
    status: 'blocked',
    expiresAtIso: null,
  };
}

export async function getBusinessSettings(): Promise<BusinessSettings> {
  const snap = await adminDb.collection('business_settings').doc('main').get();
  if (!snap.exists) {
    return getDefaultBusinessSettings();
  }
  return snap.data() as unknown as BusinessSettings;
}

export async function getBusinessHoursList(): Promise<BusinessHour[]> {
  const snaps = await Promise.all(
    [0, 1, 2, 3, 4, 5, 6].map((day) =>
      adminDb.collection('business_hours').doc(String(day)).get()
    )
  );
  const defaults = getDefaultBusinessHours();
  return snaps.map((snap, day) =>
    snap.exists ? (snap.data() as unknown as BusinessHour) : defaults[day]
  );
}

export async function expireStalePendingAppointments(): Promise<number> {
  if (!hasCurrentAuthToken()) {
    // Public slot evaluation already ignores expired pending_approval slots dynamically.
    return 0;
  }
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const snap = await adminDb
    .collection('appointments')
    .where('status', '==', 'pending_approval')
    .get();

  let expiredCount = 0;
  for (const docSnap of snap.docs) {
    const appt = docSnap.data() as unknown as Appointment;
    if (!appt.expiresAtIso) continue;
    const expMs = Date.parse(appt.expiresAtIso);
    if (!Number.isNaN(expMs) && expMs <= nowMs) {
      await docSnap.ref.update({
        status: 'expired',
        updatedAt: nowIso,
      });
      await adminDb.collection('busy_slots').doc(`appt_${appt.id}`).set({
        ...toBusySlotFromAppointment(appt),
        status: 'expired',
      });
      await cancelAppointmentNotifications(appt.id);
      await writeAuditLog({
        action: 'appointment_expired',
        entityType: 'appointment',
        entityId: appt.id,
        actorUid: 'system',
        actorEmail: 'system',
        summary: `Solicitação de ${appt.customerName} (${formatDateBR(appt.dateKey)} ${appt.startTime}) expirada automaticamente por prazo de aprovação.`,
      });
      expiredCount++;
    }
  }
  return expiredCount;
}

/**
 * Reconciles side effects from unauthenticated public bookings/cancellations
 * (customer directory sync, WhatsApp notifications, and audit logs) when an admin
 * accesses the panel with verified credentials.
 */
export async function syncPendingPublicSideEffects(): Promise<void> {
  if (!hasCurrentAuthToken()) return;

  const [apptsSnap, customersSnap, notifSettings] = await Promise.all([
    adminDb.collection('appointments').where('source', '==', 'public').get(),
    adminDb.collection('customers').get(),
    getNotificationSettings(),
  ]);

  const knownCustById = new Set<string>();
  const knownCustByPhone = new Set<string>();
  for (const cDoc of customersSnap.docs) {
    const c = cDoc.data() as unknown as Customer;
    knownCustById.add(c.id);
    knownCustByPhone.add(c.phoneNormalized);
  }

  for (const docSnap of apptsSnap.docs) {
    const appt = docSnap.data() as unknown as Appointment;

    // 1. Ensure customer directory entry exists
    if (!knownCustById.has(appt.customerId) && !knownCustByPhone.has(appt.customerPhoneNormalized)) {
      const cust: Customer = {
        id: appt.customerId,
        name: appt.customerName,
        phoneNormalized: appt.customerPhoneNormalized,
        phoneDisplay: appt.customerPhoneDisplay,
        notes: '',
        createdAt: appt.createdAt,
        updatedAt: appt.createdAt,
      };
      await adminDb.collection('customers').doc(cust.id).set(cust);
      knownCustById.add(cust.id);
      knownCustByPhone.add(cust.phoneNormalized);
    }

    // 2. Ensure request audit log exists (idempotent deterministic ID)
    const reqAuditId = `audit_req_${appt.id}`;
    const reqAuditSnap = await adminDb.collection('audit_logs').doc(reqAuditId).get();
    if (!reqAuditSnap.exists) {
      await adminDb.collection('audit_logs').doc(reqAuditId).set({
        id: reqAuditId,
        action: 'appointment_requested',
        entityType: 'appointment',
        entityId: appt.id,
        actorUid: 'public_client',
        actorEmail: appt.customerPhoneDisplay,
        summary: `${appt.customerName} — ${appt.serviceName} em ${formatDateBR(appt.dateKey)} ${appt.startTime} (solicitação online)`,
        createdAt: appt.createdAt,
      });

      if (notifSettings.enabled && appt.status === 'pending_approval') {
        if (notifSettings.notifyBarberOnNewRequest && notifSettings.barberPhone) {
          await enqueueNotificationJob({
            appointmentId: appt.id,
            event: 'new_appointment_request',
            recipientRole: 'barber',
            recipientPhone: notifSettings.barberPhone,
            templateName: 'barber_new_request',
            messageBody: `Nova solicitação de agendamento: ${appt.customerName} (${appt.customerPhoneDisplay}) pediu ${appt.serviceName} para ${formatDateBR(appt.dateKey)} às ${appt.startTime}. Acesse o painel para aprovar ou recusar.`,
          });
        }
        if (notifSettings.notifyClientOnRequest) {
          await enqueueNotificationJob({
            appointmentId: appt.id,
            event: 'request_received',
            recipientRole: 'client',
            recipientPhone: appt.customerPhoneNormalized,
            templateName: 'client_request_received',
            messageBody: `Olá ${appt.customerName}! Recebemos sua solicitação de ${appt.serviceName} para ${formatDateBR(appt.dateKey)} às ${appt.startTime}. Ela está aguardando aprovação do barbeiro.`,
          });
        }
      }
    }

    // 3. Reconcile client self-cancellation alerts & pending notification cleanup
    if (appt.status === 'cancelled' && (appt as Appointment & { cancelledByTokenHash?: string }).cancelledByTokenHash) {
      const cancelAuditId = `audit_cancel_${appt.id}`;
      const cancelAuditSnap = await adminDb.collection('audit_logs').doc(cancelAuditId).get();
      if (!cancelAuditSnap.exists) {
        await cancelAppointmentNotifications(appt.id);
        await adminDb.collection('audit_logs').doc(cancelAuditId).set({
          id: cancelAuditId,
          action: 'appointment_cancelled_by_client',
          entityType: 'appointment',
          entityId: appt.id,
          actorUid: 'public_client',
          actorEmail: appt.customerPhoneDisplay,
          summary: `Cliente ${appt.customerName} cancelou via token seguro (${formatDateBR(appt.dateKey)} ${appt.startTime})`,
          createdAt: appt.updatedAt,
        });
        if (notifSettings.enabled) {
          if (notifSettings.notifyBarberOnCancellation && notifSettings.barberPhone) {
            await enqueueNotificationJob({
              appointmentId: appt.id,
              event: 'client_cancelled_appointment',
              recipientRole: 'barber',
              recipientPhone: notifSettings.barberPhone,
              templateName: 'barber_cancellation_alert',
              messageBody: `Cancelamento pelo cliente: ${appt.customerName} cancelou ${appt.serviceName} de ${formatDateBR(appt.dateKey)} às ${appt.startTime}.`,
            });
          }
          if (notifSettings.notifyClientOnCancellation) {
            await enqueueNotificationJob({
              appointmentId: appt.id,
              event: 'client_cancellation_confirmed',
              recipientRole: 'client',
              recipientPhone: appt.customerPhoneNormalized,
              templateName: 'client_cancellation_confirmed',
              messageBody: `Cancelamento confirmado para ${appt.serviceName} em ${formatDateBR(appt.dateKey)} às ${appt.startTime}. Caso deseje reagendar, entre em contato diretamente com o barbeiro.`,
            });
          }
        }
      }
    }
  }

  await processNotificationQueue(15);
}

export async function createAppointmentTransactional(input: {
  serviceId: string;
  dateKey: string;
  startTime: string;
  customerName: string;
  customerPhone: string;
  notes?: string;
  source: 'public' | 'admin';
  autoConfirm?: boolean;
  actorUid?: string;
  actorEmail?: string;
}): Promise<{ appointment: Appointment; cancelToken: string }> {
  const isAuthenticatedAdmin = hasCurrentAuthToken();
  if (isAuthenticatedAdmin) {
    await expireStalePendingAppointments();
  }

  const phoneNormalized = normalizePhone(input.customerPhone);
  if (phoneNormalized.length < 10 || phoneNormalized.length > 11) {
    throw new DomainError('Informe um telefone válido com DDD (10 ou 11 dígitos).', 400);
  }

  const cleanName = input.customerName.trim();
  if (cleanName.length < 2) {
    throw new DomainError('Informe o nome completo do cliente.', 400);
  }

  const settings = await getBusinessSettings();
  const businessHours = await getBusinessHoursList();

  const rawToken = crypto.randomBytes(32).toString('hex');
  const cancelTokenHash = hashCancelToken(rawToken);
  const nowDate = new Date();
  const nowIso = nowDate.toISOString();

  const initialStatus: AppointmentStatus =
    input.source === 'admin' && input.autoConfirm ? 'confirmed' : 'pending_approval';

  const expiresAtIso =
    initialStatus === 'pending_approval' &&
    settings.approvalExpirationMinutes &&
    settings.approvalExpirationMinutes > 0
      ? new Date(
          nowDate.getTime() + settings.approvalExpirationMinutes * 60_000
        ).toISOString()
      : null;

  const appointmentId = crypto.randomUUID();

  const result = await adminDb.runTransaction(async (tx) => {
    const serviceRef = adminDb.collection('services').doc(input.serviceId);
    const serviceSnap = await tx.get(serviceRef);
    if (!serviceSnap.exists) {
      throw new DomainError('Serviço selecionado não encontrado.', 404);
    }
    const service = serviceSnap.data() as unknown as ServiceItem;
    if (!service.active || service.archived) {
      throw new DomainError('Este serviço não está disponível para novos agendamentos.', 400);
    }

    const startMin = timeStrToMinutes(input.startTime);
    const endMin = startMin + service.durationMinutes;
    const endTime = minutesToTimeStr(endMin);
    const buffer = Math.max(0, settings.bufferMinutes || 0);

    // Verify business hours for dateKey
    const dayOfWeek = parseDateKeyToDayOfWeek(input.dateKey);
    const dayConfig = businessHours.find((h) => h.dayOfWeek === dayOfWeek);
    if (!dayConfig || !dayConfig.isOpen || !dayConfig.openTime || !dayConfig.closeTime) {
      throw new DomainError('A barbearia não possui expediente configurado para esta data.', 400);
    }

    const openMin = timeStrToMinutes(dayConfig.openTime);
    const closeMin = timeStrToMinutes(dayConfig.closeTime);
    if (startMin < openMin || endMin > closeMin) {
      throw new DomainError('Horário fora do expediente de funcionamento.', 400);
    }

    if (dayConfig.breakStart && dayConfig.breakEnd) {
      const bStart = timeStrToMinutes(dayConfig.breakStart);
      const bEnd = timeStrToMinutes(dayConfig.breakEnd);
      if (bEnd > bStart && intervalsOverlap(startMin, endMin, bStart, bEnd)) {
        throw new DomainError('Horário conflita com o intervalo de expediente.', 400);
      }
    }

    const nowMs = Date.now();
    // Check slot conflicts using non-PII busy_slots on public calls, or full appointments+blocks for admin
    if (isAuthenticatedAdmin) {
      const [apptsSnap, blocksSnap] = await Promise.all([
        tx.get(adminDb.collection('appointments').where('dateKey', '==', input.dateKey)),
        tx.get(adminDb.collection('time_blocks').where('dateKey', '==', input.dateKey)),
      ]);

      for (const docSnap of apptsSnap.docs) {
        const existingAppt = docSnap.data() as unknown as Appointment;
        if (!isAppointmentOccupyingSlot(existingAppt, nowMs)) continue;
        const eStart = timeStrToMinutes(existingAppt.startTime);
        const eEnd = timeStrToMinutes(existingAppt.endTime) + buffer;
        if (intervalsOverlap(startMin, endMin + buffer, eStart, eEnd)) {
          throw new DomainError(
            'Horário indisponível: já existe uma reserva ou solicitação pendente neste intervalo.',
            409
          );
        }
      }

      for (const blkSnap of blocksSnap.docs) {
        const blk = blkSnap.data() as unknown as TimeBlock;
        const bStart = timeStrToMinutes(blk.startTime);
        const bEnd = timeStrToMinutes(blk.endTime);
        if (intervalsOverlap(startMin, endMin + buffer, bStart, bEnd)) {
          throw new DomainError('Este horário está bloqueado na agenda.', 409);
        }
      }
    } else {
      const busySnap = await tx.get(
        adminDb.collection('busy_slots').where('dateKey', '==', input.dateKey)
      );
      for (const bDoc of busySnap.docs) {
        const slot = bDoc.data() as unknown as BusySlot;
        if (slot.kind === 'time_block') {
          const bStart = timeStrToMinutes(slot.startTime);
          const bEnd = timeStrToMinutes(slot.endTime);
          if (intervalsOverlap(startMin, endMin + buffer, bStart, bEnd)) {
            throw new DomainError('Este horário está bloqueado na agenda.', 409);
          }
        } else {
          if (
            !isAppointmentOccupyingSlot(
              { status: slot.status as AppointmentStatus, expiresAtIso: slot.expiresAtIso },
              nowMs
            )
          ) {
            continue;
          }
          const eStart = timeStrToMinutes(slot.startTime);
          const eEnd = timeStrToMinutes(slot.endTime) + buffer;
          if (intervalsOverlap(startMin, endMin + buffer, eStart, eEnd)) {
            throw new DomainError(
              'Horário indisponível: já existe uma reserva ou solicitação pendente neste intervalo.',
              409
            );
          }
        }
      }
    }

    // Customer association: deterministic non-PII UUID-style hash for public requests; direct lookup/update for admin
    let customerId = deterministicCustomerId(phoneNormalized);
    if (isAuthenticatedAdmin) {
      const custSnap = await tx.get(
        adminDb.collection('customers').where('phoneNormalized', '==', phoneNormalized).limit(1)
      );
      if (!custSnap.empty) {
        const existingCust = custSnap.docs[0].data() as unknown as Customer;
        customerId = existingCust.id;
      } else {
        const newCustomer: Customer = {
          id: customerId,
          name: cleanName,
          phoneNormalized,
          phoneDisplay: formatPhoneBR(phoneNormalized),
          notes: '',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        tx.set(adminDb.collection('customers').doc(customerId), newCustomer);
      }
    }

    const appointment: Appointment = {
      id: appointmentId,
      customerId,
      customerName: cleanName,
      customerPhoneNormalized: phoneNormalized,
      customerPhoneDisplay: formatPhoneBR(phoneNormalized),
      serviceId: service.id,
      serviceName: service.name,
      servicePriceCents: service.priceCents,
      serviceDurationMinutes: service.durationMinutes,
      dateKey: input.dateKey,
      startTime: input.startTime,
      endTime,
      startAtIso: saoPauloDateTimeToIso(input.dateKey, input.startTime),
      endAtIso: saoPauloDateTimeToIso(input.dateKey, endTime),
      status: initialStatus,
      source: input.source,
      paymentStatus: 'pending',
      paymentMethod: '',
      amountPaidCents: 0,
      notes: (input.notes || '').trim().slice(0, 500),
      rejectionReason: '',
      expiresAtIso,
      cancelTokenHash,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    tx.set(adminDb.collection('appointments').doc(appointmentId), appointment);
    tx.set(
      adminDb.collection('busy_slots').doc(`appt_${appointmentId}`),
      toBusySlotFromAppointment(appointment)
    );
    tx.set(adminDb.collection('cancellation_tokens').doc(cancelTokenHash), {
      tokenHash: cancelTokenHash,
      appointmentId,
      serviceName: service.name,
      dateKey: input.dateKey,
      startTime: input.startTime,
      endTime,
      status: initialStatus,
      usedAt: '',
      createdAt: nowIso,
    });

    return appointment;
  });

  if (isAuthenticatedAdmin) {
    const notifSettings = await getNotificationSettings();
    if (notifSettings.enabled) {
      if (initialStatus === 'pending_approval') {
        if (notifSettings.notifyBarberOnNewRequest && notifSettings.barberPhone) {
          await enqueueNotificationJob({
            appointmentId: result.id,
            event: 'new_appointment_request',
            recipientRole: 'barber',
            recipientPhone: notifSettings.barberPhone,
            templateName: 'barber_new_request',
            messageBody: `Nova solicitação de agendamento: ${result.customerName} (${result.customerPhoneDisplay}) pediu ${result.serviceName} para ${formatDateBR(result.dateKey)} às ${result.startTime}. Acesse o painel para aprovar ou recusar.`,
          });
        }
        if (notifSettings.notifyClientOnRequest) {
          await enqueueNotificationJob({
            appointmentId: result.id,
            event: 'request_received',
            recipientRole: 'client',
            recipientPhone: result.customerPhoneNormalized,
            templateName: 'client_request_received',
            messageBody: `Olá ${result.customerName}! Recebemos sua solicitação de ${result.serviceName} para ${formatDateBR(result.dateKey)} às ${result.startTime}. Ela está aguardando aprovação do barbeiro.`,
          });
        }
      } else if (initialStatus === 'confirmed') {
        await scheduleReminderIfEnabled(result);
      }
      await processNotificationQueue(10);
    }

    await writeAuditLog({
      action: initialStatus === 'confirmed' ? 'appointment_created_confirmed' : 'appointment_requested',
      entityType: 'appointment',
      entityId: result.id,
      actorUid: input.actorUid || 'admin',
      actorEmail: input.actorEmail || result.customerPhoneDisplay,
      summary: `${result.customerName} — ${result.serviceName} em ${formatDateBR(result.dateKey)} ${result.startTime} (${initialStatus})`,
    });
  }

  return { appointment: result, cancelToken: rawToken };
}

async function scheduleReminderIfEnabled(appt: Appointment): Promise<void> {
  const notifSettings = await getNotificationSettings();
  if (
    !notifSettings.enabled ||
    !notifSettings.remindersEnabled ||
    !notifSettings.reminderLeadMinutes ||
    notifSettings.reminderLeadMinutes <= 0
  ) {
    return;
  }

  const apptStartMs = Date.parse(appt.startAtIso);
  if (Number.isNaN(apptStartMs)) return;

  const reminderMs = apptStartMs - notifSettings.reminderLeadMinutes * 60_000;
  if (reminderMs <= Date.now()) return;

  const scheduledForIso = new Date(reminderMs).toISOString();
  await enqueueNotificationJob({
    appointmentId: appt.id,
    event: 'appointment_reminder',
    recipientRole: 'client',
    recipientPhone: appt.customerPhoneNormalized,
    templateName: 'client_reminder',
    messageBody: `Lembrete de agendamento: ${appt.customerName}, seu atendimento de ${appt.serviceName} está confirmado para ${formatDateBR(appt.dateKey)} às ${appt.startTime}.`,
    scheduledForIso,
  });

  if (notifSettings.barberPhone) {
    await enqueueNotificationJob({
      appointmentId: appt.id,
      event: 'barber_reminder',
      recipientRole: 'barber',
      recipientPhone: notifSettings.barberPhone,
      templateName: 'barber_reminder',
      messageBody: `Lembrete de agenda: ${appt.customerName} (${appt.serviceName}) em ${formatDateBR(appt.dateKey)} às ${appt.startTime}.`,
      scheduledForIso,
    });
  }
}

export async function transitionAppointmentStatus(params: {
  appointmentId: string;
  nextStatus: AppointmentStatus;
  reason?: string;
  actorUid: string;
  actorEmail: string;
}): Promise<Appointment> {
  const nowIso = new Date().toISOString();

  const updated = await adminDb.runTransaction(async (tx) => {
    const ref = adminDb.collection('appointments').doc(params.appointmentId);
    const snap = await tx.get(ref);
    if (!snap.exists) {
      throw new DomainError('Agendamento não encontrado.', 404);
    }
    const current = snap.data() as unknown as Appointment;

    if (!canTransitionAppointmentStatus(current.status, params.nextStatus)) {
      throw new DomainError(
        `Transição inválida de "${current.status}" para "${params.nextStatus}".`,
        400
      );
    }

    const patch: Partial<Appointment> = {
      status: params.nextStatus,
      updatedAt: nowIso,
    };
    if (params.nextStatus === 'rejected' && params.reason) {
      patch.rejectionReason = params.reason.trim().slice(0, 300);
    }

    const nextAppt = { ...current, ...patch };
    tx.update(ref, patch);
    tx.set(
      adminDb.collection('busy_slots').doc(`appt_${current.id}`),
      toBusySlotFromAppointment(nextAppt)
    );
    if (current.cancelTokenHash) {
      tx.update(adminDb.collection('cancellation_tokens').doc(current.cancelTokenHash), {
        status: params.nextStatus,
      });
    }
    return nextAppt;
  });

  const notifSettings = await getNotificationSettings();

  if (params.nextStatus === 'confirmed') {
    await scheduleReminderIfEnabled(updated);
    if (notifSettings.enabled && notifSettings.notifyClientOnApproval) {
      await enqueueNotificationJob({
        appointmentId: updated.id,
        event: 'appointment_approved',
        recipientRole: 'client',
        recipientPhone: updated.customerPhoneNormalized,
        templateName: 'client_approved',
        messageBody: `Agendamento confirmado! Olá ${updated.customerName}, seu horário de ${updated.serviceName} em ${formatDateBR(updated.dateKey)} às ${updated.startTime} foi aprovado.`,
      });
    }
  } else if (
    params.nextStatus === 'rejected' ||
    params.nextStatus === 'cancelled' ||
    params.nextStatus === 'no_show'
  ) {
    await cancelAppointmentNotifications(updated.id);
    if (params.nextStatus === 'rejected' && notifSettings.enabled && notifSettings.notifyClientOnRejection) {
      await enqueueNotificationJob({
        appointmentId: updated.id,
        event: 'appointment_rejected',
        recipientRole: 'client',
        recipientPhone: updated.customerPhoneNormalized,
        templateName: 'client_rejected',
        messageBody: `Olá ${updated.customerName}. Infelizmente não foi possível confirmar sua solicitação para ${formatDateBR(updated.dateKey)} às ${updated.startTime}.${updated.rejectionReason ? ` Motivo: ${updated.rejectionReason}` : ''}`,
      });
    }
    if (params.nextStatus === 'cancelled' && notifSettings.enabled && notifSettings.notifyClientOnCancellation) {
      await enqueueNotificationJob({
        appointmentId: updated.id,
        event: 'appointment_cancelled',
        recipientRole: 'client',
        recipientPhone: updated.customerPhoneNormalized,
        templateName: 'client_cancelled',
        messageBody: `Seu agendamento de ${updated.serviceName} para ${formatDateBR(updated.dateKey)} às ${updated.startTime} foi cancelado. Para reagendar, entre em contato com a barbearia.`,
      });
    }
  }

  await processNotificationQueue(10);

  await writeAuditLog({
    action: `appointment_${params.nextStatus}`,
    entityType: 'appointment',
    entityId: updated.id,
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    summary: `Status alterado para ${params.nextStatus} — ${updated.customerName} (${formatDateBR(updated.dateKey)} ${updated.startTime})`,
  });

  return updated;
}

export interface CancelTokenDoc {
  tokenHash: string;
  appointmentId: string;
  serviceName: string;
  dateKey: string;
  startTime: string;
  endTime: string;
  status: AppointmentStatus;
  usedAt: string;
  createdAt: string;
}

export async function cancelAppointmentByClientToken(rawToken: string): Promise<{
  status: AppointmentStatus;
  message: string;
}> {
  if (!rawToken || rawToken.length < 16) {
    throw new DomainError('Link de cancelamento inválido.', 400);
  }
  const tokenHash = hashCancelToken(rawToken);
  const settings = await getBusinessSettings();
  const nowIso = new Date().toISOString();

  await adminDb.runTransaction(async (tx) => {
    const tokenRef = adminDb.collection('cancellation_tokens').doc(tokenHash);
    const tokenSnap = await tx.get(tokenRef);
    if (!tokenSnap.exists) {
      throw new DomainError('Token de cancelamento inválido ou inexistente.', 404);
    }
    const tokenData = tokenSnap.data() as unknown as CancelTokenDoc;

    if (tokenData.usedAt) {
      throw new DomainError('Este link de cancelamento já foi utilizado.', 400);
    }

    if (!canTransitionAppointmentStatus(tokenData.status, 'cancelled')) {
      throw new DomainError(
        `Este agendamento não pode mais ser cancelado (status atual: ${tokenData.status}).`,
        400
      );
    }

    if (
      settings.cancellationMinHours !== null &&
      settings.cancellationMinHours > 0
    ) {
      const startAtIso = saoPauloDateTimeToIso(tokenData.dateKey, tokenData.startTime);
      const startMs = Date.parse(startAtIso);
      const diffHours = (startMs - Date.now()) / 3_600_000;
      if (diffHours < settings.cancellationMinHours) {
        throw new DomainError(
          `O cancelamento automático é permitido somente com pelo menos ${settings.cancellationMinHours}h de antecedência. Entre em contato diretamente com a barbearia.`,
          400
        );
      }
    }

    const apptRef = adminDb.collection('appointments').doc(tokenData.appointmentId);
    const busyRef = adminDb.collection('busy_slots').doc(`appt_${tokenData.appointmentId}`);

    tx.update(tokenRef, { usedAt: nowIso, status: 'cancelled' });
    tx.update(apptRef, {
      status: 'cancelled',
      cancelledByTokenHash: tokenHash,
      updatedAt: nowIso,
    });
    tx.update(busyRef, {
      status: 'cancelled',
      cancelledByTokenHash: tokenHash,
    });
  });

  return {
    status: 'cancelled',
    message:
      'Agendamento cancelado com sucesso e horário liberado. Para reagendar um novo horário, entre em contato com a barbearia.',
  };
}

export async function recordAppointmentPaymentTransactional(params: {
  appointmentId: string;
  paymentMethod: PaymentMethod;
  amountCents: number;
  markCompleted?: boolean;
  actorUid: string;
  actorEmail: string;
}): Promise<{ appointment: Appointment; payment: Payment }> {
  if (params.amountCents <= 0) {
    throw new DomainError('O valor do recebimento deve ser maior que zero.', 400);
  }

  const nowIso = new Date().toISOString();
  const paymentId = crypto.randomUUID();

  const res = await adminDb.runTransaction(async (tx) => {
    const ref = adminDb.collection('appointments').doc(params.appointmentId);
    const snap = await tx.get(ref);
    if (!snap.exists) {
      throw new DomainError('Agendamento não encontrado.', 404);
    }
    const appt = snap.data() as unknown as Appointment;

    if (appt.paymentStatus === 'paid') {
      throw new DomainError('Este atendimento já possui recebimento registrado.', 409);
    }
    if (['rejected', 'cancelled', 'expired', 'no_show'].includes(appt.status)) {
      throw new DomainError(
        'Não é possível registrar pagamento para um agendamento cancelado, recusado ou expirado.',
        400
      );
    }

    const nextStatus: AppointmentStatus =
      params.markCompleted && appt.status !== 'completed' ? 'completed' : appt.status;

    const payment: Payment = {
      id: paymentId,
      sourceType: 'appointment',
      sourceId: appt.id,
      category: 'Serviços de Barbearia',
      description: `${appt.serviceName} — ${appt.customerName}`,
      amountCents: params.amountCents,
      paymentMethod: params.paymentMethod,
      status: 'paid',
      paidAt: nowIso,
      dateKey: appt.dateKey,
      notes: '',
      createdAt: nowIso,
    };

    const updatedAppt: Appointment = {
      ...appt,
      status: nextStatus,
      paymentStatus: 'paid',
      paymentMethod: params.paymentMethod,
      amountPaidCents: params.amountCents,
      updatedAt: nowIso,
    };

    tx.update(ref, {
      status: nextStatus,
      paymentStatus: 'paid',
      paymentMethod: params.paymentMethod,
      amountPaidCents: params.amountCents,
      updatedAt: nowIso,
    });
    tx.set(
      adminDb.collection('busy_slots').doc(`appt_${appt.id}`),
      toBusySlotFromAppointment(updatedAppt)
    );
    tx.set(adminDb.collection('payments').doc(paymentId), payment);

    return { appointment: updatedAppt, payment };
  });

  await writeAuditLog({
    action: 'appointment_payment_recorded',
    entityType: 'appointment',
    entityId: params.appointmentId,
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    summary: `Recebimento de ${formatBRL(params.amountCents)} registrado para ${res.appointment.customerName}`,
  });

  return res;
}
