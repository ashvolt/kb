import { useEffect, useMemo, useState } from "react";
import { api, type CrAction, type CrDetail, type CrListItem, type CrNodeChange, type CrWorkItem, type FlowResult } from "../api";
import { go, href, useKb } from "../store";
import { NodeLink, Status, TypeTag } from "../ui";

/**
 * Change requests (spec-first): open a CR, edit pages on its branch, submit for review,
 * approve (which plans the work), follow the work, accept.
 */
export function Changes({ id }: { id?: string }) {
  const { meta } = useKb();
  if (!meta) return null;
  if (!meta.flow) return <p className="empty">Change requests need a git repository: start the studio with <code>kbx studio</code> inside one.</p>;
  return id ? <CrView key={id} id={id} canWrite={meta.flowWrite} /> : <CrList canWrite={meta.flowWrite} />;
}

const STEPS = ["Open", "Edit pages", "Submit", "Approve", "Build", "Accept"] as const;

function stepOf(cr: { status: string; state: string; changes: number }, submitted: boolean): number {
  if (cr.status === "verified") return 6;
  if (cr.status === "approved") return cr.state === "done" ? 5 : 4;
  if (submitted) return 3;
  return cr.changes ? 2 : 1;
}

function Steps({ at }: { at: number }) {
  return (
    <ol className="steps">
      {STEPS.map((s, i) => (
        <li key={s} className={i < at ? "done" : i === at ? "now" : ""}>
          {s}
        </li>
      ))}
    </ol>
  );
}

