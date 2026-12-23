import { StrictMode, Suspense, lazy, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { KbProvider, useKb, useRoute } from "./store";
import { Sidebar } from "./Sidebar";
import { DocView } from "./views/DocView";
import { NodeView } from "./views/NodeView";
import { Browse } from "./views/Browse";
import { Board } from "./views/Board";
import { Review } from "./views/Review";
import { SearchView } from "./views/SearchView";
import { NewNode } from "./views/NewNode";
import { Changes } from "./views/Changes";
import { Interview } from "./views/Interview";
import { LayoutView } from "./views/LayoutView";
import { Runtime } from "./views/Runtime";
import { Report } from "./views/Report";
import { Reports } from "./views/Reports";
import { Business, Technical } from "./views/Lens";
import { Decisions } from "./views/Decisions";

// Heavy pieces load on demand.
const GraphView = lazy(() => import("./views/GraphView"));
const Whiteboards = lazy(() => import("./views/Whiteboards"));

function App() {
  const route = useRoute();
  const { meta } = useKb();
  const [creating, setCreating] = useState<string | null>(null);

  useEffect(() => {
    if (meta?.manifest) document.title = `${meta.manifest.product} · kbx studio`;
  }, [meta]);

  const [view, a, b] = route;
  let main: React.ReactNode;
  switch (view) {
    case undefined:
      main = <DocView name="index" />;
      break;
    case "doc":
      main = <DocView name={a!} />;
      break;
    case "tree":
      main = <LayoutView key={a} name={a!} path={b} />;
      break;
    case "node":
      main = <NodeView key={a} id={a!} />;
      break;
    case "type":
    case "set":
      main = <Browse by={view} value={a!} onNew={(t) => setCreating(t)} />;
      break;
    case "board":
      main = <Board onNew={(t) => setCreating(t)} />;
      break;
    case "graph":
      main = <GraphView focus={a} />;
      break;
    case "draw":
      main = <Whiteboards id={a} onNew={() => setCreating("Diagram")} />;
      break;
    case "review":
      main = <Review />;
      break;
    case "changes":
      main = <Changes id={a} />;
      break;
    case "interview":
      main = <Interview />;
      break;
    case "search":
      main = <SearchView q={a ?? ""} />;
      break;
    case "runtime":
      main = <Runtime />;
      break;
    case "report":
      main = <Report key={a} id={a!} view={b === "developer" ? "developer" : "business"} />;
      break;
    case "reports":
      main = <Reports key={a} name={a ?? "sla"} />;
      break;
    case "business":
      main = <Business />;
      break;
    case "technical":
      main = <Technical />;
      break;
    case "decisions":
      main = <Decisions view={a === "developer" ? "developer" : "business"} />;
      break;
    default:
      main = <p className="empty">Unknown page “{route.join("/")}”.</p>;
  }

  return (
    <div className="app">
      <Sidebar onNew={() => setCreating("")} />
      <main className="main">
        <Suspense fallback={<p className="empty">Loading…</p>}>{main}</Suspense>
      </main>
      {creating !== null && <NewNode type={creating} onClose={() => setCreating(null)} />}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <KbProvider>
      <App />
    </KbProvider>
  </StrictMode>,
);
