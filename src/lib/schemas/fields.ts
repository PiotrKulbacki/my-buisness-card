import type { z } from "zod";

/** Control characters (incl. CR/LF) never belong in a name, phone or email header field. */
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

export function singleLine<T extends z.ZodString>(schema: T) {
  return schema.refine((value) => !CONTROL_CHARS.test(value), { message: "invalid_format" });
}
