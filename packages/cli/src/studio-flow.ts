import type { KbNode } from "@kbx/spec";
import { describeChange, diffKb, planChanges, specChanges, type NodeChange } from "@kbx/planner";
import { acceptCr, approveCr, inCrScope, loadKbAt, openCr, planCr, specFingerprint, submitCr, syncWork, type FlowOptions } from "@kbx/flow";
import type { CrAction, CrDetail, CrListItem, CrWorkItem, StudioFlow } from "@kbx/studio";

const attr = (n: KbNode, k: string) => n.fm.attrs[k] as string | undefined;

interface Located {
  cr: KbNode;
  /** The KB the CR lives in: the working tree, or a snapshot of its branch. */
  nodes: KbNode[];
  /** true: the working tree (actions possible); false: read from another branch. */
  here: boolean;
}

/** Change requests for the studio, backed by git and the kbx flow. */
export function studioFlow(f: FlowOptions): StudioFlow {
  const crBranches = async () =>
    (await f.git.run(["for-each-ref", "--format=%(refname:short)", "refs/heads/cr/"])).split("\n").map((s) => s.trim()).filter(Boolean);

  /** Every CR: those in the working tree, plus open ones that so far exist only on their cr/* branch. */
  async function all(): Promise<Map<string, Located>> {
    const out = new Map<string, Located>();
    const { nodes } = await f.store.loadAll();
    for (const n of nodes) if (n.fm.type === "CR") out.set(n.fm.id, { cr: n, nodes, here: true });
    const current = await f.git.currentBranch();
    for (const b of await crBranches()) {
      if (b === current) continue;
      const snap = (await loadKbAt(f.git, b, f.kbRel)).nodes;
      for (const n of snap) if (n.fm.type === "CR" && attr(n, "branch") === b && !out.has(n.fm.id)) out.set(n.fm.id, { cr: n, nodes: snap, here: false });
    }
    return out;
  }

  async function locate(id: string): Promise<Located> {
    const l = (await all()).get(id);
    if (!l) throw new Error(`no change request ${id}`);
    return l;
  }

  async function changesOf(l: Located): Promise<{ changes: NodeChange[]; baseRev: string }> {
    const head = l.here ? "HEAD" : attr(l.cr, "branch")!;
    const baseRev = attr(l.cr, "baseRev") ?? (await f.git.mergeBase(attr(l.cr, "base") ?? (await f.git.defaultBranch(f.remote)), head));
    const base = (await loadKbAt(f.git, baseRev, f.kbRel)).nodes;
    return { changes: inCrScope(l.cr, specChanges(diffKb(base, l.nodes))), baseRev };
  }

  function workOf(l: Located, changes: NodeChange[]): { work: CrWorkItem[]; warnings: string[] } {
    const id = l.cr.fm.id;
    const stories = l.nodes.filter((n) => n.fm.type === "Story" && n.fm.edges.derived_from?.includes(id));
    if (stories.length) {
      const storyIds = new Set(stories.map((s) => s.fm.id));
      const item = (n: KbNode, parent?: string): CrWorkItem => ({ id: n.fm.id, type: n.fm.type, title: n.fm.title, state: attr(n, "state") ?? "backlog", kind: attr(n, "kind"), parent, planned: true });
      const epics = l.nodes.filter((n) => n.fm.type === "Epic" && n.fm.edges.derived_from?.includes(id));
      const tasks = l.nodes.filter((n) => n.fm.type === "Task" && n.fm.edges.part_of?.some((p) => storyIds.has(p)));
      return {
        work: [
          ...epics.map((e) => item(e)),
          ...stories.map((s) => item(s, s.fm.edges.part_of?.[0])),
          ...tasks.map((t) => item(t, t.fm.edges.part_of!.find((p) => storyIds.has(p)))),
        ],
        warnings: [],
      };
    }
    if (!changes.length) return { work: [], warnings: [] };
    // not approved yet: show what approval would plan
    const plan = planChanges({ nodes: l.nodes, changes, key: id.replace(/^CR-/, ""), title: l.cr.fm.title, cr: l.cr });
    const draft = (d: (typeof plan.stories)[number], parent?: string): CrWorkItem => ({ id: d.id, type: d.type, title: d.title, kind: d.attrs?.kind as string | undefined, parent, planned: false });
    return {
      work: [draft(plan.epic), ...plan.stories.map((s) => draft(s, plan.epic.id)), ...plan.tasks.map((t) => draft(t, t.edges?.part_of?.[0]))],
      warnings: plan.warnings,
    };
  }

  function actionsOf(l: Located, current: string): CrAction[] {
    const s = l.cr.fm.status;
    const branch = attr(l.cr, "branch");
    if (!l.here) return ["switch"];
    if (s === "proposed") {
      if (branch && branch !== current) return ["switch"];
      return (l.cr.fm.edges.changes ?? []).length ? ["submit", "approve"] : ["submit"];
    }
    if (s === "approved") return attr(l.cr, "state") === "done" ? ["accept", "plan"] : ["plan"];
    return [];
  }

  return {
    async status() {
      const host = f.host ? await f.host().catch(() => undefined) : undefined;
      return { branch: await f.git.currentBranch(), host: host?.label ?? "plain git", reviews: host?.reviews ?? false, user: f.user };
    },

    async list(): Promise<CrListItem[]> {
      return [...(await all()).values()]
        .map(({ cr, nodes }) => {
          const work: Record<string, number> = {};
          for (const s of nodes.filter((n) => n.fm.type === "Story" && n.fm.edges.derived_from?.includes(cr.fm.id))) {
            const st = attr(s, "state") ?? "backlog";
            work[st] = (work[st] ?? 0) + 1;
          }
          return {
            id: cr.fm.id,
            title: cr.fm.title,
            status: cr.fm.status,
            state: attr(cr, "state") ?? "backlog",
            branch: attr(cr, "branch"),
            pr: attr(cr, "pr"),
            changes: (cr.fm.edges.changes ?? []).length,
            work,
          };
        })
        .sort((a, b) => a.id.localeCompare(b.id));
    },

    async detail(id): Promise<CrDetail> {
      const l = await locate(id);
      const current = await f.git.currentBranch();
      const { changes, baseRev } = await changesOf(l);
      const { work, warnings } = workOf(l, changes);
      const a = l.cr.fm.attrs;
      const submitted = attr(l.cr, "submitted");
      return {
        id,
        title: l.cr.fm.title,
        status: l.cr.fm.status,
        state: attr(l.cr, "state") ?? "backlog",
        branch: attr(l.cr, "branch"),
        base: attr(l.cr, "base"),
        baseRev,
        pr: attr(l.cr, "pr"),
        requestedBy: attr(l.cr, "requestedBy"),
        approvedBy: Array.isArray(a.approvedBy) ? (a.approvedBy as string[]) : undefined,
        approvedAt: attr(l.cr, "approvedAt"),
        acceptedBy: attr(l.cr, "acceptedBy"),
        acceptedAt: attr(l.cr, "acceptedAt"),
        currentBranch: current,
        reviewedVersion: submitted ? (l.cr.fm.status === "proposed" ? submitted === specFingerprint(changes, l.nodes) : true) : null,
        changes: changes.map((c) => ({ ...c, summary: describeChange(c) })),
        work,
        warnings,
        actions: actionsOf(l, current),
      };
    },

    async open(o) {
      const r = await openCr(f, { title: o.title, summary: o.summary, requestedBy: f.user });
      return { id: r.id, message: `Opened ${r.id} on branch ${r.branch}. Edit the pages this change needs, then submit it for review.` };
    },

    async switchTo(id) {
      const l = await locate(id);
      const b = attr(l.cr, "branch");
      if (!b) throw new Error(`${id} has no branch`);
      if (!(await f.git.branchExists(b))) throw new Error(`branch ${b} no longer exists (merged and deleted?)`);
      if ((await f.git.dirty()).length) throw new Error("you have uncommitted changes; commit or stash them before switching branches");
      await f.git.switch(b);
      return { message: `Switched to ${b}. Edits you make now belong to ${id}.` };
    },

    async submit(id) {
      const r = await submitCr(f, id);
      return {
        message: `Submitted ${r.changes.length} spec change${r.changes.length === 1 ? "" : "s"} for review${r.proposed.length ? `; ${r.proposed.length} page(s) now proposed` : ""}.`,
        url: r.pr?.url,
        details: r.warnings,
      };
    },

    async approve(id, by) {
      const r = await approveCr(f, id, { by });
      return {
        message: `Approved by ${r.approvedBy.join(", ")}. Planned ${r.plan.stories.length} stor${r.plan.stories.length === 1 ? "y" : "ies"} and ${r.plan.tasks.length} task${r.plan.tasks.length === 1 ? "" : "s"}. Merge the pull request to publish the approved spec.`,
        details: r.plan.warnings,
      };
    },

    async plan(id) {
      const { plan } = await planCr(f, id);
      await f.git.commit(`kbx: re-plan ${id}`, [f.kbRel || "."]);
      return { message: `Re-planned: ${plan.stories.length} stories, ${plan.tasks.length} tasks. Board moves and your edits were kept.`, details: plan.warnings };
    },

    async accept(id) {
      const r = await acceptCr(f, id);
      if (r.blocked.length) return { message: `Not accepted yet: ${r.blocked.length} thing(s) stop it.`, details: r.blocked.map((b) => `${b.id}: ${b.reason}`) };
      return {
        message: `Accepted: ${r.verified.length} page(s) verified, and the change written back into the KB.`,
        details: [
          ...(r.writeBack?.automatic ?? []).map((a) => `Written: ${a.id}: ${a.what}`),
          ...(r.writeBack?.proposed ?? []).map((p) => `Check: ${p.id}: ${p.what}`),
          ...(r.humanOnly.length ? [`Accepted on your review (nothing a machine can check): ${r.humanOnly.join(", ")}`] : []),
        ],
      };
    },

    async sync() {
      const changes = await syncWork(f);
      return { message: changes.length ? `${changes.length} work item(s) updated.` : "Everything is up to date.", details: changes.map((c) => `${c.id}: ${c.from} → ${c.to} (${c.why})`) };
    },
  };
}
