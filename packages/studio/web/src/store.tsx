import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, onKbChange, type Meta, type NodeSummary } from "./api";

interface Kb {
  meta: Meta | null;
  nodes: NodeSummary[];
  byId: Map<string, NodeSummary>;
  byPath: Map<string, NodeSummary>;
  issues: { path: string; message: string }[];
  /** Bumped whenever the KB changes on disk; views refetch on change. */
  version: number;
  changedPaths: string[];
  refresh: () => Promise<void>;
}

const Ctx = createContext<Kb | null>(null);

export function KbProvider({ children }: { children: ReactNode }) {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [nodes, setNodes] = useState<NodeSummary[]>([]);
  const [issues, setIssues] = useState<Kb["issues"]>([]);
  const [version, setVersion] = useState(0);
  const [changedPaths, setChanged] = useState<string[]>([]);

  const refresh = useCallback(async () => {
    const r = await api.nodes();
    setNodes(r.nodes);
    setIssues(r.issues);
  }, []);

  useEffect(() => {
    api.meta().then(setMeta);
    refresh();
    return onKbChange((paths) => {
      setChanged(paths);
      refresh().then(() => setVersion((v) => v + 1));
    });
  }, [refresh]);

  const value = useMemo<Kb>(
    () => ({
      meta,
      nodes,
      byId: new Map(nodes.map((n) => [n.id, n])),
      byPath: new Map(nodes.map((n) => [n.path, n])),
      issues,
      version,
      changedPaths,
      refresh,
    }),
    [meta, nodes, issues, version, changedPaths, refresh],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useKb(): Kb {
  const v = useContext(Ctx);
  if (!v) throw new Error("useKb outside KbProvider");
  return v;
}

// ---------------------------------------------------------------- routing (hash based)

export function useRoute(): string[] {
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent).filter(Boolean);
}

export const go = (...parts: string[]) => {
  location.hash = "/" + parts.map(encodeURIComponent).join("/");
};
export const href = (...parts: string[]) => "#/" + parts.map(encodeURIComponent).join("/");

export const STATUS_ICON: Record<string, string> = {
  proposed: "💡",
  approved: "👍",
  draft: "📝",
  "needs-review": "👀",
  verified: "✅",
  changed: "🔄",
  stale: "🕸️",
  deprecated: "⛔",
};

export const SET_LABELS: Record<string, string> = {
  business: "Business",
  functional: "Functional",
  "ux-api": "UX & API",
  architecture: "Architecture",
  quality: "Quality",
  ops: "Operations",
  delivery: "Delivery",
  provenance: "Sources",
};
