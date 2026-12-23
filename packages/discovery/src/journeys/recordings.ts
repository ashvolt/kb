/**
 * Importing recorded sessions: HAR files (browser dev tools, Playwright `recordHar`) and Playwright
 * traces (`trace.zip` or an unzipped trace folder). Scrubbed on import: only the method, the path
 * reduced to a route template and the status of each request survive, and from a trace only what
 * the user clicked / filled (never the values). Headers, cookies, bodies, query strings, hosts and
 * typed text are not read into the result and nothing raw is written anywhere.
 */
import { inflateRawSync } from "node:zlib";
import path from "node:path";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { parseSelector, scrubPath, type RawJourney, type RawStep } from "./steps.js";
import { DETAILS_FILE, parseSessionJson, type SessionDetails } from "../record/session.js";

interface HarEntry {
  startedDateTime?: string;
  /** Total time of the request, ms. */
  time?: number;
  _monotonicTime?: number;
  _resourceType?: string;
  request?: { method?: string; url?: string };
  response?: { status?: number; content?: { mimeType?: string } };
}

const ASSET = /\.(m?js|css|map|png|jpe?g|gif|svg|ico|woff2?|ttf|otf|eot|webp|avif|mp4|webm|mp3|wasm|txt)$/i;
/** The framework's own page-data and dev requests (Next.js /_next/data, Nuxt, Vite, webpack): not the app's API. */
const FRAMEWORK = /^\/(_next|_nuxt|__nextjs|@vite|@fs|__vite|sockjs-node|__webpack_hmr)\b/;

/** One request as a step, or undefined for assets, other origins and non-HTTP URLs. */
function requestStep(e: HarEntry, origin: string | undefined): RawStep | undefined {
  const raw = e.request?.url;
  if (!raw) return undefined;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return undefined;
  }
  if (!/^https?:$/.test(u.protocol)) return undefined;
  if (origin && u.origin !== origin) return undefined;
  if (ASSET.test(u.pathname) || FRAMEWORK.test(u.pathname)) return undefined;
  const method = (e.request?.method ?? "GET").toUpperCase();
  const mime = e.response?.content?.mimeType ?? "";
  const type = e._resourceType ?? "";
  const status = typeof e.response?.status === "number" && e.response.status > 0 ? e.response.status : undefined;
  if (type === "document" || (!type && method === "GET" && /text\/html/.test(mime))) return { kind: "open", path: scrubPath(u.pathname) };
  if (type && !/^(xhr|fetch|other)$/.test(type)) return undefined;
  const durationMs = typeof e.time === "number" && e.time >= 0 ? Math.round(e.time) : undefined;
  return { kind: "call", method, path: scrubPath(u.pathname), status, ...(durationMs !== undefined ? { durationMs } : {}) };
}

function safeOrigin(url: string): string | undefined {
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
}

function originOf(entries: HarEntry[]): string | undefined {
  const doc = entries.find((e) => e._resourceType === "document" || /text\/html/.test(e.response?.content?.mimeType ?? "")) ?? entries[0];
  try {
    return doc?.request?.url ? new URL(doc.request.url).origin : undefined;
  } catch {
    return undefined;
  }
}

/** Collapse repeats (the same page opened twice in a row, polling). */
function squash(steps: RawStep[]): RawStep[] {
  const out: RawStep[] = [];
  for (const s of steps) {
    const prev = out[out.length - 1];
    if (prev && JSON.stringify(prev) === JSON.stringify(s) && s.kind !== "click") continue;
    out.push(s);
  }
  return out;
}

const titleOf = (file: string) =>
  path
    .basename(file)
    .replace(/\.(har|zip|json)$/i, "")
    .replace(/[-_.]+/g, " ")
    .trim();

export function parseHar(json: string, file: string): RawJourney {
  const har = JSON.parse(json) as { log?: { entries?: HarEntry[] } };
  const entries = [...(har.log?.entries ?? [])].sort((a, b) => Date.parse(a.startedDateTime ?? "") - Date.parse(b.startedDateTime ?? ""));
  const origin = originOf(entries);
  const steps = entries.map((e) => requestStep(e, origin)).filter((s): s is RawStep => !!s);
  return { title: titleOf(file), file, source: "har", test: false, steps: squash(steps) };
}

