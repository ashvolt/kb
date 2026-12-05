export interface BuildTask {
  /** Work item being built. */
  id: string;
  /** Repository root: the builder works here (on the work branch). */
  cwd: string;
  /** Context pack (Markdown) and where it is on disk. */
  pack: string;
  packFile: string;
  /** Failures from the previous attempt (tests, verification, guard), for the builder to fix. */
  feedback?: string;
  attempt: number;
  /** Scratch space for prompts and transcripts (inside the work dir, never committed). */
  scratchDir: string;
  log: (m: string) => void;
}

export interface BuildOutcome {
  /** What the builder says it did. */
  summary: string;
  /** The builder gave up (it found the spec insufficient, or ran out of turns). */
  gaveUp?: boolean;
}

/** Something that changes code to satisfy a context pack: the built-in loop, Claude Code, Aider, a human script… */
export interface Builder {
  readonly id: string;
  /** True when no code or KB content leaves this machine. Cloud builders need explicit permission. */
  readonly isLocal: boolean;
  build(task: BuildTask): Promise<BuildOutcome>;
}

/** Instructions shared by every builder: the KB is the spec, and the KB itself is off limits. */
export function builderInstructions(kbRel: string): string {
  return [
    "You are implementing one work item in this repository. The context pack below is the specification.",
    "Rules:",
    "- Build exactly what the spec and acceptance criteria describe. Do not add features the spec does not ask for.",
    `- Do not edit the knowledge base (${kbRel || "the KB folder"}): it is the approved spec. If the spec is wrong or incomplete, stop and say so.`,
    "- Add or update automated tests for every acceptance criterion.",
    "- Follow the existing code style and structure. Keep the change small.",
    "- Do not commit; the caller reviews and commits.",
  ].join("\n");
}

export function buildPrompt(task: BuildTask, kbRel: string): string {
  const parts = [builderInstructions(kbRel), ""];
  if (task.feedback) parts.push("## Your previous attempt did not pass. Fix these problems:", "", task.feedback, "");
  parts.push(task.pack);
  return parts.join("\n");
}
