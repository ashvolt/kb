/**
 * A node body is a sequence of human-owned Markdown and generated `kbx:auto` blocks.
 * The studio edits only the human parts; generated blocks are shown read-only
 * until someone "takes ownership" (removes the markers), per KB spec §5.2.
 */
export type Segment = { kind: "human"; md: string } | { kind: "auto"; name: string; md: string };

const RE = /<!-- kbx:auto:([\w.-]+) -->\n?([\s\S]*?)\n?<!-- \/kbx:auto:\1 -->/g;

export function splitBody(body: string): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  for (const m of body.matchAll(RE)) {
    out.push({ kind: "human", md: body.slice(last, m.index) });
    out.push({ kind: "auto", name: m[1]!, md: m[2]! });
    last = m.index! + m[0].length;
  }
  out.push({ kind: "human", md: body.slice(last) });
  return out;
}

/**
 * Canonical layout, identical to what reconcile writes: a generated block directly under its
 * heading ("## X\n<!-- …"), a blank line after it, human paragraphs separated by blank lines.
 * Unchanged pages therefore round-trip byte-identically.
 */
export function joinBody(segs: Segment[]): string {
  let out = "";
  for (const s of segs) {
    if (s.kind === "auto") {
      out += (out ? "\n" : "") + `<!-- kbx:auto:${s.name} -->\n${s.md}\n<!-- /kbx:auto:${s.name} -->`;
    } else {
      const t = s.md.trim();
      if (t) out += (out ? "\n\n" : "") + t;
    }
  }
  return out + "\n";
}

/** Human text that is only headings (section titles around generated blocks): shown, not edited. */
export function isHeadingsOnly(md: string): boolean {
  const t = md.trim();
  return t === "" || t.split("\n").every((l) => /^#{1,6} /.test(l) || l.trim() === "");
}

/**
 * The page title is edited in its own field; the body H1 mirrors it. Strip a leading H1 for
 * editing and put it back (from the current title) on save.
 */
export function stripTitle(segs: Segment[]): { segs: Segment[]; hadTitle: boolean } {
  const first = segs[0];
  const m = first?.kind === "human" ? /^\s*# [^\n]*(\n|$)/.exec(first.md) : null;
  if (!m) return { segs, hadTitle: false };
  return { segs: [{ kind: "human", md: first!.md.slice(m[0].length) }, ...segs.slice(1)], hadTitle: true };
}

export function bodyWithTitle(title: string, segs: Segment[], hadTitle: boolean): string {
  const rest = joinBody(segs);
  if (!hadTitle) return rest;
  return rest.trim() ? `# ${title}\n\n${rest}` : `# ${title}\n`;
}

/** Taking ownership turns a generated block into ordinary editable Markdown. */
export function takeOwnership(segs: Segment[], index: number): Segment[] {
  const s = segs[index];
  if (!s || s.kind !== "auto") return segs;
  const merged: Segment[] = [];
  segs.forEach((x, i) => {
    const y: Segment = i === index ? { kind: "human", md: "\n" + x.md + "\n" } : x;
    const prev = merged[merged.length - 1];
    if (prev?.kind === "human" && y.kind === "human") prev.md += y.md;
    else merged.push({ ...y });
  });
  return merged;
}
