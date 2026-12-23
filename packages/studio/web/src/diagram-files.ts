/**
 * A diagram as a file: a picture (PNG, SVG) or its Mermaid code (.mmd). Pictures are drawn again for the
 * file in the light theme with plain-text labels, so they read well in a document and a PNG can be made
 * from them (a picture with HTML labels cannot be copied to a canvas in every browser). If that fails,
 * the diagram as shown is used.
 */
import { saveBlob } from "./Download";

let seq = 0;

/** A name for the file: the heading the diagram is under, else "diagram". */
export function diagramName(code: string, host: HTMLElement): string {
  let el: Element | null = host;
  let heading = "";
  // the nearest heading before it, in the page
  while (el && !heading) {
    let prev = el.previousElementSibling;
    while (prev && !heading) {
      if (/^H[1-4]$/.test(prev.tagName)) heading = prev.textContent ?? "";
      prev = prev.previousElementSibling;
    }
    el = el.parentElement?.classList.contains("md") ? null : el.parentElement;
  }
  const kind = code.trim().split(/\s/)[0] ?? "diagram";
  const base = (heading.replace(/^\s*[\d.]+\s*/, "") || kind).replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return base || "diagram";
}

export function saveText(text: string, name: string, type: string) {
  saveBlob(new Blob([text], { type: `${type};charset=utf-8` }), name);
}

/** The diagram drawn for a file: light theme, plain-text labels (bold and small kept as text). */
async function drawForFile(code: string): Promise<string | undefined> {
  try {
    const mermaid = (await import("mermaid")).default;
    const plainLabels = code.replace(/<(?!br\b)\/?[a-z][^>]*>/gi, "");
    const init = `%%{init: {"theme": "default", "htmlLabels": false, "flowchart": {"htmlLabels": false}}}%%\n`;
    return (await mermaid.render(`mmd-file-${++seq}`, init + plainLabels)).svg;
  } catch {
    return undefined;
  }
}

/** A standalone SVG file: its own size, a white page under it. */
function standalone(svgText: string): { svg: string; width: number; height: number } {
  const doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
  const svg = doc.documentElement;
  const vb = (svg.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
  const width = Math.ceil(vb[2] || Number.parseFloat(svg.getAttribute("width") ?? "") || 800);
  const height = Math.ceil(vb[3] || Number.parseFloat(svg.getAttribute("height") ?? "") || 600);
  svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.removeAttribute("style");
  svg.setAttribute("style", "background: #ffffff");
  return { svg: new XMLSerializer().serializeToString(svg), width, height };
}

async function toPng(svg: string, width: number, height: number): Promise<Blob> {
  const img = new Image();
  img.decoding = "async";
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  // twice the size: sharp on slides and in print
  const scale = Math.min(2, 8000 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(img, 0, 0, canvas.width, canvas.height);
  return await new Promise<Blob>((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error("the browser could not make the PNG; use SVG"))), "image/png"));
}

export async function savePicture(shown: string, code: string, name: string, kind: "png" | "svg") {
  const drawn = await drawForFile(code);
  const pick = standalone(drawn ?? shown);
  if (kind === "svg") return saveText(pick.svg, `${name}.svg`, "image/svg+xml");
  try {
    saveBlob(await toPng(pick.svg, pick.width, pick.height), `${name}.png`);
  } catch (e) {
    // drawn for the file but still refused: the one shown, as a last try
    if (!drawn) throw e;
    const again = standalone(shown);
    saveBlob(await toPng(again.svg, again.width, again.height), `${name}.png`);
  }
}
