import { useEffect, useState } from "react";
import { api, type ReportCall, type ReportStep, type WorkflowReport } from "../api";
import { go, href, useKb } from "../store";
import { Download } from "../Download";

type View = "business" | "developer";

const clock = (ms?: number) => (ms === undefined ? "" : `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`);
const took = (ms?: number) => (ms === undefined ? "" : ms < 1000 ? `${Math.round(ms)} ms` : `${Math.round(ms / 100) / 10} s`);
const clip = (s: string, n = 300) => (s.length > n ? `${s.slice(0, n)}…` : s);
const list = (xs: string[]) => [...new Set(xs)].join(", ");
const KIND = { session: "Recorded by a person", autopilot: "Walked by the autopilot", test: "Journey test run" };

function Switch<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <span className="switch" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} className={v === value ? "on" : ""} aria-pressed={v === value} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </span>
  );
}

/** What the app did after a step, for a business reader: changes, messages, data. No paths, no codes. */
function Outcome({ s }: { s: ReportStep }) {
  if (!s.effects.length && !s.shows.length && !s.calls.some((c) => !c.routine)) return null;
  const about = (way: ReportCall["way"]) => list(s.calls.filter((c) => !c.failed && !c.routine && c.way === way).map((c) => c.about));
  const failed = list(s.calls.filter((c) => c.failed).map((c) => `${c.way === "send" ? "sending" : "loading"} ${c.about}`));
  return (
    <ul className="rep-effects">
      {s.effects.map((e, i) => (
        <li key={i}>{clip(e)}</li>
      ))}
      {s.shows.map((m, i) => (
        <li key={`m${i}`}>The app says “{m}”</li>
      ))}
      {about("send") && <li>Data sent: {about("send")}</li>}
      {about("get") && <li className="muted">Data loaded: {about("get")}</li>}
      {failed && <li className="bad">Did not work: {failed}</li>}
    </ul>
  );
}

