import { useEffect, useState } from "react";
import { api, type RuntimeRun } from "../api";
import { href, useKb } from "../store";

const KIND_TITLE: Record<RuntimeRun["kind"], string> = {
  test: "Test runs",
  session: "Recorded sessions",
  autopilot: "Autopilot walks",
};

const clock = (ms?: number) => (ms === undefined ? "" : ms < 1000 ? `${ms} ms` : ms < 60_000 ? `${Math.round(ms / 100) / 10} s` : `${Math.round(ms / 6000) / 10} min`);
const when = (at?: string) => (at ? at.slice(0, 16).replace("T", " ") : "");

/** What ran in the app: journey test runs (with Playwright's report), recorded sessions and autopilot walks. */
export function Runtime() {
  const { version } = useKb();
  const [data, setData] = useState<{ runs: RuntimeRun[]; report: boolean } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api.runtime().then(setData, (e: Error) => setErr(e.message));
  }, [version]);
  if (err) return <p className="error">{err}</p>;
  if (!data) return <p className="empty">Loading…</p>;
  const groups = (["test", "session", "autopilot"] as const).map((k) => [k, data.runs.filter((r) => r.kind === k)] as const).filter(([, rs]) => rs.length);
  const tests = data.runs.filter((r) => r.kind === "test");
  const failed = tests.filter((r) => r.outcome && r.outcome !== "passed" && r.outcome !== "skipped").length;
  return (
    <article className="page runtime">
      <h1>Runtime</h1>
      <p className="muted">
        What ran in the app: journey tests (<code>kbx journeys run</code>), sessions people recorded (<code>kbx record</code>) and autopilot walks. Each opens as a flow page with
        its steps, calls and timings. <strong>Report</strong> tells the same run for business readers and for developers.
      </p>
      <p>
        {tests.length > 0 && (
          <>
            {tests.length} test run(s){failed ? <>, <strong className="bad">{failed} failed</strong></> : ", all passed"}.{" "}
          </>
        )}
        {data.report ? (
          <a href="/report/index.html" target="_blank" rel="noreferrer">
            Open the Playwright report
          </a>
        ) : (
          <span className="muted">No Playwright report yet: run <code>kbx journeys run</code>.</span>
        )}
      </p>
      {!groups.length && <p className="empty">Nothing recorded yet. Record a workflow with kbx record, or run the journey tests.</p>}
      {groups.map(([k, rs]) => (
        <section key={k}>
          <h2>{KIND_TITLE[k]}</h2>
          <table>
            <thead>
              <tr>
                {k === "test" && <th>Outcome</th>}
                <th>Flow</th>
                <th>When</th>
                <th>Took</th>
                <th>Steps</th>
                <th>Calls</th>
                <th>Pages</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rs.map((r) => (
                <tr key={r.id}>
                  {k === "test" && (
                    <td>
                      <span className={`status s-${r.outcome === "passed" ? "verified" : r.outcome ? "stale" : "draft"}`}>{r.outcome ?? "unknown"}</span>
                    </td>
                  )}
                  <td>
                    <a href={href("node", r.id)}>{r.title.replace(/^Test run: /, "")}</a>
                    {r.role && <span className="muted small"> as {r.role}</span>}
                    {r.error && <div className="muted small bad">{r.error}</div>}
                  </td>
                  <td className="nowrap">{when(r.at)}</td>
                  <td className="nowrap">{clock(r.durationMs)}</td>
                  <td>{r.steps}</td>
                  <td>
                    {r.calls}
                    {r.failedCalls > 0 && <span className="bad"> ({r.failedCalls} failed)</span>}
                  </td>
                  <td>{r.pages}</td>
                  <td>{r.steps > 0 && <a href={href("report", r.id)}>Report</a>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </article>
  );
}
