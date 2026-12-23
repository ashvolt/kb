import { useEffect, useState } from "react";
import { api, type FindingsView, type ImpactView, type SignoffsView } from "../api";
import { Markdown } from "../Markdown";
import { useKb } from "../store";

/**
 * What needs a decision: open findings (exact comparisons of the code with itself) and open questions, for a
 * business reader or a developer; each can be decided or answered here, and is asked again when the code under it
 * changes. Below: the register, and the impact of a change (a file, function, API, route, table or page).
 */
export function Decisions({ view }: { view: "business" | "developer" }) {
  const { version } = useKb();
  const [d, setD] = useState<FindingsView | null>(null);
  const [err, setErr] = useState("");
  const load = () => api.register(view).then(setD, (e: Error) => setErr(e.message));
  useEffect(() => {
    load();
  }, [view, version]);
  const decide = (id: string, body: { status?: string; answer?: string }) => {
    const note = body.status && body.status !== "open" ? prompt("Why? (kept with the decision; may be empty)") : undefined;
    if (note === null) return;
    setErr("");
    api.decideFinding(id, { ...body, ...(note ? { note } : {}) }).then(load, (e: Error) => setErr(e.message));
  };
  const answer = (id: string) => {
    const v = prompt("The answer (empty takes it back)");
    if (v !== null) decide(id, { answer: v });
  };
  if (!d) return err ? <p className="error">{err}</p> : <p className="empty">Loading…</p>;
  const dev = view === "developer";
  const decided = d.findings.filter((f) => f.status !== "open");
  const answered = d.questions.filter((q) => !q.open);
  return (
    <div className="decisions">
      <h1>What needs a decision</h1>
      <p className="muted small">
        Findings compare what the code says with what it does, with no model: the button's word against the operation, what a screen sends against what
        the system requires, who sees an action against who may use it, changes with no access check. Questions are what the KB cannot settle alone.{" "}
        {dev ? <a href="#/decisions">Business view</a> : <a href="#/decisions/developer">Developer view</a>}
      </p>
      {err && <p className="error">{err}</p>}
      {d.queue.length ? (
        <table className="grid">
          <thead>
            <tr>
              <th>Item</th>
              <th>Why</th>
              <th>Affects</th>
              <th>Who decides</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {d.queue.map((q) => (
              <tr key={q.id}>
                <td>
                  {q.reopened && <b>Asked again. </b>}
                  {q.text}
                  <div className="muted small">{q.id}</div>
                </td>
                <td className="small">{q.why}</td>
                <td className="small">{q.affects.join(", ") || "-"}</td>
                <td className="small">{q.decide}</td>
                <td className="small">
                  {q.id.startsWith("FND-") ? (
                    <>
                      <button onClick={() => decide(q.id, { status: "accepted" })}>Accept</button> <button onClick={() => decide(q.id, { status: "fixed" })}>Fixed</button>{" "}
                      <button onClick={() => decide(q.id, { status: "ignored" })}>Ignore</button>
                    </>
                  ) : (
                    <button onClick={() => answer(q.id)}>Answer</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>Nothing waits for a decision.</p>
      )}

      {dev && (
        <>
          <h2>Findings</h2>
          {d.findings.map((f) => (
            <details key={f.id} className="finding">
              <summary>
                <b>{f.title}</b> <span className="muted small">{f.id} · {f.layer === "business" ? "changes a business statement" : "code only"} · {f.status}</span>
              </summary>
              <p>{f.why}</p>
              <p className="small">{f.detail}</p>
              {f.evidence.length > 0 && (
                <p className="small">
                  Evidence:{" "}
                  {[...new Set(f.evidence)].map((e) => (
                    <code key={e}>{e} </code>
                  ))}
                </p>
              )}
            </details>
          ))}
        </>
      )}

      {(decided.length > 0 || answered.length > 0) && (
        <>
          <h2>Decided</h2>
          <ul>
            {decided.map((f) => (
              <li key={f.id}>
                {f.title}: <b>{f.status}</b>
                {f.decision?.by ? ` by ${f.decision.by}` : ""}
                {f.decision?.at ? ` on ${f.decision.at}` : ""}
                {f.decision?.note ? <span className="muted"> ({f.decision.note})</span> : null} <button className="small" onClick={() => decide(f.id, { status: "open" })}>Reopen</button>
              </li>
            ))}
            {answered.map((q) => (
              <li key={q.id}>
                {q.text} <b>{q.answer?.answer}</b>
                {q.answer?.by ? ` (${q.answer.by})` : ""} <button className="small" onClick={() => decide(q.id, { answer: "" })}>Take back</button>
              </li>
            ))}
          </ul>
        </>
      )}

      <Signoffs dev={dev} />

      <Impact dev={dev} />
    </div>
  );
}

/**
 * Sign-off per layer: the business layer (its words, who may do it, what it does to the data) is signed by a business
 * analyst or product owner, the code layer by a developer. Each is asked again only when its own layer changes.
 */
function Signoffs({ dev }: { dev: boolean }) {
  const { version } = useKb();
  const [s, setS] = useState<SignoffsView | null>(null);
  const [pick, setPick] = useState("");
  const [err, setErr] = useState("");
  const load = () => api.signoffs().then(setS, (e: Error) => setErr(e.message));
  useEffect(() => {
    load();
  }, [version]);
  const layer: "business" | "code" = dev ? "code" : "business";
  const sign = (id: string, remove = false) => {
    const note = remove ? undefined : prompt("What did you check? (kept with the sign-off; may be empty)");
    if (note === null) return;
    setErr("");
    api.signoff({ id, layer, ...(note ? { note } : {}), ...(remove ? { remove } : {}) }).then(load, (e: Error) => setErr(e.message));
  };
  if (!s) return null;
  const mine = s.signoffs.filter((r) => dev || r.layer === "business");
  const fact = (x: string) => (dev ? <code>{x}</code> : x);
  return (
    <section>
      <h2>Sign-offs</h2>
      <p className="muted small">
        {dev
          ? "You sign the code layer: handlers, checks as written, data calls, files. It is asked again only when one of them changes; a handler moved down its file is not a change."
          : "You sign the business layer: the words of the actions, who may use them, what they do to the data, the statuses. It is asked again only when one of these changes, not when the code is only moved or rewritten."}
      </p>
      {err && <p className="error">{err}</p>}
      {mine.length > 0 && (
        <table className="grid">
          <thead>
            <tr>
              <th>What</th>
              {dev && <th>Layer</th>}
              <th>Signed by</th>
              <th>State</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {mine.map((r) => (
              <tr key={r.id + r.layer}>
                <td>
                  {r.title}
                  <div className="muted small">{r.id}</div>
                </td>
                {dev && <td className="small">{r.layer}</td>}
                <td className="small">
                  {r.by ?? ""} {r.at.slice(0, 10)}
                  {r.note ? <div className="muted">{r.note}</div> : null}
                </td>
                <td className="small">
                  {r.state === "signed" ? (
                    "signed"
                  ) : r.state === "gone" ? (
                    "no longer found"
                  ) : (
                    <>
                      <b>Check again.</b>
                      <ul>
                        {r.changed.added.map((x) => (
                          <li key={"a" + x}>now {fact(x)}</li>
                        ))}
                        {r.changed.removed.map((x) => (
                          <li key={"r" + x}>was {fact(x)}</li>
                        ))}
                      </ul>
                    </>
                  )}
                </td>
                <td className="small">
                  {r.layer === layer && r.state !== "signed" && <button onClick={() => sign(r.id)}>Sign again</button>}{" "}
                  {r.layer === layer && (
                    <button className="small" onClick={() => sign(r.id, true)}>
                      Take back
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (pick) sign(pick);
        }}
      >
        <select value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">Choose what to sign…</option>
          {s.signable.map((x) => (
            <option key={x.id} value={x.id}>
              {x.type === "Region" ? "part" : x.type === "Page" ? "screen" : x.type === "BusinessRule" ? "rule" : x.type === "Entity" ? "object" : x.type.toLowerCase()}: {x.title}
            </option>
          ))}
        </select>{" "}
        <button className="primary" disabled={!pick}>
          Sign the {layer === "code" ? "code" : "business"} layer
        </button>
      </form>
    </section>
  );
}

function Impact({ dev }: { dev: boolean }) {
  const [q, setQ] = useState("");
  const [r, setR] = useState<ImpactView | null>(null);
  const [err, setErr] = useState("");
  const run = (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    api.impact(q).then(setR, (x: Error) => setErr(x.message));
  };
  return (
    <section>
      <h2>Impact of a change</h2>
      <form onSubmit={run}>
        <input className="search" placeholder="A file, function, API (DELETE /api/orders/:id), route, table or page id" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: "32em" }} />{" "}
        <button className="primary">Show</button>
      </form>
      {err && <p className="error">{err}</p>}
      {r && (
        <>
          <Markdown md={dev ? r.developer : r.business} basePath="" />
          {dev && r.impact.matched.length > 0 && (
            <>
              <h3>For the pull-request description</h3>
              <pre className="small">{r.pr}</pre>
            </>
          )}
        </>
      )}
    </section>
  );
}
