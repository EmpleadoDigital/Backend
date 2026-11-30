import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { normalizePhoneE164 } from './phone-e164.util.js';

describe('normalizePhoneE164', () => {
  it('normalizes 10-digit local numbers to +52 E.164', () => {
    expect(normalizePhoneE164('55 1234-5678')).toBe('+525512345678');
    expect(normalizePhoneE164('(33) 9876 5432')).toBe('+523398765432');
  });

  it('preserves valid international E.164 numbers', () => {
    expect(normalizePhoneE164('+1 (415) 555-2671')).toBe('+14155552671');
    expect(normalizePhoneE164('00525511223344')).toBe('+525511223344');
  });

  it('rejects invalid phone inputs', () => {
    expect(() => normalizePhoneE164('1234')).toThrow(BadRequestException);
    expect(() => normalizePhoneE164('abc1234567')).toThrow(BadRequestException);
  });
});
