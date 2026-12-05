import { useEffect, useState } from "react";
import { api } from "../api";
import { href, useKb } from "../store";
import { TypeTag } from "../ui";

export function SearchView({ q }: { q: string }) {
  const { version } = useKb();
  const [results, setResults] = useState<Awaited<ReturnType<typeof api.search>>["results"] | null>(null);
  useEffect(() => {
    api.search(q).then((r) => setResults(r.results));
  }, [q, version]);
  return (
    <div className="page">
      <h1>Search: “{q}”</h1>
      {!results ? (
        <p className="empty">Searching…</p>
      ) : !results.length ? (
        <p className="empty">No matches.</p>
      ) : (
        <ul className="results">
          {results.map((r) => (
            <li key={r.id}>
              <a href={href("node", r.id)}>{r.title}</a> <TypeTag type={r.type} />
              {r.snippet && <div className="muted snippet">…{r.snippet}…</div>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
