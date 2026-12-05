import { NODE_TYPES, WORK_ITEM_STATES, WORK_ITEM_TYPES, type KbNode } from "./schema.js";
import type { ParseIssue } from "./store.js";

export interface CheckIssue {
  severity: "error" | "warning";
  id?: string;
  path?: string;
  message: string;
}

/** Spec §7 reference checks, beyond per-file schema validation. */
export function checkKb(nodes: KbNode[], parseIssues: ParseIssue[] = []): CheckIssue[] {
  const issues: CheckIssue[] = parseIssues.map((p) => ({ severity: "error", path: p.path, message: p.message }));
  const ids = new Set(nodes.map((n) => n.fm.id));

  for (const n of nodes) {
    const { fm } = n;
    const prefix = NODE_TYPES[fm.type].prefix;
    if (!fm.id.startsWith(prefix + "-"))
      issues.push({ severity: "error", id: fm.id, path: n.path, message: `id prefix should be ${prefix}- for type ${fm.type}` });

    for (const [rel, targets] of Object.entries(fm.edges))
      for (const t of targets ?? [])
        if (!ids.has(t)) issues.push({ severity: "warning", id: fm.id, path: n.path, message: `${rel} -> ${t}: no such node` });

    const state = fm.attrs.state;
    if (state !== undefined) {
      if (!WORK_ITEM_TYPES.has(fm.type))
        issues.push({ severity: "warning", id: fm.id, path: n.path, message: `attrs.state is only for work items (Epic/Story/Task/Bug/CR), not ${fm.type}` });
      else if (!(WORK_ITEM_STATES as readonly string[]).includes(String(state)))
        issues.push({ severity: "error", id: fm.id, path: n.path, message: `attrs.state "${state}" is not one of ${WORK_ITEM_STATES.join(", ")}` });
    }
  }
  return issues;
}
