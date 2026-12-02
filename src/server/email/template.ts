import { env } from "@/lib/env";
import { markdownToText, renderMarkdown } from "@/lib/markdown";

export type EmailPayload = {
  /** Small mono label above the title, e.g. "KEY HANDOVER". */
  eyebrow?: string;
  title: string;
  /** Restricted Markdown body (see src/lib/markdown.ts). */
  body: string;
  /** Key/value facts shown as a table (date, place, …). */
  details?: Array<{ label: string; value: string }>;
  cta?: { label: string; href: string };
  tone?: "normal" | "important" | "urgent";
  /** Why the person received this email. */
  footerNote?: string;
};

const C = {
  bg: "#0b0b0a",
  card: "#131311",
  ink: "#f3efe2",
  ink2: "#b9b5a6",
  ink3: "#7f7c70",
  line: "#262622",
  lime: "#c6f432",
  limeInk: "#131a05",
  coral: "#ff6b4a",
  amber: "#f0b429",
};

const absolute = (href: string) => (href.startsWith("http") ? href : `${env.appUrl}${href.startsWith("/") ? "" : "/"}${href}`);

/** Branded, table-based HTML (works in Gmail/Outlook) + text alternative. */
export function renderEmail(p: EmailPayload): { html: string; text: string } {
  const accent = p.tone === "urgent" ? C.coral : p.tone === "important" ? C.amber : C.lime;
  const body = renderMarkdown(p.body, {
    p: `margin:0 0 14px;color:${C.ink2};font-size:15px;line-height:1.6`,
    li: `margin:0 0 6px;color:${C.ink2};font-size:15px;line-height:1.55`,
    h1: `margin:18px 0 10px;color:${C.ink};font-size:22px`,
    h2: `margin:16px 0 8px;color:${C.ink};font-size:18px`,
    h3: `margin:14px 0 6px;color:${C.ink};font-size:16px`,
    link: `color:${C.lime};text-decoration:underline`,
    notice: `margin:0 0 14px;padding:12px 14px;border-left:3px solid ${C.coral};background:#1f1512;color:${C.ink};border-radius:8px;font-size:14px;line-height:1.55`,
  });
  const details = p.details?.length
    ? `<table role="presentation" width="100%" style="margin:6px 0 18px;border-collapse:collapse">${p.details
        .map(
          (d) =>
            `<tr><td style="padding:8px 0;border-top:1px solid ${C.line};color:${C.ink3};font:12px monospace;text-transform:uppercase;letter-spacing:1.5px;width:38%">${escapeHtml(d.label)}</td><td style="padding:8px 0;border-top:1px solid ${C.line};color:${C.ink};font-size:14px">${escapeHtml(d.value)}</td></tr>`,
        )
        .join("")}</table>`
    : "";
  const cta = p.cta
    ? `<a href="${escapeHtml(absolute(p.cta.href))}" style="display:inline-block;background:${C.lime};color:${C.limeInk};padding:12px 22px;border-radius:999px;font-weight:700;font-size:14px;text-decoration:none">${escapeHtml(p.cta.label)}</a>`
    : "";
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><title>${escapeHtml(p.title)}</title></head>
<body style="margin:0;padding:0;background:${C.bg};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" style="background:${C.bg};padding:28px 12px"><tr><td align="center">
<table role="presentation" width="100%" style="max-width:560px">
<tr><td style="padding:0 4px 18px"><img src="${env.appUrl}/icons/icon-192.png" width="40" height="40" alt="Dhwani" style="border-radius:50%;vertical-align:middle"> <span style="color:${C.ink};font-weight:800;font-size:18px;vertical-align:middle;margin-left:8px">Dhwani OS</span></td></tr>
<tr><td style="background:${C.card};border:1px solid ${C.line};border-top:4px solid ${accent};border-radius:18px;padding:26px 24px">
${p.eyebrow ? `<p style="margin:0 0 8px;color:${accent};font:11px monospace;letter-spacing:2.5px;text-transform:uppercase">// ${escapeHtml(p.eyebrow)}</p>` : ""}
<h1 style="margin:0 0 16px;color:${C.ink};font-size:24px;line-height:1.2">${escapeHtml(p.title)}</h1>
${body}${details}${cta}
</td></tr>
<tr><td style="padding:18px 6px;color:${C.ink3};font-size:12px;line-height:1.6">${p.footerNote ? `${escapeHtml(p.footerNote)}<br>` : ""}Dhwani — Music Society of BIT Mesra · <a href="${env.appUrl}/settings" style="color:${C.ink3}">Notification settings</a></td></tr>
</table></td></tr></table></body></html>`;
  const text = [
    p.eyebrow ? `// ${p.eyebrow}` : "",
    p.title,
    "",
    markdownToText(p.body),
    ...(p.details ?? []).map((d) => `${d.label}: ${d.value}`),
    p.cta ? `\n${p.cta.label}: ${absolute(p.cta.href)}` : "",
    "\n— Dhwani OS",
  ]
    .filter((l) => l !== undefined)
    .join("\n");
  return { html, text };
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
