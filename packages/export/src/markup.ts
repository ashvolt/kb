/**
 * Small Markdown converters for trackers that do not take Markdown:
 * Jira (REST v2 wiki markup) and Azure Boards (HTML). Covers what KB pages use:
 * headings, paragraphs, nested lists, task lists, code fences, quotes, tables, rules, inline code,
 * bold, italics, links and <br>.
 */

export type Block =
  | { t: "h"; level: number; text: string }
  | { t: "p"; text: string }
  | { t: "code"; lang: string; text: string }
  | { t: "quote"; text: string }
  | { t: "list"; items: { depth: number; ordered: boolean; text: string; check?: boolean }[] }
  | { t: "table"; head: string[]; rows: string[][] }
  | { t: "hr" };

const LIST_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.trim().replace(/\\\|/g, "|"));

export function parseBlocks(md: string): Block[] {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = line.match(/^\s*(```|~~~)\s*([\w+-]*)/);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.trim().startsWith(fence[1]!)) body.push(lines[i++]!);
      i++;
      out.push({ t: "code", lang: fence[2] ?? "", text: body.join("\n") });
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h) {
      out.push({ t: "h", level: h[1]!.length, text: h[2]! });
      i++;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.push({ t: "hr" });
      i++;
      continue;
    }
    if (/^\s*>/.test(line)) {
      const q: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i]!)) q.push(lines[i++]!.replace(/^\s*>\s?/, ""));
      out.push({ t: "quote", text: q.join("\n").trim() });
      continue;
    }
    if (line.trim().startsWith("|") && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] ?? "")) {
      const head = cells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.trim().startsWith("|")) rows.push(cells(lines[i++]!));
      out.push({ t: "table", head, rows });
      continue;
    }
    if (LIST_RE.test(line)) {
      const items: { depth: number; ordered: boolean; text: string; check?: boolean }[] = [];
      const indents: number[] = [];
      while (i < lines.length && (LIST_RE.test(lines[i]!) || (/^\s{2,}\S/.test(lines[i]!) && items.length))) {
        const m = lines[i]!.match(LIST_RE);
        if (!m) {
          items[items.length - 1]!.text += ` ${lines[i]!.trim()}`; // continuation line
          i++;
          continue;
        }
        const ind = m[1]!.replace(/\t/g, "  ").length;
        while (indents.length && indents[indents.length - 1]! > ind) indents.pop();
        if (!indents.length || indents[indents.length - 1]! < ind) indents.push(ind);
        let text = m[3]!;
        let check: boolean | undefined;
        const c = text.match(/^\[([ xX])\]\s+(.*)$/);
        if (c) {
          check = c[1] !== " ";
          text = c[2]!;
        }
        items.push({ depth: indents.length, ordered: /\d/.test(m[2]!), text, check });
        i++;
      }
      out.push({ t: "list", items });
      continue;
    }
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim() &&
      !/^(#{1,6}\s|\s*```|\s*~~~|\s*>)/.test(lines[i]!) &&
      !LIST_RE.test(lines[i]!) &&
      !(lines[i]!.trim().startsWith("|") && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] ?? ""))
    )
      para.push(lines[i++]!.trim());
    out.push({ t: "p", text: para.join("\n") });
  }
  return out;
}

/** Split inline text into code spans and the rest, so code is never re-formatted. */
function inline(text: string, code: (s: string) => string, rest: (s: string) => string): string {
  return text
    .split(/(`[^`]+`)/)
    .map((part) => (/^`[^`]+`$/.test(part) ? code(part.slice(1, -1)) : rest(part)))
    .join("");
}

// ---------------------------------------------------------------------------- Jira wiki

function jiraInline(s: string): string {
  return inline(
    s,
    (c) => `{{${c.replace(/([{}])/g, "\\$1")}}}`,
    (t) => {
      const links: string[] = [];
      t = t.replace(/\[([^\]]*)\]\(([^)\s]+)\)/g, (_, label: string, url: string) => {
        links.push(`[${label.replace(/[[\]|]/g, "")}|${url}]`);
        return `\u0000${links.length - 1}\u0000`;
      });
      t = t
        .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (_, a, b) => `\u0001${a ?? b}\u0001`)
        .replace(/(^|[^\w*])\*([^*\s][^*]*)\*(?!\w)/g, "$1_$2_")
        .replace(/\u0001/g, "*")
        .replace(/<br\s*\/?>/gi, "\\\\ ")
        .replace(/\{/g, "\\{");
      return t.replace(/\u0000(\d+)\u0000/g, (_, n) => links[Number(n)]!);
    },
  );
}

