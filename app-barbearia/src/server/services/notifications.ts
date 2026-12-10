import crypto from 'node:crypto';
import type {
  NotificationJob,
  NotificationLog,
  NotificationSettings,
} from '../../shared/types.ts';
import { adminDb } from '../firebaseAdmin.ts';

export async function getNotificationSettings(): Promise<NotificationSettings> {
  const snap = await adminDb.collection('notification_settings').doc('main').get();
  if (!snap.exists) {
    return {
      id: 'main',
      enabled: true,
      mode: 'test',
      barberPhone: '',
      remindersEnabled: false,
      reminderLeadMinutes: null,
      notifyBarberOnNewRequest: true,
      notifyBarberOnCancellation: true,
      notifyBarberOnSale: false,
      notifyBarberOnLowStock: true,
      notifyClientOnRequest: true,
      notifyClientOnApproval: true,
      notifyClientOnRejection: true,
      notifyClientOnCancellation: true,
      updatedAt: new Date().toISOString(),
    };
  }
  return snap.data() as NotificationSettings;
}

export function isWhatsAppConfigured(): boolean {
  return Boolean(
    process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
  );
}

export async function enqueueNotificationJob(params: {
  appointmentId?: string;
  event: string;
  recipientRole: 'barber' | 'client';
  recipientPhone: string;
  templateName: string;
  messageBody: string;
  scheduledForIso?: string;
}): Promise<NotificationJob | null> {
  try {
    const cleanPhone = params.recipientPhone.replace(/\D/g, '');
    if (!cleanPhone) return null;

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const job: NotificationJob = {
      id,
      appointmentId: params.appointmentId || '',
      event: params.event,
      recipientRole: params.recipientRole,
      recipientPhone: cleanPhone,
      templateName: params.templateName,
      messageBody: params.messageBody.slice(0, 1200),
      scheduledForIso: params.scheduledForIso || now,
      attempts: 0,
      status: 'pending',
      lastError: '',
      createdAt: now,
      updatedAt: now,
    };
    await adminDb.collection('notification_jobs').doc(id).set(job);
    return job;
  } catch (err) {
    // WhatsApp notification errors must never break core business workflows
    console.error('Erro ao enfileirar notificação:', err);
    return null;
  }
}

export async function cancelAppointmentNotifications(appointmentId: string): Promise<number> {
  try {
    const snap = await adminDb
      .collection('notification_jobs')
      .where('appointmentId', '==', appointmentId)
      .where('status', '==', 'pending')
      .get();

    if (snap.empty) return 0;

    const now = new Date().toISOString();
    const batch = adminDb.batch();
    for (const doc of snap.docs) {
      batch.update(doc.ref, { status: 'cancelled', updatedAt: now });
      const logId = crypto.randomUUID();
      const job = doc.data() as NotificationJob;
      const logEntry: NotificationLog = {
        id: logId,
        jobId: job.id,
        event: job.event,
        recipientPhone: job.recipientPhone,
        mode: isWhatsAppConfigured() ? 'production' : 'test',
        outcome: 'cancelled',
        detail: 'Cancelado automaticamente após cancelamento/expiração do agendamento.',
        createdAt: now,
      };
      batch.set(adminDb.collection('notification_logs').doc(logId), logEntry);
    }
    await batch.commit();
    return snap.size;
  } catch (err) {
    console.error('Erro ao cancelar notificações programadas:', err);
    return 0;
  }
}

