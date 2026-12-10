export const SAO_PAULO_TZ = 'America/Sao_Paulo';

export interface SaoPauloParts {
  dateKey: string;
  timeStr: string;
  minutesFromMidnight: number;
  dayOfWeek: number;
  iso: string;
}

export function getNowSaoPauloParts(now: Date = new Date()): SaoPauloParts {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: SAO_PAULO_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(now);
  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }

  const hourNum = Number(map.hour === '24' ? '00' : map.hour);
  const minNum = Number(map.minute);
  const dateKey = `${map.year}-${map.month}-${map.day}`;
  const timeStr = `${String(hourNum).padStart(2, '0')}:${String(minNum).padStart(2, '0')}`;
  const dayOfWeek = parseDateKeyToDayOfWeek(dateKey);

  return {
    dateKey,
    timeStr,
    minutesFromMidnight: hourNum * 60 + minNum,
    dayOfWeek,
    iso: `${dateKey}T${timeStr}:${map.second}-03:00`,
  };
}

export function parseDateKeyToDayOfWeek(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  // Use UTC noon to avoid any local offset day boundary issues
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return dt.getUTCDay();
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function diffDaysBetweenDateKeys(startKey: string, endKey: string): number {
  const [y1, m1, d1] = startKey.split('-').map(Number);
  const [y2, m2, d2] = endKey.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86400000);
}

export function timeStrToMinutes(hhmm: string): number {
  if (!hhmm || !hhmm.includes(':')) return 0;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function minutesToTimeStr(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(24 * 60 - 1, Math.floor(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function saoPauloDateTimeToIso(dateKey: string, timeStr: string): string {
  return `${dateKey}T${timeStr}:00-03:00`;
}

export function formatDateBR(dateKey: string): string {
  if (!dateKey || !dateKey.includes('-')) return dateKey;
  const [y, m, d] = dateKey.split('-');
  return `${d}/${m}/${y}`;
}

export function formatDateTimeBR(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: SAO_PAULO_TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export const WEEKDAY_LABELS_PT = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
] as const;
