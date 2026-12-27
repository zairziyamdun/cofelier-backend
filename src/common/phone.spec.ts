import { normalizePhone } from './phone';

describe('normalizePhone', () => {
  it.each([
    '+7 700 123 45 67',
    '8 (700) 123-45-67',
    '77001234567',
    '7001234567',
  ])('%s → +77001234567', (value) => {
    expect(normalizePhone(value)).toBe('+77001234567');
  });

  it.each([
    '',
    '123',
    '+7 700 123 45',
    '+1 202 555 01 23',
    'позвоните 7001234567',
  ])('не номер: «%s»', (value) => {
    expect(normalizePhone(value)).toBeNull();
  });
});
