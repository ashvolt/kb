/**
 * The findings register, the questions queue and the impact of a change (book structure, P4).
 *
 * Findings are exact comparisons of code with code, made with no model:
 *   - the button's word against what the code does ("Cancel order" removes the order for good);
 *   - what the screen sends against what the server requires (the form has no Items field; the server refuses
 *     an order without one);
 *   - who sees an action against who the server allows (everyone sees "Export CSV", only managers may use it);
 *   - writes with no access check found.
 * Questions are what the KB cannot settle alone: parts seen only in the code, actions only recordings saw, parts
 * nobody owns, requirements no code is tied to, and the open questions the source documents left.
 *
 * People's decisions (a finding accepted, fixed or ignored; a question answered) are kept in
 * kb/_findings/decisions.json with a hash of what they were about: when the code under one changes, it is asked
 * again. The impact of a change reads the chain from the bottom up: a file, function, API or table, then the
 * actions, parts, screens, workflow steps, features, rules, findings, tests and sign-offs above it.
 */
import { createHash } from "node:crypto";
import { CODE_DIFFERS, type CodeDiffers, type KbNode } from "@kbx/spec";
import type { Graph } from "./query.js";
import { actionOf, ownersOf, pageHostsOf, screenModel, screens, type Region, type ScreenData } from "./screen.js";
import { signoffsTouching, type Layer, type Signoffs } from "./signoff.js";

export const FINDINGS_DIR = "_findings";
export const FINDINGS_DECISIONS = "decisions.json";

export type FindingKind = "word-vs-operation" | "sends-vs-requires" | "shown-vs-allowed" | "write-without-check" | "person-vs-code";
export type FindingStatus = "open" | "accepted" | "fixed" | "ignored";
/** Who decides: the owner of the layer the finding or question is in (section 2 of the book structure). */
export type Decider = "business analyst" | "product owner" | "developer";

export interface Ref {
  id: string;
  title: string;
}

export interface Finding {
  /** `FND-slug`, from what it is about: the same on every run. */
  id: string;
  kind: FindingKind;
  /** business: it changes what a business reader is told; code: only a developer's concern. */
  layer: "business" | "code";
  /** In business words: no routes, files, code names or ids. */
  title: string;
  why: string;
  /** For developers: ids, APIs, files and lines. */
  detail: string;
  /** The pages it is about (actions, APIs, forms, objects). */
  about: string[];
  screens: Ref[];
  features: Ref[];
  capabilities: Ref[];
  decide: Decider;
  /** Code lines on both sides of the comparison. */
  evidence: string[];
  /** Of what it compares: a decision made on another hash is asked for again. */
  hash: string;
  status: FindingStatus;
  decision?: Decision;
  /** A person decided it, and the code under it changed since. */
  reopened?: boolean;
}

export type QuestionKind = "not-recorded" | "recorded-only" | "owner-unknown" | "not-traced" | "from-documents";

export interface Question {
  /** `Q-slug`. */
  id: string;
  kind: QuestionKind;
  text: string;
  why: string;
  about: string[];
  screens: Ref[];
  decide: Decider;
  hash: string;
  answer?: Decision;
  open: boolean;
  reopened?: boolean;
}

export interface Decision {
  status?: FindingStatus;
  answer?: string;
  note?: string;
  by?: string;
  at?: string;
  /** The hash of what was decided on. */
  hash?: string;
  /** For a rebuild from the KB: fix it in the new app, keep it as it is, or drop what it is about. */
  rebuild?: "fix" | "keep" | "drop";
}

export type Decisions = Record<string, Decision>;

const slug = (s: string) =>
  s
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60)
    .replace(/-$/, "");