async function sendViaMetaWhatsAppApi(
  recipientPhone: string,
  messageBody: string
): Promise<{ ok: boolean; detail: string; recoverable: boolean }> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneNumberId) {
    return {
      ok: false,
      detail: 'Credenciais oficiais do WhatsApp Business não configuradas.',
      recoverable: false,
    };
  }

  // Ensure Brazilian country code 55 if local 10-11 digit number
  const to =
    recipientPhone.length === 10 || recipientPhone.length === 11
      ? `55${recipientPhone}`
      : recipientPhone;

  try {
    const response = await fetch(
      `https://graph.facebook.com/v20.0/${phoneNumberId}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to,
          type: 'text',
          text: { body: messageBody },
        }),
      }
    );

    if (response.ok) {
      const json = (await response.json()) as { messages?: Array<{ id: string }> };
      const msgId = json.messages?.[0]?.id || 'ok';
      return {
        ok: true,
        detail: `Enviado via WhatsApp Cloud API (ID: ${msgId})`,
        recoverable: false,
      };
    }

    const errText = await response.text();
    const recoverable = response.status >= 500 || response.status === 429;
    return {
      ok: false,
      detail: `Erro HTTP ${response.status}: ${errText.slice(0, 300)}`,
      recoverable,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      detail: `Falha de rede ao conectar à API do WhatsApp: ${msg}`,
      recoverable: true,
    };
  }
}

export async function processNotificationQueue(limitCount = 25): Promise<{
  processed: number;
  sent: number;
  simulated: number;
  failed: number;
}> {
  const settings = await getNotificationSettings();
  if (!settings.enabled) {
    return { processed: 0, sent: 0, simulated: 0, failed: 0 };
  }

  const nowIso = new Date().toISOString();
  const snap = await adminDb
    .collection('notification_jobs')
    .where('status', '==', 'pending')
    .limit(limitCount)
    .get();

  let processed = 0;
  let sent = 0;
  let simulated = 0;
  let failed = 0;

  const credsReady = isWhatsAppConfigured();
  const effectiveMode: 'test' | 'production' =
    settings.mode === 'production' && credsReady ? 'production' : 'test';

  for (const docSnap of snap.docs) {
    const job = docSnap.data() as NotificationJob;
    if (job.scheduledForIso > nowIso) {
      continue;
    }

    processed++;
    const nextAttempts = (job.attempts || 0) + 1;
    const timestamp = new Date().toISOString();

    if (effectiveMode === 'test') {
      await docSnap.ref.update({
        status: 'simulated',
        attempts: nextAttempts,
        lastError: '',
        updatedAt: timestamp,
      });
      const logId = crypto.randomUUID();
      const logEntry: NotificationLog = {
        id: logId,
        jobId: job.id,
        event: job.event,
        recipientPhone: job.recipientPhone,
        mode: 'test',
        outcome: 'simulated',
        detail:
          'Modo de teste: registro simulado na fila sem envio real (credenciais oficiais do WhatsApp pendentes).',
        createdAt: timestamp,
      };
      await adminDb.collection('notification_logs').doc(logId).set(logEntry);
      simulated++;
      continue;
    }

    const result = await sendViaMetaWhatsAppApi(job.recipientPhone, job.messageBody);
    if (result.ok) {
      await docSnap.ref.update({
        status: 'sent',
        attempts: nextAttempts,
        lastError: '',
        updatedAt: timestamp,
      });
      const logId = crypto.randomUUID();
      const logEntry: NotificationLog = {
        id: logId,
        jobId: job.id,
        event: job.event,
        recipientPhone: job.recipientPhone,
        mode: 'production',
        outcome: 'sent',
        detail: result.detail,
        createdAt: timestamp,
      };
      await adminDb.collection('notification_logs').doc(logId).set(logEntry);
      sent++;
    } else {
      const canRetry = result.recoverable && nextAttempts < 3;
      const retryTime = new Date(Date.now() + nextAttempts * 60_000).toISOString();
      await docSnap.ref.update({
        status: canRetry ? 'pending' : 'failed',
        attempts: nextAttempts,
        lastError: result.detail,
        scheduledForIso: canRetry ? retryTime : job.scheduledForIso,
        updatedAt: timestamp,
      });
      const logId = crypto.randomUUID();
      const logEntry: NotificationLog = {
        id: logId,
        jobId: job.id,
        event: job.event,
        recipientPhone: job.recipientPhone,
        mode: 'production',
        outcome: 'failed',
        detail: canRetry ? `${result.detail} (Nova tentativa agendada)` : result.detail,
        createdAt: timestamp,
      };
      await adminDb.collection('notification_logs').doc(logId).set(logEntry);
      failed++;
    }
  }

  return { processed, sent, simulated, failed };
}
