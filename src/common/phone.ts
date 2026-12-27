import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { Matches } from 'class-validator';

// Номер Казахстана в одном виде — «+77001234567», как бы его ни набрали:
// «8 700 …», «+7 (700) …», «700…». Не похоже на номер — null.
export function normalizePhone(value: string): string | null {
  if (!/^[\d\s()+-]+$/.test(value)) return null;
  const digits = value.replace(/\D/g, '');
  const national =
    digits.length === 11 && /^[78]/.test(digits) ? digits.slice(1) : digits;
  return /^7\d{9}$/.test(national) ? `+7${national}` : null;
}

export const Phone = () =>
  applyDecorators(
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' ? (normalizePhone(value) ?? value) : value,
    ),
    Matches(/^\+77\d{9}$/, {
      message: 'Укажите номер телефона в формате +7 700 000 00 00',
    }),
  );
