import { useState } from "react";
import { useKb } from "./store";

/** Saves a response as a file, with the name the server gave it. */
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const nameOf = (res: Response, fallback: string) => res.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1] ?? fallback;

/**
 * Download as PDF / Word, for what people share: a document, a workflow report (its business view, masked),
 * the speed and debt reports. Hidden when the studio has no writer (not started by kbx studio).
 */
export function Download({ kind, name, what = "this document" }: { kind: "doc" | "report" | "sla" | "debt"; name?: string; what?: string }) {
  const { meta } = useKb();
  const [busy, setBusy] = useState<"pdf" | "docx" | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!meta?.exports) return null;
  const get = async (format: "pdf" | "docx") => {
    setBusy(format);
    setError(null);
    try {
      const res = await fetch(`/api/export/${kind}?format=${format}${name ? `&name=${encodeURIComponent(name)}` : ""}`);
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? res.statusText);
      saveBlob(await res.blob(), nameOf(res, `${name ?? kind}.${format}`));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <span className="download" role="group" aria-label="Download">
      <button disabled={!!busy} onClick={() => get("pdf")} title={`Download ${what} as a PDF file, diagrams drawn as pictures`}>
        {busy === "pdf" ? "Writing PDF…" : "PDF"}
      </button>
      <button disabled={!!busy} onClick={() => get("docx")} title={`Download ${what} as a Word file, diagrams drawn as pictures`}>
        {busy === "docx" ? "Writing Word…" : "Word"}
      </button>
      {error && <span className="error small" role="alert">{error}</span>}
    </span>
  );
}