export function mdToJira(md: string): string {
  const out: string[] = [];
  for (const b of parseBlocks(md)) {
    switch (b.t) {
      case "h":
        out.push(`h${b.level}. ${jiraInline(b.text)}`);
        break;
      case "p":
        out.push(b.text.split("\n").map(jiraInline).join("\n"));
        break;
      case "code":
        out.push(`{code${b.lang ? `:${b.lang}` : ""}}\n${b.text}\n{code}`);
        break;
      case "quote":
        out.push(`{quote}\n${b.text.split("\n").map(jiraInline).join("\n")}\n{quote}`);
        break;
      case "hr":
        out.push("----");
        break;
      case "list": {
        const marks: string[] = [];
        out.push(
          b.items
            .map((it) => {
              marks.length = it.depth;
              marks[it.depth - 1] = it.ordered ? "#" : "*";
              for (let d = 0; d < it.depth; d++) marks[d] ??= "*";
              const box = it.check === undefined ? "" : it.check ? "(/) " : "(x) ";
              return `${marks.join("")} ${box}${jiraInline(it.text)}`;
            })
            .join("\n"),
        );
        break;
      }
      case "table":
        out.push(
          [`||${b.head.map((c) => jiraInline(c) || " ").join("||")}||`, ...b.rows.map((r) => `|${r.map((c) => jiraInline(c) || " ").join("|")}|`)].join("\n"),
        );
        break;
    }
  }
  return out.join("\n\n");
}

// ---------------------------------------------------------------------------- HTML

export const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const esc = escHtml;

export interface HtmlOptions {
  /** Well-formed XHTML (`<br/>`, `<hr/>`), as Confluence storage format requires. */
  xhtml?: boolean;
  /** Markup for a link; `label` is already HTML. Default: `<a>` for http(s)/mailto, else the label. */
  link?: (label: string, url: string) => string;
  /** Markup for an image. Default: the alt text. */
  image?: (alt: string, url: string) => string;
  /** Markup for a fenced code block. Default: `<pre><code>`. */
  code?: (lang: string, text: string) => string;
}

const defaultLink = (label: string, url: string) => (/^(https?:|mailto:)/i.test(url) ? `<a href="${esc(url)}">${label}</a>` : label);

const emphasis = (h: string) =>
  h.replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (_, a, b) => `<strong>${a ?? b}</strong>`).replace(/(^|[^\w*])[*_]([^*_\s][^*_]*)[*_](?!\w)/g, "$1<em>$2</em>");

function inlineHtml(s: string, o: HtmlOptions): string {
  const br = o.xhtml ? "<br/>" : "<br>";
  // a note in italics that has code in it ("_TBD: run `kbx ask`._"): the code splits it, so it is taken whole
  const note = s.match(/^_([^_\s][\s\S]*[^\s\\])_$/);
  if (note && note[1]!.includes("`")) return `<em>${inlineHtml(note[1]!, o)}</em>`;
  return inline(
    s,
    (c) => `<code>${esc(c)}</code>`,
    (t) => {
      // links and images first, parked so emphasis rules never touch their URLs
      const parked: string[] = [];
      t = t.replace(/(!?)\[([^\]]*)\]\(([^)\s]+)\)/g, (_, bang: string, label: string, url: string) => {
        parked.push(bang ? (o.image ?? ((alt: string) => esc(alt)))(label, url) : (o.link ?? defaultLink)(emphasis(esc(label)), url));
        return `\u0000${parked.length - 1}\u0000`;
      });
      return emphasis(esc(t))
        .replace(/&lt;br\s*\/?&gt;/gi, br)
        .replace(/\n/g, br)
        .replace(/\u0000(\d+)\u0000/g, (_, n) => parked[Number(n)]!);
    },
  );
}

export function mdToHtml(md: string, o: HtmlOptions = {}): string {
  const out: string[] = [];
  const htmlInline = (s: string) => inlineHtml(s, o);
  for (const b of parseBlocks(md)) {
    switch (b.t) {
      case "h":
        out.push(`<h${b.level}>${htmlInline(b.text)}</h${b.level}>`);
        break;
      case "p":
        out.push(`<p>${htmlInline(b.text)}</p>`);
        break;
      case "code":
        out.push(o.code ? o.code(b.lang, b.text) : `<pre><code>${esc(b.text)}</code></pre>`);
        break;
      case "quote":
        out.push(`<blockquote>${htmlInline(b.text)}</blockquote>`);
        break;
      case "hr":
        out.push(o.xhtml ? "<hr/>" : "<hr>");
        break;
      case "list": {
        let html = "";
        const stack: string[] = [];
        for (const it of b.items) {
          const tag = it.ordered ? "ol" : "ul";
          // close deeper lists, and a same-depth list of the other kind (bullets ↔ numbers)
          while (stack.length > it.depth || (stack.length === it.depth && stack[stack.length - 1] !== tag)) html += `</li></${stack.pop()}>`;
          if (stack.length === it.depth) html += "</li>";
          while (stack.length < it.depth) {
            stack.push(tag);
            html += `<${tag}>`;
          }
          const box = it.check === undefined ? "" : it.check ? "☑ " : "☐ ";
          html += `<li>${box}${htmlInline(it.text)}`;
        }
        while (stack.length) html += `</li></${stack.pop()}>`;
        out.push(html);
        break;
      }
      case "table":
        out.push(
          `<table><thead><tr>${b.head.map((c) => `<th>${htmlInline(c)}</th>`).join("")}</tr></thead><tbody>${b.rows
            .map((r) => `<tr>${r.map((c) => `<td>${htmlInline(c)}</td>`).join("")}</tr>`)
            .join("")}</tbody></table>`,
        );
        break;
    }
  }
  return out.join("\n");
}
