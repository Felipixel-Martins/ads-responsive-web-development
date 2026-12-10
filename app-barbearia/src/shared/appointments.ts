import {
  diffDaysBetweenDateKeys,
  getNowSaoPauloParts,
  minutesToTimeStr,
  parseDateKeyToDayOfWeek,
  timeStrToMinutes,
} from './datetime.ts';
import type {
  Appointment,
  AppointmentStatus,
  BusinessHour,
  BusinessSettings,
  TimeBlock,
} from './types.ts';

export const APPOINTMENT_STATUS_LABELS: Record<AppointmentStatus, string> = {
  pending_approval: 'Aguardando aprovação',
  confirmed: 'Confirmado',
  in_progress: 'Em atendimento',
  completed: 'Concluído',
  rejected: 'Recusado',
  cancelled: 'Cancelado',
  no_show: 'Não compareceu',
  expired: 'Expirado',
};

export const ALLOWED_APPOINTMENT_TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  pending_approval: ['confirmed', 'rejected', 'cancelled', 'expired'],
  confirmed: ['in_progress', 'completed', 'cancelled', 'no_show'],
  in_progress: ['completed', 'cancelled'],
  completed: [],
  rejected: [],
  cancelled: [],
  no_show: [],
  expired: [],
};

export function canTransitionAppointmentStatus(
  from: AppointmentStatus,
  to: AppointmentStatus
): boolean {
  return ALLOWED_APPOINTMENT_TRANSITIONS[from].includes(to);
}

export function isAppointmentOccupyingSlot(
  appt: Pick<Appointment, 'status' | 'expiresAtIso'>,
  nowMs: number = Date.now()
): boolean {
  if (appt.status === 'confirmed' || appt.status === 'in_progress') {
    return true;
  }
  if (appt.status === 'pending_approval') {
    if (!appt.expiresAtIso) return true;
    const expMs = Date.parse(appt.expiresAtIso);
    if (Number.isNaN(expMs)) return true;
    return expMs > nowMs;
  }
  return false;
}

export interface AvailabilitySlot {
  startTime: string;
  endTime: string;
}

export interface CalculateAvailabilityParams {
  dateKey: string;
  serviceDurationMinutes: number;
  businessHours: BusinessHour[];
  appointments: Array<Pick<Appointment, 'dateKey' | 'startTime' | 'endTime' | 'status' | 'expiresAtIso'>>;
  timeBlocks: Array<Pick<TimeBlock, 'dateKey' | 'startTime' | 'endTime'>>;
  settings: Pick<
    BusinessSettings,
    'minLeadTimeMinutes' | 'maxAdvanceDays' | 'slotStepMinutes' | 'bufferMinutes'
  >;
  now?: Date;
}

export function intervalsOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export function calculateAvailableSlots(params: CalculateAvailabilityParams): AvailabilitySlot[] {
  const {
    dateKey,
    serviceDurationMinutes,
    businessHours,
    appointments,
    timeBlocks,
    settings,
    now = new Date(),
  } = params;

  if (!dateKey || serviceDurationMinutes <= 0) return [];

  const nowSp = getNowSaoPauloParts(now);
  const daysAhead = diffDaysBetweenDateKeys(nowSp.dateKey, dateKey);

  // Reject past dates or dates beyond maxAdvanceDays
  if (daysAhead < 0 || daysAhead > settings.maxAdvanceDays) {
    return [];
  }

  const dayOfWeek = parseDateKeyToDayOfWeek(dateKey);
  const dayConfig = businessHours.find((h) => h.dayOfWeek === dayOfWeek);
  if (!dayConfig || !dayConfig.isOpen || !dayConfig.openTime || !dayConfig.closeTime) {
    return [];
  }

  const openMin = timeStrToMinutes(dayConfig.openTime);
  const closeMin = timeStrToMinutes(dayConfig.closeTime);
  if (closeMin <= openMin) return [];

  const breakStartMin = dayConfig.breakStart ? timeStrToMinutes(dayConfig.breakStart) : null;
  const breakEndMin = dayConfig.breakEnd ? timeStrToMinutes(dayConfig.breakEnd) : null;
  const hasBreak =
    breakStartMin !== null && breakEndMin !== null && breakEndMin > breakStartMin;

  const step = Math.max(5, settings.slotStepMinutes || 30);
  const buffer = Math.max(0, settings.bufferMinutes || 0);
  const nowMs = now.getTime();

  const busyIntervals: Array<{ start: number; end: number }> = [];

  for (const appt of appointments) {
    if (appt.dateKey !== dateKey) continue;
    if (!isAppointmentOccupyingSlot(appt, nowMs)) continue;
    const s = timeStrToMinutes(appt.startTime);
    const e = timeStrToMinutes(appt.endTime) + buffer;
    busyIntervals.push({ start: s, end: e });
  }

  for (const blk of timeBlocks) {
    if (blk.dateKey !== dateKey) continue;
    const s = timeStrToMinutes(blk.startTime);
    const e = timeStrToMinutes(blk.endTime);
    if (e > s) {
      busyIntervals.push({ start: s, end: e });
    }
  }

  const minAllowedStartMin =
    daysAhead === 0 ? nowSp.minutesFromMidnight + (settings.minLeadTimeMinutes || 0) : -1;

  const available: AvailabilitySlot[] = [];

  for (let start = openMin; start + serviceDurationMinutes <= closeMin; start += step) {
    const end = start + serviceDurationMinutes;
    const endWithBuffer = end + buffer;

    if (daysAhead === 0 && start < minAllowedStartMin) {
      continue;
    }

    if (hasBreak && breakStartMin !== null && breakEndMin !== null) {
      if (intervalsOverlap(start, end, breakStartMin, breakEndMin)) {
        continue;
      }
    }

    const overlapsBusy = busyIntervals.some((busy) =>
      intervalsOverlap(start, endWithBuffer, busy.start, busy.end)
    );
    if (overlapsBusy) {
      continue;
    }

    available.push({
      startTime: minutesToTimeStr(start),
      endTime: minutesToTimeStr(end),
    });
  }

  return available;
}
