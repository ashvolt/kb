import { useEffect, useState } from "react";
import { api, type ScreenRegion, type ScreenView } from "../api";
import { useKb } from "../store";

/**
 * A screen as its parts: what each part is built as (card, tabs, table, form...), the actions in it, what each
 * does and where it leads, the conditions it shows under, and the ways into the screen. From the code scan and
 * the crawl, with no model.
 */
export function ScreenPanel({ screen }: { screen: string }) {
  const { version } = useKb();
  const [m, setM] = useState<ScreenView | null>(null);
  useEffect(() => {
    api.screen(screen).then(setM, () => setM(null));
  }, [screen, version]);
  if (!m) return null;
  const node = (id: string, text: string) => <a href={`#/node/${id}`}>{text}</a>;
  if (m.leadsTo)
    return (
      <section className="screen-panel">
        <h2>Screen map</h2>
        <p>
          The menu and header, on most screens. Leads to:{" "}
          {m.leadsTo.map((p, i) => (
            <span key={p.id}>
              {i ? ", " : ""}
              {node(p.id, p.title)}
            </span>
          ))}
          .
        </p>
      </section>
    );
  const ways = m.waysIn.map((w) => (w.kind === "menu" ? "the menu" : w.kind === "start screen" ? "the first screen" : w.from));
  return (
    <section className="screen-panel">
      <h2>Screen map</h2>
      <p className="muted small">
        The parts of this screen as the code builds them, with the actions in each.{" "}
        {m.runs.recordings || m.runs.tests ? `Used in ${m.runs.recordings} recording(s) and ${m.runs.tests} test(s).` : "Not recorded yet: everything below comes from the code only."} Owners and names in business words come later.
      </p>
      <p>
        <b>Ways in:</b> {ways.length ? ways.join("; ") : m.needsId ? "from a list or a link (it needs an id); no link to it was found" : "none found in the code"}.
        {m.roles.length ? (
          <>
            {" "}
            <b>Opened by:</b> {m.roles.join(", ")}.
          </>
        ) : null}
      </p>
      {m.conditions.length > 0 && (
        <p>
          <b>Shown only on a condition:</b>{" "}
          {m.conditions.map((c, i) => (
            <span key={c}>
              {i ? "; " : ""}
              <code>{c}</code>
            </span>
          ))}
        </p>
      )}
      {m.regions.length ? m.regions.map((r) => <RegionBox key={r.id} r={r} />) : <p className="muted">No component of this screen was found in the code (it was seen only in the running app).</p>}
      {m.runs.recordedOnly.length > 0 && (
        <>
          <h3>Done here in recordings, not found in the code</h3>
          <table className="grid">
            <tbody>
              {m.runs.recordedOnly.map((x) => (
                <tr key={x.where + x.label}>
                  <td>{x.label}</td>
                  <td className="muted">{x.where}</td>
                  <td className="small">{x.times}×</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {m.runs.tabs.length > 0 && (
        <p>
          <b>Tabs, in the order people used them:</b> {m.runs.tabs.join(", ")}
        </p>
      )}
      {m.runs.steps.length > 0 && (
        <p>
          <b>Steps, in the order people went through them:</b> {m.runs.steps.map((s, i) => `${i + 1}. ${s}`).join("; ")}
        </p>
      )}
      {(m.runs.paths.length > 1 || (m.runs.paths[0]?.actions.length ?? 0) > 1) && (
        <>
          <h3>How people went through it</h3>
          <p className="muted small">Each different way is a possible variant of the feature.</p>
          <ul>
            {m.runs.paths.map((p) => (
              <li key={p.actions.join(">")}>
                {p.actions.join(" › ")} <span className="muted small">({p.runs} recording(s))</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function RegionBox({ r }: { r: ScreenRegion }) {
  return (
    <div className="region">
      <div className="region-head">
        <a href={`#/node/${r.component}`}>{r.name}</a>
        {r.patterns.map((p) => (
          <span key={p.key} className={`chip fam-${p.family}`}>
            {p.label}
          </span>
        ))}
        {r.alsoOn.length > 0 && <span className="muted small"> also on {r.alsoOn.length} other screen(s)</span>}
        {r.seenAs.length > 0 && <span className="muted small"> seen as {r.seenAs.join("; ")}</span>}
      </div>
      {r.actions.length > 0 && (
        <table className="grid">
          <tbody>
            {r.actions.map((a) => (
              <tr key={a.id}>
                <td>
                  <a href={`#/node/${a.id}`}>{a.label}</a>
                </td>
                <td className="muted">{a.kind}</td>
                <td>
                  {a.leadsTo.screen ? <a href={`#/node/${a.leadsTo.screen}`}>{a.leadsTo.screenTitle}</a> : a.leadsTo.dialog ? `dialog ${a.leadsTo.dialog}` : (a.leadsTo.api ?? []).map((x) => <code key={x}>{x} </code>)}
                </td>
                <td className="small">{a.condition ? <code>{a.condition}</code> : <span className="muted">always</span>}</td>
                <td className="small">{a.seen || a.tested ? [a.seen ? `${a.seen}× recorded` : "", a.tested ? `${a.tested}× tested` : ""].filter(Boolean).join(", ") : <span className="muted">not yet</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {r.regions.map((c) => (
        <RegionBox key={c.id} r={c} />
      ))}
    </div>
  );
}