function ResultBanner({ r, error }: { r: FlowResult | null; error: string | null }) {
  if (error) return <div className="banner error">{error}</div>;
  if (!r) return null;
  return (
    <div className="banner ok">
      {r.message}
      {r.url && (
        <>
          {" "}
          <ReviewLink url={r.url} />
        </>
      )}
      {!!r.details?.length && (
        <ul>
          {r.details.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Pull request on a host, or (plain git) a review file on disk, which a browser cannot open. */
function ReviewLink({ url }: { url: string }) {
  if (/^https?:\/\//.test(url))
    return (
      <a href={url} target="_blank" rel="noreferrer">
        Open the review ↗
      </a>
    );
  return (
    <span className="muted small" title={url}>
      review file: <code>{url.split(/[\\/]/).slice(-3).join("/")}</code>
    </span>
  );
}

// ---------------------------------------------------------------------------- list

function CrList({ canWrite }: { canWrite: boolean }) {
  const { version, refresh } = useKb();
  const [crs, setCrs] = useState<CrListItem[] | null>(null);
  const [status, setStatus] = useState<{ branch: string; host: string } | null>(null);
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<FlowResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.crs().then((r) => setCrs(r.crs), (e) => setError((e as Error).message));
    api.flowStatus().then(setStatus, () => undefined);
  }, [version]);

  const run = async (fn: () => Promise<FlowResult>) => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const r = await fn();
      setResult(r);
      await refresh();
      return r;
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const open = crs?.filter((c) => c.status !== "verified" && c.status !== "deprecated") ?? [];
  const closed = crs?.filter((c) => !open.includes(c)) ?? [];

  return (
    <div className="page wide">
      <header className="row">
        <h1>Change requests</h1>
        {status && (
          <span className="muted">
            on <code>{status.branch}</code> · {status.host}
          </span>
        )}
        <span className="grow" />
        {canWrite && (
          <button disabled={busy} onClick={() => void run(() => api.flowSync())} title="Merged pull requests mark their work done">
            ⟳ Sync with reviews
          </button>
        )}
      </header>
      <p className="muted">
        Every change starts in the knowledge base: open a change request, edit the pages it needs on its branch, submit it for review. Approval plans the
        epic, stories and tasks.
      </p>
      <ResultBanner r={result} error={error} />

      {canWrite && (
        <form
          className="new-cr"
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim()) return;
            void run(() => api.openCr(title.trim(), summary.trim() || undefined)).then((r) => {
              if (r?.id) go("changes", r.id);
            });
          }}
        >
          <input placeholder="New change request, e.g. “Export orders as CSV”" value={title} onChange={(e) => setTitle(e.target.value)} />
          {title && <textarea placeholder="Why? Who asked? (optional)" value={summary} onChange={(e) => setSummary(e.target.value)} rows={2} />}
          <button className="primary" disabled={busy || !title.trim()}>
            Open
          </button>
        </form>
      )}

      {crs === null ? (
        <p className="empty">Loading…</p>
      ) : (
        <>
          <CrTable crs={open} empty="No open change requests." />
          {closed.length > 0 && (
            <>
              <h2>Done</h2>
              <CrTable crs={closed} empty="" />
            </>
          )}
        </>
      )}
    </div>
  );
}

function Progress({ work }: { work: Record<string, number> }) {
  const total = Object.values(work).reduce((s, n) => s + n, 0);
  if (!total) return <span className="muted">—</span>;
  const done = (work.done ?? 0) + (work.cancelled ?? 0);
  return (
    <span className="progress" title={Object.entries(work).map(([k, v]) => `${k}: ${v}`).join(", ")}>
      <span className="bar">
        <span style={{ width: `${(100 * done) / total}%` }} />
      </span>
      {done}/{total} stories
    </span>
  );
}

function CrTable({ crs, empty }: { crs: CrListItem[]; empty: string }) {
  if (!crs.length) return empty ? <p className="empty">{empty}</p> : null;
  return (
    <table className="grid">
      <thead>
        <tr>
          <th>Change</th>
          <th>Status</th>
          <th>Work</th>
          <th>Branch</th>
          <th>Spec changes</th>
        </tr>
      </thead>
      <tbody>
        {crs.map((c) => (
          <tr key={c.id}>
            <td>
              <a href={href("changes", c.id)}>{c.title}</a>
            </td>
            <td>
              <Status status={c.status} /> <span className="pill">{c.state}</span>
            </td>
            <td>
              <Progress work={c.work} />
            </td>
            <td>
              <code className="muted">{c.branch}</code>
            </td>
            <td className="muted">{c.changes || "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ---------------------------------------------------------------------------- detail

const ACTION_LABEL: Record<CrAction, string> = {
  switch: "Switch to its branch",
  submit: "Submit for review",
  approve: "Approve",
  plan: "Re-plan",
  accept: "Accept",
};

const ACTION_HELP: Record<CrAction, string> = {
  switch: "Edits belong to the branch you are on. Switch to edit this change.",
  submit: "Marks the changed pages proposed and opens (or updates) the review.",
  approve: "Approves the proposed pages and plans the epic, stories and tasks.",
  plan: "Plans again from the approved spec; board moves and edits are kept.",
  accept: "The work is done: verified pages become the new truth.",
};

function CrView({ id, canWrite }: { id: string; canWrite: boolean }) {
  const { version, refresh, meta } = useKb();
  const [cr, setCr] = useState<CrDetail | null>(null);
  const [reviews, setReviews] = useState(false);
  const [by, setBy] = useState(meta?.user ?? "");
  const [busy, setBusy] = useState<CrAction | null>(null);
  const [result, setResult] = useState<FlowResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.cr(id).then(setCr, (e) => setError((e as Error).message));
  }, [id, version]);
  useEffect(() => {
    api.flowStatus().then((s) => setReviews(s.reviews), () => undefined);
  }, []);

  const act = async (a: CrAction) => {
    setBusy(a);
    setError(null);
    setResult(null);
    try {
      setResult(await api.crAction(id, a, a === "approve" && !reviews && by.trim() ? { by: [by.trim()] } : {}));
      setCr(await api.cr(id));
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  if (!cr) return error ? <div className="page"><div className="banner error">{error}</div></div> : <p className="empty">Loading…</p>;
  const onBranch = cr.branch === cr.currentBranch;
  const at = stepOf({ ...cr, changes: cr.changes.length }, cr.reviewedVersion !== null);

  return (
    <div className="page wide">
      <header>
        <div className="row">
          <a href={href("changes")} className="muted">
            ← Change requests
          </a>
        </div>
        <div className="row">
          <h1>{cr.title}</h1>
          <Status status={cr.status} />
          <span className="pill">{cr.state}</span>
          <span className="grow" />
          <a href={href("node", cr.id)} className="muted">
            CR page
          </a>
          {cr.pr && <ReviewLink url={cr.pr} />}
        </div>
        <div className="row muted small">
          {cr.branch && (
            <span>
              branch <code>{cr.branch}</code>
              {cr.base && (
                <>
                  {" "}
                  from <code>{cr.base}</code>
                </>
              )}
            </span>
          )}
          {cr.requestedBy && <span>· requested by {cr.requestedBy}</span>}
          {cr.approvedBy?.length ? <span>· approved by {cr.approvedBy.join(", ")} {cr.approvedAt && `on ${cr.approvedAt}`}</span> : null}
          {cr.acceptedBy && <span>· accepted by {cr.acceptedBy}</span>}
        </div>
      </header>

      <Steps at={at} />

      {cr.status === "proposed" && cr.branch && !onBranch && (
        <div className="banner warn">
          This change lives on <code>{cr.branch}</code>; you are on <code>{cr.currentBranch}</code>. Switch to its branch to edit its pages: edits always
          belong to the branch you are on.
        </div>
      )}
      {cr.reviewedVersion === false && <div className="banner warn">The spec changed after it was submitted. Submit again so reviewers see the final version.</div>}
      <ResultBanner r={result} error={error} />

      {canWrite && cr.actions.length > 0 && (
        <div className="cr-actions">
          {cr.actions.map((a) => (
            <div key={a} className="cr-action">
              {a === "approve" && !reviews && (
                <input value={by} onChange={(e) => setBy(e.target.value)} placeholder="Approved by" title="Who approves (plain git has no review records)" />
              )}
              <button className={a === cr.actions[0] ? "primary" : ""} disabled={!!busy || (a === "approve" && !reviews && !by.trim())} onClick={() => void act(a)}>
                {busy === a ? "…" : a === "approve" && reviews ? "Record approvals from the review" : ACTION_LABEL[a]}
              </button>
              <span className="muted small">{ACTION_HELP[a]}</span>
            </div>
          ))}
        </div>
      )}
      {!canWrite && <p className="muted small">Read-only: change-request actions run only in the studio's local mode.</p>}

      <h2>
        Spec changes <span className="count">{cr.changes.length}</span>
      </h2>
      {cr.changes.length === 0 ? (
        <p className="empty">
          No spec changes yet. {onBranch ? "Edit pages (or add new ones) now: they belong to this change." : "Switch to the branch, then edit pages."}
        </p>
      ) : (
        cr.changes.map((c) => <ChangeCard key={c.id} c={c} />)
      )}

      <h2>Work</h2>
      <WorkTree items={cr.work} />
      {cr.warnings.map((w) => (
        <div key={w} className="banner warn">
          {w}
        </div>
      ))}
    </div>
  );
}

const KIND_ICON: Record<CrNodeChange["kind"], string> = { added: "＋", removed: "－", modified: "✎" };

function ChangeCard({ c }: { c: CrNodeChange }) {
  const [open, setOpen] = useState(c.kind !== "modified" || c.sections.filter((s) => !s.generated).length <= 2);
  const human = c.sections.filter((s) => !s.generated);
  return (
    <section className={`change k-${c.kind}`}>
      <div className="row">
        <span className="kind" title={c.kind}>
          {KIND_ICON[c.kind]}
        </span>
        <TypeTag type={c.type} />
        {c.kind === "removed" ? <s>{c.title}</s> : <NodeLink id={c.id} />}
        {c.status.after && <Status status={c.status.after} />}
        <span className="grow" />
        {(c.fields.length > 0 || human.length > 0) && (
          <button className="link" onClick={() => setOpen(!open)}>
            {open ? "hide diff" : "show diff"}
          </button>
        )}
      </div>
      <ul className="summary">
        {c.summary.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
      {open && (
        <div className="diff">
          {c.fields.length > 0 && (
            <table className="grid fields">
              <tbody>
                {c.fields.map((f) => (
                  <tr key={f.path}>
                    <td>
                      <code>{f.path}</code>
                    </td>
                    <td>
                      {f.added || f.removed ? (
                        <>
                          {f.added?.map((x) => (
                            <span key={x} className="add">
                              + {x}{" "}
                            </span>
                          ))}
                          {f.removed?.map((x) => (
                            <span key={x} className="del">
                              − {x}{" "}
                            </span>
                          ))}
                        </>
                      ) : (
                        <>
                          {f.before !== undefined && <span className="del">{show(f.before)}</span>} → {f.after !== undefined && <span className="add">{show(f.after)}</span>}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {human.map((s) => (
            <div key={s.heading} className="section-diff">
              <div className="muted small">§ {s.heading || "(top)"}</div>
              <LineDiff before={s.before ?? ""} after={s.after ?? ""} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

const show = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v));

/** Line diff (LCS); sections are short, so quadratic is fine. */
export function diffLines(a: string[], b: string[]): { op: " " | "+" | "-"; text: string }[] {
  const n = a.length;
  const m = b.length;
  const L = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i]![j] = a[i] === b[j] ? L[i + 1]![j + 1]! + 1 : Math.max(L[i + 1]![j]!, L[i]![j + 1]!);
  const out: { op: " " | "+" | "-"; text: string }[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ op: " ", text: a[i]! });
      i++;
      j++;
    } else if (L[i + 1]![j]! >= L[i]![j + 1]!) out.push({ op: "-", text: a[i++]! });
    else out.push({ op: "+", text: b[j++]! });
  }
  while (i < n) out.push({ op: "-", text: a[i++]! });
  while (j < m) out.push({ op: "+", text: b[j++]! });
  return out;
}

function LineDiff({ before, after }: { before: string; after: string }) {
  const lines = useMemo(() => {
    // markers and editor hints are not content
    const split = (s: string) => (s ? s.split("\n").filter((l) => !/^\s*<!--.*-->\s*$/.test(l)) : []);
    return diffLines(split(before), split(after));
  }, [before, after]);
  return (
    <pre className="line-diff">
      {lines.map((l, i) => (
        <div key={i} className={l.op === "+" ? "add" : l.op === "-" ? "del" : "same"}>
          <span className="op">{l.op}</span>
          {l.text || " "}
        </div>
      ))}
    </pre>
  );
}

function WorkTree({ items }: { items: CrWorkItem[] }) {
  if (!items.length) return <p className="empty">Nothing to build yet: approval plans the work from the spec changes.</p>;
  const preview = items.some((w) => !w.planned);
  const children = new Map<string, CrWorkItem[]>();
  const ids = new Set(items.map((w) => w.id));
  for (const w of items) if (w.parent && ids.has(w.parent)) children.set(w.parent, [...(children.get(w.parent) ?? []), w]);
  const roots = items.filter((w) => !w.parent || !ids.has(w.parent));
  const Item = ({ w }: { w: CrWorkItem }) => (
    <li>
      <TypeTag type={w.type} /> {w.planned ? <a href={href("node", w.id)}>{w.title}</a> : <span>{w.title}</span>}
      {w.kind && <span className="pill">{w.kind}</span>}
      {w.state && <span className={`pill st-${w.state}`}>{w.state}</span>}
      {children.has(w.id) && (
        <ul>
          {children.get(w.id)!.map((c) => (
            <Item key={c.id} w={c} />
          ))}
        </ul>
      )}
    </li>
  );
  return (
    <>
      {preview && <p className="muted small">Preview: this is what approval will plan. Nothing is created until then.</p>}
      <ul className="work-tree">
        {roots.map((w) => (
          <Item key={w.id} w={w} />
        ))}
      </ul>
      {!preview && (
        <p className="muted small">
          Move cards on the <a href={href("board")}>board</a>, or build with <code>kbx work start</code> / <code>kbx agent run</code>.
        </p>
      )}
    </>
  );
}
