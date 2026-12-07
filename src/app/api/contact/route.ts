import { NextResponse } from "next/server";
import { siteConfig } from "@/config/site";
import { getContactInbox, isEmailConfigured, sendTransactionalEmail } from "@/lib/brevo";
import { buildContactAutoReplyEmail } from "@/lib/email/contact-auto-reply";
import { buildContactInboxEmail } from "@/lib/email/contact-inbox";
import { AUTO_REPLY_LIMIT, getClientIp, rateLimit } from "@/lib/rate-limit";
import { contactPayloadSchema } from "@/lib/schemas/contact";
import { verifyTurnstileToken } from "@/lib/turnstile";

export async function POST(request: Request) {
  try {
    const limited = rateLimit(`contact:${getClientIp(request)}`);
    if (!limited.ok) {
      return NextResponse.json(
        { error: "Too many requests" },
        {
          status: 429,
          headers: { "Retry-After": String(limited.retryAfterSec) },
        },
      );
    }

    const json = await request.json();
    const parsed = contactPayloadSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    }

    if (parsed.data.website) {
      return NextResponse.json({ ok: true });
    }

    const captcha = await verifyTurnstileToken(parsed.data.turnstileToken, request, "contact");
    if (!captcha.ok) {
      const status =
        captcha.error === "not_configured" || captcha.error === "verify_failed" ? 503 : 400;
      return NextResponse.json({ error: "Captcha failed" }, { status });
    }

    if (!isEmailConfigured()) {
      if (process.env.VERCEL_ENV === "production") {
        console.error("[contact] email not configured in production");
        return NextResponse.json({ error: "Failed to send" }, { status: 500 });
      }
      console.info("[contact] mocked send", { locale: parsed.data.locale ?? null });
      return NextResponse.json({
        ok: true,
        mocked: true,
      });
    }

    const inbox = getContactInbox();
    if (!inbox) {
      return NextResponse.json({ error: "Failed to send" }, { status: 500 });
    }

    const inboxMail = buildContactInboxEmail({
      name: parsed.data.name,
      email: parsed.data.email,
      phone: parsed.data.phone,
      message: parsed.data.message,
      locale: parsed.data.locale,
    });

    const inboxResult = await sendTransactionalEmail({
      to: inbox,
      subject: inboxMail.subject,
      html: inboxMail.html,
      text: inboxMail.text,
      replyTo: {
        email: parsed.data.email,
        name: parsed.data.name,
      },
    });

    if (!inboxResult.ok) {
      return NextResponse.json({ error: "Failed to send" }, { status: 500 });
    }

    // One confirmation per recipient per window, so the form cannot flood a third-party inbox.
    if (!rateLimit(`auto-reply:${parsed.data.email.toLowerCase()}`, AUTO_REPLY_LIMIT).ok) {
      return NextResponse.json({ ok: true });
    }

    const autoReply = buildContactAutoReplyEmail({ locale: parsed.data.locale });

    const autoReplyResult = await sendTransactionalEmail({
      to: parsed.data.email,
      subject: autoReply.subject,
      html: autoReply.html,
      text: autoReply.text,
      replyTo: {
        email: siteConfig.email,
        name: siteConfig.name,
      },
    });

    if (!autoReplyResult.ok) {
      console.error("[contact] auto-reply failed", autoReplyResult.error);
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Failed to send" }, { status: 500 });
  }
}
