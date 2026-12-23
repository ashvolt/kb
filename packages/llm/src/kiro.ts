import { execFile } from "node:child_process";

/**
 * The models kiro-cli offers this account (`kiro-cli chat --list-models`), so a person can pick
 * one for kbx's writer and critic. Kiro documents the command and a `--format json` variant but not
 * the output's shape, so both are read leniently: JSON first, plain text as a fallback.
 */

export interface KiroModel {
  /** What `kiro-cli chat --model <id>` takes. */
  id: string;
  /** Display name, when Kiro gives one ("Claude Sonnet 4.6"). */
  name?: string;
  /** Anything else Kiro says about it (credit rate, context, status). */
  note?: string;
  /** Kiro's default or the current model. */
  isDefault?: boolean;
}

export interface KiroModelList {
  models: KiroModel[];
  /** "json" or "text": how the list was read. */
  format: "json" | "text";
}

const ANSI = /\x1b\[[0-9;?]*[ -\/]*[@-~]/g;
const ID_RE = /^[a-z0-9][a-z0-9._:\/-]*$/i;

/** Run kiro-cli and read its model list. Throws with kiro-cli's own message when it fails. */
export async function listKiroModels(command = "kiro-cli", opts: { timeoutMs?: number; cwd?: string } = {}): Promise<KiroModelList> {
  const win = process.platform === "win32";
  const q = (a: string) => (!win || /^[\w@%+=:,./\\-]+$/.test(a) ? a : `"${a.replace(/"/g, '\\"')}"`);
  const run = (args: string[]) =>
    new Promise<{ ok: boolean; out: string; err: string }>((resolve) => {
      // Windows: .cmd shims need a shell, so the command and its arguments are quoted and given as one command
      // line (an argument list with a shell is deprecated in Node: DEP0190)
      const o = { timeout: opts.timeoutMs ?? 60_000, cwd: opts.cwd, windowsHide: true, shell: win, env: { ...process.env, NO_COLOR: "1", KIRO_LOG_NO_COLOR: "1" } };
      const done = (e: Error | null, out: string | Buffer, err: string | Buffer) => resolve({ ok: !e, out: String(out ?? ""), err: String(err || e?.message || "") });
      if (win) execFile([command, ...args].map(q).join(" "), o, done);
      else execFile(command, args, o, done);
    });
  const json = await run(["chat", "--list-models", "--format", "json"]);
  if (json.ok) {
    const models = parseKiroModelsJson(json.out);
    if (models?.length) return { models, format: "json" };
  }
  const text = await run(["chat", "--list-models"]);
  if (!text.ok) {
    const why = (text.err || json.err).replace(ANSI, "").trim().split("\n").slice(-3).join(" ");
    throw new Error(`${command} chat --list-models failed${why ? `: ${why}` : ""}. Is kiro-cli installed and logged in (kiro-cli login)?`);
  }
  const models = parseKiroModelsText(text.out);
  if (!models.length) throw new Error(`${command} chat --list-models printed no models I could read:\n${text.out.slice(0, 600)}`);
  return { models, format: "text" };
}

/** JSON in any of the shapes a model list comes in: a list, or { models | data | items: [...] }. */
export function parseKiroModelsJson(raw: string): KiroModel[] | undefined {
  const t = raw.replace(ANSI, "");
  const a = t.search(/[[{]/);
  if (a < 0) return undefined;
  let j: unknown;
  try {
    j = JSON.parse(t.slice(a));
  } catch {
    return undefined;
  }
  const top = (j && typeof j === "object" && !Array.isArray(j) ? j : {}) as Record<string, unknown>;
  const list = Array.isArray(j) ? j : ([top.models, top.data, top.items, top.availableModels, top.available_models].find(Array.isArray) as unknown[] | undefined);
  if (!list) return undefined;
  const def = [top.defaultModel, top.default_model, top.default, top.currentModel, top.current_model].find((x) => typeof x === "string") as string | undefined;
  const str = (...v: unknown[]) => v.find((x) => typeof x === "string" && x.trim()) as string | undefined;
  const out: KiroModel[] = [];
  for (const m of list) {
    if (typeof m === "string") {
      if (m.trim()) out.push({ id: m.trim(), ...(def === m.trim() ? { isDefault: true } : {}) });
      continue;
    }
    if (!m || typeof m !== "object") continue;
    const o = m as Record<string, unknown>;
    const id = str(o.model_id, o.modelId, o.id, o.model, o.name);
    if (!id) continue;
    const name = str(o.model_name, o.modelName, o.display_name, o.displayName, o.name);
    const extra = [str(o.description), typeof o.rate_multiplier === "number" ? `${o.rate_multiplier}x credits` : str(o.rate, o.rateMultiplier !== undefined ? `${o.rateMultiplier}x credits` : undefined), str(o.status)].filter(Boolean);
    const isDefault = o.is_default === true || o.isDefault === true || o.default === true || o.current === true || def === id;
    out.push({ id: id.trim(), ...(name && name !== id ? { name } : {}), ...(extra.length ? { note: extra.join(" · ") } : {}), ...(isDefault ? { isDefault: true } : {}) });
  }
  return dedupe(out);
}

/**
 * Plain text, one model per line, e.g. "* claude-sonnet-4.6  Claude Sonnet 4.6  1.3x (default)" or
 * "  auto - Kiro's model router". Headings, rulers and prose lines are skipped; the id is the first
 * word that looks like one.
 */
export function parseKiroModelsText(raw: string): KiroModel[] {
  const out: KiroModel[] = [];
  for (let line of raw.replace(ANSI, "").split(/\r?\n/)) {
    line = line.replace(/\t/g, "  ").trimEnd();
    if (!line.trim() || /^[\s\-=─━|+*]+$/.test(line)) continue;
    let marked = false;
    const t = line.replace(/^\s*(?:[*>•●◉✓✔→▶❯-]+\s*|\d+[.)]\s+)/, (m) => ((marked = /[*>●◉✓✔→▶❯]/.test(m)), "")).trim();
    const isDefault = marked || /\((?:default|current|selected)\)|\[(?:default|current)\]|\bdefault\b\s*$/i.test(t);
    const clean = t.replace(/\((?:default|current|selected)\)|\[(?:default|current)\]/gi, "").trim();
    // a table row "| id | name |" or "id  name  rate" or "id - description" or "Name (id)"
    const cells = clean.includes("|") ? clean.split("|").map((c) => c.trim()).filter(Boolean) : clean.split(/\s{2,}|\s+[-–—:]\s+/).map((c) => c.trim()).filter(Boolean);
    let id = cells.find((c) => ID_RE.test(c) && /[a-z]/i.test(c) && (/[\d.-]/.test(c) || /^auto$/i.test(c)));
    let rest = cells.filter((c) => c !== id);
    if (!id) {
      const paren = clean.match(/^(.*?)\s*\(([a-z0-9][a-z0-9._:\/-]*)\)\s*(.*)$/i);
      if (paren && /[\d.-]/.test(paren[2]!)) {
        id = paren[2]!;
        rest = [paren[1]!, paren[3]!].map((x) => x.trim()).filter(Boolean);
      }
    }
    if (!id || /^(model|models|id|name)$/i.test(id)) continue;
    const name = rest.find((c) => /[A-Za-z]/.test(c) && !/^\d/.test(c) && !/credits?|\bx$/i.test(c));
    const note = rest.filter((c) => c !== name).join(" · ");
    out.push({ id, ...(name ? { name } : {}), ...(note ? { note } : {}), ...(isDefault ? { isDefault: true } : {}) });
  }
  return dedupe(out);
}

function dedupe(ms: KiroModel[]): KiroModel[] {
  const seen = new Map<string, KiroModel>();
  for (const m of ms) {
    const prev = seen.get(m.id);
    if (!prev) seen.set(m.id, m);
    else seen.set(m.id, { ...m, ...prev, isDefault: prev.isDefault || m.isDefault });
  }
  return [...seen.values()];
}
