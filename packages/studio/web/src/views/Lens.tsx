import { useEffect, useState } from "react";
import { api, type BusinessLens, type Coverage, type LensFeature, type LensItem, type LensModule, type TechnicalLens } from "../api";
import { href, useKb } from "../store";
import { Status } from "../ui";

const COVERAGE: Record<Coverage, { word: string; cls: string; title: string }> = {
  "test-passed": { word: "tested", cls: "cov-ok", title: "Its journey tests passed on their last run" },
  "test-failed": { word: "test failing", cls: "cov-bad", title: "A journey test for it failed on its last run" },
  recorded: { word: "recorded", cls: "cov-mid", title: "A recorded session (or a test not run yet) shows it" },
  walked: { word: "walked", cls: "cov-low", title: "Only the autopilot's walks reached it" },
  none: { word: "no runs", cls: "cov-none", title: "No session, walk or test shows it yet" },
};

const Link = ({ n }: { n: LensItem }) => <a href={href("node", n.id)}>{n.title}</a>;

function CoverageTag({ f }: { f: LensFeature }) {
  const c = COVERAGE[f.coverage];
  const tests = f.tests.passed + f.tests.failed;
  return (
    <span className={`cov ${c.cls}`} title={c.title}>
      {c.word}
      {tests > 0 && ` ${f.tests.passed}/${tests}`}
    </span>
  );
}

