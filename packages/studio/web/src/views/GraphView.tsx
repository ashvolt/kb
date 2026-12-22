import { useEffect, useMemo, useRef, useState } from "react";
import cytoscape from "cytoscape";
import { api } from "../api";
import { SET_LABELS, go, useKb } from "../store";

const SET_COLORS: Record<string, string> = {
  business: "#7c3aed",
  functional: "#2563eb",
  "ux-api": "#0891b2",
  architecture: "#059669",
  quality: "#ca8a04",
  ops: "#ea580c",
  delivery: "#db2777",
  provenance: "#64748b",
};

/** What shows a feature working (the Business lens); a capability takes its least shown feature's. */
export const COVERAGE_COLORS: Record<string, { color: string; label: string }> = {
  "test-passed": { color: "#16a34a", label: "tested" },
  recorded: { color: "#2563eb", label: "recorded" },
  walked: { color: "#94a3b8", label: "walked only" },
  "test-failed": { color: "#dc2626", label: "test failing" },
  none: { color: "#f59e0b", label: "no runs" },
};

/** Knowledge graph explorer. With a focus id, shows that page's neighbourhood (depth selectable). */
export default function GraphView({ focus }: { focus?: string }) {
  const { meta, version } = useKb();
  const box = useRef<HTMLDivElement>(null);
  const [graph, setGraph] = useState<Awaited<ReturnType<typeof api.graph>> | null>(null);
  const [depth, setDepth] = useState(2);
  const [hidden, setHidden] = useState<Set<string>>(new Set(["provenance"]));
  const [colour, setColour] = useState<"set" | "coverage">("set");

  useEffect(() => {
    api.graph().then(setGraph);
  }, [version]);

  const setOf = useMemo(() => new Map((meta?.types ?? []).map((t) => [t.name, t.set])), [meta]);

  useEffect(() => {
    if (!graph || !box.current) return;
    let nodes = graph.nodes.filter((n) => !hidden.has(setOf.get(n.type) ?? ""));
    let ids = new Set(nodes.map((n) => n.id));
    if (focus && ids.has(focus)) {
      const keep = new Set([focus]);
      let frontier = [focus];
      for (let d = 0; d < depth; d++) {
        const next: string[] = [];
        for (const e of graph.edges) {
          if (!ids.has(e.source) || !ids.has(e.target)) continue;
          for (const [a, b] of [[e.source, e.target], [e.target, e.source]] as const)
            if (frontier.includes(a) && !keep.has(b)) keep.add(b), next.push(b);
        }
        frontier = next;
      }
      nodes = nodes.filter((n) => keep.has(n.id));
      ids = keep;
    }
    const dark = matchMedia("(prefers-color-scheme: dark)").matches;
    const cy = cytoscape({
      container: box.current,
      elements: [
        ...nodes.map((n) => {
          // by coverage: features and capabilities by what shows them working; everything else stays quiet
          const cov = colour === "coverage" ? (n.coverage ? COVERAGE_COLORS[n.coverage]?.color : dark ? "#3f3f46" : "#e4e4e7") : undefined;
          return { data: { id: n.id, label: n.title, type: n.type, color: cov ?? SET_COLORS[setOf.get(n.type) ?? ""] ?? "#888", focus: n.id === focus ? 1 : 0, faded: ["stale", "deprecated"].includes(n.status) ? 1 : 0, big: colour === "coverage" && n.coverage ? 1 : 0 } };
        }),
        ...graph.edges.filter((e) => ids.has(e.source) && ids.has(e.target)).map((e, i) => ({ data: { id: `e${i}`, source: e.source, target: e.target, label: e.rel.replace(/_/g, " ") } })),
      ],
      style: [
        { selector: "node", style: { "background-color": "data(color)", label: "data(label)", "font-size": 9, color: dark ? "#ddd" : "#222", "text-valign": "bottom", "text-margin-y": 3, width: 14, height: 14, "text-wrap": "ellipsis", "text-max-width": "120px" } },
        { selector: "node[focus = 1]", style: { width: 26, height: 26, "border-width": 3, "border-color": dark ? "#fff" : "#000", "font-weight": "bold" } },
        { selector: "node[faded = 1]", style: { opacity: 0.4 } },
        { selector: "node[big = 1]", style: { width: 20, height: 20 } },
        { selector: "edge", style: { width: 1, "line-color": dark ? "#555" : "#ccc", "target-arrow-color": dark ? "#555" : "#ccc", "target-arrow-shape": "triangle", "curve-style": "bezier", "arrow-scale": 0.7 } },
        { selector: "edge:selected, node:selected", style: { "line-color": "#f59e0b", "target-arrow-color": "#f59e0b", label: "data(label)", "font-size": 8, color: dark ? "#ddd" : "#222" } },
      ],
      layout: { name: "cose", animate: false, nodeRepulsion: () => 8000, idealEdgeLength: () => 60, padding: 20 } as cytoscape.LayoutOptions,
      wheelSensitivity: 0.3,
    });
    cy.on("tap", "node", (e) => go("graph", e.target.id()));
    cy.on("dbltap", "node", (e) => go("node", e.target.id()));
    return () => cy.destroy();
  }, [graph, focus, depth, hidden, setOf, colour]);

  return (
    <div className="page full graph-page">
      <header className="row">
        <h1>Graph</h1>
        {focus && (
          <>
            <span className="muted">around</span> <a href={`#/node/${encodeURIComponent(focus)}`}>{graph?.nodes.find((n) => n.id === focus)?.title ?? focus}</a>
            <label className="inline">
              depth
              <select value={depth} onChange={(e) => setDepth(Number(e.target.value))}>
                {[1, 2, 3, 4].map((d) => <option key={d}>{d}</option>)}
              </select>
            </label>
            <button onClick={() => go("graph")}>Show all</button>
          </>
        )}
        <span className="grow" />
        <label className="inline">
          colour by
          <select value={colour} onChange={(e) => setColour(e.target.value as "set" | "coverage")}>
            <option value="set">kind of page</option>
            <option value="coverage">what shows it working</option>
          </select>
        </label>
        {colour === "coverage" &&
          Object.values(COVERAGE_COLORS).map((c) => (
            <span key={c.label} className="inline legend">
              <span className="dot" style={{ background: c.color }} /> {c.label}
            </span>
          ))}
        {Object.entries(SET_COLORS).map(([set, color]) => (
          <label key={set} className="inline legend">
            <input
              type="checkbox"
              checked={!hidden.has(set)}
              onChange={() => {
                const h = new Set(hidden);
                h.has(set) ? h.delete(set) : h.add(set);
                setHidden(h);
              }}
            />
            <span className="dot" style={{ background: color }} /> {SET_LABELS[set]}
          </label>
        ))}
      </header>
      <p className="muted small">Click a node to centre on it, double-click to open it.</p>
      <div className="graph" ref={box} />
    </div>
  );
}
