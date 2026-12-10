import { WEEKDAY_LABELS_PT } from '../../shared/datetime.ts';
import type {
  BusinessHour,
  BusinessSettings,
  FinancialCategory,
  NotificationSettings,
} from '../../shared/types.ts';
import { adminDb, hasCurrentAuthToken } from '../firebaseAdmin.ts';

let initDone = false;
let initPromise: Promise<void> | null = null;

export function getDefaultBusinessSettings(): BusinessSettings {
  const now = new Date().toISOString();
  return {
    id: 'main',
    businessName: 'Barbearia Studio',
    tagline: 'Agendamento online e gestão profissional',
    phone: '',
    address: '',
    publicInfo: '',
    logoUrl: '',
    accentColor: '#9A6B2F',
    minLeadTimeMinutes: 30,
    maxAdvanceDays: 30,
    slotStepMinutes: 30,
    bufferMinutes: 0,
    approvalExpirationMinutes: null, // Pendente de definição pelo barbeiro
    cancellationMinHours: null, // Pendente de definição pelo barbeiro
    isConfigured: false,
    updatedAt: now,
  };
}

export function getDefaultBusinessHours(): BusinessHour[] {
  const now = new Date().toISOString();
  return Array.from({ length: 7 }, (_, day) => ({
    dayOfWeek: day,
    dayLabel: WEEKDAY_LABELS_PT[day],
    isOpen: false,
    openTime: '',
    closeTime: '',
    breakStart: '',
    breakEnd: '',
    updatedAt: now,
  }));
}

export async function ensureInitialSetup(): Promise<void> {
  if (initDone) return;
  if (!hasCurrentAuthToken()) {
    // Public routes must not write protected settings documents; fallback defaults apply read-only.
    return;
  }
  if (!initPromise) {
    initPromise = runInitialSetup()
      .then(() => {
        initDone = true;
      })
      .catch((err) => {
        initPromise = null;
        throw err;
      });
  }
  return initPromise;
}

async function runInitialSetup(): Promise<void> {
  const now = new Date().toISOString();

  // 1. Business settings (without inventing commercial address, phone, or pending policies)
  const settingsRef = adminDb.collection('business_settings').doc('main');
  const settingsSnap = await settingsRef.get();
  if (!settingsSnap.exists) {
    await settingsRef.set(getDefaultBusinessSettings());
  }

  // 2. Business hours (0..6 initialized as closed/pending until barber configures)
  const hoursCol = adminDb.collection('business_hours');
  const existingHours = await hoursCol.get();
  if (existingHours.empty) {
    const batch = adminDb.batch();
    for (const hourDoc of getDefaultBusinessHours()) {
      batch.set(hoursCol.doc(String(hourDoc.dayOfWeek)), hourDoc);
    }
    await batch.commit();
  }

  // 3. Notification settings (explicitly test mode until official WhatsApp env credentials exist)
  const notifRef = adminDb.collection('notification_settings').doc('main');
  const notifSnap = await notifRef.get();
  if (!notifSnap.exists) {
    const hasWhatsAppCreds = Boolean(
      process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
    );
    const initialNotif: NotificationSettings = {
      id: 'main',
      enabled: true,
      mode: hasWhatsAppCreds ? 'production' : 'test',
      barberPhone: process.env.WHATSAPP_BARBER_PHONE || '',
      remindersEnabled: false,
      reminderLeadMinutes: null, // Pendente de definição pelo barbeiro
      notifyBarberOnNewRequest: true,
      notifyBarberOnCancellation: true,
      notifyBarberOnSale: false,
      notifyBarberOnLowStock: true,
      notifyClientOnRequest: true,
      notifyClientOnApproval: true,
      notifyClientOnRejection: true,
      notifyClientOnCancellation: true,
      updatedAt: now,
    };
    await notifRef.set(initialNotif);
  }

  // 4. Financial categories
  const catCol = adminDb.collection('financial_categories');
  const existingCats = await catCol.limit(1).get();
  if (existingCats.empty) {
    const defaults: Array<{ id: string; name: string; kind: 'revenue' | 'expense' }> = [
      { id: 'rev-servicos', name: 'Serviços de Barbearia', kind: 'revenue' },
      { id: 'rev-produtos', name: 'Venda de Produtos', kind: 'revenue' },
      { id: 'exp-mercadoria', name: 'Compra de Produtos para Revenda', kind: 'expense' },
      { id: 'exp-insumos', name: 'Insumos e Descartáveis', kind: 'expense' },
      { id: 'exp-aluguel', name: 'Aluguel', kind: 'expense' },
      { id: 'exp-agua', name: 'Água', kind: 'expense' },
      { id: 'exp-energia', name: 'Energia Elétrica', kind: 'expense' },
      { id: 'exp-internet', name: 'Internet e Telefonia', kind: 'expense' },
      { id: 'exp-manutencao', name: 'Manutenção e Equipamentos', kind: 'expense' },
      { id: 'exp-outras', name: 'Outras Despesas Operacionais', kind: 'expense' },
    ];
    const batch = adminDb.batch();
    for (const item of defaults) {
      const cat: FinancialCategory = {
        id: item.id,
        name: item.name,
        kind: item.kind,
        active: true,
        createdAt: now,
      };
      batch.set(catCol.doc(item.id), cat);
    }
    await batch.commit();
  }
}
