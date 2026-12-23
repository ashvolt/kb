import { useEffect, useState } from "react";
import { api, type ProcessBox, type ProcessView } from "../api";
import { Markdown } from "../Markdown";
import { useKb } from "../store";

const STATE: Record<ProcessBox["state"], string> = {
  code: "found in the code, not seen yet",
  seen: "seen in recordings",
  test: "seen in tests",
  confirmed: "confirmed by a person",
  edited: "edited by a person",
  stale: "its page is gone or retired",
};

/**
 * A feature's business process, and what people change in it: rename a box, hide one, add a step after one,
 * confirm one is right. Kept in kb/_process/<feature>.json and used on every redraw. The paths nobody recorded
 * yet each have the command that records them.
 */
export function ProcessPanel({ feature, title }: { feature: string; title: string }) {
  const { version, meta } = useKb();
  const [p, setP] = useState<ProcessView | null>(null);
  const [none, setNone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    api.process(feature).then(
      (x) => (setP(x), setNone(null)),
      (e: Error) => setNone(e.message),
    );
  }, [feature, version]);
  if (none) return null;
  if (!p) return null;
  const write = meta?.mode === "local" || !!meta?.user;
  const run = async (op: string, box: string, label?: string) => {
    setBusy(true);
    setErr(null);
    try {
      setP(await api.editProcess(feature, op, box, label));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const rename = (b: ProcessBox) => {
    const v = prompt(`New name for “${b.label.replace(/<[^>]+>/g, " ")}” (empty: back to the drawn one)`, p.edits.rename?.[b.id] ?? "");
    if (v !== null) void run("rename", b.id, v);
  };
  const addAfter = (b: ProcessBox) => {
    const v = prompt("The step to add after it, in business words (\"Emails the customer\")");
    if (v) void run("add", b.id, v);
  };
  const record = async (path: string) => {
    const cmd = `kbx watch "${title}: ${path.replace(/"/g, "'")}"`;
    await navigator.clipboard.writeText(cmd).catch(() => undefined);
    setCopied(path);
    setTimeout(() => setCopied(null), 2000);
  };
  const hidden = p.edits.hide ?? [];
  const boxes = p.model.boxes.filter((b) => b.kind !== "start");
  return (
    <section className="process-panel">
      <h2>Business process</h2>
      <p className="muted small">
        Drawn from the code and marked by what recordings and tests showed: {p.model.coverage.seen} of {p.model.coverage.steps} steps seen in {p.model.coverage.runs} run(s). Your changes are kept in <code>kb/_process/{feature}.json</code> and used every time it is drawn.
      </p>
      <Markdown md={"```mermaid\n" + p.mermaid + "\n```"} basePath="" />
      {p.model.unseen.length > 0 && (
        <>
          <h3>Not seen yet: record these next</h3>
          <ul className="unseen">
            {p.model.unseen.map((u) => (
              <li key={u.box}>
                {u.path}{" "}
                <button className="small" onClick={() => void record(u.path)} title="Copy the command that records it; run it in the terminal">
                  {copied === u.path ? "Copied: run it in the terminal" : "Record this path"}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <details>
        <summary>Change the diagram ({boxes.length} boxes)</summary>
        {err && <p className="error">{err}</p>}
        <table className="grid">
          <thead>
            <tr>
              <th>Step</th>
              <th>Lane</th>
              <th>Shows</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {boxes.map((b) => (
              <tr key={b.id}>
                <td>
                  {b.label.replace(/<br\/>.*$/, "").replace(/<[^>]+>/g, "")}
                  {b.fresh && <span className="muted small"> (new)</span>}
                </td>
                <td className="muted">{b.lane ?? ""}</td>
                <td className="muted small">
                  {STATE[b.state]}
                  {b.confirmed ? ` (${[b.confirmed.by, b.confirmed.at].filter(Boolean).join(", ")})` : ""}
                </td>
                <td className="actions">
                  {write && (
                    <>
                      <button className="small" disabled={busy} onClick={() => rename(b)}>Rename</button>
                      {b.confirmed ? (
                        <button className="small" disabled={busy} onClick={() => void run("unconfirm", b.id)}>Unconfirm</button>
                      ) : (
                        <button className="small" disabled={busy} onClick={() => void run("confirm", b.id)} title="It is right: you know it happens this way">Confirm</button>
                      )}
                      <button className="small" disabled={busy} onClick={() => addAfter(b)}>Add after</button>
                      {b.id.startsWith("U_") ? (
                        <button className="small" disabled={busy} onClick={() => void run("remove", b.id)}>Remove</button>
                      ) : (
                        <button className="small" disabled={busy} onClick={() => void run("hide", b.id)} title="Leave it out of the diagram">Hide</button>
                      )}
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {hidden.length > 0 && (
          <p className="small">
            Hidden:{" "}
            {hidden.map((h) => (
              <button key={h} className="small" disabled={busy || !write} onClick={() => void run("show", h)} title="Show it again">
                {h}
              </button>
            ))}
          </p>
        )}
      </details>
    </section>
  );
}
