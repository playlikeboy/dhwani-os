/**
 * Restricted Markdown → safe HTML, used for emails and announcements.
 * Supported: # / ## / ### headings, paragraphs, - / * / 1. lists, **bold**, *italic*,
 * [links](https://…), `> !` important-notice blocks, and line breaks.
 * Everything else is escaped. No raw HTML ever passes through.
 */
const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function safeUrl(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" || u.protocol === "mailto:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export type MdStyles = { link?: string; notice?: string; h1?: string; h2?: string; h3?: string; p?: string; li?: string };

function inline(text: string, st: MdStyles): string {
  // Links first (on raw text), escaping everything else.
  const parts: string[] = [];
  const re = /\[([^\]]{1,200})\]\(([^)\s]{1,500})\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    parts.push(fmt(esc(text.slice(last, m.index))));
    const href = safeUrl(m[2]!);
    parts.push(href ? `<a href="${esc(href)}" style="${st.link ?? ""}">${fmt(esc(m[1]!))}</a>` : fmt(esc(m[0])));
    last = m.index + m[0].length;
  }
  parts.push(fmt(esc(text.slice(last))));
  return parts.join("");
}
const fmt = (s: string) => s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>");

export function renderMarkdown(src: string, st: MdStyles = {}): string {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let para: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let notice: string[] = [];
  const flushPara = () => {
    if (para.length) out.push(`<p style="${st.p ?? ""}">${para.map((l) => inline(l, st)).join("<br/>")}</p>`);
    para = [];
  };
  const flushList = () => {
    if (list) {
      const tag = list.ordered ? "ol" : "ul";
      out.push(`<${tag}>${list.items.map((i) => `<li style="${st.li ?? ""}">${inline(i, st)}</li>`).join("")}</${tag}>`);
    }
    list = null;
  };
  const flushNotice = () => {
    if (notice.length) out.push(`<div style="${st.notice ?? ""}">${notice.map((l) => inline(l, st)).join("<br/>")}</div>`);
    notice = [];
  };
  const flushAll = () => {
    flushPara();
    flushList();
    flushNotice();
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    let m: RegExpMatchArray | null;
    if (!line.trim()) {
      flushAll();
    } else if ((m = line.match(/^>\s?!?\s?(.*)$/))) {
      flushPara();
      flushList();
      notice.push(m[1] ?? "");
    } else if ((m = line.match(/^(#{1,3})\s+(.+)$/))) {
      flushAll();
      const lvl = m[1]!.length as 1 | 2 | 3;
      out.push(`<h${lvl} style="${st[`h${lvl}` as const] ?? ""}">${inline(m[2]!, st)}</h${lvl}>`);
    } else if ((m = line.match(/^\s*(?:[-*]|(\d+)\.)\s+(.+)$/))) {
      flushPara();
      flushNotice();
      const ordered = Boolean(m[1]);
      if (!list || list.ordered !== ordered) {
        flushList();
        list = { ordered, items: [] };
      }
      list.items.push(m[2]!);
    } else {
      flushList();
      flushNotice();
      para.push(line);
    }
  }
  flushAll();
  return out.join("\n");
}

/** Plain-text version for email multipart / previews. */
export function markdownToText(src: string): string {
  return src
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|\s)\*([^*]+)\*/g, "$1$2")
    .replace(/^#{1,3}\s+/gm, "")
    .replace(/^>\s?!?\s?/gm, "! ");
}
