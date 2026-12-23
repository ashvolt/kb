import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, api, type Frontmatter, type NodeDetail } from "../api";
import { Editor } from "../Editor";
import { Markdown } from "../Markdown";
import { ProcessPanel } from "./ProcessPanel";
import { ScreenPanel } from "./ScreenPanel";
import { bodyWithTitle, isHeadingsOnly, splitBody, stripTitle, takeOwnership, type Segment } from "../segments";
import { href, useKb } from "../store";
import { NodeLink, Status, TypeTag } from "../ui";

export function NodeView({ id }: { id: string }) {
  const { meta, version, changedPaths, refresh } = useKb();
  const [detail, setDetail] = useState<NodeDetail | null>(null);
  const [fm, setFm] = useState<Frontmatter | null>(null);
  const [segs, setSegs] = useState<Segment[]>([]);
  const [hadTitle, setHadTitle] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [epoch, setEpoch] = useState(0); // remounts editors after a (re)load

  const load = useCallback(async () => {
    try {
      const d = await api.node(id);
      setDetail(d);
      setFm(structuredClone(d.fm));
      const t = stripTitle(splitBody(d.body));
      setSegs(t.segs);
      setHadTitle(t.hadTitle);
      setDirty(false);
      setConflict(false);
      setError(null);
      setEpoch((e) => e + 1);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  // Someone else (discovery, git, another tab) changed this file.
  const seen = useRef(version);
  useEffect(() => {
    if (version === seen.current || !detail) return;
    seen.current = version;
    if (!changedPaths.some((p) => p === detail.path)) return;
    if (dirty) setConflict(true);
    else void load();
  }, [version, changedPaths, detail, dirty, load]);

  const save = useCallback(async () => {
    if (!detail || !fm || busy) return;
    setBusy(true);
    setError(null);
    try {
      const body = bodyWithTitle(fm.title, segs, hadTitle);
      const r = await api.save(id, fm, body, detail.rev);
      setDetail({ ...detail, fm, body, rev: r.rev });
      setDirty(false);
      void refresh();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setConflict(true);
      else setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [detail, fm, segs, hadTitle, id, busy, refresh]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (dirty) void save();
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [dirty, save]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [dirty]);

  const patch = (p: Partial<Frontmatter>) => {
    setFm((f) => (f ? { ...f, ...p } : f));
    setDirty(true);
  };

  if (error && !detail) return <p className="error">{error}</p>;
  if (!detail || !fm || !meta) return <p className="empty">Loading…</p>;

  const typeInfo = meta.types.find((t) => t.name === fm.type);
  const lastHuman = segs.map((s) => s.kind).lastIndexOf("human");

  return (
    <div className="node">
      <article className="page">
        {conflict && (
          <div className="banner warn">
            This page changed on disk while you were editing.{" "}
            <button onClick={() => void load()}>Reload (discard my edits)</button>
          </div>
        )}
        {error && <div className="banner error">{error}</div>}
        <div className="crumbs">
          <TypeTag type={fm.type} /> <a href={href("type", fm.type)}>{fm.type}</a> · <code>{fm.id}</code>
          <span className="grow" />
          {fm.type === "Diagram" && <a href={href("draw", fm.id)}>Open whiteboard</a>}
          {fm.type === "UserFlow" && ["recording", "trace", "har"].includes(String(fm.attrs?.source ?? "")) && <a href={href("report", fm.id)}>Workflow report</a>}
          <a href={href("graph", fm.id)}>Graph</a>
          <button className="primary" disabled={!dirty || busy} onClick={() => void save()} title="Ctrl+S">
            {busy ? "Saving…" : dirty ? "Save" : "Saved"}
          </button>
        </div>
        <input className="title" value={fm.title} onChange={(e) => patch({ title: e.target.value })} />

        {segs.map((s, i) =>
          s.kind === "auto" ? (
            <section key={`${epoch}-${i}`} className="auto">
              <div className="auto-head">
                <span title="Maintained by discovery. Re-running discovery updates it.">Generated · {s.name}</span>
                <button
                  className="link"
                  title="Turn this into normal text you can edit. Discovery will no longer update it."
                  onClick={() => {
                    setSegs(takeOwnership(segs, i));
                    setDirty(true);
                    setEpoch((e) => e + 1);
                  }}
                >
                  Take ownership
                </button>
              </div>
              <Markdown md={s.md} basePath={detail.path} />
            </section>
          ) : i !== lastHuman && isHeadingsOnly(s.md) ? (
            s.md.trim() && <Markdown key={`${epoch}-${i}`} md={s.md} basePath={detail.path} />
          ) : (
            <Editor
              key={`${epoch}-${i}`}
              md={s.md.trim()}
              basePath={detail.path}
              placeholder={i === lastHuman ? "Add notes…  Type / for blocks (tables, diagrams, code)" : undefined}
              onChange={(md) => {
                setSegs((cur) => cur.map((x, j) => (j === i ? { kind: "human", md } : x)));
                setDirty(true);
              }}
            />
          ),
        )}
        {fm.type === "Feature" && <ProcessPanel feature={fm.id} title={fm.title} />}
        {fm.type === "Page" && <ScreenPanel screen={fm.id} />}
      </article>
      <Properties fm={fm} detail={detail} workItem={!!typeInfo?.workItem} onPatch={patch} />
    </div>
  );
}

// ---------------------------------------------------------------- properties panel

function Properties({ fm, detail, workItem, onPatch }: { fm: Frontmatter; detail: NodeDetail; workItem: boolean; onPatch: (p: Partial<Frontmatter>) => void }) {
  const { meta, nodes } = useKb();
  const [rel, setRel] = useState("part_of");
  const [target, setTarget] = useState("");
  const labels = useMemo(() => new Map(meta!.edges.map((e) => [e.name, e])), [meta]);
  const attrs = fm.attrs ?? {};
  const setAttr = (k: string, v: unknown) => {
    const next = { ...attrs };
    if (v === "" || v === undefined) delete next[k];
    else next[k] = v;
    onPatch({ attrs: next });
  };
  const edges = Object.entries(fm.edges ?? {}).filter(([, ids]) => ids?.length);
  const incoming = new Map<string, NodeDetail["incoming"]>();
  for (const x of detail.incoming) incoming.set(x.rel, [...(incoming.get(x.rel) ?? []), x]);
  const otherAttrs = Object.entries(attrs).filter(([k]) => !["state", "assignee", "points", "priority"].includes(k));

  const addEdge = () => {
    const id = target.trim();
    if (!id || id === fm.id) return;
    const cur = fm.edges?.[rel] ?? [];
    if (!cur.includes(id)) onPatch({ edges: { ...fm.edges, [rel]: [...cur, id].sort() } });
    setTarget("");
  };

  return (
    <aside className="props">
      <h4>Properties</h4>
      <label>
        Status
        <select value={fm.status} onChange={(e) => onPatch({ status: e.target.value })}>
          {meta!.statuses.map((s) => <option key={s}>{s}</option>)}
        </select>
      </label>
      <div className="kv"><Status status={fm.status} /> <span className="muted">confidence {Math.round((fm.confidence ?? 0) * 100)}% · {fm.origin}</span></div>
      <label>
        Owner
        <input value={fm.owner ?? ""} placeholder="team or person" onChange={(e) => onPatch({ owner: e.target.value || undefined })} />
      </label>
      <label>
        Tags
        <input
          defaultValue={fm.tags.join(", ")}
          placeholder="comma separated"
          onBlur={(e) => onPatch({ tags: e.target.value.split(",").map((t) => t.trim()).filter(Boolean) })}
        />
      </label>

      {workItem && (
        <>
          <h4>Work item</h4>
          <label>
            State
            <select value={(attrs.state as string) ?? "backlog"} onChange={(e) => setAttr("state", e.target.value)}>
              {meta!.workItemStates.map((s) => <option key={s}>{s}</option>)}
            </select>
          </label>
          <label>
            Assignee
            <input value={(attrs.assignee as string) ?? ""} onChange={(e) => setAttr("assignee", e.target.value)} />
          </label>
          <label>
            Priority
            <select value={(attrs.priority as string) ?? ""} onChange={(e) => setAttr("priority", e.target.value)}>
              <option value="">—</option>
              {["highest", "high", "medium", "low", "lowest"].map((p) => <option key={p}>{p}</option>)}
            </select>
          </label>
          <label>
            Points
            <input type="number" min={0} value={(attrs.points as number) ?? ""} onChange={(e) => setAttr("points", e.target.value === "" ? "" : Number(e.target.value))} />
          </label>
        </>
      )}

      {otherAttrs.length > 0 && (
        <>
          <h4 title={fm.origin === "human" ? undefined : `Maintained by ${fm.origin}; re-running discovery would overwrite edits.`}>
            Attributes{fm.origin === "human" ? "" : " · generated"}
          </h4>
          {otherAttrs.map(([k, v]) => (
            <label key={k}>
              {k}
              {fm.origin === "human" && (typeof v === "string" || typeof v === "number") ? (
                <input value={String(v)} onChange={(e) => setAttr(k, typeof v === "number" && e.target.value !== "" ? Number(e.target.value) : e.target.value)} />
              ) : (
                <code className="value">{JSON.stringify(v)}</code>
              )}
            </label>
          ))}
        </>
      )}

      <h4>Links</h4>
      {edges.map(([r, ids]) => (
        <div key={r} className="edge-group">
          <div className="muted">{labels.get(r)?.out ?? r}</div>
          {ids!.map((t) => (
            <div key={t} className="edge">
              <NodeLink id={t} />
              <button
                className="x"
                title="Remove link"
                onClick={() => {
                  const next = { ...fm.edges, [r]: ids!.filter((x) => x !== t) };
                  if (!next[r]!.length) delete next[r];
                  onPatch({ edges: next });
                }}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      ))}
      <div className="add-edge">
        <select value={rel} onChange={(e) => setRel(e.target.value)}>
          {meta!.edges.map((e) => <option key={e.name} value={e.name}>{e.out}</option>)}
        </select>
        <input list="kbx-node-ids" placeholder="page id…" value={target} onChange={(e) => setTarget(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addEdge()} />
        <datalist id="kbx-node-ids">
          {nodes.map((n) => <option key={n.id} value={n.id}>{n.title}</option>)}
        </datalist>
        <button onClick={addEdge}>Add</button>
      </div>

      {incoming.size > 0 && (
        <>
          <h4>Referenced by</h4>
          {[...incoming].map(([r, xs]) => (
            <div key={r} className="edge-group">
              <div className="muted">{labels.get(r)?.in ?? r}</div>
              {xs.map((x) => <div key={x.id} className="edge"><NodeLink id={x.id} /></div>)}
            </div>
          ))}
        </>
      )}

      {(fm.evidence?.code.length || fm.evidence?.runtime.length || fm.evidence?.sources.length) ? (
        <>
          <h4>Evidence</h4>
          {(["code", "runtime", "sources"] as const).flatMap((k) => fm.evidence[k].map((e) => <div key={k + e} className="evidence"><span className="muted">{k}</span> <code>{e}</code></div>))}
        </>
      ) : null}

      {fm.external && Object.keys(fm.external).length > 0 && (
        <>
          <h4>External</h4>
          {Object.entries(fm.external).map(([k, v]) => <div key={k} className="kv"><span className="muted">{k}</span> <code>{v}</code></div>)}
        </>
      )}
      <div className="muted small">{detail.path}{fm.updated ? ` · updated ${fm.updated}` : ""}</div>
    </aside>
  );
}
