import { useEffect, useMemo, useRef } from "react";
import { Marked } from "marked";
import { useKb, go } from "./store";
import { assetUrl, resolve } from "./assets";
import { zoomable } from "./zoom";

/** Path of the file being rendered; marked renders synchronously, so a module variable is safe. */
let currentBase = "";

const marked = new Marked({ gfm: true, breaks: false });
marked.use({
  renderer: {
    code({ text, lang }) {
      if (lang === "mermaid") return `<div class="mermaid" data-src="${encodeURIComponent(text)}"><p class="diagram-wait">Drawing the diagram…</p></div>`;
      return false;
    },
    image({ href, title, text }) {
      const t = title ? ` title="${escapeHtml(title)}"` : "";
      return `<img src="${escapeHtml(assetUrl(currentBase, href))}" alt="${escapeHtml(text)}"${t} loading="lazy">`;
    },
    html({ text }) {
      // Hide kbx markers and other HTML comments; drop raw HTML except <br> and <details>/<summary>.
      if (/^\s*<!--/.test(text)) return "";
      if (/^\s*<br\s*\/?>\s*$/i.test(text)) return "<br>";
      if (/^\s*<\/?(details|summary)\b/i.test(text)) return text;
      return escapeHtml(text);
    },
  },
});

let mermaidReady: Promise<typeof import("mermaid").default> | undefined;
function loadMermaid() {
  mermaidReady ??= import("mermaid").then((m) => {
    const dark = matchMedia("(prefers-color-scheme: dark)").matches;
    m.default.initialize({ startOnLoad: false, theme: dark ? "dark" : "default", securityLevel: "strict", flowchart: { htmlLabels: true } });
    return m.default;
  });
  return mermaidReady;
}

let seq = 0;

/**
 * Read-only Markdown view. Relative links to KB files open the node inside the studio.
 * `basePath` is the KB-relative path of the file the markdown came from (for resolving links).
 */
export function Markdown({ md, basePath }: { md: string; basePath: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const { byPath } = useKb();
  const html = useMemo(() => {
    currentBase = basePath;
    return marked.parse(md) as string;
  }, [md, basePath]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const blocks = [...el.querySelectorAll<HTMLDivElement>("div.mermaid[data-src]")];
    if (!blocks.length) return;
    let cancelled = false;
    loadMermaid().then(async (mermaid) => {
      for (const b of blocks) {
        if (cancelled) return;
        const src = decodeURIComponent(b.dataset.src!);
        try {
          const { svg } = await mermaid.render(`mmd-${++seq}`, src);
          if (cancelled) return;
          zoomable(b, svg, src);
        } catch (e) {
          b.innerHTML = `<pre class="diagram-error">Diagram error: ${escapeHtml((e as Error).message)}</pre>`;
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [html]);

  const onClick = (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest("a");
    const raw = a?.getAttribute("href");
    if (!a || !raw || /^[a-z]+:|^#/i.test(raw)) return;
    e.preventDefault();
    const target = resolve(basePath, raw.split("#")[0]!);
    const node = byPath.get(target);
    if (node) return go("node", node.id);
    const doc = target.match(/^_docs\/(.+)\.md$/);
    if (doc) return go("doc", doc[1]!);
    if (target === "index.md") return go();
    // a page of a documentation tree (kb/_sdlc/…): open it in the tree view
    const tree = target.match(/^_(?!docs\/|assets\/)([a-z0-9][a-z0-9-]*)\/(.+\.md)$/i);
    if (tree) return go("tree", tree[1]!, tree[2]!);
  };

  return <div ref={ref} className="md" onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />;
}


function escapeHtml(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}
