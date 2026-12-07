import { z } from "zod";
import { locales } from "@/i18n/routing";
import { singleLine } from "@/lib/schemas/fields";
import { TURNSTILE_TOKEN_MAX_LENGTH } from "@/lib/turnstile-limits";

export const contactPayloadSchema = z.object({
  name: singleLine(z.string().trim().min(2).max(80)),
  email: z.string().trim().email().max(254),
  phone: singleLine(z.string().trim().max(40)).optional(),
  message: z.string().min(10).max(4000),
  website: z.string().max(200).optional(),
  locale: z.enum(locales).optional(),
  turnstileToken: z.string().max(TURNSTILE_TOKEN_MAX_LENGTH).optional(),
});

export type ContactPayload = z.infer<typeof contactPayloadSchema>;
