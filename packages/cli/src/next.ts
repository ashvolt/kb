import { type KbNode } from "@kbx/spec";
import { reviewQueues } from "./review.js";

export interface KbState {
  nodes: KbNode[];
  /** Open interview questions that need an answer (optional ones not counted). */
  openQuestions: number;
  /** Whether the KB lives in a git repository (change requests need one). */
  git: boolean;
  /** git ignores the KB folder (relative path), so it cannot be versioned. */
  kbIgnored?: string;
}

export interface NextStep {
  cmd: string;
  why: string;
}

/** What to do next, most useful first: for `kbx doctor` and first-run guidance. */
export function suggestNext(s: KbState): NextStep[] {
  const out: NextStep[] = [];
  if (s.kbIgnored) out.push({ cmd: "edit .gitignore", why: `it excludes ${s.kbIgnored}/: the KB is meant to be committed (team review, change requests)` });
  const content = s.nodes.filter((n) => !["Product", "Source"].includes(n.fm.type));
  if (!content.length)
    return [
      ...out,
      { cmd: "kbx map", why: "describe an existing app from its code (kbx status shows every step)" },
      { cmd: "kbx ask <files…>", why: "or start from BRDs, PRDs, notes or meeting transcripts" },
      { cmd: "kbx ask", why: "or answer guided questions about a new product" },
    ];
  const waiting = reviewQueues(s.nodes).reduce((n, q) => n + q.nodes.length, 0);
  if (waiting) out.push({ cmd: "kbx review", why: `${waiting} page(s) wait for a decision` });
  if (s.openQuestions) out.push({ cmd: "kbx ask", why: `${s.openQuestions} question(s) about what the KB is missing` });
  out.push({ cmd: "kbx status", why: "where each step stands and what to run next" });
  out.push({ cmd: "kbx studio", why: "read and edit the KB, composed documents, board and graph" });
  if (s.git && !s.kbIgnored) {
    const open = s.nodes.filter((n) => n.fm.type === "CR" && n.fm.status !== "verified" && n.fm.status !== "deprecated").length;
    out.push(open ? { cmd: "kbx cr list", why: `${open} change request(s) in progress` } : { cmd: 'kbx cr new "<title>"', why: "change the app spec-first" });
  }
  return out;
}
