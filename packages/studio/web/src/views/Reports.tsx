import { useEffect, useMemo, useState } from "react";
import { api, type ReportData, type ReportFinding } from "../api";
import { useKb } from "../store";
import { Download } from "../Download";

const LEVELS = ["critical", "high", "medium", "low"];
const STATUSES = ["open", "accepted", "fixed", "ignored"];

const WHAT: Record<string, string> = {
  sla: "From the recordings: slow API calls and screens, failures, the likely causes and a fix. Levels follow the targets in kbx.config.json (sla) or an NFR page.",
  debt: "From the code: packages (old, unsupported, unused, two versions), large and often changed files, circular imports, copied code, notes left in the code, workflows no test covers.",
  security: "From the code, the package files and the lockfile: secrets (place only, never the value), install scripts, look-alike package names, obfuscated code, endpoints with no access check, and the scanner results you imported. Not an antivirus.",
};

/** One report: its findings by level, and what people decided about them (kept in kb/_reports/decisions.json). */
export function Reports({ name }: { name: string }) {
  const { version } = useKb();
  const [r, setR] = useState<ReportData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [show, setShow] = useState<"open" | "all">("open");
  const [level, setLevel] = useState<string>("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  // which findings are open stays across decisions (a decision re-sorts the list)
  const [opened, setOpened] = useState<Set<string>>(new Set());

  useEffect(() => {
    setR(null);
    setSelected(new Set());
    api.findings(name).then(setR, (e: Error) => setError(e.message));
  }, [name, version]);

  const list = useMemo(() => {
    const fs = (r?.findings ?? []).filter((f) => (show === "all" || (f.seen !== false && f.status !== "fixed" && f.status !== "ignored")) && (!level || f.level === level));
    return fs.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || a.title.localeCompare(b.title));
  }, [r, show, level]);

  const decide = async (ids: string[], change: { status?: string; level?: string | null; note?: string }) => {
    setBusy(true);
    setError(null);
    try {
      setR(await api.decide(name, ids, change));
      setSelected(new Set());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (error && !r) return <p className="empty error">{error}</p>;
  if (!r) return <p className="empty">Loading…</p>;
  const total = LEVELS.reduce((n, l) => n + (r.counts[l] ?? 0), 0);

  return (
    <article className="page report-page">
      <header className="row">
        <h1>{r.title}</h1>
        {r.generatedAt && <span className="muted small">run {r.generatedAt.slice(0, 16).replace("T", " ")}</span>}
        {r.exists && (name === "sla" || name === "debt") && (
          <>
            <span className="grow" />
            <Download kind={name} what="this report" />
          </>
        )}
      </header>
      <p className="muted">{WHAT[name]}</p>
      {!r.exists ? (
        <p className="empty">
          No {r.title.toLowerCase()} report yet. Run <code>{r.command}</code>, then open this page again.
        </p>
      ) : (
        <>
          <div className="levels">
            {LEVELS.map((l) => (
              <button key={l} className={`level lv-${l}${level === l ? " active" : ""}`} onClick={() => setLevel(level === l ? "" : l)} title={`show only ${l}`}>
                <b>{r.counts[l] ?? 0}</b> {l}
              </button>
            ))}
            <span className="muted small">{total} open. Each report has its own scale; a level you set is kept.</span>
          </div>
          {r.note && <p className="note">{r.note}</p>}
          {r.source === "shared" && <p className="note">This is the report someone shared into the KB (kbx security --share): everyone who can read the KB can read it.</p>}
          {r.findings.length > 0 && (
            <div className="row toolbar">
              <label className="inline">
                <input type="radio" checked={show === "open"} onChange={() => setShow("open")} /> open
              </label>
              <label className="inline">
                <input type="radio" checked={show === "all"} onChange={() => setShow("all")} /> all, with fixed and ignored
              </label>
              <span className="grow" />
              {selected.size > 0 && (
                <>
                  <span className="muted small">{selected.size} selected:</span>
                  {STATUSES.map((s) => (
                    <button key={s} disabled={busy} onClick={() => decide([...selected], { status: s })}>
                      {s}
                    </button>
                  ))}
                </>
              )}
            </div>
          )}
          {error && <p className="error">{error}</p>}
          {list.length === 0 && r.findings.length > 0 && <p className="empty">Nothing {show === "open" ? "open" : ""} at this level.</p>}
          <div className="findings">
            {list.map((f) => (
              <FindingRow
                key={f.id}
                f={f}
                busy={busy}
                open={opened.has(f.id)}
                onToggle={(on) => setOpened((o) => {
                  if (o.has(f.id) === on) return o;
                  const s = new Set(o);
                  on ? s.add(f.id) : s.delete(f.id);
                  return s;
                })}
                checked={selected.has(f.id)}
                onCheck={(on) => {
                  const s = new Set(selected);
                  on ? s.add(f.id) : s.delete(f.id);
                  setSelected(s);
                }}
                decide={(change) => decide([f.id], change)}
              />
            ))}
          </div>
        </>
      )}
    </article>
  );
}

function FindingRow({ f, busy, open, onToggle, checked, onCheck, decide }: { f: ReportFinding; busy: boolean; open: boolean; onToggle: (on: boolean) => void; checked: boolean; onCheck: (on: boolean) => void; decide: (c: { status?: string; level?: string | null; note?: string }) => void }) {
  const [note, setNote] = useState(f.note ?? "");
  const where = [...(f.where ?? []), ...(f.file ? [`${f.file}${f.line ? `:${f.line}` : ""}`] : [])];
  const changed = f.measured && f.measured !== f.level;
  return (
    <details className={`finding lv-${f.level}${f.status && f.status !== "open" ? " settled" : ""}`} open={open} onToggle={(e) => onToggle(e.currentTarget.open)}>
      <summary>
        <input type="checkbox" checked={checked} onClick={(e) => e.stopPropagation()} onChange={(e) => onCheck(e.target.checked)} />
        <span className={`pill lv-${f.level}`}>{f.level}</span>
        <span className="title">{f.title}</span>
        {f.status && f.status !== "open" && <span className="pill">{f.status}</span>}
        {f.seen === false && <span className="pill" title="Not found in the latest run">gone</span>}
        <code className="muted small">{f.id}</code>
      </summary>
      <div className="finding-body">
        {f.why && <p>{f.why}</p>}
        {f.causes && f.causes.length > 0 && (
          <>
            <b>Likely causes</b>
            <ul>{f.causes.map((c) => <li key={c}>{c}</li>)}</ul>
          </>
        )}
        {f.fix && (
          <p>
            <b>Suggested fix:</b> {f.fix}
          </p>
        )}
        {where.length > 0 && (
          <p>
            <b>Where:</b> {where.map((w) => <code key={w}>{w}</code>).reduce<React.ReactNode[]>((a, x, i) => (i ? [...a, ", ", x] : [x]), [])}
          </p>
        )}
        {f.workflows && f.workflows.length > 0 && (
          <p>
            <b>Workflows:</b> {f.workflows.map((w) => (w.id ? <a key={w.title} href={`#/node/${encodeURIComponent(w.id)}`}>{w.title}</a> : <span key={w.title}>{w.title}</span>)).reduce<React.ReactNode[]>((a, x, i) => (i ? [...a, ", ", x] : [x]), [])}
          </p>
        )}
        {f.effort && <p className="muted small">Effort: {f.effort}</p>}
        <div className="row decide">
          <label className="inline">
            Status
            <select disabled={busy} value={f.status ?? "open"} onChange={(e) => decide({ status: e.target.value })}>
              {STATUSES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </label>
          <label className="inline">
            Level
            <select disabled={busy} value={changed ? f.level : "measured"} onChange={(e) => decide({ level: e.target.value === "measured" ? null : e.target.value })}>
              <option value="measured">as measured{f.measured ? ` (${f.measured})` : ""}</option>
              {LEVELS.map((l) => <option key={l}>{l}</option>)}
            </select>
          </label>
          <input className="grow" placeholder="Note (why it is accepted, who fixes it…)" value={note} onChange={(e) => setNote(e.target.value)} />
          <button disabled={busy || note === (f.note ?? "")} onClick={() => decide({ note })}>
            Save note
          </button>
        </div>
      </div>
    </details>
  );
}
