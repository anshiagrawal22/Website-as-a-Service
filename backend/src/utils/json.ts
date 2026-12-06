import { Prisma } from '@prisma/client';

/**
 * Reads a JSON column. Rows written before the columns became JSON may still hold the
 * value as text, so strings are parsed. Anything unusable returns the fallback.
 */
export function readJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

/** Prepares a value for writing to a JSON column. */
export function toJson(value: unknown): Prisma.InputJsonValue {
  return (value ?? {}) as Prisma.InputJsonValue;
}

/** True when a stored config is missing or an empty object. */
export function isEmptyJson(value: unknown): boolean {
  const parsed = readJson<Record<string, unknown> | null>(value, null);
  return !parsed || (typeof parsed === 'object' && Object.keys(parsed).length === 0);
}

/** Converts a Decimal (or number-like value) to a plain number. */
export function toNumber(value: Prisma.Decimal | number | string | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return typeof value === 'object' ? value.toNumber() : Number(value);
}
