import { escapeHtml, mutedParagraphHtml, wrapEmailHtml } from "@/lib/email/layout";
import { fillTemplate, getEmailMessages, resolveLocale } from "@/lib/email/messages";
import { siteConfig } from "@/config/site";

export type ContactAutoReplyEmailParams = {
  locale?: string | null;
};

/**
 * The recipient address comes from the form, so this email must not echo any
 * submitted text (name, message): otherwise the form becomes a spam relay that
 * sends attacker content from our domain to any address.
 */
export function buildContactAutoReplyEmail(params: ContactAutoReplyEmailParams): {
  subject: string;
  html: string;
  text: string;
} {
  const locale = resolveLocale(params.locale);
  const copy = getEmailMessages(locale);
  const subject = copy.autoReply.subject;
  const signOff = fillTemplate(copy.autoReply.signOff, { name: siteConfig.name });

  const text = [copy.autoReply.greeting, "", copy.autoReply.body, "", signOff].join("\n");

  const bodyHtml = [
    `<p style="margin:0 0 16px;">${escapeHtml(copy.autoReply.greeting)}</p>`,
    `<p style="margin:0 0 20px;">${escapeHtml(copy.autoReply.body)}</p>`,
    `<p style="margin:0;">${escapeHtml(signOff).replaceAll("\n", "<br />")}</p>`,
    mutedParagraphHtml(copy.autoReply.footerNote),
  ].join("");

  const html = wrapEmailHtml({
    locale,
    bodyHtml,
  });

  return { subject, html, text };
}
