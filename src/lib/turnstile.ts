import { siteConfig } from "@/config/site";
import { getClientIp } from "@/lib/rate-limit";
import { TURNSTILE_TOKEN_MAX_LENGTH } from "@/lib/turnstile-limits";

export type TurnstileAction = "contact" | "brief";

type TurnstileVerifyResult =
  | { ok: true }
  | { ok: false; error: "not_configured" | "missing_token" | "invalid_token" | "verify_failed" };

function isProductionDeployment(): boolean {
  return process.env.VERCEL_ENV === "production";
}

function getAllowedHostnames(): string[] {
  try {
    const host = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? siteConfig.url).hostname;
    const apex = host.replace(/^www\./, "");
    return [apex, `www.${apex}`];
  } catch {
    return [];
  }
}

/**
 * Verifies a Turnstile token with Cloudflare.
 * Production fails closed: a missing secret rejects every submission.
 * Outside production (local, preview) a missing secret skips the check.
 * Hostname and action are compared only in production, because Cloudflare
 * test keys report a placeholder hostname.
 */
export async function verifyTurnstileToken(
  token: string | undefined,
  request: Request,
  action: TurnstileAction,
): Promise<TurnstileVerifyResult> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    if (isProductionDeployment()) {
      console.error("[turnstile] TURNSTILE_SECRET_KEY missing in production");
      return { ok: false, error: "not_configured" };
    }
    return { ok: true };
  }

  const trimmed = token?.trim();
  if (!trimmed) {
    return { ok: false, error: "missing_token" };
  }
  if (trimmed.length > TURNSTILE_TOKEN_MAX_LENGTH) {
    return { ok: false, error: "invalid_token" };
  }

  try {
    const body = new URLSearchParams({
      secret,
      response: trimmed,
      remoteip: getClientIp(request),
    });

    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
    });

    if (!response.ok) {
      console.error("[turnstile] siteverify HTTP", response.status);
      return { ok: false, error: "verify_failed" };
    }

    const data = (await response.json()) as {
      success?: boolean;
      hostname?: string;
      action?: string;
    };
    if (!data.success) {
      return { ok: false, error: "invalid_token" };
    }

    if (isProductionDeployment()) {
      const allowedHostnames = getAllowedHostnames();
      if (allowedHostnames.length > 0 && !allowedHostnames.includes(data.hostname ?? "")) {
        console.warn("[turnstile] hostname mismatch");
        return { ok: false, error: "invalid_token" };
      }
      if (data.action !== action) {
        console.warn("[turnstile] action mismatch");
        return { ok: false, error: "invalid_token" };
      }
    }

    return { ok: true };
  } catch (error) {
    console.error("[turnstile] verify error", error);
    return { ok: false, error: "verify_failed" };
  }
}
