import { NextResponse } from "next/server";
import { siteConfig } from "@/config/site";
import {
  matchesFileSignature,
  sanitizeAttachmentFilename,
  validateAttachmentSelection,
} from "@/lib/attachments";
import { getContactInbox, isEmailConfigured, sendTransactionalEmail } from "@/lib/brevo";
import { buildBriefAutoReplyEmail } from "@/lib/email/brief-auto-reply";
import { buildBriefInboxEmail } from "@/lib/email/brief-inbox";
import { AUTO_REPLY_LIMIT, getClientIp, rateLimit } from "@/lib/rate-limit";
import { briefPayloadSchema } from "@/lib/schemas/brief";
import { verifyTurnstileToken } from "@/lib/turnstile";

export async function POST(request: Request) {
  try {
    const limited = rateLimit(`brief:${getClientIp(request)}`);
    if (!limited.ok) {
      return NextResponse.json(
        { error: "Too many requests" },
        {
          status: 429,
          headers: { "Retry-After": String(limited.retryAfterSec) },
        },
      );
    }

    const formData = await request.formData();
    const payloadRaw = formData.get("payload");
    if (typeof payloadRaw !== "string") {
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    }

    let json: unknown;
    try {
      json = JSON.parse(payloadRaw);
    } catch {
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    }

    const parsed = briefPayloadSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    }

    if (parsed.data.website) {
      return NextResponse.json({ ok: true });
    }

    const captcha = await verifyTurnstileToken(parsed.data.turnstileToken, request, "brief");
    if (!captcha.ok) {
      const status =
        captcha.error === "not_configured" || captcha.error === "verify_failed" ? 503 : 400;
      return NextResponse.json({ error: "Captcha failed" }, { status });
    }

    const uploadedFiles = formData
      .getAll("files")
      .filter((entry): entry is File => entry instanceof File && entry.size > 0);

    const selection = validateAttachmentSelection(uploadedFiles);
    if (!selection.ok) {
      return NextResponse.json({ error: "Invalid attachment" }, { status: 400 });
    }

    const attachments: { name: string; content: string }[] = [];
    for (const file of uploadedFiles) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!matchesFileSignature(file.name, bytes)) {
        return NextResponse.json({ error: "Invalid attachment" }, { status: 400 });
      }
      attachments.push({
        name: sanitizeAttachmentFilename(file.name),
        content: Buffer.from(bytes).toString("base64"),
      });
    }
    const attachmentNames = attachments.map((attachment) => attachment.name);

    if (!isEmailConfigured()) {
      if (process.env.VERCEL_ENV === "production") {
        console.error("[brief] email not configured in production");
        return NextResponse.json({ error: "Failed to send" }, { status: 500 });
      }
      console.info("[brief] mocked send", {
        projectType: parsed.data.projectType,
        locale: parsed.data.locale ?? null,
        attachments: attachmentNames.length,
      });
      return NextResponse.json({
        ok: true,
        mocked: true,
      });
    }

    const inbox = getContactInbox();
    if (!inbox) {
      return NextResponse.json({ error: "Failed to send" }, { status: 500 });
    }

    const inboxMail = buildBriefInboxEmail(parsed.data, attachmentNames);
    const inboxResult = await sendTransactionalEmail({
      to: inbox,
      subject: inboxMail.subject,
      html: inboxMail.html,
      text: inboxMail.text,
      replyTo: {
        email: parsed.data.email,
        name: parsed.data.name,
      },
      attachment: attachments,
    });

    if (!inboxResult.ok) {
      return NextResponse.json({ error: "Failed to send" }, { status: 500 });
    }

    // One confirmation per recipient per window, so the form cannot flood a third-party inbox.
    if (!rateLimit(`auto-reply:${parsed.data.email.toLowerCase()}`, AUTO_REPLY_LIMIT).ok) {
      return NextResponse.json({ ok: true });
    }

    const autoReply = buildBriefAutoReplyEmail({ locale: parsed.data.locale });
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
      console.error("[brief] auto-reply failed", autoReplyResult.error);
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Failed to send" }, { status: 500 });
  }
}
