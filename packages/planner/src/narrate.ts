import { createHash } from "node:crypto";
import { autoBlock, getAutoBlock, hasAutoBlock, setAutoBlock, type KbNode, type KbStore } from "@kbx/spec";

/** The slice of an LLM provider this step needs (structurally an `@kbx/llm` LlmProvider). */
export interface NarrativeModel {
  readonly name: string;
  complete(req: { system?: string; prompt: string; maxTokens?: number }): Promise<string>;
}

export const NARRATIVE_BLOCK = "narrative";

const SYSTEM = `You write the user story text for one work item in a software team's backlog.
Output exactly this shape, nothing else:
As a <who>, I want <what>, so that <why>.

<1 to 3 plain sentences: what changes for the user, in the product's own terms.>

Rules:
- Use ONLY the facts below. Never invent roles, screens, fields, numbers or reasons.
- <who>: the people the facts name as doing it, in the singular ("Customers must be able to…" gives "customer"); if nobody is named, write "user".
- <why>: the reason given in the change request; if none is given, state the outcome the facts describe, without inventing a business reason.
- No headings, lists, links, code, ids, or markdown. Do not restate the acceptance criteria one by one.`;

const MAX_INPUT = 6000;
const MAX_OUTPUT = 1200;

export interface NarrateReport {
  written: string[];
  /** Up to date: inputs unchanged since the narrative was written. */
  current: string[];
  /** Left alone: a human edited the narrative, or owns it (markers removed), or a technical story. */
  kept: { id: string; why: string }[];
  failed: { id: string; error: string }[];
}

/**
 * Generator step: a short user-story narrative ("As a …, I want …, so that …") for planned stories,
 * written into a `narrative` auto block at the top of the story. The deterministic plan is not
 * touched; the planner's reconciliation leaves blocks it does not own alone.
 *
 * Each narrative records a hash of its inputs and of its own text. Re-running rewrites only stories
 * whose inputs changed (a re-plan); a narrative a human edited is never overwritten, even with `force`.
 */
export async function narrateStories(o: {
  store: KbStore;
  llm: NarrativeModel;
  /** Stories, or epics/CRs whose stories to narrate. Default: every story. */
  only?: string[];
  /** Rewrite even when inputs are unchanged. */
  force?: boolean;
  onProgress?: (id: string, i: number, total: number) => void;
}): Promise<NarrateReport> {
  const { nodes } = await o.store.loadAll();
  const byId = new Map(nodes.map((n) => [n.fm.id, n]));
  const report: NarrateReport = { written: [], current: [], kept: [], failed: [] };

  const want = o.only ? new Set(o.only) : undefined;
  const stories = nodes.filter(
    (n) =>
      n.fm.type === "Story" &&
      (!want || want.has(n.fm.id) || [...(n.fm.edges.part_of ?? []), ...(n.fm.edges.derived_from ?? [])].some((x) => want.has(x))),
  );

  let i = 0;
  for (const s of stories) {
    o.onProgress?.(s.fm.id, ++i, stories.length);
    if (s.fm.attrs.kind === "technical") {
      report.kept.push({ id: s.fm.id, why: "technical story (no user-facing change to describe)" });
      continue;
    }
    const prev = readNarrative(s.body);
    if (prev === "human") {
      report.kept.push({ id: s.fm.id, why: "you own the narrative (markers removed)" });
      continue;
    }
    if (prev && prev.out !== hash(prev.text)) {
      report.kept.push({ id: s.fm.id, why: "edited by hand" });
      continue;
    }
    const prompt = narrativePrompt(s, byId);
    const inputs = hash(SYSTEM + "\n" + prompt);
    if (prev && prev.inputs === inputs && !o.force) {
      report.current.push(s.fm.id);
      continue;
    }
    try {
      const text = tidy(await o.llm.complete({ system: SYSTEM, prompt, maxTokens: 400 }));
      if (!text) throw new Error("the model returned nothing usable");
      await o.store.write({ ...s, body: withNarrative(s.body, text, inputs) });
      report.written.push(s.fm.id);
    } catch (e) {
      report.failed.push({ id: s.fm.id, error: (e as Error).message });
    }
  }
  return report;
}