const hashOf = (x: unknown) => createHash("sha1").update(JSON.stringify(x)).digest("hex").slice(0, 16);
const live = (n: KbNode) => n.fm.status !== "deprecated";
const ref = (n: KbNode): Ref => ({ id: n.fm.id, title: n.fm.title });
const uniqRefs = (xs: Ref[]) => [...new Map(xs.map((x) => [x.id, x])).values()];
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
/** "customerEmail" -> "Customer email". */
const human = (s: string) => {
  const t = s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

interface DataAccess {
  entity?: string;
  op?: string;
  call?: string;
  ref?: string;
}
interface Validation {
  field?: string;
  rule?: string;
  message?: string;
  in?: string;
}
export const accessOf = (api: KbNode): DataAccess[] => (Array.isArray(api.fm.attrs.dataAccess) ? (api.fm.attrs.dataAccess as DataAccess[]) : []);
export const authOf = (api: KbNode): string[] => (Array.isArray(api.fm.attrs.auth) ? (api.fm.attrs.auth as unknown[]).filter((x): x is string => typeof x === "string") : []);
export const validationOf = (api: KbNode): Validation[] => (Array.isArray(api.fm.attrs.validation) ? (api.fm.attrs.validation as Validation[]) : []);
export const methodOf = (api: KbNode) => String(api.fm.attrs.method ?? api.fm.title.split(" ")[0] ?? "").toUpperCase();

/** The role names an access check names: requireRole("admin") -> admin; the Role pages it is guarded by. */
export function rolesOf(n: KbNode, g: Graph): string[] {
  const out = new Set<string>();
  for (const a of authOf(n)) for (const m of a.matchAll(/["'`]([\w-]+)["'`]/g)) out.add(m[1]!);
  for (const r of g.out(n.fm.id, "guarded_by")) if (r.fm.type === "Role") out.add(r.fm.title);
  return [...out];
}

/** The word on a button that says the thing is kept (cancelled, archived, closed), not removed. */
const KEEP_WORD = /\b(cancel|archive|deactivate|disable|close|void|withdraw|suspend|reject|hide|retire|unpublish)\b/i;
const REMOVES = /delete|destroy|remove|drop|purge|truncate/i;
export const WRITES = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** Everything the register needs about an action: its label, screens, the APIs it calls and its owners. */
function actionFacts(g: Graph) {
  const owners = ownersOf(g);
  return g
    .select("Interaction")
    .filter(live)
    .map((a) => {
      const view = actionOf(a, g);
      const pages = [...pageHostsOf(a, g)].map((id) => g.byId.get(id)).filter((p): p is KbNode => !!p);
      const o = owners.ofAction(a.fm.id);
      return {
        a,
        label: view.label,
        condition: view.condition,
        apis: g.out(a.fm.id, "calls").filter((e) => e.fm.type === "Endpoint" && live(e)),
        pages,
        features: o.feature ? [o.feature] : [],
        capabilities: o.capability ? [o.capability] : [],
      };
    });
}

/** The findings register, from the code, with people's decisions. */
export function findings(g: Graph, decisions: Decisions = {}): Finding[] {
  const out = new Map<string, Omit<Finding, "status" | "reopened" | "decision">>();
  const acts = actionFacts(g);
  const add = (f: Omit<Finding, "status" | "reopened" | "decision">) => {
    if (!out.has(f.id)) out.set(f.id, f);
  };
  const where = (pages: KbNode[]) => (pages.length ? pages.map((p) => p.fm.title).join(", ") : "a screen");
  const code = (n: KbNode) => n.fm.evidence.code.slice(0, 2);

  for (const x of acts) {
    const { a, label, pages } = x;
    const base = { screens: pages.map(ref), features: x.features, capabilities: x.capabilities };
    for (const api of x.apis) {
      const access = accessOf(api);
      // 1. the button's word against what the code does
      const keep = label.match(KEEP_WORD)?.[1];
      const removal = access.find((d) => d.call && REMOVES.test(d.call)) ?? (methodOf(api) === "DELETE" ? access.find((d) => d.op === "write") ?? {} : undefined);
      if (keep && removal) {
        const obj = removal.entity ? removal.entity.toLowerCase() : "record";
        add({
          id: `FND-${slug(label)}-removes-${slug(obj)}`,
          kind: "word-vs-operation",
          layer: "business",
          title: `“${label}” removes the ${obj} for good`,
          why: `The word “${keep}” suggests the ${obj} is kept and marked; the system removes it, so it can no longer be seen, counted or restored.`,
          detail: `${a.fm.id} (“${label}”) calls ${api.fm.title}; the handler runs ${removal.call ? `\`${removal.call}\`` : "a delete"}${removal.ref ? ` at ${removal.ref}` : ""}.`,
          about: [a.fm.id, api.fm.id, ...g.out(api.fm.id, "writes").map((e) => e.fm.id)],
          ...base,
          decide: "business analyst",
          evidence: [...code(a), ...(removal.ref ? [removal.ref] : code(api))],
          hash: hashOf({ k: 1, label, api: api.fm.id, access }),
        });
      }

      // 2. what the screen sends against what the server requires
      const required = validationOf(api).filter((v) => v.field && (v.in ?? "body") === "body" && /notempty|required|min|nonempty/i.test(v.rule ?? "required"));
      const forms = pages.flatMap((p) => g.in(p.fm.id, "part_of").filter((f) => f.fm.type === "Form" && words(String(f.fm.attrs.submit ?? "")) === words(label)));
      if (required.length && forms.length) {
        const sent = new Set(forms.flatMap((f) => (Array.isArray(f.fm.attrs.fields) ? (f.fm.attrs.fields as { name?: string; label?: string }[]) : []).flatMap((fl) => [words(fl.name ?? ""), words(fl.label ?? "")])));
        for (const v of required.filter((r) => !sent.has(words(r.field!)))) {
          const field = human(v.field!);
          add({
            id: `FND-${slug(label)}-never-sends-${slug(v.field!)}`,
            kind: "sends-vs-requires",
            layer: "business",
            title: `“${label}”: the form has no ${field} field, and the system refuses without one`,
            why: `On ${where(pages)} the form asks for ${forms.flatMap((f) => ((f.fm.attrs.fields as { label?: string; name?: string }[] | undefined) ?? []).map((fl) => fl.label ?? fl.name)).join(", ") || "nothing"}; the system needs ${field.toLowerCase()} and answers${v.message ? ` “${v.message}”` : " with a refusal"}. Unless something else adds it, every attempt is refused.`,
            detail: `${forms.map((f) => f.fm.id).join(", ")} sends no \`${v.field}\`; ${api.fm.title} requires it (${v.rule}${v.message ? `, “${v.message}”` : ""}). Check what the submit handler of ${a.fm.id} puts in the body.`,
            about: [a.fm.id, api.fm.id, ...forms.map((f) => f.fm.id)],
            ...base,
            decide: "business analyst",
            evidence: [...code(a), ...code(api)],
            hash: hashOf({ k: 2, label, api: api.fm.id, v, forms: forms.map((f) => f.fm.attrs.fields) }),
          });
        }
      }

      // 3. who sees the action against who the server allows
      const serverRoles = rolesOf(api, g);
      const screenRoles = [...new Set(pages.flatMap((p) => rolesOf(p, g)))];
      const shownTo = [...screenRoles, ...(x.condition ? [x.condition] : [])];
      const roleSeen = (r: string) => screenRoles.includes(r) || (x.condition ?? "").toLowerCase().includes(r.toLowerCase());
      const notShownAs = serverRoles.filter((r) => !roleSeen(r));
      if (serverRoles.length && notShownAs.length) {
        const who = serverRoles.join(" or ");
        add({
          id: `FND-${slug(label)}-shown-to-all`,
          kind: "shown-vs-allowed",
          layer: "business",
          title: `Everyone who opens ${where(pages)} sees “${label}”; only ${who} may use it`,
          why: shownTo.length
            ? `The screen shows it on a condition that does not name ${who}; others who see it are refused when they use it.`
            : `The screen shows it to everyone; the system refuses anyone who is not ${who}, so most people who see it cannot use it.`,
          detail: `${a.fm.id} is shown ${x.condition ? `when \`${x.condition}\`` : "always"}${screenRoles.length ? ` on a screen for ${screenRoles.join(", ")}` : ""}; ${api.fm.title} checks ${authOf(api).map((s) => `\`${s}\``).join(", ") || who}.`,
          about: [a.fm.id, api.fm.id],
          ...base,
          decide: "business analyst",
          evidence: [...code(a), ...code(api)],
          hash: hashOf({ k: 3, label, cond: x.condition, screenRoles, auth: authOf(api) }),
        });
      }
    }
  }

  // 4. writes with no access check: a business row when people reach it from a screen, else the developer's
  for (const api of g.select("Endpoint").filter(live)) {
    const writes = WRITES.has(methodOf(api)) || accessOf(api).some((d) => d.op === "write") || g.out(api.fm.id, "writes").length > 0;
    if (!writes || rolesOf(api, g).length || authOf(api).length) continue;
    const callers = acts.filter((x) => x.apis.some((e) => e.fm.id === api.fm.id));
    const objs = g.out(api.fm.id, "writes").map((e) => e.fm.title.toLowerCase());
    const pages = uniqRefs(callers.flatMap((x) => x.pages.map(ref)));
    const restricted = callers.filter((x) => x.condition || x.pages.some((p) => rolesOf(p, g).length));
    const label = callers[0]?.label;
    // a change or a removal anyone can make is the business reader's; a creation (placing an order) is often meant
    // for everyone signed in, so it is the developer's to check unless the screen shows it only to some people
    const business = callers.length > 0 && (methodOf(api) !== "POST" || restricted.length > 0);
    add({
      id: `FND-${slug(label ?? api.fm.title)}-no-access-check`,
      kind: "write-without-check",
      layer: business ? "business" : "code",
      title: label
        ? `Anyone who reaches “${label}” can ${objs.length ? `change the ${objs.join(" and ")}` : "change what it changes"}: no access check was found`
        : `${api.fm.title} changes data with no access check found`,
      why: restricted.length
        ? `The screen shows it only to some people, but the system itself does not check who asks; anyone who sends the same request gets it done.`
        : `The system does not check who asks before it changes the data. An app-wide check, if there is one, was not found in the code read.`,
      detail: `${api.fm.title} writes ${objs.join(", ") || "data"}${accessOf(api)[0]?.call ? ` (\`${accessOf(api)[0]!.call}\`)` : ""} with no access check in its handler chain${callers.length ? `; called by ${callers.map((x) => x.a.fm.id).join(", ")}` : ""}.`,
      about: [api.fm.id, ...callers.map((x) => x.a.fm.id)],
      screens: pages,
      features: uniqRefs(callers.flatMap((x) => x.features)),
      capabilities: uniqRefs(callers.flatMap((x) => x.capabilities)),
      decide: business ? "business analyst" : "developer",
      evidence: [...api.fm.evidence.code.slice(0, 2), ...callers.flatMap((x) => x.a.fm.evidence.code.slice(0, 1))],
      hash: hashOf({ k: 4, api: api.fm.id, auth: authOf(api), access: accessOf(api), callers: callers.map((x) => [x.a.fm.id, x.condition]) }),
    });
  }

  // 5. what a person wrote on a page against what the code shows now (kept on re-read, listed by reconcile)
  const CODE_TYPES = new Set(["Endpoint", "Entity", "Table", "Interaction", "Component", "Page", "Form", "Module", "Service", "Integration", "Event", "Job"]);
  for (const n of g.nodes.filter(live)) {
    const diffs = Array.isArray(n.fm.attrs[CODE_DIFFERS]) ? (n.fm.attrs[CODE_DIFFERS] as CodeDiffers[]) : [];
    if (!diffs.length) continue;
    const code = CODE_TYPES.has(n.fm.type);
    add({
      id: `FND-${slug(n.fm.title)}-differs-from-code`,
      kind: "person-vs-code",
      layer: code ? "code" : "business",
      title: `What was written on “${n.fm.title}” differs from the code`,
      why: `${diffs.length === 1 ? "One value a person wrote or approved is" : `${diffs.length} values a person wrote or approved are`} not what the code shows now. kbx kept what was written: either it is not built that way yet (planned), or the page should take the code's value.`,
      detail: diffs.map((d) => `${n.fm.id} ${d.at}: written ${d.person}; the code shows ${d.code}`).join("; "),
      about: [n.fm.id],
      screens: [],
      features: [],
      capabilities: [],
      decide: code ? "developer" : "business analyst",
      evidence: n.fm.evidence.code.slice(0, 2),
      hash: hashOf({ k: 5, id: n.fm.id, diffs: diffs.map((d) => [d.at, d.person, d.code]) }),
    });
  }

  return [...out.values()]
    .map((f) => withDecision(f, decisions[f.id]))
    .sort((a, b) => (a.layer === b.layer ? 0 : a.layer === "business" ? -1 : 1) || a.id.localeCompare(b.id));
}

function withDecision(f: Omit<Finding, "status" | "reopened" | "decision">, d: Decision | undefined): Finding {
  if (!d?.status || d.status === "open") return { ...f, status: "open", ...(d ? { decision: d } : {}) };
  if (d.hash && d.hash !== f.hash) return { ...f, status: "open", decision: d, reopened: true };
  return { ...f, status: d.status, decision: d };
}

/** The questions the KB cannot settle alone, with people's answers. */
export function questions(g: Graph, opts: { data?: ScreenData; decisions?: Decisions } = {}): Question[] {
  const ds = opts.decisions ?? {};
  const out: Omit<Question, "open" | "reopened" | "answer">[] = [];
  const all = (rs: Region[]): Region[] => rs.flatMap((r) => [r, ...all(r.regions)]);
  const models = screens(g)
    .filter((p) => !p.fm.attrs.shell)
    .map((p) => screenModel(g, p.fm.id, { data: opts.data }))
    .filter((m): m is NonNullable<typeof m> => !!m && m.regions.length > 0);
  // owners are asked only once some part of the product is tied to a feature: before, the next step says it
  const anyOwner = models.some((m) => all(m.regions).some((r) => r.owner.kind !== "unknown"));
  for (const m of models) {
    const s = [{ id: m.screen, title: m.name }];
    if (!m.runs.recordings && !m.runs.tests)
      out.push({
        id: `Q-${slug(m.screen.replace(/^PAGE-/, ""))}-as-the-code-shows`,
        kind: "not-recorded",
        text: `Is ${m.name} as the code shows it? Nobody recorded or tested it yet.`,
        why: "Its parts and actions come from the code only; a recording confirms where each part starts and ends, and its name in the app.",
        about: [m.screen],
        screens: s,
        decide: "developer",
        hash: hashOf({ k: "nr", parts: all(m.regions).map((r) => [r.id, r.actions.map((a) => a.id)]) }),
      });
    for (const x of m.runs.recordedOnly)
      out.push({
        id: `Q-${slug(m.screen.replace(/^PAGE-/, ""))}-where-is-${slug(x.label)}`,
        kind: "recorded-only",
        text: `People did “${x.label}” on ${m.name} (in ${x.where}); the code scan did not find it. Where is it built?`,
        why: "An action only the recordings saw has no part, owner or code in the book until it is found.",
        about: [m.screen],
        screens: s,
        decide: "developer",
        hash: hashOf({ k: "ro", x: [x.label, x.where] }),
      });
    const unknown = anyOwner ? all(m.regions).filter((r) => r.owner.kind === "unknown") : [];
    if (unknown.length)
      out.push({
        id: `Q-${slug(m.screen.replace(/^PAGE-/, ""))}-whose-parts`,
        kind: "owner-unknown",
        text: `Whose ${unknown.length === 1 ? "is" : "are"} ${unknown.map((r) => r.name).join(", ")} on ${m.name}?`,
        why: "No feature in the KB is tied to their code, so they belong to no capability yet. Set the owner in the studio's Screen map, or group their code into a feature.",
        about: [m.screen, ...unknown.map((r) => r.component)],
        screens: s,
        decide: "product owner",
        hash: hashOf({ k: "ou", parts: unknown.map((r) => r.id) }),
      });
  }
  // requirements no code is tied to: the feature that satisfies them has no screen, API or component
  for (const r of g.select("Requirement").filter(live)) {
    const feats = g.in(r.fm.id, "satisfies").filter((f) => f.fm.type === "Feature");
    const built = feats.some((f) => g.in(f.fm.id, "implements").length > 0);
    if (built) continue;
    out.push({
      id: `Q-where-is-${slug(r.fm.title)}`.slice(0, 70).replace(/-$/, ""),
      kind: "not-traced",
      text: `Where is “${r.fm.title}” built? No code is tied to it yet.`,
      why: feats.length ? `It is part of ${feats.map((f) => f.fm.title).join(", ")}, which no screen, API or component implements in the KB.` : "No feature satisfies it in the KB.",
      about: [r.fm.id, ...feats.map((f) => f.fm.id)],
      screens: [],
      decide: "business analyst",
      hash: hashOf({ k: "nt", feats: feats.map((f) => [f.fm.id, g.in(f.fm.id, "implements").length]) }),
    });
  }
  // the open questions the source documents left
  for (const n of g.nodes.filter(live))
    for (const q of Array.isArray(n.fm.attrs.openQuestions) ? (n.fm.attrs.openQuestions as unknown[]) : [])
      if (typeof q === "string" && q.trim())
        out.push({
          id: `Q-${createHash("sha1").update(`${n.fm.id}\n${q.trim()}`).digest("hex").slice(0, 10)}`,
          kind: "from-documents",
          text: q.trim(),
          why: `Left open by the documents about ${n.fm.title}.`,
          about: [n.fm.id],
          screens: [],
          decide: "business analyst",
          hash: hashOf({ k: "fd", q: q.trim() }),
        });
  const seen = new Set<string>();
  return out
    .filter((q) => (seen.has(q.id) ? false : (seen.add(q.id), true)))
    .map((q) => {
      const d = ds[q.id];
      if (!d?.answer) return { ...q, open: true };
      if (d.hash && d.hash !== q.hash) return { ...q, answer: d, open: true, reopened: true };
      return { ...q, answer: d, open: false };
    });
}

/** One queue of what needs a decision: open findings, then open questions; a business reader's or a developer's. */
export interface QueueItem {
  id: string;
  kind: FindingKind | QuestionKind;
  text: string;
  why: string;
  affects: string[];
  decide: Decider;
  reopened?: boolean;
}

export function decisionQueue(fs: Finding[], qs: Question[], view: "business" | "developer" = "business"): QueueItem[] {
  const affects = (x: { screens: Ref[]; capabilities?: Ref[] }) => [...(x.capabilities ?? []).map((c) => c.title), ...x.screens.map((s) => s.title)];
  const items: QueueItem[] = [
    ...fs.filter((f) => f.status === "open" && (view === "developer" || f.layer === "business")).map((f) => ({ id: f.id, kind: f.kind, text: f.title, why: f.why, affects: affects(f), decide: f.decide, ...(f.reopened ? { reopened: true } : {}) })),
    ...qs.filter((q) => q.open && (view === "developer" ? q.decide === "developer" || q.kind === "recorded-only" : q.decide !== "developer")).map((q) => ({ id: q.id, kind: q.kind, text: q.text, why: q.why, affects: affects(q), decide: q.decide, ...(q.reopened ? { reopened: true } : {}) })),
  ];
  return items.sort((a, b) => Number(!!b.reopened) - Number(!!a.reopened));
}

const COMPARED: Record<FindingKind, string> = {
  "word-vs-operation": "the button's word against what the code does",
  "sends-vs-requires": "what the screen sends against what the server requires",
  "shown-vs-allowed": "who sees the action against who the server allows",
  "write-without-check": "a change to data against the access checks",
  "person-vs-code": "what a person wrote on a page against what the code shows now",
};

const STATUS_WORDS: Record<FindingStatus, string> = { open: "open", accepted: "accepted as it is", fixed: "fixed", ignored: "ignored" };
const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

/** The register as markdown. Business: rows that change what a business reader is told, no code. Developer: all rows, with evidence. */
export function findingsMarkdown(fs: Finding[], view: "business" | "developer" = "business"): string {
  const dev = view === "developer";
  const rows = fs.filter((f) => dev || f.layer === "business");
  if (!rows.length) return "_No findings: the comparisons found nothing to report._";
  const out: string[] = [];
  if (!dev) {
    const code = fs.filter((f) => f.layer === "code").length;
    out.push("| Finding | Why it matters | Affects | Decides | State | Reference |", "|---|---|---|---|---|---|");
    for (const f of rows)
      out.push(`| ${esc(f.title)} | ${esc(f.why)} | ${esc([...f.capabilities.map((c) => c.title), ...f.screens.map((s) => s.title)].join(", ") || "not known")} | ${f.decide} | ${state(f)} | ${f.id} |`);
    if (code) out.push("", `${code} more finding(s) only a developer can act on (the developer's register lists them).`);
    return out.join("\n");
  }
  for (const f of rows) {
    out.push(`### ${f.id}`, "", `**${esc(f.title)}** (${f.layer === "business" ? "changes a business statement" : "code only"}; compared: ${COMPARED[f.kind]}; ${state(f)})`, "", f.why, "", f.detail);
    if (f.evidence.length) out.push("", `Evidence: ${[...new Set(f.evidence)].map((e) => `\`${e}\``).join(", ")}`);
    if (f.decision?.note) out.push("", `Note: ${f.decision.note}`);
    out.push("");
  }
  return out.join("\n").trimEnd();
}

const state = (f: Finding) => (f.reopened ? `asked again: the code changed since it was ${STATUS_WORDS[f.decision!.status!]}` : f.decision?.status && f.decision.status !== "open" ? `${STATUS_WORDS[f.status]}${f.decision.by ? ` by ${f.decision.by}` : ""}${f.decision.at ? ` on ${f.decision.at}` : ""}` : "open");

/** The queue as markdown (B12; the developer's part of it in D0). */
export function queueMarkdown(items: QueueItem[], view: "business" | "developer" = "business"): string {
  if (!items.length) return "_Nothing waits for a decision._";
  const out = ["| Item | Why | Affects | Who decides | Reference |", "|---|---|---|---|---|"];
  for (const q of items) out.push(`| ${q.reopened ? "**Asked again.** " : ""}${esc(q.text)} | ${esc(q.why)} | ${esc(q.affects.join(", ") || "-")} | ${q.decide} | ${view === "developer" || q.id.startsWith("FND-") || q.id.startsWith("Q-") ? q.id : ""} |`);
  return out.join("\n");
}

// ---------------------------------------------------------------------------- impact

export interface Impact {
  target: string;
  /** What the target matched in the KB. */
  matched: Ref[];
  actions: (Ref & { label: string })[];
  regions: { screen: string; screenName: string; id: string; name: string; confirmed?: boolean }[];
  screens: Ref[];
  steps: { flow: string; title: string; n: number; text: string; test: boolean }[];
  features: Ref[];
  capabilities: Ref[];
  rules: { id?: string; text: string }[];
  findings: Ref[];
  tests: Ref[];
  /** What people signed or confirmed that this change asks them to check again. */
  signoffs: { what: string; id: string; layer?: Layer }[];
}

const TEST_SOURCES = new Set(["playwright", "cypress"]);

/** What a target names: a node id, "METHOD /path", a route or API path, a file (or part of its path), a function, or a business object or table. */
export function resolveTarget(g: Graph, target: string): KbNode[] {
  const t = target.trim().replace(/\\/g, "/");
  if (!t) return [];
  const byId = g.byId.get(t);
  if (byId) return [byId];
  const nodes = g.nodes.filter(live);
  const m = t.match(/^(GET|POST|PUT|PATCH|DELETE)\s+(\S+)$/i);
  const pathEq = (n: KbNode, p: string) => [n.fm.attrs.rawPath, n.fm.attrs.path, n.fm.attrs.route].some((x) => typeof x === "string" && x === p);
  if (m) return nodes.filter((n) => n.fm.type === "Endpoint" && methodOf(n) === m[1]!.toUpperCase() && pathEq(n, m[2]!));
  if (t.startsWith("/")) return nodes.filter((n) => (n.fm.type === "Endpoint" || n.fm.type === "Page") && pathEq(n, t));
  if (/[/.]/.test(t)) {
    const file = t.replace(/#.*$/, "").replace(/^\.\//, "");
    const hit = nodes.filter((n) => n.fm.evidence.code.some((c) => {
      const f = c.replace(/#.*$/, "");
      return f === file || f.endsWith(`/${file}`) || f.startsWith(`${file}/`);
    }));
    if (hit.length) return hit;
  }
  const lower = t.toLowerCase();
  const fn = nodes.filter((n) => {
    const a = n.fm.attrs as { chain?: unknown; handler?: unknown; dataAccess?: unknown };
    const chain = Array.isArray(a.chain) ? a.chain.map(String) : [];
    return chain.some((c) => c === t || c.endsWith(`.${t}`)) || a.handler === t || accessOf(n).some((d) => d.call === t || d.call?.endsWith(`.${t}`));
  });
  if (fn.length) return fn;
  return nodes.filter((n) => n.fm.type === "Entity" && [n.fm.title, n.fm.attrs.table, n.fm.attrs.collection, n.fm.id.replace(/^ENT-/, "")].some((x) => typeof x === "string" && x.toLowerCase() === lower));
}

/** The impact of changing a target: the chain read from the bottom up. */
export function impactOf(g: Graph, target: string, opts: { data?: ScreenData; findings?: Finding[]; signed?: Signoffs } = {}): Impact {
  const seeds = resolveTarget(g, target);
  const apis = new Set<string>();
  const comps = new Set<string>();
  const acts = new Set<string>();
  const pages = new Set<string>();
  const ents = new Set<string>();
  const feats = new Set<string>();
  for (const s of seeds) {
    const t = s.fm.type;
    if (t === "Entity") ents.add(s.fm.id);
    else if (t === "Endpoint") apis.add(s.fm.id);
    else if (t === "Component") comps.add(s.fm.id);
    else if (t === "Interaction") acts.add(s.fm.id);
    else if (t === "Page") pages.add(s.fm.id);
    else if (t === "Feature") feats.add(s.fm.id);
    else if (t === "Capability") for (const f of g.in(s.fm.id, "realizes")) feats.add(f.fm.id);
    else if (t === "Form") for (const p of g.out(s.fm.id, "part_of")) if (p.fm.type === "Page") pages.add(p.fm.id);
  }
  for (const f of feats) for (const m of g.in(f, "implements")) ({ Endpoint: apis, Component: comps, Interaction: acts, Page: pages } as Record<string, Set<string>>)[m.fm.type]?.add(m.fm.id);
  // up from the data: the APIs that read or write it
  for (const e of ents) for (const x of g.in(e)) if (x.fm.type === "Endpoint") apis.add(x.fm.id);
  // up from the APIs: the actions and components that call them
  for (const a of apis) for (const x of g.in(a, "calls")) (x.fm.type === "Interaction" ? acts : x.fm.type === "Component" ? comps : new Set<string>()).add(x.fm.id);
  // a component: its actions; an action: its components
  for (const c of [...comps]) for (const x of g.in(c, "part_of")) if (x.fm.type === "Interaction") acts.add(x.fm.id);
  for (const a of acts) for (const x of g.out(a, "part_of")) if (x.fm.type === "Component") comps.add(x.fm.id);
  // the screens: those that render the components (through parents), those the actions are on
  const up = (id: string, depth = 0, seen = new Set<string>()) => {
    if (seen.has(id) || depth > 6) return;
    seen.add(id);
    for (const p of g.in(id, "renders")) (p.fm.type === "Page" ? pages.add(p.fm.id) : up(p.fm.id, depth + 1, seen));
  };
  for (const c of comps) up(c);
  // the parts: each region of those screens drawn by an affected component or holding an affected action
  const regions: Impact["regions"] = [];
  for (const p of pages) {
    const m = screenModel(g, p, { data: opts.data });
    if (!m) continue;
    const walk = (rs: Region[]) => {
      for (const r of rs) {
        if (comps.has(r.component) || r.actions.some((a) => acts.has(a.id))) regions.push({ screen: p, screenName: m.name, id: r.id, name: r.name, ...(r.confirmed ? { confirmed: true } : {}) });
        walk(r.regions);
      }
    };
    walk(m.regions);
  }
  // workflow steps that went through it
  const steps: Impact["steps"] = [];
  const tests = new Map<string, Ref>();
  for (const fl of g.select("UserFlow").filter(live)) {
    const test = TEST_SOURCES.has(String(fl.fm.attrs.source ?? ""));
    for (const s of (Array.isArray(fl.fm.attrs.steps) ? fl.fm.attrs.steps : []) as { n: number; text: string; interaction?: string; endpoint?: string; page?: string; kind?: string }[]) {
      const hit = (s.interaction && acts.has(s.interaction)) || (s.endpoint && apis.has(s.endpoint)) || (s.page && seeds.some((x) => x.fm.id === s.page) && /^(open|see)$/.test(s.kind ?? ""));
      if (!hit) continue;
      steps.push({ flow: fl.fm.id, title: fl.fm.title, n: s.n, text: s.text, test });
      if (test) tests.set(fl.fm.id, ref(fl));
    }
  }
  // features and capabilities
  const owners = ownersOf(g);
  const fRefs: Ref[] = [...feats].map((id) => g.byId.get(id)).filter((n): n is KbNode => !!n).map(ref);
  for (const a of acts) {
    const o = owners.ofAction(a);
    if (o.feature) fRefs.push(o.feature);
  }
  for (const id of [...apis, ...comps, ...pages]) {
    const o = owners.ofNode(id);
    if (o.feature) fRefs.push(o.feature);
  }
  const features = uniqRefs(fRefs);
  const capabilities = uniqRefs(features.flatMap((f) => g.out(f.id, "realizes").filter((c) => c.fm.type === "Capability").map(ref)));
  // rules: the business rules of those features, and the checks the APIs make
  const rules: Impact["rules"] = [];
  for (const f of features) for (const r of g.in(f.id, "part_of")) if (r.fm.type === "BusinessRule" && live(r)) rules.push({ id: r.fm.id, text: r.fm.title });
  for (const a of apis) {
    const api = g.byId.get(a)!;
    for (const v of validationOf(api)) if (v.message) rules.push({ text: `${v.message} (checked by the system)` });
    for (const r of rolesOf(api, g)) rules.push({ text: `Only ${r} (checked by the system)` });
  }
  // tests: test pages that verify any of it
  const all = new Set([...apis, ...comps, ...acts, ...pages, ...ents, ...features.map((f) => f.id)]);
  for (const id of all) for (const x of g.in(id)) if (x.fm.type === "TestCase" && live(x)) tests.set(x.fm.id, ref(x));
  const fs = (opts.findings ?? findings(g)).filter((f) => f.about.some((id) => all.has(id)));
  const signoffs: Impact["signoffs"] = [
    ...regions.filter((r) => r.confirmed).map((r) => ({ what: `the part ${r.name} on ${r.screenName}`, id: r.id })),
    ...[...features, ...capabilities].map((x) => g.byId.get(x.id)).filter((n): n is KbNode => !!n && (n.fm.status === "approved" || n.fm.status === "verified")).map((n) => ({ what: `${n.fm.type === "Feature" ? "the feature" : "the capability"} ${n.fm.title}`, id: n.fm.id })),
    ...fs.filter((f) => f.status !== "open").map((f) => ({ what: `the decision on “${f.title}”`, id: f.id })),
  ];
  // people's sign-offs (kbx signoff) over anything the change reaches, per layer
  if (opts.signed && seeds.length) {
    const reached = new Set([...all, ...pages, ...regions.map((r) => r.id), ...capabilities.map((c) => c.id), ...[...ents]]);
    for (const s of signoffsTouching(g, opts.signed, reached, opts.data))
      if (!signoffs.some((x) => x.id === s.id && x.layer === s.layer)) signoffs.push({ what: `the ${s.layer === "business" ? "business" : "developer's"} sign-off of ${s.title}`, id: s.id, layer: s.layer });
  }
  const actRefs = [...acts].map((id) => g.byId.get(id)).filter((n): n is KbNode => !!n).map((n) => ({ ...ref(n), label: actionOf(n, g).label }));
  return {
    target,
    matched: seeds.map(ref),
    actions: actRefs,
    regions,
    screens: [...pages].map((id) => g.byId.get(id)).filter((n): n is KbNode => !!n).map(ref),
    steps,
    features,
    capabilities,
    rules: [...new Map(rules.map((r) => [r.text, r])).values()],
    findings: fs.map((f) => ({ id: f.id, title: f.title })),
    tests: [...tests.values()],
    signoffs,
  };
}

/** The impact as markdown: business words (B10) or with ids (D9). */
export function impactMarkdown(r: Impact, view: "business" | "developer" = "business"): string {
  const dev = view === "developer";
  if (!r.matched.length) return `Nothing in the KB matches “${r.target}”. Give a page id, an API (\`GET /api/orders\`), a route, a file, a function, or a business object.`;
  const out: string[] = [];
  const list = (title: string, xs: string[]) => {
    if (xs.length) out.push(`**${title}** ${xs.join("; ")}.`);
  };
  if (dev) list("Matched:", r.matched.map((m) => `${m.title} (${m.id})`));
  list("Capabilities:", r.capabilities.map((c) => (dev ? `${c.title} (${c.id})` : c.title)));
  list("Features:", r.features.map((f) => (dev ? `${f.title} (${f.id})` : f.title)));
  list("Screens:", r.screens.map((s) => (dev ? `${s.title} (${s.id})` : s.title)));
  const part = (x: Impact["regions"][number]) => (x.name === x.screenName ? `the main part of ${x.screenName}` : `${x.name} on ${x.screenName}`);
  list("Parts of screens:", r.regions.map((x) => (dev ? `${part(x)} (${x.id})` : part(x))));
  list("Actions:", r.actions.map((a) => (dev ? `“${a.label}” (${a.id})` : `“${a.label}”`)));
  const flows = [...new Map(r.steps.map((s) => [s.flow, s])).values()];
  list(
    "Workflows that go through it:",
    flows.map((f) => {
      const ns = r.steps.filter((s) => s.flow === f.flow).map((s) => s.n);
      return `${f.title}${f.test ? " (a test)" : ""}, step ${ns.join(", ")}${dev ? ` (${f.flow})` : ""}`;
    }),
  );
  list("Rules:", r.rules.map((x) => x.text));
  list("Findings:", r.findings.map((f) => (dev ? `${f.title} (${f.id})` : f.title)));
  list("Tests:", r.tests.map((t) => (dev ? `${t.title} (${t.id})` : t.title)));
  if (r.signoffs.length) out.push(`**Check again:** ${r.signoffs.map((s) => s.what).join("; ")}.`);
  if (!r.tests.length) out.push(dev ? "**No test** goes through it: check it by hand, or record it (`kbx watch`)." : "**No test** goes through it: check it by hand, or record it being used.");
  return out.join("\n\n");
}

/** A block for a pull-request description: the ids the change touches, the same list the business analyst receives. */
export function prBlock(r: Impact): string {
  const flows = [...new Map(r.steps.map((s) => [s.flow, s])).values()].map((f) => `${f.flow} step ${r.steps.filter((s) => s.flow === f.flow).map((s) => s.n).join(", ")}`);
  const lines = [
    "<!-- kbx:impact -->",
    "### What this change touches",
    "",
    `- Capabilities: ${r.capabilities.map((c) => c.id).join(", ") || "none found"}`,
    `- Features: ${r.features.map((c) => c.id).join(", ") || "none found"}`,
    `- Screens and parts: ${[...r.regions.map((x) => x.id), ...r.screens.filter((s) => !r.regions.some((x) => x.screen === s.id)).map((s) => s.id)].join(", ") || "none found"}`,
    `- Workflow steps: ${flows.join("; ") || "none recorded"}`,
    `- Findings: ${r.findings.map((f) => f.id).join(", ") || "none"}`,
    `- Tests: ${r.tests.map((t) => t.id).join(", ") || "none: check by hand"}`,
    ...(r.signoffs.length ? [`- To check again: ${r.signoffs.map((s) => (s.layer ? `${s.id} (${s.layer})` : s.id)).join(", ")}`] : []),
    "<!-- /kbx:impact -->",
  ];
  return lines.join("\n");
}

/** One impact for several targets (the files a pull request changes): every list joined, each item once. */
export function mergeImpacts(rs: Impact[], target: string): Impact {
  const by = <T,>(xs: T[], key: (x: T) => string) => [...new Map(xs.map((x) => [key(x), x])).values()];
  const flat = <K extends keyof Impact>(k: K) => rs.flatMap((r) => r[k] as unknown as never[]);
  return {
    target,
    matched: by(flat("matched") as Ref[], (x) => x.id),
    actions: by(flat("actions") as Impact["actions"], (x) => x.id),
    regions: by(flat("regions") as Impact["regions"], (x) => x.id),
    screens: by(flat("screens") as Ref[], (x) => x.id),
    steps: by(flat("steps") as Impact["steps"], (x) => `${x.flow}#${x.n}`),
    features: by(flat("features") as Ref[], (x) => x.id),
    capabilities: by(flat("capabilities") as Ref[], (x) => x.id),
    rules: by(flat("rules") as Impact["rules"], (x) => x.text),
    findings: by(flat("findings") as Ref[], (x) => x.id),
    tests: by(flat("tests") as Ref[], (x) => x.id),
    signoffs: by(flat("signoffs") as Impact["signoffs"], (x) => `${x.id} ${x.layer ?? ""}`),
  };
}

// ---------------------------------------------------------------------------- decisions

/**
 * Record a person's decision on a finding (status: accepted, fixed, ignored, or open to take it back) or an answer
 * to a question (an empty answer takes it back), with the hash of what it was decided on: when that changes, it is
 * asked again. Kept in kb/_findings/decisions.json. Returns the item as it now stands, or why it was refused.
 */
export async function recordDecision(
  kbRoot: string,
  g: Graph,
  id: string,
  change: { status?: string; answer?: string; note?: string; by?: string; rebuild?: string },
  opts: { data?: ScreenData; decisions?: Decisions } = {},
): Promise<{ finding?: Finding; question?: Question } | { error: string }> {
  const { readFile, writeFile, mkdir } = await import("node:fs/promises");
  const path = (await import("node:path")).default;
  const file = path.join(kbRoot, FINDINGS_DIR, FINDINGS_DECISIONS);
  let ds: Decisions = opts.decisions ?? {};
  try {
    ds = JSON.parse(await readFile(file, "utf8")) as Decisions;
  } catch {
    /* none yet */
  }
  const at = new Date().toISOString().slice(0, 10);
  const note = change.note?.replace(/\s+/g, " ").trim().slice(0, 500) || undefined;
  const who = change.by ? { by: change.by } : {};
  if (id.startsWith("FND-")) {
    const f = findings(g, ds).find((x) => x.id === id);
    if (!f) return { error: `no finding ${id}` };
    const rb = change.rebuild as Decision["rebuild"] | undefined;
    if (rb !== undefined && !["fix", "keep", "drop"].includes(rb)) return { error: "rebuild: fix, keep or drop" };
    const status = change.status as FindingStatus | undefined;
    if (!rb && (!status || !["open", "accepted", "fixed", "ignored"].includes(status))) return { error: "status: open, accepted, fixed or ignored (or --rebuild fix, keep or drop)" };
    if (status && !["open", "accepted", "fixed", "ignored"].includes(status)) return { error: "status: open, accepted, fixed or ignored" };
    const was = ds[id];
    const keepRebuild = rb ?? was?.rebuild;
    const keepStatus = status === "open" ? undefined : (status ?? was?.status);
    if (!keepStatus && !keepRebuild) delete ds[id];
    else ds[id] = { ...(keepStatus ? { status: keepStatus } : {}), ...(keepRebuild ? { rebuild: keepRebuild } : {}), ...(note ? { note } : was?.note ? { note: was.note } : {}), ...who, at, hash: f.hash };
  } else if (id.startsWith("Q-")) {
    const q = questions(g, { data: opts.data, decisions: ds }).find((x) => x.id === id);
    if (!q) return { error: `no question ${id}` };
    const answer = change.answer?.replace(/\s+/g, " ").trim().slice(0, 1000);
    if (!answer) delete ds[id];
    else ds[id] = { answer, ...(note ? { note } : {}), ...who, at, hash: q.hash };
  } else return { error: "an id: FND-… or Q-…" };
  await mkdir(path.dirname(file), { recursive: true });
  const sorted = Object.fromEntries(Object.entries(ds).sort(([a], [b]) => a.localeCompare(b)));
  await writeFile(file, `${JSON.stringify(sorted, null, 2)}\n`, "utf8");
  if (id.startsWith("FND-")) return { finding: findings(g, ds).find((x) => x.id === id)! };
  return { question: questions(g, { data: opts.data, decisions: ds }).find((x) => x.id === id)! };
}
