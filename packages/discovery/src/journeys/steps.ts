/**
 * Journey steps shared by the e2e test reader and the recording importers.
 * Typed values in tests, HAR files and traces, headers, cookies and query strings are never kept: a
 * step records *where* the user acted. Sessions from `kbx record` add what was entered, masked.
 */
import type { UiChange, WalkedPage } from "../record/session.js";

export interface Target {
  /** Accessible name / visible text / label, e.g. "Save". */
  label?: string;
  /** ARIA role when the test names one (button, link, textbox…). */
  role?: string;
  /** data-testid / data-cy / data-test value. */
  testId?: string;
  /** Raw CSS selector when nothing better is known (#email, .save-btn). */
  selector?: string;
  /** The element's tag, when a recording saw it (td, button). */
  tag?: string;
  /** Recorded sessions: where on the screen it happened (dialog, tab, step, form, named part), outermost first. */
  within?: { kind: string; name?: string }[];
}

/** Timing a recorded session or trace adds to a step (all optional: tests and HAR files have less). */
export interface Timed {
  /** ms from the start of the recording. */
  t?: number;
  /** Screenshot after the step, relative to the recording's folder. */
  shot?: string;
  /** open / see: the screen's title or heading. */
  screen?: string;
  /** The step was named with "Mark step" just before it. */
  mark?: string;
  /** Messages the app showed after the step. */
  shows?: string[];
  /** What was entered or chosen (masked, unless real values were asked for). */
  value?: string;
  /** The key pressed. */
  key?: string;
  /** What changed on the screen after the step. */
  ui?: UiChange[];
  /** The browser tab, when a recording used more than one. */
  tab?: number;
  /** Its number in the recording, and which of the merged walks it is from (RawJourney.session.parts). */
  n?: number;
  part?: number;
}

export type RawStep = Timed &
  (
    | { kind: "open"; path: string }
    | { kind: "click" | "dblclick" | "fill" | "check" | "select" | "press" | "submit"; target: Target }
    | { kind: "see"; text?: string; path?: string; /** in a new tab */ opened?: true; /** by going to a tab already open */ switched?: true; /** after closing this one */ closed?: number; /** another site, by name */ site?: string }
    | { kind: "call"; method: string; path: string; status?: number; durationMs?: number; failed?: string; /** caused by the step before it (recorded sessions) */ caused?: true; query?: string[]; sends?: string[]; returns?: string[] }
  );

export interface RawJourney {
  title: string;
  /** Repo-relative file the journey came from. */
  file: string;
  line?: number;
  role?: string;
  source: "playwright" | "cypress" | "har" | "trace" | "recording";
  /** True for e2e tests (they also become TestCase nodes); false for recordings. */
  test: boolean;
  steps: RawStep[];
  /** A trace of a Playwright Test run (its title is the test's). */
  testRun?: boolean;
  /** How that test run ended, from Playwright's JSON results: passed, failed, timedOut… with the error's first line. */
  outcome?: { status: string; error?: string; durationMs?: number; ranAt?: string };
  /** Extra nodes the test verifies (a generated test's feature, the criteria it covers). */
  verifies?: string[];
  /** Fingerprints of the code behind the pages when it was recorded (codePrints). */
  code?: Record<string, string>;
  /** A kbx recorded session: actions were observed, not inferred from requests. */
  session?: {
    /** Absolute folder of the session (screenshots are relative to it). */
    dir: string;
    mode: "manual" | "auto" | "test";
    recordedAt: string;
    durationMs: number;
    baseUrl?: string;
    background: { method: string; path: string; status?: number; count: number; p95Ms?: number }[];
    unreached?: { path: string; why: string; page?: string; code?: string }[];
    module?: string;
    /** Autopilot: the pages walked. Merged walks: of all of them. */
    walk?: WalkedPage[];
    code?: Record<string, string>;
    /** The walks this one was merged from, oldest first. */
    parts?: { file: string; recordedAt: string }[];
    raw: { trace: boolean; har: boolean; video: boolean };
  };
}

const EMAIL = /^[^@\s]+@[^@\s]+$/;
const ID_SEGMENT = [
  /^\d+$/,
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  /^[0-9a-f]{24}$/i,
  /^[0-9a-f]{16,}$/i,
  /^[A-Z]{2,5}-\d+$/,
  /^(?=.*\d)[A-Za-z0-9_-]{12,}$/,
];

/**
 * Scrub a URL or path down to a route template: origin, query and hash dropped; ids, emails and
 * opaque tokens become ":param". Nothing else of a URL is ever kept.
 */
