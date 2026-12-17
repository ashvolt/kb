import { useEffect, useState } from "react";
import { api, type LayoutFile, type LayoutInfo, type NodeDocItem } from "./api";
import { SET_LABELS, go, href, useKb, useRoute } from "./store";

const REVIEW_STATUSES = new Set(["changed", "stale", "needs-review", "proposed"]);

export function Sidebar({ onNew }: { onNew: () => void }) {
  const { meta, nodes, issues, version } = useKb();
  const route = useRoute();
  const [docs, setDocs] = useState<{ name: string; title: string; each?: string }[]>([]);
  const [nodeDocs, setNodeDocs] = useState<NodeDocItem[]>([]);
  const [treeFiles, setTreeFiles] = useState<Record<string, LayoutFile[]>>({});
  const [layouts, setLayouts] = useState<LayoutInfo[]>([]);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});

  useEffect(() => {
    api.docs().then((r) => {
      setDocs(r.templates.filter((t) => t.name !== "index"));
      setNodeDocs(r.nodeDocs ?? []);
    });
    api.layouts().then((r) => setLayouts(r.layouts), () => setLayouts([]));
  }, [version]);

  // the folders of a documentation tree, loaded when it is opened in the sidebar (again after a KB change)
  const openTrees = layouts.filter((l) => open[`tree:${l.name}`] ?? (route[0] === "tree" && route[1] === l.name)).map((l) => l.name);
  useEffect(() => {
    for (const name of openTrees)
      void api.layoutFiles(name).then(
        (r) => setTreeFiles((t) => ({ ...t, [name]: r.files })),
        () => setTreeFiles((t) => ({ ...t, [name]: [] })),
      );
  }, [openTrees.join(","), version]);

  const counts = new Map<string, number>();
  for (const n of nodes) counts.set(n.type, (counts.get(n.type) ?? 0) + 1);
  const review = nodes.filter((n) => REVIEW_STATUSES.has(n.status)).length;
  const openCrs = nodes.filter((n) => n.type === "CR" && (n.status === "proposed" || n.status === "approved")).length;
  const here = route.join("/");
  const cls = (r: string) => (here === r ? "nav active" : "nav");

  const sets = new Map<string, { name: string; count: number }[]>();
  for (const t of meta?.types ?? []) {
    const c = counts.get(t.name) ?? 0;
    if (!c && t.name !== "Diagram") continue;
    // parts (interactions, forms) are shown inside their page, not listed
    if (t.part) continue;
    if (!sets.has(t.set)) sets.set(t.set, []);
    sets.get(t.set)!.push({ name: t.name, count: c });
  }

  return (
    <nav className="sidebar">
      <a className="brand" href={href()}>
        <span className="logo">◆</span>
        <span>{meta?.manifest?.product ?? "Knowledge base"}</span>
        {meta?.manifest?.view && <span className="pill">{meta.manifest.view}</span>}
      </a>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim()) go("search", q.trim());
        }}
      >
        <input className="search" placeholder="Search…  (Enter)" value={q} onChange={(e) => setQ(e.target.value)} />
      </form>
      <button className="primary block" onClick={onNew}>
        + New page
      </button>

      <a className={cls("")} href={href()}>🏠 Home</a>
      <a className={cls("board")} href={href("board")}>🗂️ Board</a>
      <a className={cls("graph")} href={href("graph")}>🕸️ Graph</a>
      <a className={cls("draw")} href={href("draw")}>✏️ Whiteboards</a>
      {meta?.flow && (
        <a className={route[0] === "changes" ? "nav active" : "nav"} href={href("changes")}>
          🔀 Change requests {openCrs > 0 && <span className="count">{openCrs}</span>}
        </a>
      )}
      {meta?.interview && (
        <a className={cls("interview")} href={href("interview")}>
          🗣️ Interview
        </a>
      )}
      <a className={cls("review")} href={href("review")}>
        👀 Review queue {review > 0 && <span className="count warn">{review}</span>}
      </a>

      <h4>Documents</h4>
      {docs.map((d) => {
        if (!d.each)
          return (
            <a key={d.name} className={cls(`doc/${d.name}`)} href={href("doc", d.name)}>
              📄 {d.title}
            </a>
          );
        // one document per node (a BRD per capability, a page per CR): a group listing them
        const items = nodeDocs.filter((x) => x.template === d.name);
        const key = `doc:${d.name}`;
        const isOpen = open[key] ?? (route[0] === "doc" && items.some((x) => x.name === route[1]));
        return (
          <div key={d.name}>
            <button className="nav group" onClick={() => setOpen({ ...open, [key]: !isOpen })} title={`One per ${d.each}`}>
              <span className="caret">{isOpen ? "▾" : "▸"}</span> 📄 {d.title} <span className="muted small">per {d.each}</span>
              <span className="count">{items.length}</span>
            </button>
            {isOpen &&
              (items.length ? (
                items.map((x) => (
                  <a key={x.name} className={cls(`doc/${x.name}`) + " sub"} href={href("doc", x.name)} title={x.id}>
                    {x.title}
                  </a>
                ))
              ) : (
                <span className="nav sub muted">No {d.each} pages yet</span>
              ))}
          </div>
        );
      })}

      {layouts.length > 0 && <h4>Documentation trees</h4>}
      {layouts.map((l) => {
        const key = `tree:${l.name}`;
        const isOpen = open[key] ?? (route[0] === "tree" && route[1] === l.name);
        const files = treeFiles[l.name];
        // the top folders (01-Business, 02-Product…) and the folder open in the tree view
        const current = route[0] === "tree" && route[1] === l.name ? route[2] ?? "README.md" : "";
        const top = (files ?? []).filter((f) => /^[^/]+\/README\.md$/.test(f.path));
        const inner = (files ?? []).filter((f) => {
          const m = /^([^/]+)\/([^/]+)\/README\.md$/.exec(f.path);
          return m && current.startsWith(`${m[1]}/`);
        });
        return (
          <div key={l.name}>
            <div className="nav-row">
              <button className="nav group" onClick={() => setOpen({ ...open, [key]: !isOpen })}>
                <span className="caret">{isOpen ? "▾" : "▸"}</span>
              </button>
              <a className={current === "README.md" ? "nav active grow" : "nav grow"} href={href("tree", l.name)} title={`kb/${l.dir}${l.inKb ? "" : " (not in kb.yaml layouts: kbx docs does not write it yet)"}`}>
                🗂️ {l.name.toUpperCase()} {!l.inKb && <span className="count">not in kb.yaml</span>}
              </a>
            </div>
            {isOpen &&
              top.map((f) => (
                <div key={f.path}>
                  <a className={(current === f.path ? "nav active" : "nav") + " sub"} href={href("tree", l.name, f.path)} title={f.path}>
                    {f.path.split("/")[0]!.replace(/-/g, " ")}
                  </a>
                  {inner
                    .filter((x) => x.path.startsWith(f.path.split("/")[0]! + "/"))
                    .map((x) => (
                      <a key={x.path} className={(current === x.path ? "nav active" : "nav") + " sub2"} href={href("tree", l.name, x.path)}>
                        {x.path.split("/")[1]!.replace(/-/g, " ")}
                      </a>
                    ))}
                </div>
              ))}
          </div>
        );
      })}

      <h4>Browse</h4>
      {[...sets].map(([set, types]) => {
        const isOpen = open[set] ?? (route[0] === "type" && types.some((t) => t.name === route[1]));
        return (
          <div key={set}>
            <button className="nav group" onClick={() => setOpen({ ...open, [set]: !isOpen })}>
              <span className="caret">{isOpen ? "▾" : "▸"}</span> {SET_LABELS[set] ?? set}
              <span className="count">{types.reduce((s, t) => s + t.count, 0)}</span>
            </button>
            {isOpen &&
              types.map((t) => (
                <a key={t.name} className={cls(`type/${t.name}`) + " sub"} href={href("type", t.name)}>
                  {t.name} <span className="count">{t.count}</span>
                </a>
              ))}
          </div>
        );
      })}

      {issues.length > 0 && (
        <details className="issues">
          <summary>⚠️ {issues.length} file issue(s)</summary>
          {issues.map((i) => (
            <div key={i.path + i.message}>
              <code>{i.path}</code>: {i.message}
            </div>
          ))}
        </details>
      )}
      <div className="foot">
        {meta?.mode === "team" ? "team server" : "local"} {meta?.user ? `· ${meta.user}` : ""} · spec {meta?.manifest?.spec ?? "?"}
      </div>
    </nav>
  );
}