function FeatureRow({ f }: { f: LensFeature }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button className="caret-btn" onClick={() => setOpen(!open)} disabled={!f.flows.length} aria-label={open ? "Hide runs" : "Show runs"}>
        {f.flows.length ? (open ? "▾" : "▸") : "·"}
      </button>
      <Link n={f} /> <Status status={f.status} /> {f.kind && <span className="muted small">{f.kind}</span>}{" "}
      {f.module && (
        <span className="muted small">
          in <Link n={f.module} />
        </span>
      )}{" "}
      <CoverageTag f={f} />
      {open && (
        <ul className="lens-flows">
          {f.flows.map((fl) => (
            <li key={fl.id}>
              <span className="muted small">{fl.kind === "autopilot" ? "walk" : fl.kind === "other" ? "flow" : fl.kind}</span> <Link n={fl} />
              {fl.outcome && <span className={fl.outcome === "passed" ? "small" : "small bad"}> {fl.outcome}</span>}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** Capabilities → features → the sessions, walks and test runs that show each, with how well it is covered. */
export function Business() {
  const { version } = useKb();
  const [data, setData] = useState<BusinessLens | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api.business().then(setData, (e: Error) => setErr(e.message));
  }, [version]);
  if (err) return <p className="error">{err}</p>;
  if (!data) return <p className="empty">Loading…</p>;
  const all = [...data.capabilities.flatMap((c) => c.features), ...data.unassigned];
  const count = (c: Coverage) => all.filter((f) => f.coverage === c).length;
  return (
    <article className="page lens">
      <h1>Business</h1>
      <p className="muted">
        What the product lets people do: capabilities, their features, and the runs in the app that show each feature (recorded sessions, autopilot walks, journey tests). Open a feature to
        see its runs.
      </p>
      <p>
        {all.length} feature(s): {count("test-passed")} tested, {count("test-failed") > 0 && <strong className="bad">{count("test-failed")} with a failing test, </strong>}
        {count("recorded")} recorded, {count("walked")} walked only, {count("none")} with no runs.
        {data.stale > 0 && <span className="muted"> {data.stale} earlier proposal(s) kbx no longer finds are left out (Review queue).</span>}
      </p>
      {!all.length && <p className="empty">No features yet: run kbx discover.</p>}
      {data.capabilities.map((c) => (
        <section key={c.id}>
          <h2>
            <Link n={c} /> <Status status={c.status} />
            {c.area && (
              <span className="muted small">
                {" "}
                in <Link n={c.area} />
              </span>
            )}
          </h2>
          {c.features.length ? (
            <ul className="lens-tree">
              {c.features.map((f) => (
                <FeatureRow key={f.id} f={f} />
              ))}
            </ul>
          ) : (
            <p className="empty">No features in it yet.</p>
          )}
        </section>
      ))}
      {data.unassigned.length > 0 && (
        <section>
          <h2>Not in a capability yet</h2>
          <ul className="lens-tree">
            {data.unassigned.map((f) => (
              <FeatureRow key={f.id} f={f} />
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}

const PARTS: [keyof Pick<LensModule, "features" | "pages" | "components" | "endpoints" | "entities">, string, string, string][] = [
  ["features", "Features", "feature", "features"],
  ["pages", "Screens", "screen", "screens"],
  ["components", "Components", "component", "components"],
  ["endpoints", "APIs", "API", "APIs"],
  ["entities", "Data", "table", "tables"],
];

function ModuleNode({ m, depth }: { m: LensModule; depth: number }) {
  const [open, setOpen] = useState(depth === 0 && m.areas.length > 0);
  const total = PARTS.reduce((s, [k]) => s + m[k].length, 0) + m.areas.length;
  return (
    <li>
      <button className="caret-btn" onClick={() => setOpen(!open)} disabled={!total} aria-label={open ? "Collapse" : "Expand"}>
        {total ? (open ? "▾" : "▸") : "·"}
      </button>
      <Link n={m} /> <Status status={m.status} />{" "}
      <span className="muted small">
        {PARTS.filter(([k]) => m[k].length)
          .map(([k, , one, many]) => `${m[k].length} ${m[k].length === 1 ? one : many}`)
          .join(" · ") || (m.areas.length ? `${m.areas.length} ${m.areas.length === 1 ? "area" : "areas"}` : "empty")}
      </span>
      {open && (
        <div className="lens-module">
          {m.areas.length > 0 && (
            <ul className="lens-tree">
              {m.areas.map((a) => (
                <ModuleNode key={a.id} m={a} depth={depth + 1} />
              ))}
            </ul>
          )}
          {PARTS.filter(([k]) => m[k].length).map(([k, w]) => (
            <div key={k} className="lens-parts">
              <span className="muted small">{w}:</span>{" "}
              {m[k].map((n, i) => (
                <span key={n.id}>
                  {i > 0 && ", "}
                  <Link n={n} />
                </span>
              ))}
            </div>
          ))}
        </div>
      )}
    </li>
  );
}

/** How the code is cut: services (packages, apps) and what they depend on; modules, their areas, and the screens, APIs and data in each. */
export function Technical() {
  const { version } = useKb();
  const [data, setData] = useState<TechnicalLens | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api.technical().then(setData, (e: Error) => setErr(e.message));
  }, [version]);
  if (err) return <p className="error">{err}</p>;
  if (!data) return <p className="empty">Loading…</p>;
  return (
    <article className="page lens">
      <h1>Technical</h1>
      <p className="muted">How the code is cut: the services (apps and packages) and what each depends on, then the modules with their areas, features, screens, APIs and data.</p>
      {data.services.length > 0 && (
        <section>
          <h2>Services</h2>
          <table>
            <thead>
              <tr>
                <th>Service</th>
                <th>Folder</th>
                <th>Depends on</th>
              </tr>
            </thead>
            <tbody>
              {data.services.map((s) => (
                <tr key={s.id}>
                  <td>
                    <Link n={s} /> <Status status={s.status} />
                  </td>
                  <td>{s.path && <code>{s.path}</code>}</td>
                  <td>
                    {s.dependsOn.map((d, i) => (
                      <span key={d.id}>
                        {i > 0 && ", "}
                        <Link n={d} />
                      </span>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <section>
        <h2>Modules</h2>
        {data.modules.length ? (
          <ul className="lens-tree">
            {data.modules.map((m) => (
              <ModuleNode key={m.id} m={m} depth={0} />
            ))}
          </ul>
        ) : (
          <p className="empty">No modules yet: run kbx discover.</p>
        )}
      </section>
      {data.stale > 0 && <p className="muted small">{data.stale} module(s) or service(s) kbx no longer finds are left out (Review queue).</p>}
    </article>
  );
}
