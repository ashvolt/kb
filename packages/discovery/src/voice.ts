import { getAutoBlock, type KbNode, type NodeType } from "@kbx/spec";

/**
 * Who a piece of writing is for. Business pages (what people can do, the screens they use, the words of the
 * product) are read by managers, business analysts and people new to the product, who never saw the code; the
 * pages about the code (components, APIs, data, modules, services) by developers new to it. Each gets its own
 * voice in the writer's prompt, and the product's glossary words that the facts use, so a word means the same
 * on every page.
 */
export type Audience = "business" | "technical";

const BUSINESS: ReadonlySet<NodeType> = new Set<NodeType>([
  "Product", "Stakeholder", "Capability", "Area", "Term", "Requirement", "Objective", "Kpi", "Risk",
  "Feature", "UserFlow", "BusinessRule", "Role", "Persona", "AcceptanceCriteria", "Page", "Integration",
]);

export const audienceOf = (type: NodeType): Audience => (BUSINESS.has(type) ? "business" : "technical");

export const VOICE: Record<Audience, string> = {
  business: `Readers: business people, managers and people new to the product. They use the application; they have not seen its code.
- Write what a person can do, what happens, and what it means for their work.
- Never write code names: no function, class, component, file, folder, table or column names, no URLs, API paths or HTTP methods (GET, POST). Say "the order list", not "OrderListComponent"; "saves the order", not "POST /api/orders".
- Name screens, buttons and fields as people see them on the screen.
- Use the product's own words as the glossary defines them, and the same word for the same thing every time.`,
  technical: `Readers: developers new to this codebase.
- Name components, APIs, files and data exactly as the code writes them, so they can find them.
- Say what each part does, what it reads and writes, and what it connects to.
- Use the product's own words as the glossary defines them for what the code handles.`,
};

/** Product names written in camel case that are not code: they may stand in business text. */
const BRANDS = /^(PayPal|GitHub|GitLab|JavaScript|TypeScript|PowerPoint|SharePoint|YouTube|LinkedIn|WhatsApp|OneDrive|iPhone|iPad|iOS|macOS|eBay|OAuth|PostgreSQL|MySQL|MongoDB|DocuSign|QuickBooks|HubSpot|WordPress|DevOps|FedEx|McDonald|SaaS|tRPC|gRPC|jQuery|PDFs?|URLs?|APIs?|IDs?)$/;

/**
 * Code names in a text meant for business readers: identifiers in camel, Pascal or snake case, file names,
 * API paths, HTTP methods, calls and code in backticks. Words in `allowed` (the page's own title, glossary
 * words) are not counted.
 */
export function codeWords(text: string, allowed: Iterable<string> = []): string[] {
  const ok = new Set([...allowed].flatMap((a) => a.split(/[\s/]+/)).map((w) => w.toLowerCase()));
  const found = new Set<string>();
  const add = (w: string) => {
    const word = w.trim();
    if (!word || BRANDS.test(word) || ok.has(word.toLowerCase())) return;
    found.add(word);
  };
  for (const m of text.matchAll(/`([^`\n]{1,60})`/g)) add(m[1]!);
  for (const m of text.matchAll(/\b(GET|POST|PUT|PATCH|DELETE)\s+\/\S*/g)) add(m[0]);
  for (const m of text.matchAll(/(^|[\s(])(\/(?:api|v\d)\b[\w/:{}.-]*)/gi)) add(m[2]!);
  // a file, not a framework's name (Next.js, Node.js)
  for (const m of text.matchAll(/\b[\w.-]+\.(?:tsx?|jsx?|cs|java|py|rb|go|php|vue|svelte|sql|kt|scala)\b/g)) if (!/^[A-Z][a-z]+\.js$/.test(m[0])) add(m[0]);
  for (const m of text.matchAll(/\b[A-Za-z_]\w*\(\)/g)) add(m[0]);
  for (const m of text.matchAll(/\b[a-z]+(?:[A-Z][a-z0-9]*)+\b/g)) add(m[0]);
  for (const m of text.matchAll(/\b[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]+)+\b/g)) add(m[0]);
  for (const m of text.matchAll(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g)) add(m[0]);
  // "/api/orders" inside "POST /api/orders", "useOrders" inside "useOrders()": said once
  return [...found].filter((w) => ![...found].some((o) => o !== w && o.includes(w)));
}

/** Why a text does not suit its readers, or undefined. Only business readers are checked. */
export function voiceProblem(text: string, audience: Audience, allowed: Iterable<string> = []): string | undefined {
  if (audience !== "business") return undefined;
  const words = codeWords(text, allowed);
  if (!words.length) return undefined;
  return `code names a business reader does not know (${words.slice(0, 5).map((w) => `"${w}"`).join(", ")}): say what they are in the product's words`;
}

export interface GlossaryTerm {
  title: string;
  definition: string;
  synonyms: string[];
}

const live = (n: KbNode) => n.fm.status !== "stale" && n.fm.status !== "deprecated";

/** The glossary as the KB holds it: written terms with a definition (from people, documents or kbx). */
export function glossaryOf(nodes: KbNode[]): GlossaryTerm[] {
  const out: GlossaryTerm[] = [];
  for (const n of nodes) {
    if (n.fm.type !== "Term" || !live(n)) continue;
    const definition = termDefinition(n);
    if (!definition) continue;
    const syn = (n.fm.attrs as { synonyms?: unknown }).synonyms;
    out.push({ title: n.fm.title, definition, synonyms: Array.isArray(syn) ? syn.filter((s): s is string => typeof s === "string") : [] });
  }
  return out.sort((a, b) => a.title.localeCompare(b.title));
}

/** A term's definition: its summary, else its first paragraph; not a placeholder or a TBD note. */
function termDefinition(n: KbNode): string | undefined {
  // a summary the person took over (markers removed) is the first paragraph under its heading
  const human = () => n.body.match(/^## Summary[ \t]*\n+([\s\S]*?)(?:\n\s*\n|\n##|$)/m)?.[1];
  const text = (getAutoBlock(n.body, "summary") ?? human() ?? "").replace(/<!--[^>]*-->\n?/g, "").trim();
  if (!text || /^_/.test(text)) return undefined;
  return text.replace(/\s+/g, " ");
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const mentions = (text: string, word: string) => new RegExp(`\\b${escape(word)}s?\\b`, "i").test(text);

/** The glossary words a text uses (by title or synonym), at most `max`. */
export function termsIn(text: string, glossary: GlossaryTerm[], max = 12): GlossaryTerm[] {
  return glossary.filter((t) => [t.title, ...t.synonyms].some((w) => w.length > 2 && mentions(text, w))).slice(0, max);
}

/** The part of a prompt that gives the glossary words its facts use; empty when there are none. */
export function glossaryNote(text: string, glossary: GlossaryTerm[]): string {
  const used = termsIn(text, glossary);
  if (!used.length) return "";
  const cut = (d: string) => (d.length > 200 ? `${d.slice(0, 197).replace(/\s+\S*$/, "")}…` : d);
  return `Words of this product, as its glossary defines them (use them so):\n${used.map((t) => `- ${t.title}${t.synonyms.length ? ` (also: ${t.synonyms.join(", ")})` : ""}: ${cut(t.definition)}`).join("\n")}`;
}

/** The system prompt for a writer: its own rules, then the readers' voice. */
export const withVoice = (system: string, audience: Audience) => `${system}\n\n${VOICE[audience]}`;
