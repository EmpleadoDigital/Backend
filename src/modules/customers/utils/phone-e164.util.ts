import { BadRequestException } from '@nestjs/common';

export function normalizePhoneE164(
  rawPhone: string,
  defaultCountryCode = '52',
): string {
  const trimmed = rawPhone.trim();
  if (!trimmed) {
    throw new BadRequestException('El numero telefonico es obligatorio');
  }

  let normalized = trimmed.replace(/[\s\-().]/g, '');

  if (normalized.startsWith('00')) {
    normalized = `+${normalized.slice(2)}`;
  }

  if (normalized.startsWith('+')) {
    const digits = normalized.slice(1);
    if (!/^\d{8,15}$/.test(digits)) {
      throw new BadRequestException(
        'Telefono invalido: el formato E.164 requiere de 8 a 15 digitos tras "+"',
      );
    }
    return `+${digits}`;
  }

  if (!/^\d+$/.test(normalized)) {
    throw new BadRequestException(
      'Telefono invalido: contiene caracteres no numericos',
    );
  }

  if (normalized.length === 10) {
    return `+${defaultCountryCode}${normalized}`;
  }

  if (normalized.length >= 11 && normalized.length <= 15) {
    return `+${normalized}`;
  }

  throw new BadRequestException(
    'Telefono invalido: ingresa 10 digitos locales o formato internacional E.164',
  );
}