/** The facts a narrative may use: the story's own (generated) content and the change request's reason. */
export function narrativePrompt(story: KbNode, byId: Map<string, KbNode>): string {
  const parts = [`Story title: ${story.fm.title}`];
  const cr = (story.fm.edges.derived_from ?? []).map((x) => byId.get(x)).find((n) => n?.fm.type === "CR");
  if (cr) {
    parts.push(`Change request: ${cr.fm.title}`);
    const why = plain(section(cr.body, "Summary"));
    if (why) parts.push(`Why (from the change request):\n${why}`);
    if (cr.fm.attrs.requestedBy) parts.push(`Requested by: ${String(cr.fm.attrs.requestedBy)}`);
  }
  for (const [block, label] of [
    ["summary", "What the story covers"],
    ["acceptance", "Acceptance criteria"],
    ["spec-changes", "Spec changes"],
  ] as const) {
    const t = plain(getAutoBlock(story.body, block));
    if (t) parts.push(`${label}:\n${t}`);
  }
  parts.push("Write the user story now.");
  return parts.join("\n\n").slice(0, MAX_INPUT);
}

// ---------------------------------------------------------------------------- block helpers

const STAMP_RE = /^<!-- kbx:narrative inputs=([0-9a-f]+) out=([0-9a-f]+) -->\n?/;

function hash(s: string) {
  return createHash("sha256").update(s).digest("hex").slice(0, 16);
}

/** undefined: no narrative yet; "human": markers removed after one was written. */
function readNarrative(body: string): { inputs: string; out: string; text: string } | "human" | undefined {
  const raw = getAutoBlock(body, NARRATIVE_BLOCK);
  if (raw === undefined) return /^## Story\s*$/m.test(body) ? "human" : undefined;
  const m = raw.match(STAMP_RE);
  if (!m) return { inputs: "", out: "", text: raw }; // stamp removed: treat as edited
  return { inputs: m[1]!, out: m[2]!, text: raw.slice(m[0].length).trim() };
}

function withNarrative(body: string, text: string, inputs: string): string {
  const content = `<!-- kbx:narrative inputs=${inputs} out=${hash(text)} -->\n${text}`;
  if (hasAutoBlock(body, NARRATIVE_BLOCK)) return setAutoBlock(body, NARRATIVE_BLOCK, content);
  // first section of the page: it is what people read first on the board and in trackers
  const block = `## Story\n${autoBlock(NARRATIVE_BLOCK, content)}\n\n`;
  const at = body.search(/^## /m);
  return at >= 0 ? body.slice(0, at) + block + body.slice(at) : body.replace(/\s*$/, "\n\n") + block;
}

function section(body: string, heading: string): string {
  const m = body.match(new RegExp(`^## ${heading}\\s*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, "m"));
  return m?.[1] ?? "";
}

/** Markdown → plain facts: links become their text, markers, comments and placeholders go. */
function plain(md: string | undefined): string {
  if (!md) return "";
  return md
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<br>/g, "; ")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .split("\n")
    // placeholders, table rulers and tool boilerplate are not facts about the change
    .filter((l) => !/^_.*_$/.test(l.trim()) && !/^\|[-| ]+\|$/.test(l.trim()) && !/`kbx verify`/.test(l) && !l.startsWith("⚠️") && !l.startsWith("Warning: "))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Keep the model to the requested shape: no fences, headings, preambles or markers. */
function tidy(out: string): string {
  let t = out
    .replace(/<think>[\s\S]*?<\/think>/g, "")
    .replace(/```[a-z]*\n?|```/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^#+ .*$/gm, "")
    .trim();
  const start = t.search(/\bAs an? /);
  if (start > 0) t = t.slice(start); // drop "Here is the story:" and the like
  t = t.replace(/\n{3,}/g, "\n\n").trim();
  if (!/^As an? /.test(t)) return "";
  return t.length > MAX_OUTPUT ? t.slice(0, t.lastIndexOf(".", MAX_OUTPUT) + 1 || MAX_OUTPUT) : t;
}
