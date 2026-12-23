/**
 * Zoom, move and full screen for a rendered diagram. Works on the SVG's viewBox, so text stays sharp.
 * With the diagram's Mermaid code: download it as a picture (PNG, SVG) or as code (copy, .mmd file).
 */
import { diagramName, savePicture, saveText } from "./diagram-files";

const MIN = 0.05;
const MAX = 8;

export function zoomable(host: HTMLElement, svgText: string, code?: string) {
  const files = code
    ? `<span class="zoom-files" role="group" aria-label="Download the diagram">
<button type="button" data-do="png" title="Download as a PNG picture (for slides, email, Word)">PNG</button>
<button type="button" data-do="svg" title="Download as an SVG picture: sharp at any size, editable in draw.io or Figma">SVG</button>
<button type="button" data-do="copy" title="Copy the Mermaid code">Copy code</button>
<button type="button" data-do="mmd" title="Download the Mermaid code as a .mmd file (mermaid.live, Confluence, VS Code)">.mmd</button>
</span><span class="zoom-gap"></span>`
    : "";
  host.innerHTML = `<div class="zoom-bar" role="toolbar" aria-label="Diagram">${files}
<button type="button" data-do="out" title="Zoom out (-)" aria-label="Zoom out">−</button>
<button type="button" data-do="real" title="Show at 100%" aria-live="polite"></button>
<button type="button" data-do="in" title="Zoom in (+)" aria-label="Zoom in">+</button>
<button type="button" data-do="fit" title="Show the whole diagram (0)">Fit</button>
<button type="button" data-do="full">Full screen</button>
</div><div class="zoom-view" tabindex="0" aria-label="Diagram: drag to move, + and - to zoom">${svgText}</div>`;
  const view = host.querySelector<HTMLElement>(".zoom-view")!;
  const svg = view.querySelector("svg");
  if (!svg || !svg.viewBox.baseVal?.width) return;
  const { x: x0, y: y0, width: w0, height: h0 } = svg.viewBox.baseVal;
  const box = { x: x0, y: y0, w: w0, h: h0 };
  svg.removeAttribute("style");
  svg.setAttribute("width", "100%");
  svg.setAttribute("height", "100%");
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  // as large as it is, or as the page allows
  const fits = view.clientWidth ? Math.min(1, view.clientWidth / w0) : 1;
  view.style.height = `${Math.max(60, Math.min(h0 * fits, innerHeight * 0.7))}px`;

  const percent = host.querySelector<HTMLElement>("[data-do=real]")!;
  const full = host.querySelector<HTMLElement>("[data-do=full]")!;
  /** Screen pixels per diagram unit. */
  const scale = () => Math.min(view.clientWidth / box.w, view.clientHeight / box.h) || 1;
  const draw = () => {
    svg.setAttribute("viewBox", `${box.x} ${box.y} ${box.w} ${box.h}`);
    percent.textContent = `${Math.round(scale() * 100)}%`;
  };
  /** Zoom by a factor; the point under the pointer (or the middle) stays where it is. */
  const zoom = (by: number, clientX?: number, clientY?: number) => {
    const now = scale();
    const f = Math.min(MAX, Math.max(Math.min(MIN, now), now * by)) / now;
    const r = view.getBoundingClientRect();
    const at = { x: box.x + box.w / 2 + ((clientX ?? r.left + r.width / 2) - r.left - r.width / 2) / now, y: box.y + box.h / 2 + ((clientY ?? r.top + r.height / 2) - r.top - r.height / 2) / now };
    box.x = at.x - (at.x - box.x) / f;
    box.y = at.y - (at.y - box.y) / f;
    box.w /= f;
    box.h /= f;
    draw();
  };
  const fit = () => {
    Object.assign(box, { x: x0, y: y0, w: w0, h: h0 });
    draw();
  };
  /** Readable first: as wide as the page, from the top; the rest is a drag away. */
  const start = () => {
    const s = Math.min(1, view.clientWidth / w0) || 1;
    Object.assign(box, { x: x0, y: y0, w: w0, h: h0 });
    if (h0 * s > view.clientHeight + 1) box.h = view.clientHeight / s;
    draw();
  };
  const isFull = () => host.classList.contains("full");
  const setFull = (on: boolean) => {
    host.classList.toggle("full", on);
    full.textContent = on ? "Close" : "Full screen";
    full.title = on ? "Close (Esc)" : "";
    start();
    view.focus({ preventScroll: true });
  };

  host.querySelector(".zoom-bar")!.addEventListener("click", (e) => {
    const what = (e.target as HTMLElement).closest<HTMLElement>("[data-do]")?.dataset.do;
    if (what === "in") zoom(1.25);
    else if (what === "out") zoom(0.8);
    else if (what === "real") zoom(1 / scale());
    else if (what === "fit") fit();
    else if (what === "full") setFull(!isFull());
    else if (code && what) void download(what);
  });
  /** The files are made from the diagram as drawn first (not zoomed), with its code. */
  const download = async (what: string) => {
    const button = host.querySelector<HTMLButtonElement>(`[data-do=${what}]`)!;
    const was = button.textContent;
    const name = diagramName(code!, host);
    try {
      if (what === "copy") {
        await navigator.clipboard.writeText(code!);
        button.textContent = "Copied";
      } else if (what === "mmd") saveText(code!, `${name}.mmd`, "text/plain");
      else await savePicture(svgText, code!, name, what === "png" ? "png" : "svg");
    } catch (e) {
      button.textContent = "Failed";
      button.title = (e as Error).message;
    }
    if (button.textContent !== was) setTimeout(() => (button.textContent = was), 1500);
  };
  host.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isFull()) setFull(false);
    else if (e.ctrlKey || e.metaKey || e.altKey) return;
    else if (e.key === "+" || e.key === "=") zoom(1.25);
    else if (e.key === "-") zoom(0.8);
    else if (e.key === "0") fit();
    else return;
    e.preventDefault();
  });
  // on the page the wheel scrolls the page; with Ctrl (or a trackpad pinch), and in full screen, it zooms
  view.addEventListener(
    "wheel",
    (e) => {
      if (!e.ctrlKey && !isFull()) return;
      e.preventDefault();
      const px = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
      zoom(Math.exp(-Math.max(-120, Math.min(120, px)) * 0.002), e.clientX, e.clientY);
    },
    { passive: false },
  );
  let drag: { id: number; x: number; y: number } | undefined;
  /** How far the last drag went: a click after a drag is not a click on a box. */
  let moved = 0;
  // a box that stands for a KB page (process diagrams say which, in a "%% kbx-links" line) opens it
  const refs = code?.match(/^\s*%% kbx-links (\{.*\})\s*$/m)?.[1];
  if (refs) {
    let map: Record<string, string> = {};
    try {
      map = JSON.parse(refs) as Record<string, string>;
    } catch {
      // a broken line: no links
    }
    const idOf = (el: Element) => el.id.match(/^(?:[\w-]*-)?flowchart-(.+)-\d+$/)?.[1];
    for (const g of view.querySelectorAll<SVGGElement>("g.node")) {
      const ref = map[idOf(g) ?? ""];
      if (!ref) continue;
      g.style.cursor = "pointer";
      g.setAttribute("role", "link");
      g.insertAdjacentHTML("afterbegin", `<title>Open ${ref.replace(/[<&]/g, "")}</title>`);
    }
    view.addEventListener("click", (e) => {
      if (moved > 6) return;
      const g = (document.elementFromPoint(e.clientX, e.clientY) ?? (e.target as Element)).closest("g.node");
      const ref = g && map[idOf(g) ?? ""];
      if (ref) location.hash = `#/node/${encodeURIComponent(ref)}`;
    });
  }
  view.addEventListener("pointerdown", (e) => {
    // a finger scrolls the page, except in full screen
    if (e.button !== 0 || (e.pointerType === "touch" && !isFull())) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    moved = 0;
    view.setPointerCapture(e.pointerId);
  });
  view.addEventListener("pointermove", (e) => {
    if (drag?.id !== e.pointerId) return;
    const s = scale();
    moved += Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y);
    box.x -= (e.clientX - drag.x) / s;
    box.y -= (e.clientY - drag.y) / s;
    drag.x = e.clientX;
    drag.y = e.clientY;
    draw();
  });
  for (const end of ["pointerup", "pointercancel"] as const) view.addEventListener(end, () => (drag = undefined));
  // the page or the window changed size: the percentage is another one
  new ResizeObserver(draw).observe(view);
  start();
}