/** Files of a zip archive (stored or deflated entries; enough for Playwright traces). */
export function unzip(buf: Uint8Array): Map<string, Uint8Array> {
  const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  const out = new Map<string, Uint8Array>();
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65_557); i--) {
    if (b.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("not a zip file");
  const count = b.readUInt16LE(eocd + 10);
  let p = b.readUInt32LE(eocd + 16);
  for (let n = 0; n < count && b.readUInt32LE(p) === 0x02014b50; n++) {
    const method = b.readUInt16LE(p + 10);
    const size = b.readUInt32LE(p + 20);
    const nameLen = b.readUInt16LE(p + 28);
    const extraLen = b.readUInt16LE(p + 30);
    const commentLen = b.readUInt16LE(p + 32);
    const local = b.readUInt32LE(p + 42);
    const name = b.toString("utf8", p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    if (size === 0xffffffff || local === 0xffffffff) continue; // zip64: not needed for traces
    const start = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    const data = b.subarray(start, start + size);
    if (method === 0) out.set(name, new Uint8Array(data));
    else if (method === 8) out.set(name, new Uint8Array(inflateRawSync(data)));
  }
  return out;
}

interface TraceAction {
  api: string;
  params: Record<string, unknown>;
  time: number;
}

function lines(text: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const l of text.split("\n")) {
    if (!l.trim()) continue;
    try {
      out.push(JSON.parse(l) as Record<string, unknown>);
    } catch {
      /* partial line */
    }
  }
  return out;
}

function actionOf(ev: Record<string, unknown>): TraceAction | undefined {
  if (ev.type === "before") {
    const api = typeof ev.apiName === "string" ? ev.apiName : `${String(ev.class ?? "")}.${String(ev.method ?? "")}`;
    return { api, params: (ev.params ?? {}) as Record<string, unknown>, time: Number(ev.startTime ?? 0) };
  }
  if (ev.type === "action" && ev.metadata && typeof ev.metadata === "object") {
    const m = ev.metadata as Record<string, unknown>;
    const api = typeof m.apiName === "string" ? m.apiName : `${String(m.type ?? "")}.${String(m.method ?? "")}`;
    return { api, params: (m.params ?? {}) as Record<string, unknown>, time: Number(m.startTime ?? 0) };
  }
  return undefined;
}

/** An action as a step. Only the selector is read: `value`, `text`, `files` are never looked at. */
function actionStep(a: TraceAction): RawStep | undefined {
  const method = a.api.split(".").pop()!.toLowerCase();
  const sel = typeof a.params.selector === "string" ? a.params.selector : undefined;
  if (method === "goto" || method === "navigate") return typeof a.params.url === "string" ? { kind: "open", path: scrubPath(a.params.url) } : undefined;
  if (!sel) return undefined;
  const target = parseSelector(sel);
  if (/^(click|dblclick|tap)$/.test(method)) return { kind: "click", target };
  if (/^(fill|type|presssequentially|press|setinputfiles|clear)$/.test(method)) return { kind: "fill", target };
  if (/^(check|uncheck|setchecked)$/.test(method)) return { kind: "check", target };
  if (method === "selectoption") return { kind: "select", target };
  if (method === "expect" && /visible|text/.test(String(a.params.expression ?? ""))) return target.label ? { kind: "see", text: target.label } : undefined;
  return undefined;
}

/** A Playwright trace: its actions and network requests, interleaved by time. */
export function parseTrace(files: Map<string, string>, file: string): RawJourney {
  const acts: { time: number; step: RawStep }[] = [];
  const reqs: { time: number; e: HarEntry }[] = [];
  let gotoOrigin: string | undefined;
  // a Playwright Test run names its test: "file.spec.ts:10 › Group › Test"
  let testTitle: string | undefined;
  for (const [name, text] of files) {
    if (/\.trace$/.test(name))
      for (const ev of lines(text)) {
        if (ev.type === "context-options" && typeof ev.title === "string" && !testTitle) testTitle = ev.title.split(" › ").slice(1).join(" › ") || undefined;
        const a = actionOf(ev);
        const step = a && actionStep(a);
        if (a && step?.kind === "open" && !gotoOrigin && typeof a.params.url === "string") gotoOrigin = safeOrigin(a.params.url);
        if (step) acts.push({ time: a.time, step });
      }
    else if (/\.network$/.test(name))
      for (const ev of lines(text)) {
        if (ev.type !== "resource-snapshot" || !ev.snapshot) continue;
        const e = ev.snapshot as HarEntry;
        reqs.push({ time: Number(e._monotonicTime ?? (Date.parse(e.startedDateTime ?? "") || 0)), e });
      }
  }
  const origin = gotoOrigin ?? originOf(reqs.map((r) => r.e));
  const net = reqs.map((r) => ({ time: r.time, step: requestStep(r.e, origin) })).filter((r): r is { time: number; step: RawStep } => !!r.step && r.step.kind === "call");
  const all = [...acts.map((a, i) => ({ ...a, order: 0, i })), ...net.map((n, i) => ({ ...n, order: 1, i }))].sort((a, b) => a.time - b.time || a.order - b.order || a.i - b.i);
  return { title: testTitle ?? titleOf(/^trace(\.zip)?$/i.test(path.basename(file)) ? path.dirname(file) : file), file, source: "trace", test: false, ...(testTitle ? { testRun: true } : {}), steps: squash(all.map((x) => x.step)) };
}

/**
 * A kbx recorded session (`*.kbx-session.json`): observed actions with the calls each caused, in
 * order, with timings and screenshots. It is already scrubbed; paths are scrubbed again anyway.
 *
 * `values`: "masked" (default) as the session has them; "real" from the details file, when this machine
 * has it (test data only: they go into the KB); "none" leaves values out.
 */
export function parseSession(json: string, file: string, absFile: string, values: "masked" | "real" | "none" = "masked"): RawJourney {
  const s = parseSessionJson(json);
  const dir = path.dirname(absFile);
  const detailsFile = path.join(dir, "raw", DETAILS_FILE);
  if (values === "real" && existsSync(detailsFile)) {
    const real = new Map((JSON.parse(readFileSync(detailsFile, "utf8")) as SessionDetails).steps.map((x) => [x.n, x]));
    for (const x of s.steps) {
      // clicked row text and messages stay masked: `kbx journeys generate` sends those to the model
      const d = real.get(x.n);
      if (d?.value !== undefined) x.value = d.value;
      if (d?.ui) x.ui = d.ui;
    }
  }
  if (values === "none")
    for (const x of s.steps) {
      delete x.value;
      if (x.ui) x.ui = x.ui.map(({ value: _v, ...u }) => u);
    }
  const steps: RawStep[] = [];
  const markAt = new Map(s.marks.map((m) => [m.atStep, m.label]));
  for (const x of s.steps) {
    const timed = { n: x.n, t: x.t, ...(x.shot ? { shot: x.shot } : {}), ...(markAt.has(x.n) ? { mark: markAt.get(x.n) } : {}), ...(x.shows?.length ? { shows: x.shows } : {}), ...(x.value !== undefined ? { value: x.value } : {}), ...(x.key ? { key: x.key } : {}), ...(x.ui?.length ? { ui: x.ui } : {}), ...(x.tab ? { tab: x.tab } : {}) };
    const screen = x.heading ?? x.title;
    if (x.kind === "open") steps.push({ kind: "open", path: scrubPath(x.path ?? "/"), ...timed, ...(screen ? { screen } : {}) });
    else if (x.kind === "see")
      steps.push({ kind: "see", ...(x.site ? { site: x.site } : { path: scrubPath(x.path ?? "/") }), ...(x.opened ? { opened: true } : {}), ...(x.switched ? { switched: true } : {}), ...(x.closed ? { closed: x.closed } : {}), ...timed, ...(screen ? { screen } : {}) });
    else {
      const tg = x.target ?? {};
      const target = { label: tg.label, role: tg.role, testId: tg.testId, selector: tg.control ?? tg.selector, tag: tg.tag, within: tg.within?.length ? tg.within : undefined };
      for (const k of Object.keys(target) as (keyof typeof target)[]) if (!target[k]) delete target[k];
      steps.push({ kind: x.kind, target, ...timed });
    }
    for (const c of x.calls ?? [])
      steps.push({
        kind: "call",
        method: c.method,
        path: scrubPath(c.path),
        t: c.startT,
        caused: true,
        ...(c.status !== undefined ? { status: c.status } : {}),
        ...(c.durationMs !== undefined ? { durationMs: c.durationMs } : {}),
        ...(c.failed ? { failed: c.failed } : {}),
        ...(c.query?.length ? { query: c.query } : {}),
        ...(c.sends?.length ? { sends: c.sends } : {}),
        ...(c.returns?.length ? { returns: c.returns } : {}),
      });
  }
  const raw = path.join(dir, "raw");
  return {
    title: s.title,
    file,
    role: s.role,
    source: "recording",
    test: false,
    steps,
    session: {
      dir,
      mode: s.mode,
      recordedAt: s.startedAt,
      durationMs: s.durationMs,
      ...(s.baseUrl ? { baseUrl: s.baseUrl } : {}),
      background: s.background,
      ...(s.unreached?.length ? { unreached: s.unreached } : {}),
      ...(s.module ? { module: s.module } : {}),
      ...(s.walk ? { walk: s.walk } : {}),
      ...(s.code ? { code: s.code } : {}),
      raw: { trace: existsSync(path.join(raw, "trace.zip")), har: existsSync(path.join(raw, "session.har")), video: existsSync(raw) && readdirSync(raw).some((n) => n.endsWith(".webm")) },
    },
  };
}
