import { useEffect, useState } from "react";
import { api, type LayoutInfo, type NodeDocItem, type ReportSummary } from "./api";
import { SET_LABELS, go, href, useKb, useRoute } from "./store";

const REVIEW_STATUSES = new Set(["changed", "stale", "needs-review", "proposed"]);
/** The book and its capability pages head the Read section; the other documents are grouped under it. */
const BOOK = new Set(["book", "capability"]);
/** The two grounds' books (business-*, developer-*): the same shared rows, one document per reader. */
const GROUNDS = [
  { key: "business", title: "Business book", what: "For stakeholders, product owners and business analysts: no code, routes or commands" },
  { key: "developer", title: "Developer book", what: "The same rows with where each is in the code" },
] as const;
/** In the order of the book (B0-B12, D0-D13). */
const GROUND_ORDER = ["start", "product", "catalogue", "run", "system", "access", "objects", "words", "feature", "screens", "asked-built", "findings", "changes", "impact", "tests", "reference", "health", "quality", "decisions"];
const groundRank = (name: string) => {
  const i = GROUND_ORDER.indexOf(name.replace(/^(business|developer)-/, ""));
  return i < 0 ? GROUND_ORDER.length : i;
};
const groundOf = (name: string) => GROUNDS.find((x) => name.startsWith(`${x.key}-`))?.key;
const REPORTS = [
  { name: "sla", title: "Speed", what: "Slow API calls and screens, failures, likely causes and a fix (kbx sla)" },
  { name: "debt", title: "Technical debt", what: "Packages, large files, circular imports, copied code, untested workflows (kbx debt)" },
  { name: "security", title: "Security", what: "Signs of risk; where they are is shown only on the machine that ran kbx security" },
];

