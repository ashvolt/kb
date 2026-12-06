import path from "node:path";
import { getAutoBlock, type KbNode } from "@kbx/spec";
import type { RemoteRef } from "./types.js";

export type BodyMode = "full" | "summary" | "title";

export interface RenderContext {
  byPath: Map<string, KbNode>;
  byId: Map<string, KbNode>;
  /** Items already in the tracker: links to them point at the tracker. */
  refs: Map<string, RemoteRef>;
  /** Web URL of the KB folder (e.g. https://github.com/acme/shop/blob/main/kb); other KB links point there. */
  kbUrl?: string;
  mode: BodyMode;
}

/** Link to a KB node: the tracker item when it has one, else the KB page on the web, else plain text. */
export function nodeLink(id: string, ctx: RenderContext, label?: string): string {
  const n = ctx.byId.get(id);
  const text = (label ?? n?.fm.title ?? id).replace(/([[\]])/g, "\\$1");
  const ref = ctx.refs.get(id);
  if (ref) return `[${text}](${ref.url})`;
  if (n && ctx.kbUrl) return `[${text}](${ctx.kbUrl.replace(/\/$/, "")}/${n.path.split("/").map(encodeURIComponent).join("/")})`;
  return n ? `${text} (\`${id}\`)` : `\`${id}\``;
}

/** Page body for a tracker: KB-only markup removed, relative links resolved, empty sections dropped. */
export function renderBody(n: KbNode, ctx: RenderContext, footer: string[]): string {
  let body: string;
  if (ctx.mode === "title") body = "";
  else if (ctx.mode === "summary") {
    // a story's user-story narrative (kbx work narrate) reads best on its own; then the facts
    const story = getAutoBlock(n.body, "narrative");
    const summary = getAutoBlock(n.body, "summary") ?? firstSection(n.body);
    body = story ? `${story}\n\n${summary}` : summary;
  }
  else body = n.body;
  body = body
    .replace(/^# .*\n?/m, "")
    .replace(/<!-- \/?kbx:auto:[\w.-]+ -->\n?/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^_Not summarised yet[^\n]*$/gm, "")
    .replace(/(!?)\[([^\]]*)\]\(([^)\s]+)\)/g, (all, bang: string, label: string, href: string) => {
      if (/^[a-z][\w+.-]*:/i.test(href) || href.startsWith("#")) return all;
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(n.path), decodeURIComponent(href.split("#")[0]!)));
      const node = ctx.byPath.get(target);
      if (node) return nodeLink(node.fm.id, ctx, label);
      if (bang) return label; // images and assets stay in the KB
      return ctx.kbUrl ? `[${label}](${ctx.kbUrl.replace(/\/$/, "")}/${target})` : label;
    });
  const text = dropEmptySections(body).trim();
  return [text, footer.length ? `---\n${footer.join("  \n")}` : ""].filter(Boolean).join("\n\n");
}

function firstSection(body: string): string {
  const m = body.replace(/^# .*\n?/m, "").match(/^(?:## [^\n]*\n)?([\s\S]*?)(?=^## |$(?![\s\S]))/m);
  return m?.[1] ?? "";
}

function dropEmptySections(text: string): string {
  const lines = text.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i]!.match(/^(#+) /);
    if (m) {
      let j = i + 1;
      while (j < lines.length && !lines[j]!.trim()) j++;
      const next = lines[j]?.match(/^(#+) /);
      if (j >= lines.length || (next && next[1]!.length <= m[1]!.length)) continue;
    }
    out.push(lines[i]!);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n");
}
