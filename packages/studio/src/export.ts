/**
 * Word and PDF downloads from the studio: the documents people share (the book, the BRD and TDD, the
 * capability pages, the glossary), a workflow report's business view and the speed and debt reports. The
 * file is written by kbx export's writer, which the CLI gives the studio (it draws the diagrams in the
 * headless browser kbx records with); without it the studio shows no download buttons.
 *
 * Never in a file: the security report (it stays on the machine that ran it) and the real values of a
 * recording (a workflow report is always the masked one the KB has).
 */
export type ExportFormat = "pdf" | "docx";

export interface ExportSource {
  /** Path under kb/_docs (links in it are read from there). */
  rel: string;
  md: string;
}

export interface ExportRequest {
  title: string;
  subtitle?: string;
  sources: ExportSource[];
}

export type StudioExporter = (doc: ExportRequest, format: ExportFormat) => Promise<Uint8Array>;

export const EXPORT_KINDS = ["doc", "report", "sla", "debt"] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

export const EXPORT_MIME: Record<ExportFormat, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

/** A file name from a title: "Order management: BRD" → "Order-management-BRD-2026-12-23.pdf". */
export function exportFileName(title: string, format: ExportFormat, now = new Date()): string {
  const base = title.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "document";
  return `${base}-${now.toISOString().slice(0, 10)}.${format}`;
}
