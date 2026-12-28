import { z } from 'zod';

/** A dollar amount typed by the owner. */
export const amount = z
  .string()
  .trim()
  .refine((text) => /^\d*\.?\d+$|^\d+\.$/.test(text) && Number(text) > 0, 'Enter an amount above 0.');