export function Sidebar({ onNew }: { onNew: () => void }) {
  const { meta, nodes, issues, version } = useKb();
  const route = useRoute();
  const [docs, setDocs] = useState<{ name: string; title: string; each?: string }[]>([]);
  const [nodeDocs, setNodeDocs] = useState<NodeDocItem[]>([]);
  const [layouts, setLayouts] = useState<LayoutInfo[]>([]);
  const [reports, setReports] = useState<ReportSummary[]>([]);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});

  useEffect(() => {
    api.docs().then((r) => {
      setDocs(r.templates.filter((t) => t.name !== "index"));
      setNodeDocs(r.nodeDocs ?? []);
    });
    api.layouts().then((r) => setLayouts(r.layouts), () => setLayouts([]));
    api.reports().then((r) => setReports(r.reports), () => setReports([]));
  }, [version]);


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

  const other = (d: { name: string }) => !BOOK.has(d.name) && !groundOf(d.name);
  const docsOpen = open.documents ?? (route[0] === "doc" && docs.some((d) => other(d) && (d.name === route[1] || nodeDocs.some((x) => x.template === d.name && x.name === route[1]))));
  const docEntry = (d: { name: string; title: string; each?: string }) => {
    if (!d.each)
      return (
        <a key={d.name} className={cls(`doc/${d.name}`) + (BOOK.has(d.name) ? "" : " sub")} href={href("doc", d.name)}>
          {d.title}
        </a>
      );
    // one document per node (a BRD per capability, a page per CR): a group listing them
    const items = nodeDocs.filter((x) => x.template === d.name);
    const key = `doc:${d.name}`;
    const isOpen = open[key] ?? (route[0] === "doc" && items.some((x) => x.name === route[1]));
    return (
      <div key={d.name}>
        <button className={"nav group" + (BOOK.has(d.name) ? "" : " sub")} onClick={() => setOpen({ ...open, [key]: !isOpen })} title={`One per ${d.each}`}>
          <span className="caret">{isOpen ? "▾" : "▸"}</span> {d.name === "capability" ? "Capabilities" : d.title} {d.name !== "capability" && <span className="muted small">per {d.each}</span>}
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
  };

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

      <h4>Read</h4>
      <a className={cls("")} href={href()}>Home</a>
      {docs.some((d) => d.name === "book") && (
        <a className={cls("doc/book")} href={href("doc", "book")} title="The whole application in one narrative, with the data in its appendix">
          The book
        </a>
      )}
      {docs.filter((d) => d.name === "capability").map(docEntry)}
      {GROUNDS.map((gr) => {
        const mine = docs.filter((d) => groundOf(d.name) === gr.key).sort((a, b) => groundRank(a.name) - groundRank(b.name));
        if (!mine.length) return null;
        const key = `ground:${gr.key}`;
        const isOpen = open[key] ?? (route[0] === "doc" && (mine.some((d) => d.name === route[1]) || nodeDocs.some((x) => groundOf(x.template) === gr.key && x.name === route[1])));
        return (
          <div key={gr.key}>
            <button className="nav group" onClick={() => setOpen({ ...open, [key]: !isOpen })} title={gr.what}>
              <span className="caret">{isOpen ? "▾" : "▸"}</span> {gr.title}
              <span className="count">{mine.filter((d) => !d.each).length}</span>
            </button>
            {isOpen && mine.map(docEntry)}
          </div>
        );
      })}
      <button className="nav group" onClick={() => setOpen({ ...open, documents: !docsOpen })}>
        <span className="caret">{docsOpen ? "▾" : "▸"}</span> Documents
        <span className="count">{docs.filter(other).length}</span>
      </button>
      {docsOpen && docs.filter(other).map(docEntry)}
      {/* one link per tree the KB uses (in kb.yaml layouts, or already written): the tree view shows its folders and pages itself */}
      {layouts.filter((l) => l.inKb || l.written).map((l) => (
        <a key={l.name} className={route[0] === "tree" && route[1] === l.name ? "nav active" : "nav"} href={href("tree", l.name)} title={`kb/${l.dir}${l.inKb ? "" : " (not in kb.yaml layouts: kbx docs does not write it yet)"}`}>
          {l.name.toUpperCase()} tree {!l.inKb && <span className="count">not in kb.yaml</span>}
        </a>
      ))}

      <h4>Reports</h4>
      {REPORTS.map((r) => {
        const o = reports.find((x) => x.name === r.name);
        const urgent = o ? (o.counts.critical ?? 0) + (o.counts.high ?? 0) : 0;
        return (
          <a key={r.name} className={cls(`reports/${r.name}`)} href={href("reports", r.name)} title={r.what}>
            {r.title} {o && !o.exists && <span className="muted small">not run</span>}
            {urgent > 0 && <span className="count warn" title="critical and high">{urgent}</span>}
          </a>
        );
      })}

      <h4>Explore</h4>
      <a className={cls("graph")} href={href("graph")} title="Every page and link; features and capabilities coloured by what shows them working">Graph</a>
      <a className={cls("business")} href={href("business")} title="Capabilities, features and the runs that show them">Business</a>
      <a className={cls("technical")} href={href("technical")} title="Services and modules, and what each holds">Technical</a>
      <a className={cls("runtime")} href={href("runtime")} title="Test runs, recorded sessions and autopilot walks">Runtime</a>
      <a className={cls("decisions")} href={href("decisions")} title="Findings, open questions and the impact of a change">Decisions</a>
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

      <h4>Work</h4>
      <a className={cls("review")} href={href("review")}>
        Review queue {review > 0 && <span className="count warn">{review}</span>}
      </a>
      <a className={cls("board")} href={href("board")}>Board</a>
      {meta?.flow && (
        <a className={route[0] === "changes" ? "nav active" : "nav"} href={href("changes")}>
          Change requests {openCrs > 0 && <span className="count">{openCrs}</span>}
        </a>
      )}
      {meta?.interview && (
        <a className={cls("interview")} href={href("interview")}>
          Interview
        </a>
      )}
      <a className={cls("draw")} href={href("draw")}>Whiteboards</a>

      {issues.length > 0 && (
        <details className="issues">
          <summary>{issues.length} file issue(s)</summary>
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