function Business({ r }: { r: WorkflowReport }) {
  const data = (way: ReportCall["way"]) =>
    r.data
      .filter((d) => d.way === way)
      .map((d) => `${d.about}${d.failed ? ` (failed ${d.failed} of ${d.times})` : ""}`)
      .join(", ") || "none";
  return (
    <>
      <dl className="rep-facts">
        <dt>Starts on</dt>
        <dd>{r.start}</dd>
        <dt>Ends on</dt>
        <dd>{r.end}</dd>
        <dt>Data sent</dt>
        <dd>{data("send")}</dd>
        <dt>Data loaded</dt>
        <dd>{data("get")}</dd>
      </dl>
      <h2>The workflow</h2>
      {r.parts.every((p) => p.by === "auto") && <p className="muted small">Steps named by kbx from what was done: the buttons, the fields and the data sent. Name them yourself with marks while recording (kbx watch).</p>}
      {r.parts.map((p, i) => {
        const pictured = [...p.steps].reverse().find((s) => s.shot);
        return (
          <section key={i} className="rep-part">
            <h3>
              <span className="rep-no">{i + 1}</span> {p.title}
            </h3>
            {p.detail && <p className="muted small rep-detail">{p.detail}</p>}
            {p.failed && <p className="bad small">Did not work: {p.failed}</p>}
            <div className="rep-cols">
              <ol className="rep-steps" start={p.steps[0]!.n}>
                {p.steps.map((s) => (
                  <li key={s.n}>
                    {clip(s.action)}
                    <Outcome s={s} />
                  </li>
                ))}
              </ol>
              {pictured && (
                <a className="rep-shot" href={pictured.shot} target="_blank" rel="noreferrer" title="Open the screenshot">
                  <img src={pictured.shot} loading="lazy" alt={`The screen after step ${pictured.n}: ${pictured.action}`} />
                </a>
              )}
            </div>
          </section>
        );
      })}
      {r.entered.length > 0 && (
        <>
          <h2>Information entered</h2>
          <table>
            <thead>
              <tr>
                <th>Field</th>
                <th>Value</th>
                <th>Screen</th>
              </tr>
            </thead>
            <tbody>
              {r.entered.map((e) => (
                <tr key={e.step}>
                  <td>{e.field}</td>
                  <td>{clip(e.value) || "(empty)"}</td>
                  <td>{e.screen}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}

const Json = ({ title, v }: { title: string; v: unknown }) =>
  v === undefined ? null : (
    <div className="rep-json">
      <div className="muted small">{title}</div>
      <pre>{JSON.stringify(v, null, 2)}</pre>
    </div>
  );

const Fields = ({ title, xs }: { title: string; xs?: string[] }) =>
  xs?.length ? (
    <div className="small">
      <span className="muted">{title}</span>{" "}
      {xs.map((x, i) => (
        <span key={x}>
          {i > 0 && ", "}
          <code>{x}</code>
        </span>
      ))}
    </div>
  ) : null;

function Call({ c }: { c: ReportCall }) {
  const head = (
    <>
      <code>
        {c.method} {c.path}
      </code>{" "}
      <span className={c.failed ? "bad" : "muted"}>{c.failed ?? c.status}</span> <span className="muted">{took(c.ms)}</span>{" "}
      {c.endpoint ? (
        <a className="small" href={href("node", c.endpoint.id)}>
          API page
        </a>
      ) : (
        <span className="muted small">not in the KB</span>
      )}
    </>
  );
  if (!c.query && !c.sends && !c.returns && !c.url) return <div className="rep-call">{head}</div>;
  return (
    <details className="rep-call">
      <summary>{head}</summary>
      {c.endpoint?.summary && <p className="small">{c.endpoint.summary}</p>}
      {c.url && (
        <div className="small">
          <span className="muted">URL</span> <code>{c.url}</code>
        </div>
      )}
      <Fields title="Query" xs={c.query} />
      <Fields title="Sends" xs={c.sends} />
      <Fields title="Returns" xs={c.returns} />
      <Json title="Request data" v={c.request} />
      <Json title="Response data" v={c.response} />
    </details>
  );
}

function Event({ s, tabs }: { s: ReportStep; tabs: boolean }) {
  return (
    <tr>
      <td>{s.n}</td>
      <td className="nowrap">{clock(s.t)}</td>
      <td>
        {tabs && s.tab && <span className="muted small">tab {s.tab} </span>}
        {clip(s.action)}
        <div className="small">
          {s.interaction && <a href={href("node", s.interaction.id)}>Action page</a>}
          {(s.kind === "open" || s.kind === "see") && s.screen?.id && <a href={href("node", s.screen.id)}>Screen page</a>}
          {s.unmatched && <span className="muted">not in the KB</span>}
        </div>
        {s.target && (
          <div className="small muted">
            {Object.entries(s.target).map(([k, v]) => (
              <span key={k}>
                {k} <code>{v}</code>{" "}
              </span>
            ))}
          </div>
        )}
      </td>
      <td>
        {s.effects.map((e, k) => (
          <div key={k}>{clip(e)}</div>
        ))}
        {s.shows.map((m, k) => (
          <div key={`m${k}`}>Message “{m}”</div>
        ))}
        {s.shot && (
          <a className="small" href={s.shot} target="_blank" rel="noreferrer">
            Screenshot
          </a>
        )}
      </td>
      <td>
        {s.calls.map((c, k) => (
          <Call key={k} c={c} />
        ))}
      </td>
    </tr>
  );
}

function Developer({ r }: { r: WorkflowReport }) {
  return (
    <>
      <p>
        {r.counts.steps} events, {r.counts.calls} API calls
        {r.counts.failed > 0 && <strong className="bad">, {r.counts.failed} failed</strong>}
        {r.counts.tabs > 1 && `, ${r.counts.tabs} browser tabs`}.
        {r.slowest && (
          <>
            {" "}
            Slowest: <code>{`${r.slowest.method} ${r.slowest.path}`}</code> {took(r.slowest.ms)} (event {r.slowest.step}).
          </>
        )}{" "}
        <a href={href("node", r.id)}>Flow page with the diagrams</a>
      </p>
      <table className="rep-dev">
        <thead>
          <tr>
            <th>#</th>
            <th>Time</th>
            <th>Event</th>
            <th>Screen after it</th>
            <th>API calls</th>
          </tr>
        </thead>
        {r.parts.map((p, i) => (
          <tbody key={i}>
            <tr>
              <th colSpan={5} className="rep-group">
                {p.title}
              </th>
            </tr>
            {p.steps.map((s) => (
              <Event key={s.n} s={s} tabs={r.counts.tabs > 1} />
            ))}
          </tbody>
        ))}
      </table>
      {r.background.length > 0 && (
        <details>
          <summary>Background calls, not caused by an event ({r.background.reduce((n, b) => n + b.count, 0)})</summary>
          <table>
            <thead>
              <tr>
                <th>Call</th>
                <th>Times</th>
                <th>Status</th>
                <th>95% took under</th>
              </tr>
            </thead>
            <tbody>
              {r.background.map((b) => (
                <tr key={`${b.method} ${b.path}`}>
                  <td>
                    <code>
                      {b.method} {b.path}
                    </code>
                  </td>
                  <td>{b.count}</td>
                  <td>{b.status}</td>
                  <td>{took(b.p95Ms)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </>
  );
}

/** One run of a workflow, for business readers or for developers, with real or masked values. */
export function Report({ id, view }: { id: string; view: View }) {
  const { version } = useKb();
  const [values, setValues] = useState<"real" | "masked">("real");
  const [r, setR] = useState<WorkflowReport | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    api.report(id, values).then(
      (x) => {
        if (!on) return;
        setR(x);
        setErr(null);
      },
      (e: Error) => on && setErr(e.message),
    );
    return () => {
      on = false;
    };
  }, [id, values, version]);
  if (err) return <p className="error">{err}</p>;
  if (!r) return <p className="empty">Loading…</p>;
  return (
    <article className="page report">
      <div className="crumbs">
        <a href={href("runtime")}>Runtime</a> · Workflow report
        <span className="grow" />
        <Switch label="Reader" value={view} options={[["business", "Business"], ["developer", "Developer"]]} onChange={(v) => go("report", id, v)} />
        <Download kind="report" name={id} what="the business view of this report (masked values only)" />
        {r.realAvailable && <Switch label="Values" value={values} options={[["real", "Real values"], ["masked", "Masked"]]} onChange={setValues} />}
      </div>
      <h1>{r.title.replace(/^(Test run|Walk): /, "")}</h1>
      <p className="muted">
        {KIND[r.kind]}
        {r.role && ` as ${r.role}`}
        {r.at && ` on ${new Date(r.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`}
        {r.durationMs !== undefined && `, took ${clock(r.durationMs)}`}.{" "}
        {r.values === "real" ? "Real values, read from the recording on this machine." : r.realAvailable ? "Values are masked." : "Values are as in the KB. Real ones stay on the machine that recorded them."}
      </p>
      {r.outcome && (
        <p>
          Outcome: <strong className={r.outcome.status === "passed" ? "" : "bad"}>{r.outcome.status}</strong>
          {r.outcome.error && ` (${r.outcome.error})`}
        </p>
      )}
      {!r.parts.length ? <p className="empty">This run has no steps.</p> : view === "business" ? <Business r={r} /> : <Developer r={r} />}
    </article>
  );
}
