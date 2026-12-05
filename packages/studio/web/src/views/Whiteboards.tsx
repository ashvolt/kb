import { useEffect, useRef, useState } from "react";
import { Excalidraw, exportToSvg, serializeAsJSON } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { api } from "../api";
import { href, useKb } from "../store";
import { NodeTable } from "../ui";

// Fonts are bundled with the studio (see vite.config.ts); never fetch them from a CDN.
(window as unknown as { EXCALIDRAW_ASSET_PATH: string }).EXCALIDRAW_ASSET_PATH = "/excalidraw/";

const drawingPath = (id: string) => `diagrams/${id}.excalidraw`;
const svgPath = (id: string) => `diagrams/${id}.svg`;

/**
 * Whiteboards are `Diagram` pages. The drawing lives in `_assets/diagrams/<id>.excalidraw`
 * (plain JSON, diffable) with an SVG export next to it, which the page embeds so the
 * diagram also shows in composed docs, Git hosts and Confluence exports.
 */
export default function Whiteboards({ id, onNew }: { id?: string; onNew: () => void }) {
  const { nodes } = useKb();
  if (id) return <Board key={id} id={id} />;
  const list = nodes.filter((n) => n.type === "Diagram");
  return (
    <div className="page wide">
      <header className="row">
        <h1>Whiteboards</h1>
        <span className="grow" />
        <button className="primary" onClick={onNew}>+ New whiteboard</button>
      </header>
      <p className="muted">Freeform diagrams: context maps, architecture sketches, workshop boards. Each one is a Diagram page you can link to features, services and decisions.</p>
      <NodeTable nodes={list.map((n) => ({ ...n }))} columns={["title", "status", "summary"]} />
      <p className="muted small">Open one from the list; use “Open whiteboard” on a Diagram page to draw.</p>
    </div>
  );
}

function Board({ id }: { id: string }) {
  const { byId, refresh } = useKb();
  const node = byId.get(id);
  const [initial, setInitial] = useState<{ elements: unknown[]; appState?: Record<string, unknown>; files?: Record<string, unknown> } | null | undefined>(undefined);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const exApi = useRef<ExcalidrawImperativeAPI | null>(null);
  const loadedVersion = useRef<number | null>(null);

  useEffect(() => {
    api.asset(drawingPath(id)).then((txt) => {
      try {
        setInitial(txt ? JSON.parse(txt) : null);
      } catch {
        setInitial(null);
        setMsg("The saved drawing could not be read; starting empty.");
      }
    });
  }, [id]);

  const save = async () => {
    const ex = exApi.current;
    if (!ex) return;
    setBusy(true);
    setMsg(null);
    try {
      const elements = ex.getSceneElements();
      const appState = ex.getAppState();
      const files = ex.getFiles();
      await api.putAsset(drawingPath(id), serializeAsJSON(elements, appState, files, "local"));
      const svg = await exportToSvg({ elements, appState: { ...appState, exportBackground: true, exportWithDarkMode: false }, files });
      await api.putAsset(svgPath(id), svg.outerHTML);
      await linkFromPage(id, node?.title ?? id);
      loadedVersion.current = elements.reduce((s, e) => s + e.version, 0);
      setDirty(false);
      setMsg("Saved.");
      void refresh();
    } catch (e) {
      setMsg(`Save failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void save();
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  if (initial === undefined) return <p className="empty">Loading…</p>;
  const dark = matchMedia("(prefers-color-scheme: dark)").matches;

  return (
    <div className="page full draw-page">
      <header className="row">
        <h1>{node?.title ?? id}</h1>
        <a href={href("node", id)}>Page</a>
        <span className="grow" />
        {msg && <span className="muted">{msg}</span>}
        <button className="primary" disabled={busy || !dirty} onClick={() => void save()} title="Ctrl+S">
          {busy ? "Saving…" : dirty ? "Save" : "Saved"}
        </button>
      </header>
      <div className="excalidraw-host">
        <Excalidraw
          excalidrawAPI={(a) => (exApi.current = a)}
          theme={dark ? "dark" : "light"}
          initialData={initial ? { elements: initial.elements as never, appState: { ...(initial.appState ?? {}), collaborators: new Map() } as never, files: (initial.files ?? {}) as never } : undefined}
          onChange={(elements) => {
            // Excalidraw fires onChange on load and on cursor moves; only scene version changes count.
            const v = elements.reduce((s, e) => s + e.version, 0);
            if (loadedVersion.current === null) loadedVersion.current = v;
            else if (v !== loadedVersion.current) setDirty(true);
          }}
        />
      </div>
    </div>
  );
}

/** Make the Diagram page embed the SVG once, so the drawing shows wherever the page is read. */
async function linkFromPage(id: string, title: string) {
  const d = await api.node(id);
  const rel = `${"../".repeat(d.path.split("/").length - 1)}_assets/${svgPath(id)}`;
  const file = `_assets/${drawingPath(id)}`;
  const hasImage = d.body.includes(`_assets/${svgPath(id)}`);
  if (hasImage && d.fm.attrs.file === file) return;
  const body = hasImage ? d.body : insertBeforeNotes(d.body, `![${title.replace(/[[\]]/g, "")}](${rel})`);
  await api.save(id, { ...d.fm, attrs: { ...d.fm.attrs, file } }, body, d.rev);
}

function insertBeforeNotes(body: string, md: string): string {
  const i = body.search(/^## Notes\s*$/m);
  if (i < 0) return body.trimEnd() + "\n\n" + md + "\n";
  return body.slice(0, i) + md + "\n\n" + body.slice(i);
}
