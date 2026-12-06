import { badRequest } from './errors.js';

/** Convert a JSON amount (number of rupees, max 2 decimals) to integer paise. */
export function toPaise(value: unknown, field = 'amount'): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw badRequest('INVALID_AMOUNT', `${field} must be a number`, { field });
  }
  if (value <= 0) {
    throw badRequest('INVALID_AMOUNT', `${field} must be greater than zero`, { field });
  }
  const paise = Math.round(value * 100);
  if (Math.abs(paise / 100 - value) > 1e-9) {
    throw badRequest('INVALID_AMOUNT', `${field} can have at most 2 decimal places`, { field });
  }
  return paise;
}

export const fromPaise = (paise: number): number => Math.round(paise) / 100;
