import { describe, expect, it } from 'vitest';
import {
  calculateAvailableSlots,
  canTransitionAppointmentStatus,
  isAppointmentOccupyingSlot,
} from '../src/shared/appointments.ts';
import type { Appointment, BusinessHour, TimeBlock } from '../src/shared/types.ts';

function makeHours(overrides: Partial<BusinessHour> = {}): BusinessHour[] {
  // 2026-11-16 is a Monday (dayOfWeek = 1)
  return [
    {
      dayOfWeek: 1,
      dayLabel: 'Segunda-feira',
      isOpen: true,
      openTime: '09:00',
      closeTime: '18:00',
      breakStart: '12:00',
      breakEnd: '13:00',
      updatedAt: '2026-11-12T00:00:00Z',
      ...overrides,
    },
  ];
}

function makeAppt(overrides: Partial<Appointment> = {}): Appointment {
  return {
    id: 'a1',
    customerId: 'c1',
    customerName: 'Cliente Teste',
    customerPhoneNormalized: '11999998888',
    customerPhoneDisplay: '(11) 99999-8888',
    serviceId: 's1',
    serviceName: 'Corte',
    servicePriceCents: 5000,
    serviceDurationMinutes: 45,
    dateKey: '2026-11-16',
    startTime: '10:00',
    endTime: '10:45',
    startAtIso: '2026-11-16T10:00:00-03:00',
    endAtIso: '2026-11-16T10:45:00-03:00',
    status: 'confirmed',
    source: 'public',
    paymentStatus: 'pending',
    paymentMethod: '',
    amountPaidCents: 0,
    notes: '',
    rejectionReason: '',
    expiresAtIso: null,
    cancelTokenHash: 'hash',
    createdAt: '2026-11-12T10:00:00Z',
    updatedAt: '2026-11-12T10:00:00Z',
    ...overrides,
  };
}

describe('Motor de Disponibilidade e Máquina de Estados de Agendamento', () => {
  const settings = {
    minLeadTimeMinutes: 30,
    maxAdvanceDays: 30,
    slotStepMinutes: 30,
    bufferMinutes: 0,
  };
  // Reference "now": 2026-11-12 10:00 São Paulo (-03:00)
  const now = new Date('2026-11-12T13:00:00Z');

  it('calcula horários considerando duração do serviço e intervalo de almoço', () => {
    const slots = calculateAvailableSlots({
      dateKey: '2026-11-16',
      serviceDurationMinutes: 60,
      businessHours: makeHours(),
      appointments: [],
      timeBlocks: [],
      settings,
      now,
    });

    const times = slots.map((s) => s.startTime);
    expect(times).toContain('09:00');
    expect(times).toContain('11:00'); // 11:00-12:00 fits before 12:00 break
    expect(times).not.toContain('11:30'); // 11:30-12:30 overlaps 12:00-13:00 break
    expect(times).not.toContain('12:00');
    expect(times).toContain('13:00');
    expect(times).toContain('17:00'); // 17:00-18:00 fits before close
    expect(times).not.toContain('17:30'); // exceeds 18:00 close
  });

  it('bloqueia horários ocupados por reservas confirmadas, pendentes válidas e bloqueios manuais', () => {
    const appts: Appointment[] = [
      makeAppt({ id: 'a1', startTime: '09:30', endTime: '10:15', status: 'confirmed' }),
      makeAppt({
        id: 'a2',
        startTime: '14:00',
        endTime: '14:30',
        status: 'pending_approval',
        expiresAtIso: '2026-11-12T14:00:00Z', // future relative to now
      }),
      makeAppt({
        id: 'a3',
        startTime: '15:00',
        endTime: '15:30',
        status: 'pending_approval',
        expiresAtIso: '2026-11-12T12:00:00Z', // already expired -> should NOT block
      }),
    ];

    const blocks: TimeBlock[] = [
      {
        id: 'b1',
        dateKey: '2026-11-16',
        startTime: '16:00',
        endTime: '17:00',
        reason: 'Manutenção',
        createdAt: '2026-11-12T00:00:00Z',
      },
    ];

    const slots = calculateAvailableSlots({
      dateKey: '2026-11-16',
      serviceDurationMinutes: 45,
      businessHours: makeHours(),
      appointments: appts,
      timeBlocks: blocks,
      settings,
      now,
    });

    const times = slots.map((s) => s.startTime);
    expect(times).not.toContain('09:00'); // 09:00-09:45 overlaps 09:30-10:15
    expect(times).not.toContain('09:30');
    expect(times).not.toContain('10:00');
    expect(times).toContain('10:30');
    expect(times).not.toContain('14:00'); // blocked by valid pending_approval
    expect(times).toContain('15:00'); // expired pending_approval frees slot
    expect(times).not.toContain('16:00'); // blocked by TimeBlock
  });

  it('aplica tempo adicional (buffer) entre atendimentos e respeita combos mais longos', () => {
    const slots = calculateAvailableSlots({
      dateKey: '2026-11-16',
      serviceDurationMinutes: 90,
      businessHours: makeHours(),
      appointments: [makeAppt({ startTime: '09:00', endTime: '09:45', status: 'confirmed' })],
      timeBlocks: [],
      settings: { ...settings, bufferMinutes: 15 },
      now,
    });

    const times = slots.map((s) => s.startTime);
    // 09:45 + 15 buffer = 10:00, so 10:00 is the earliest next slot
    expect(times).not.toContain('09:30');
    expect(times).toContain('10:00');
    // 10:30 + 90min = 12:00 (fits), 11:00 + 90min = 12:30 (overlaps lunch break)
    expect(times).toContain('10:30');
    expect(times).not.toContain('11:00');
  });

  it('rejeita datas passadas ou além do limite futuro configurado', () => {
    const past = calculateAvailableSlots({
      dateKey: '2026-11-10',
      serviceDurationMinutes: 30,
      businessHours: makeHours({ dayOfWeek: 2 }),
      appointments: [],
      timeBlocks: [],
      settings,
      now,
    });
    expect(past).toEqual([]);

    const tooFar = calculateAvailableSlots({
      dateKey: '2027-02-01',
      serviceDurationMinutes: 30,
      businessHours: makeHours(),
      appointments: [],
      timeBlocks: [],
      settings,
      now,
    });
    expect(tooFar).toEqual([]);
  });

  it('valida transições permitidas e estados terminais na máquina de estados', () => {
    expect(canTransitionAppointmentStatus('pending_approval', 'confirmed')).toBe(true);
    expect(canTransitionAppointmentStatus('pending_approval', 'rejected')).toBe(true);
    expect(canTransitionAppointmentStatus('confirmed', 'completed')).toBe(true);
    expect(canTransitionAppointmentStatus('cancelled', 'confirmed')).toBe(false);
    expect(canTransitionAppointmentStatus('completed', 'cancelled')).toBe(false);
    expect(canTransitionAppointmentStatus('expired', 'confirmed')).toBe(false);

    expect(
      isAppointmentOccupyingSlot({ status: 'cancelled', expiresAtIso: null }, now.getTime())
    ).toBe(false);
    expect(
      isAppointmentOccupyingSlot({ status: 'confirmed', expiresAtIso: null }, now.getTime())
    ).toBe(true);
  });
});
