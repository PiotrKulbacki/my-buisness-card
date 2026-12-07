import { escapeHtml, mutedParagraphHtml, wrapEmailHtml } from "@/lib/email/layout";
import { fillTemplate, getEmailMessages, resolveLocale } from "@/lib/email/messages";
import { siteConfig } from "@/config/site";

export type BriefAutoReplyEmailParams = {
  locale?: string | null;
};

/**
 * The recipient address comes from the form, so this email must not echo any
 * submitted text (name, answers, file names): otherwise the brief becomes a
 * spam relay that sends attacker content from our domain to any address.
 */
export function buildBriefAutoReplyEmail(params: BriefAutoReplyEmailParams): {
  subject: string;
  html: string;
  text: string;
} {
  const locale = resolveLocale(params.locale);
  const copy = getEmailMessages(locale);
  const subject = copy.briefAutoReply.subject;
  const signOff = fillTemplate(copy.briefAutoReply.signOff, { name: siteConfig.name });

  const text = [copy.briefAutoReply.greeting, "", copy.briefAutoReply.body, "", signOff].join("\n");

  const bodyHtml = [
    `<p style="margin:0 0 16px;">${escapeHtml(copy.briefAutoReply.greeting)}</p>`,
    `<p style="margin:0 0 20px;">${escapeHtml(copy.briefAutoReply.body)}</p>`,
    `<p style="margin:0;">${escapeHtml(signOff).replaceAll("\n", "<br />")}</p>`,
    mutedParagraphHtml(copy.briefAutoReply.footerNote),
  ].join("");

  const html = wrapEmailHtml({
    locale,
    bodyHtml,
  });

  return { subject, html, text };
}
