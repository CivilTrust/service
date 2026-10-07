import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { z } from "zod";

/**
 * Extracts the primary human-readable message from a ZodError
 */
export function formatZodError(
  error: z.ZodError,
  defaultMsg = "Invalid input",
): string {
  return error.issues[0]?.message || defaultMsg;
}

/**
 * Standardized success response helper
 */
export function jsonSuccess<T>(
  c: Context,
  data: T,
  status: ContentfulStatusCode = 200,
  message?: string,
) {
  const payload: { success: true; data: T; message?: string } = {
    success: true,
    data,
  };
  if (message) {
    payload.message = message;
  }
  return c.json(payload, status);
}

/**
 * Standardized error response helper
 */
export function jsonError(
  c: Context,
  error: string,
  status: ContentfulStatusCode = 400,
) {
  return c.json({ error }, status);
}