export function scrubPath(url: string): string {
  let p = url.trim();
  try {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(p)) p = new URL(p).pathname;
  } catch {
    /* keep as written */
  }
  p = p.split(/[?#]/)[0]!;
  const segs = p.split("/").filter(Boolean).map((s) => {
    if (/^\$\{.*\}$|^:|…/.test(s)) return ":param";
    let d = s;
    try {
      d = decodeURIComponent(s);
    } catch {
      /* raw */
    }
    return EMAIL.test(d) || ID_SEGMENT.some((re) => re.test(d)) ? ":param" : s;
  });
  return "/" + segs.join("/");
}

/** Lower-case, trimmed, single-spaced, punctuation-free text for comparing labels. */
export function normLabel(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** A screen change in words, for documents. */
export function describeUi(u: UiChange): string {
  return u.tab ? `in tab ${u.tab}, ${changeText(u)}` : changeText(u);
}

/** How a recording got to a screen. The path stays in it: `journeys generate` reads it (SCREEN_STEP). */
export function describeScreenStep(s: { path?: string; site?: string; tab?: number; opened?: true; switched?: true; closed?: number }): string {
  const where = s.site ? `${s.site} (another site, not recorded)` : (s.path ?? "");
  if (s.opened) return `open ${where} in a new tab${s.tab ? ` (tab ${s.tab})` : ""}`;
  if (s.switched) return `${s.closed ? `close tab ${s.closed}, back` : "switch"} to tab ${s.tab ?? "?"}: ${where}`;
  return s.site ? `continue on ${where}` : `arrive at ${where}`;
}
export const SCREEN_STEP = /^(?:arrive at|continue on|open|switch to tab \S+:|close tab \d+, back to tab \S+:) (\S+)/;

function changeText(u: UiChange): string {
  const name = u.name ? `“${u.name}”` : "";
  switch (u.what) {
    case "dialog-open":
      return name ? `dialog ${name} opens` : "a dialog opens";
    case "dialog-close":
      return name ? `dialog ${name} closes` : "the dialog closes";
    case "field-error":
      return `${name || "a field"} ${u.text ? `shows the error “${u.text}”` : "is marked invalid"}`;
    case "filled":
      if (u.value === "ticked" || u.value === "unticked") return `${name || "a box"} is ${u.value} by the app`;
      return u.value ? `${name || "a field"} is filled in with “${u.value}”` : u.value === "" ? `${name || "a field"} is emptied` : `${name || "a field"} is filled in by the app`;
    case "rows":
      return `${name || "the list"} ${u.from === undefined ? `shows ${u.to} row${u.to === 1 ? "" : "s"}` : `goes from ${u.from} to ${u.to} rows`}`;
    case "enabled":
      return `${name || "a button"} becomes available`;
    case "disabled":
      return `${name || "a button"} is no longer available`;
  }
}

export function describeTarget(t: Target): string {
  if (t.label) return `“${t.label}”`;
  if (t.testId) return `[${t.testId}]`;
  return t.selector ? `\`${t.selector}\`` : "an element";
}

/**
 * Playwright selector strings (from traces, `page.click("...")` or `locator("...")`) to a Target.
 * Chains (`a >> b`) use their last part.
 */
/** `a >> b`, but not inside a quoted part (`internal:or="label >> xpath=…"`). */
function chainParts(sel: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quote: string | undefined;
  for (let i = 0; i < sel.length; i++) {
    const c = sel[i]!;
    if (quote) {
      if (c === "\\") (cur += c + (sel[i + 1] ?? "")), i++;
      else (cur += c), c === quote && (quote = undefined);
    } else if (c === '"' || c === "'") (cur += c), (quote = c);
    else if (sel.startsWith(">>", i)) (out.push(cur.trim()), (cur = ""), i++);
    else cur += c;
  }
  out.push(cur.trim());
  return out.filter(Boolean);
}

export function parseSelector(sel: string): Target {
  // `a.or(b).first()` is recorded as `a >> internal:or="b" >> nth=0`: the alternatives and the pick say nothing
  // about the element; the locator before them does
  const parts = chainParts(sel).filter((p) => !/^(nth=|internal:(or|and)=|visible=)/.test(p));
  const last = (parts.pop() ?? sel).trim();
  const unq = (s: string) => s.replace(/^["'](.*)["'][is]?$/, "$1");
  let m: RegExpMatchArray | null;
  if ((m = last.match(/^internal:role=(\w+)(?:\[name=(".*?"|'.*?')[is]?\])?/))) return { role: m[1], label: m[2] ? unq(m[2]) : undefined };
  if ((m = last.match(/^internal:(?:label|text)=(".*?"|'.*?')[is]?/))) return { label: unq(m[1]!) };
  if ((m = last.match(/^internal:testid=\[[\w-]+=(".*?"|'.*?')[is]?\]/))) return { testId: unq(m[1]!) };
  if ((m = last.match(/^internal:attr=\[(?:placeholder|title|alt|aria-label)=(".*?"|'.*?')[is]?\]/))) return { label: unq(m[1]!) };
  if ((m = last.match(/^text=(.+)$/))) return { label: unq(m[1]!) };
  if ((m = last.match(/^role=(\w+)(?:\[name=(".*?"|'.*?')[is]?\])?/))) return { role: m[1], label: m[2] ? unq(m[2]) : undefined };
  if ((m = last.match(/\[data-(?:testid|test-id|test|cy|qa)=["']?([^"'\]]+)["']?\]/))) return { testId: m[1] };
  if ((m = last.match(/\[(?:aria-label|placeholder|title|name)=["']?([^"'\]]+)["']?\]/))) return { label: m[1], selector: last };
  if ((m = last.match(/:has-text\((".*?"|'.*?')\)/))) return { label: unq(m[1]!) };
  return { selector: last };
}
