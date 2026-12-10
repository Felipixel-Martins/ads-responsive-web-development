import { describe, expect, it } from 'vitest';
import { addDaysToDateKey, parseDateKeyToDayOfWeek } from '../src/shared/datetime.ts';
import {
  formatBRL,
  formatPhoneBR,
  normalizePhone,
  parseBRLToCents,
} from '../src/shared/format.ts';

describe('Utilitários Financeiros, Telefone e Fuso Horário', () => {
  it('formata e converte valores monetários em centavos sem erro de ponto flutuante', () => {
    expect(parseBRLToCents('45,90')).toBe(4590);
    expect(parseBRLToCents('R$ 1.250,05')).toBe(125005);
    expect(formatBRL(4590)).toContain('45,90');
  });

  it('normaliza telefones brasileiros de forma consistente', () => {
    expect(normalizePhone('+55 (11) 99999-8888')).toBe('11999998888');
    expect(normalizePhone('11999998888')).toBe('11999998888');
    expect(formatPhoneBR('11999998888')).toBe('(11) 99999-8888');
  });

  it('calcula dia da semana e soma de dias corretamente para datas YYYY-MM-DD', () => {
    // 2026-11-12 is Thursday (4)
    expect(parseDateKeyToDayOfWeek('2026-11-12')).toBe(4);
    expect(addDaysToDateKey('2026-11-12', 4)).toBe('2026-11-16');
  });
});
