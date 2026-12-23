/**
 * The script `kbx record` adds to every page (an init script, so it is back after each navigation):
 *
 * - a floating panel (Start · Pause · Mark step · Stop, a live counter) in a closed Shadow DOM, so
 *   the app's CSS cannot reach it and its CSS cannot leak out; draggable, collapsible to a dot;
 * - capture of what the person does: click, double-click, submit, select, check, Enter, and one "fill"
 *   per field per focus, with the element's identity (test id, accessible name, role, form control, a
 *   short selector) and, unless values are off, what was entered or chosen. Password and payment
 *   fields are never read. Node masks values before anything but the local details file is written;
 * - what changed on the screen: dialogs opening and closing, field errors, fields the app filled in,
 *   tables growing or shrinking, buttons becoming available;
 * - route changes (pushState, replaceState, popstate, hashchange, full loads), with the page title
 *   and first heading.
 *
 * It talks to Node through two bindings: `__kbxRecord(event)` and `__kbxState()`. Events inside the
 * panel are ignored. Keyboard: Ctrl+Alt+R start / stop, Ctrl+Alt+M mark step.
 */
export const RECORD_BINDING = "__kbxRecord";
export const STATE_BINDING = "__kbxState";
/** Where the person dragged the panel: kept by kbx (not in the app's storage), so the next page shows it there too. */
export const PANEL_BINDING = "__kbxPanel";

/** Options the script reads (set as JSON before it). */
export interface InjectOptions {
  /** Show the panel (false for the autopilot's own walks and for tests driving the page). */
  panel: boolean;
  /** Text shown in the panel's title line. */
  title: string;
  /** auto: the autopilot walks; the panel offers Pause, Skip page and Stop, and no Start. */
  mode?: "manual" | "auto";
  /** Read what is entered and shown in fields (default true). Password and payment fields never are. */
  values?: boolean;
}

export function injectScript(o: InjectOptions): string {
  return `(() => {
const OPTS = ${JSON.stringify(o)};
${SCRIPT}
})();`;
}

const SCRIPT = String.raw`
if (window.top !== window) return;               // frames: their parent records
// a window.open() popup is about:blank first; the recorder adds the script to its page once that loads
if (!/^https?:$/.test(location.protocol)) return;
if (window.__kbxRecorderLoaded) return;
window.__kbxRecorderLoaded = true;
const send = (ev) => { try { window.__kbxRecord && window.__kbxRecord(ev); } catch (e) {} };
const now = () => Math.round(performance.timeOrigin + performance.now());
let host = null;
const inPanel = (e) => !!host && e.composedPath().includes(host);

// ------------------------------------------------------------- describing an element (never its value)
const TEST_ATTRS = ["data-testid", "data-test-id", "data-cy", "data-test", "data-qa"];
const ACTIONABLE = "button, a[href], [role=button], [role=link], [role=menuitem], [role=tab], [role=option], [role=checkbox], [role=switch], input[type=submit], input[type=button], input[type=reset], input[type=image], summary, label, [onclick], [tabindex]:not([tabindex='-1'])";
const clip = (s) => (s || "").replace(/\s+/g, " ").trim().slice(0, 80) || undefined;
const isField = (el) => el && (el.tagName === "TEXTAREA" || el.tagName === "SELECT" || (el.tagName === "INPUT" && !/^(submit|button|reset|image|checkbox|radio)$/i.test(el.type)) || el.isContentEditable);
function labelOf(el) {
  const aria = el.getAttribute("aria-label");
  if (aria) return clip(aria);
  const by = el.getAttribute("aria-labelledby");
  if (by) {
    const t = by.split(/\s+/).map((id) => document.getElementById(id)).filter(Boolean).map((n) => n.textContent).join(" ");
    if (clip(t)) return clip(t);
  }
  if (el.labels && el.labels.length) {
    // the first label: pages that reuse an id give an input every label pointing at that id
    const t = el.labels[0].textContent;
    if (clip(t)) return clip(t);
  }
  if (isField(el)) return clip(el.getAttribute("placeholder")) || clip(el.getAttribute("title"));
  if (el.tagName === "INPUT") return clip(el.getAttribute("value")) || clip(el.getAttribute("title")); // a submit button's caption
  if (el.tagName === "IMG") return clip(el.getAttribute("alt"));
  return clip(el.innerText) || clip(el.getAttribute("title")) || clip((el.querySelector("img[alt]") || {}).alt);
}
function roleOf(el) {
  const r = el.getAttribute("role");
  if (r) return r;
  const t = el.tagName;
  if (t === "BUTTON" || (t === "INPUT" && /^(submit|button|reset|image)$/i.test(el.type))) return "button";
  if (t === "A" && el.hasAttribute("href")) return "link";
  if (t === "SELECT") return "combobox";
  if (t === "TEXTAREA") return "textbox";
  if (t === "INPUT") return { checkbox: "checkbox", radio: "radio", search: "searchbox", range: "slider" }[el.type] || "textbox";
  return undefined;
}
function selectorOf(el) {
  if (el.id && !/\d{3,}|^(mat|cdk|ng)-/.test(el.id)) return "#" + el.id;
  const parts = [];
  for (let n = el, i = 0; n && n.nodeType === 1 && i < 3; n = n.parentElement, i++) {
    const cls = Array.from(n.classList).filter((c) => !/^(ng-|cdk-|mat-mdc-|_ngcontent|ng-star)/.test(c) && !/\d{3,}/.test(c)).slice(0, 2);
    parts.unshift(n.tagName.toLowerCase() + (cls.length ? "." + cls.join(".") : ""));
    if (n.id) break;
  }
  return parts.join(" > ");
}
function describe(el) {
  const t = { tag: el.tagName.toLowerCase() };
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    const a = TEST_ATTRS.find((x) => n.hasAttribute(x));
    if (a) { t.testId = n.getAttribute(a); break; }
    if (n !== el && n.matches(ACTIONABLE)) break;
  }
  const label = labelOf(el); if (label) t.label = label;
  const role = roleOf(el); if (role) t.role = role;
  const control = el.getAttribute("formcontrolname") || el.getAttribute("ng-reflect-name") || el.getAttribute("name");
  if (control) t.control = control.slice(0, 80);
  t.selector = selectorOf(el);
  if (isField(el) && secret(el)) t.sensitive = true;
  // a table's row or cell, or a link in one: its text is data unless the code knows it
  if (el.matches("tr,td,[role=row],[role=gridcell],[role=cell]") || (el.matches("a,[role=link]") && el.closest("tr,[role=row]"))) t.row = true;
  const within = withinOf(el);
  if (within.length) t.within = within;
  return t;
}
// Where on the screen it happened, outermost first: the dialog, the open tab, the stepper's current step, the
// form and the named part (a landmark or a card with a heading). Names are the app's words; Node masks data.
const txt = (n) => (n ? (n.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80) : "");
function partName(n) {
  const by = n.getAttribute("aria-labelledby");
  if (by) { const t = by.split(/\s+/).map((id) => txt(document.getElementById(id))).filter(Boolean).join(" "); if (t) return t; }
  const a = n.getAttribute("aria-label");
  if (a) return a.trim().slice(0, 80);
  const h = n.querySelector("h1,h2,h3,h4,h5,h6,[role=heading],legend,.card-title,.card-header,[class*=CardHeader],[class*=title]");
  return h && h.closest("[role=dialog],dialog,section,form,aside,nav,[role=region],[role=tabpanel]") === n.closest("[role=dialog],dialog,section,form,aside,nav,[role=region],[role=tabpanel]") ? txt(h) : "";
}
function withinOf(el) {
  const out = [];
  const seen = new Set();
  for (let n = el.parentElement; n && n !== document.body && out.length < 6; n = n.parentElement) {
    let kind;
    if (n.matches("dialog,[role=dialog],[role=alertdialog]")) kind = "dialog";
    else if (n.matches("[role=tabpanel]")) kind = "tab";
    else if (n.matches("form,[role=form]")) kind = "form";
    else if (n.matches("nav,[role=navigation]")) kind = "nav";
    else if (n.matches("header,[role=banner]") && !n.closest("article,section,[role=region]")) kind = "header";
    else if (n.matches("aside,[role=complementary]")) kind = "side";
    else if (n.matches("section,[role=region],article,[class*=card],[class*=Card],[class*=panel],[class*=Panel],[class*=widget]")) kind = "part";
    if (!kind) continue;
    let name = "";
    if (kind === "tab") {
      const id = n.getAttribute("aria-labelledby");
      name = (id && txt(document.getElementById(id))) || txt(document.querySelector("[role=tab][aria-selected=true]"));
    } else name = partName(n);
    if (kind === "part" && !name) continue;
    const key = kind + "|" + name;
    if (seen.has(key)) continue;
    seen.add(key);
    out.unshift(name ? { kind, name } : { kind });
  }
  // a stepper's current step, wherever the stepper is drawn
  const step = document.querySelector("[aria-current=step],[role=tab][aria-selected=true][class*=step],[class*=Step][class*=active],[class*=step][class*=active],[class*=step][class*=current]");
  if (step && !el.closest("[aria-current=step]")) {
    const name = txt(step.querySelector("[class*=label],[class*=Label]") || step);
    if (name) out.push({ kind: "step", name });
  }
  return out;
}
// once a password, always a password ("show password" turns the field into a text field)
const secrets = new WeakSet();
const SECRET = /\bpass(word|wd|phrase|code)?\b|password|pwd|secret\b|cvv|cvc|card.?(num|no\b)|\b(otp|pin|ssn)\b|security.?code|one.?time.?code|iban/i;
function secret(el) {
  if (secrets.has(el)) return true;
  const words = [el.getAttribute("name"), el.id, el.getAttribute("formcontrolname")].filter(Boolean).join(" ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_.-]+/g, " ");
  const is = (el.type || "").toLowerCase() === "password" || /^cc-|password|one-time-code/.test(el.getAttribute("autocomplete") || "") || SECRET.test(words) || el.hasAttribute("data-sensitive");
  if (is) secrets.add(el);
  return is;
}
const VALUES = OPTS.values !== false;
const ids = new WeakMap();
let lastId = 0;
const page = Math.random().toString(36).slice(2, 8);
const idOf = (el) => { if (!ids.has(el)) ids.set(el, page + ":" + ++lastId); return ids.get(el); };
const isBox = (el) => el.tagName === "INPUT" && /^(checkbox|radio)$/i.test(el.type);
// what a field holds, or undefined when it must not be read
function valueOf(el) {
  if (!VALUES || secret(el)) return undefined;
  if (isBox(el)) return el.checked ? "ticked" : "unticked";
  if (el.tagName === "SELECT") return Array.from(el.selectedOptions).map((o) => (o.textContent || "").replace(/\s+/g, " ").trim()).join(", ").slice(0, 500);
  if (el.type === "file") return Array.from(el.files || []).map((f) => f.name).join(", ").slice(0, 500);
  return String(el.isContentEditable ? el.innerText : el.value == null ? "" : el.value).slice(0, 2000);
}
const typeOf = (el) => (isBox(el) || el.tagName === "SELECT" ? "choice" : el.type === "file" ? "file" : "text");
const withValue = (el, ev) => { const v = valueOf(el); mine.set(el, v); return v === undefined ? ev : Object.assign(ev, { value: v, valueType: typeOf(el) }); };
// fields the person changed, with the value they left: the app did not fill those in
const mine = new WeakMap();
const actionable = (e) => {
  for (const n of e.composedPath()) {
    if (!(n instanceof Element)) continue;
    if (n.matches(ACTIONABLE) || isField(n) || /^(INPUT|SELECT)$/.test(n.tagName)) return n;
  }
  return e.target instanceof Element ? e.target : null;
};

// ------------------------------------------------------------- capture
const filled = new WeakSet();
// typing is one step; its value follows when the person pauses, leaves the field or presses Enter
const typing = new Map();
const flushValue = (el) => {
  const timer = typing.get(el);
  if (timer === undefined) return;
  clearTimeout(timer);
  typing.delete(el);
  const v = valueOf(el);
  if (v === undefined) return;
  mine.set(el, v);
  send({ kind: "value", t: now(), fid: idOf(el), value: v, valueType: typeOf(el) });
};
const flushAll = () => { for (const el of [...typing.keys()]) flushValue(el); };
document.addEventListener("click", (e) => {
  flushAll();
  if (inPanel(e) || !e.isTrusted) return;
  const el = actionable(e);
  if (!el || isField(el) || /^(HTML|BODY)$/.test(el.tagName)) return; // focusing a field, or the empty page, is not a step
  if (el.tagName === "INPUT" && /^(checkbox|radio)$/i.test(el.type)) return;   // reported as "check" on change
  if (el.tagName === "LABEL" && el.control && /^(checkbox|radio)$/i.test(el.control.type || "")) return;
  // Ctrl+click opens a link in a tab behind this one
  send(Object.assign({ kind: "click", t: now(), target: describe(el) }, e.ctrlKey || e.metaKey ? { behind: true } : {}));
  soon();
}, true);
document.addEventListener("auxclick", (e) => {
  if (e.button !== 1 || inPanel(e) || !e.isTrusted) return;
  const el = e.composedPath().find((n) => n instanceof Element && n.matches("a[href]"));
  if (el) send({ kind: "click", t: now(), target: describe(el), behind: true });
}, true);
// the mouse moves only over the tab the person looks at: how a switch between tabs is noticed
let lastActive = 0;
addEventListener("pointermove", (e) => {
  if (!e.isTrusted || Date.now() - lastActive < 1000) return;
  lastActive = Date.now();
  send({ kind: "active", t: now() });
}, { capture: true, passive: true });
document.addEventListener("dblclick", (e) => {
  if (inPanel(e) || !e.isTrusted) return;
  const el = actionable(e);
  if (el && !isField(el)) send({ kind: "dblclick", t: now(), target: describe(el) });
}, true);
document.addEventListener("keydown", (e) => {
  if (inPanel(e) || !e.isTrusted || e.isComposing || e.repeat || e.key !== "Enter") return;
  const el = e.composedPath().find((n) => n instanceof Element && isField(n));
  // Enter in a longer text is a new line, not an action
  if (!el || el.tagName === "TEXTAREA" || el.isContentEditable) return;
  flushValue(el);
  send({ kind: "press", t: now(), key: "Enter", target: describe(el) });
  soon();
}, true);
document.addEventListener("submit", (e) => {
  flushAll();
  if (inPanel(e)) return;
  const el = e.submitter || e.target;
  send({ kind: "submit", t: now(), target: describe(el) });
}, true);
document.addEventListener("change", (e) => {
  if (inPanel(e)) return;
  const el = e.target;
  if (!(el instanceof Element)) return;
  if (el.tagName === "SELECT") send(withValue(el, { kind: "select", t: now(), target: describe(el) }));
  else if (isBox(el)) {
    // the other radios of the group change with it: not the app's doing
    if (el.type === "radio" && el.name) for (const r of document.querySelectorAll("input[type=radio]")) if (r.name === el.name) mine.set(r, valueOf(r));
    send(withValue(el, { kind: "check", t: now(), target: describe(el) }));
  } else if (el.tagName === "INPUT" && el.type === "file") send(withValue(el, { kind: "fill", t: now(), target: describe(el) }));
  soon();
}, true);
document.addEventListener("input", (e) => {
  if (inPanel(e)) return;
  const el = e.composedPath().find((n) => n instanceof Element && isField(n));
  if (!el || el.tagName === "SELECT" || el.type === "file") return;
  mine.set(el, valueOf(el));
  if (!filled.has(el)) {
    filled.add(el);
    send({ kind: "fill", t: now(), fid: idOf(el), target: describe(el) });
  }
  if (typing.has(el)) clearTimeout(typing.get(el));
  typing.set(el, setTimeout(() => flushValue(el), 400));
}, true);
document.addEventListener("focusout", (e) => { if (e.target instanceof Element) { flushValue(e.target); filled.delete(e.target); soon(); } }, true);
addEventListener("pagehide", flushAll);

// ------------------------------------------------------------- what changed on the screen
// the screen is described in a few facts (dialogs, fields, field errors, tables, buttons); a change
// between two descriptions is reported
const OWN = "kbx-recorder,kbx-login-prompt";
const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
const all = (sel, max) => { const out = []; for (const el of document.querySelectorAll(sel)) { if (el.closest(OWN) || !visible(el)) continue; out.push(el); if (out.length >= max) break; } return out; };
const headingBefore = (el) => {
  let best;
  for (const h of document.querySelectorAll("h1,h2,h3,h4,legend,caption")) { if (h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING && visible(h)) best = h; }
  return best ? clip(best.textContent) : undefined;
};
const nameOf = (el) => {
  const by = (el.getAttribute("aria-labelledby") || "").split(/\s+/).map((id) => id && document.getElementById(id)).filter(Boolean).map((n) => n.textContent).join(" ");
  return clip(el.getAttribute("aria-label")) || clip(by) || undefined;
};
const errorOf = (el) => {
  for (const id of ((el.getAttribute("aria-errormessage") || "") + " " + (el.getAttribute("aria-describedby") || "")).split(/\s+/)) {
    const n = id && document.getElementById(id);
    if (n && visible(n) && (el.getAttribute("aria-invalid") === "true" || /error|invalid|danger/i.test(n.id + " " + n.className)) && clip(n.textContent)) return clip(n.textContent);
  }
  // or a text styled as an error in the box that holds this field and no other
  for (let box = el.parentElement, i = 0; box && i < 3; box = box.parentElement, i++) {
    if (box.querySelectorAll("input:not([type=hidden]),select,textarea").length > 1) break;
    for (const n of box.querySelectorAll("mat-error,[role=alert],[class*=error i],[class*=invalid i],[class*=danger i],[class*=text-red]")) if (n !== el && !n.contains(el) && visible(n) && clip(n.textContent)) return clip(n.textContent);
  }
  return undefined;
};
const describeScreen = () => {
  const s = { dialogs: new Map(), fields: new Map(), errors: new Map(), tables: new Map(), buttons: new Map() };
  for (const el of all("[role=dialog],[role=alertdialog],dialog[open],[aria-modal=true]", 10)) {
    const h = el.querySelector("h1,h2,h3,h4,[class*=title i]");
    if (![...s.dialogs.keys()].some((k) => k.contains(el))) s.dialogs.set(el, nameOf(el) || (h && clip(h.textContent)));
  }
  for (const el of all("input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]),select,textarea", 300)) {
    const v = valueOf(el);
    if (v !== undefined) s.fields.set(el, v);
    const er = errorOf(el);
    if (er || el.getAttribute("aria-invalid") === "true") s.errors.set(el, er || "");
  }
  for (const el of all("table,[role=grid],[role=table]", 20)) {
    const rows = el.tagName === "TABLE" ? el.querySelectorAll("tbody > tr") : el.querySelectorAll("[role=row]:not(:has([role=columnheader]))");
    s.tables.set(el, rows.length);
  }
  for (const el of all("ul,ol,[role=list]", 40)) if (!el.closest("nav,header,footer,aside,[role=menu],[role=listbox],[role=navigation],[role=tablist]")) s.tables.set(el, el.children.length);
  for (const el of all("button,[role=button],input[type=submit]", 200)) s.buttons.set(el, !(el.disabled || el.getAttribute("aria-disabled") === "true"));
  return s;
};
const EMPTY = () => ({ dialogs: new Map(), fields: new Map(), errors: new Map(), tables: new Map(), buttons: new Map() });
let was = EMPTY();
const fieldName = (el) => labelOf(el) || el.getAttribute("name") || el.id || undefined;
const scan = () => {
  if (!document.body) return;
  let is;
  try { is = describeScreen(); } catch (e) { return; }
  const t = now();
  const ui = (what, el, name, more) => send({ kind: "ui", t, ui: Object.assign({ what, name: clip(name) }, more) });
  for (const [el, name] of is.dialogs) if (!was.dialogs.has(el)) ui("dialog-open", el, name);
  for (const [el, name] of was.dialogs) if (!is.dialogs.has(el)) ui("dialog-close", el, name);
  for (const [el, v] of is.fields) {
    const before = was.fields.get(el);
    if (v === before || mine.get(el) === v || document.activeElement === el && mine.has(el)) continue;
    // a field that starts empty (or unticked) says nothing
    if (before === undefined && (!v || v === "unticked")) continue;
    // a list that shows its first option by itself was not filled in
    if (before === undefined && el.tagName === "SELECT" && el.selectedIndex <= 0) continue;
    ui("filled", el, fieldName(el), { value: v, valueType: typeOf(el) });
  }
  for (const [el, text] of is.errors) if (was.errors.get(el) !== text) ui("field-error", el, fieldName(el), { text: clip(text) });
  for (const [el, n] of is.tables) {
    const before = was.tables.get(el);
    const list = !/^(TABLE)$/.test(el.tagName) && !/grid|table/.test(el.getAttribute("role") || "");
    if (n === before || (before === undefined && (list || !n))) continue;
    ui("rows", el, nameOf(el) || (el.caption && clip(el.caption.textContent)) || headingBefore(el), { from: before, to: n });
  }
  for (const [el, on] of is.buttons) if (was.buttons.has(el) && was.buttons.get(el) !== on) ui(on ? "enabled" : "disabled", el, labelOf(el));
  was = is;
};
let scanTimer = null;
let scanBy = 0;
// after things calm down, but at least once a second while they do not
const soon = () => {
  const n = Date.now();
  if (scanTimer) clearTimeout(scanTimer); else scanBy = n + 1000;
  scanTimer = setTimeout(() => { scanTimer = null; scan(); }, Math.max(0, Math.min(250, scanBy - n)));
};
// Start asks for the whole screen again: what it shows is part of the first step
window.__kbxRescan = () => { was = EMPTY(); soon(); };
setInterval(() => { if (!document.hidden) soon(); }, 1500); // values set by code change nothing the page announces

// ------------------------------------------------------------- messages the app shows (toasts, alerts)
// only their text, once each, and only from regions the page marks as announcements
const LIVE = '[role=alert],[role=status],[aria-live]:not([aria-live=off]),[role=alertdialog]';
const said = new Map();
const announce = (el) => {
  const box = el.closest && el.closest(LIVE);
  if (!box || box.closest("kbx-recorder,kbx-login-prompt,next-route-announcer,#__next-route-announcer__,#gatsby-announcer,#svelte-announcer")) return;
  const text = clip((box.innerText || "").replace(/\s+/g, " "));
  // route announcers read out the new page's title: that is the screen, not a message
  if (!text || text.length < 2 || text === clip(document.title.replace(/\s+/g, " "))) return;
  const t = now();
  if (said.has(text) && t - said.get(text) < 3000) return;
  said.set(text, t);
  send({ kind: "message", t, text });
};
// checked in batches: a busy page changes text all the time
const pending = new Set();
let flush = null;
const queue = (el) => {
  pending.add(el);
  flush = flush || setTimeout(() => { flush = null; const els = [...pending]; pending.clear(); for (const x of els) announce(x); }, 200);
};
const watcher = new MutationObserver((ms) => {
  if (ms.some((m) => !(m.target instanceof Element && m.target.closest(OWN)))) soon(), changed();
  for (const m of ms) {
    if (m.type === "attributes") continue;
    const n = m.type === "characterData" ? m.target.parentElement : m.target;
    if (n instanceof Element && n.closest(LIVE)) queue(n);
    for (const a of m.addedNodes || []) if (a instanceof Element) { if (a.matches(LIVE)) queue(a); else for (const x of a.querySelectorAll(LIVE)) queue(x); }
  }
});
// the init script runs before the document has an element to watch
const watch = () => (document.documentElement ? watcher.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["disabled", "aria-disabled", "aria-invalid", "open", "hidden", "class", "style"] }) : setTimeout(watch, 20));
watch();

// ------------------------------------------------------------- how fast the screen is (for kbx sla)
// what the browser measures itself: when the screen changed, long tasks, layout shifts, paint, and
// the files it downloaded (their path, size and time; never their content). Sent in batches.
const perfQ = [];
let perfTimer = null;
const perf = (x) => {
  if (perfQ.length < 2000) perfQ.push(x);
  perfTimer = perfTimer || setTimeout(() => { perfTimer = null; if (perfQ.length) send({ kind: "perf", t: now(), items: perfQ.splice(0) }); }, 400);
};
const epoch = (ms) => Math.round(performance.timeOrigin + ms);
let lastTick = 0;
function changed() {
  const t = now();
  if (t - lastTick < 100) return;
  lastTick = t;
  perf({ type: "change", t });
}
const observe = (type, fn) => { try { new PerformanceObserver((l) => { for (const e of l.getEntries()) fn(e); }).observe({ type, buffered: true }); } catch (e) {} };
observe("longtask", (e) => perf({ type: "long", t: epoch(e.startTime), ms: Math.round(e.duration) }));
observe("layout-shift", (e) => { if (!e.hadRecentInput && e.value > 0) perf({ type: "shift", t: epoch(e.startTime), v: Math.round(e.value * 10000) / 10000 }); });
observe("paint", (e) => { if (e.name === "first-contentful-paint") perf({ type: "fcp", t: epoch(e.startTime) }); });
observe("largest-contentful-paint", (e) => perf({ type: "lcp", t: epoch(e.startTime) }));
observe("resource", (e) => {
  if (e.initiatorType === "fetch" || e.initiatorType === "xmlhttprequest" || e.initiatorType === "beacon") return; // API calls are recorded by the browser side
  perf({ type: "res", t: epoch(e.startTime), ms: Math.round(e.duration), bytes: e.transferSize || e.encodedBodySize || 0, kind: e.initiatorType, url: e.name });
});
// the page's own load: sent once it has finished
const navSent = () => {
  const n = performance.getEntriesByType("navigation")[0];
  if (!n || !n.loadEventEnd) return setTimeout(navSent, 500);
  perf({ type: "nav", t: epoch(0), ttfb: Math.round(n.responseStart), dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd) });
};
navSent();

// ------------------------------------------------------------- routes
let lastPath = null;
const route = () => {
  const p = location.pathname + (location.hash.startsWith("#/") ? location.hash.slice(1).split("?")[0] : "");
  if (p === lastPath) return;
  lastPath = p;
  was = EMPTY(); // a new screen is described from scratch
  soon();
  const t = now();
  // let the new screen render its title and heading
  setTimeout(() => {
    const h = document.querySelector("h1") || document.querySelector("h2");
    send({ kind: "route", t, path: p, title: clip(document.title), heading: h ? clip(h.innerText) : undefined });
  }, 400);
};
for (const m of ["pushState", "replaceState"]) {
  const orig = history[m];
  history[m] = function (...args) { const r = orig.apply(this, args); setTimeout(route, 0); return r; };
}
addEventListener("popstate", route);
addEventListener("hashchange", route);
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", route); else route();

// ------------------------------------------------------------- panel
if (!OPTS.panel) return;
let state = { recording: false, paused: false, steps: 0, calls: 0, startedAt: 0 };
// the host takes no room and sits in the browser's top layer (popover): no z-index, transform or dialog of the app hides it
const css = ":host{all:initial !important;display:block !important;position:fixed !important;inset:auto !important;left:0 !important;top:0 !important;width:0 !important;height:0 !important;margin:0 !important;padding:0 !important;border:0 !important;background:none !important;overflow:visible !important}" +
  ".p{position:fixed;z-index:2147483647;right:16px;bottom:16px;width:260px;font:12px/1.4 system-ui,-apple-system,Segoe UI,sans-serif;color:#1f2328;background:#fff;border:2px solid #d0d7de;border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.18);user-select:none}" +
  ".p.rec{border-color:#cf222e}.p.dot{width:32px;height:32px;border-radius:50%;overflow:hidden;cursor:pointer}" +
  ".h{display:flex;align-items:center;gap:6px;padding:6px 8px;cursor:move;border-bottom:1px solid #eaeef2}.h b{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
  ".r{width:10px;height:10px;border-radius:50%;background:#8c959f}.rec .r{background:#cf222e;animation:k 1s infinite}@keyframes k{50%{opacity:.3}}" +
  ".b{display:flex;gap:4px;padding:8px;flex-wrap:wrap}button{all:unset;cursor:pointer;padding:4px 8px;border:1px solid #d0d7de;border-radius:6px;background:#f6f8fa;font:inherit}button:hover{background:#eaeef2}button[disabled]{opacity:.4;cursor:default}" +
  "button.go{background:#1f883d;color:#fff;border-color:#1f883d}button.st{background:#cf222e;color:#fff;border-color:#cf222e}" +
  ".c{padding:0 8px 8px;color:#59636e}.m{display:none;padding:0 8px 8px;gap:4px}.m.on{display:flex}input{all:unset;flex:1;border:1px solid #d0d7de;border-radius:6px;padding:3px 6px;background:#fff}" +
  ".x{cursor:pointer;color:#59636e;padding:0 4px}.dot .h,.dot .b,.dot .c,.dot .m{display:none}.dot::after{content:'';position:absolute;inset:9px;border-radius:50%;background:#8c959f}.dot.rec::after{background:#cf222e}";
const mount = () => {
  if (host && host.isConnected) return;
  host = document.createElement("kbx-recorder");
  host.setAttribute("popover", "manual");
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = "<style>" + css + "</style>" +
    "<div class=p><div class=h><span class=r></span><b></b><span class=x title='Collapse'>–</span></div>" +
    (OPTS.mode === "auto"
      ? "<div class=b><button data-a=pause disabled>Pause</button><button data-a=skip disabled>Skip page</button><button class=st data-a=stop disabled>Stop</button></div>"
      : "<div class=b><button class=go data-a=start>Start</button><button data-a=pause disabled>Pause</button><button data-a=mark disabled>Mark step</button><button class=st data-a=stop disabled>Stop</button></div>") +
    "<div class=m><input placeholder='Step name, e.g. Step 2: details' maxlength=120><button data-a=markok>Add</button></div>" +
    "<div class=c></div></div>";
  // never inside the app's own elements (its dialogs, its body): its CSS and its framework see nothing new.
  // The first child of <html>, in the top layer: it takes no room and no rule of the app reaches it
  document.documentElement.insertBefore(host, document.documentElement.firstChild);
  const p = root.querySelector(".p"), title = root.querySelector("b"), count = root.querySelector(".c"), m = root.querySelector(".m"), input = root.querySelector("input");
  title.textContent = OPTS.title;
  // on top of the top layer: again when the app opens a dialog or popup of its own
  let layered = -1;
  const lift = () => { try { if (host.matches(":popover-open")) host.hidePopover(); host.showPopover(); } catch (e) {} };
  const others = () => document.querySelectorAll("dialog[open], :popover-open").length - (host.matches(":popover-open") ? 1 : 0);
  // while the app shows a modal dialog the browser keeps clicks inside it: the panel is still seen, and Ctrl+Alt+R still starts and stops
  lift();
  layered = others();
  // the panel's clicks, keys and drags are its own: the app (a menu that closes on an outside click) never sees them
  for (const t of ["click", "dblclick", "pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend", "keydown", "keyup", "keypress", "input", "focusin", "focusout", "wheel", "contextmenu"]) host.addEventListener(t, (e) => e.stopPropagation());
  // always inside the window, wherever it was dragged, also after the window got smaller
  const place = (x, y) => {
    const r = p.getBoundingClientRect(), w = r.width || 260, hh = r.height || 90;
    x = Math.min(Math.max(0, x), Math.max(0, innerWidth - w));
    y = Math.min(Math.max(0, y), Math.max(0, innerHeight - hh));
    p.style.left = x + "px"; p.style.top = y + "px"; p.style.right = "auto"; p.style.bottom = "auto";
    return { x: Math.round(x), y: Math.round(y) };
  };
  const keep = (pos) => { try { window.__kbxPanel && window.__kbxPanel(pos); } catch (e) {} };
  try { if (window.__kbxPanel) window.__kbxPanel().then((pos) => { if (pos && typeof pos.x === "number") place(pos.x, pos.y); }, () => {}); } catch (e) {}
  addEventListener("resize", () => { if (p.style.left) place(parseFloat(p.style.left), parseFloat(p.style.top)); });
  const btn = (a) => root.querySelector("[data-a=" + a + "]");
  const paint = () => {
    p.classList.toggle("rec", state.recording && !state.paused);
    for (const a of ["pause", "mark", "skip", "stop"]) if (btn(a)) btn(a).disabled = !state.recording || !!state.stopping;
    if (btn("start")) btn("start").disabled = state.recording || !!state.stopping;
    if (state.stopping) { count.textContent = (state.message || "Stopping: saving the recording") + "…"; return; }
    btn("pause").textContent = state.paused ? "Resume" : "Pause";
    const s = state.recording ? Math.round((Date.now() - state.startedAt) / 1000) : 0;
    const clock = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
    count.textContent = state.recording
      ? (state.paused ? "Paused · " : state.message ? state.message + " · " : "Recording · ") + state.steps + " steps · " + state.calls + " calls · " + clock
      : (state.message || (OPTS.mode === "auto" ? "Starting…" : "Press Start, then use the app. Nothing is recorded before Start."));
  };
  const act = async (a, label) => {
    // the panel answers at once; kbx's own answer follows when the page lets it through
    if (a === "stop") { state = Object.assign({}, state, { stopping: true, message: "Stopping: saving the recording" }); paint(); }
    else if (a === "pause") { state = Object.assign({}, state, { paused: !state.paused }); paint(); }
    else if (a === "skip" && btn("skip")) { btn("skip").disabled = true; setTimeout(() => paint(), 1500); }
    const r = await window.__kbxRecord({ kind: "control", action: a, label, t: now() });
    if (a === "stop") { if (r) state = r; return; }
    if (r) state = r;
    paint();
  };
  root.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-a]");
    if (p.dataset.dragged) return;
    if (p.classList.contains("dot")) { p.classList.remove("dot"); if (p.style.left) place(parseFloat(p.style.left), parseFloat(p.style.top)); return; }
    if (e.target.classList && e.target.classList.contains("x")) { p.classList.add("dot"); return; }
    if (!b || b.disabled) return;
    const a = b.dataset.a;
    if (a === "mark") { m.classList.toggle("on"); input.focus(); return; }
    if (a === "markok") { if (input.value.trim()) act("mark", input.value.trim()); input.value = ""; m.classList.remove("on"); return; }
    act(a);
  });
  input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { if (input.value.trim()) act("mark", input.value.trim()); input.value = ""; m.classList.remove("on"); } });
  // drag by the title line (or the collapsed dot); the pointer stays with the panel, also over the app's frames
  const head = root.querySelector(".h");
  const drag = (el) => el.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || (e.target.classList && e.target.classList.contains("x"))) return;
    // the title line, or the whole dot when collapsed: buttons and the step name keep their clicks
    if (!p.classList.contains("dot") && !(e.target === head || head.contains(e.target))) return;
    const r = p.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top, x0 = e.clientX, y0 = e.clientY;
    let moved = false;
    const move = (ev) => {
      if (!moved && Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) > 3) { moved = true; try { el.setPointerCapture(e.pointerId); } catch (err) {} }
      if (moved) place(ev.clientX - dx, ev.clientY - dy);
    };
    const up = (ev) => {
      removeEventListener("pointermove", move, true); removeEventListener("pointerup", up, true); removeEventListener("pointercancel", up, true);
      if (moved) { keep(place(ev.clientX - dx, ev.clientY - dy)); p.dataset.dragged = "1"; setTimeout(() => delete p.dataset.dragged, 0); }
    };
    addEventListener("pointermove", move, true); addEventListener("pointerup", up, true); addEventListener("pointercancel", up, true);
  });
  drag(p);
  addEventListener("keydown", (e) => {
    if (!e.ctrlKey || !e.altKey) return;
    if (e.key.toLowerCase() === "r") { e.preventDefault(); act(state.recording ? "stop" : "start"); }
    if (e.key.toLowerCase() === "m" && state.recording) { e.preventDefault(); m.classList.add("on"); input.focus(); }
  }, true);
  const poll = async () => {
    try { const s = await window.__kbxState(); if (s) state = s; } catch (e) {}
    paint();
    const n = others();
    if (n !== layered || !host.matches(":popover-open")) { lift(); layered = others(); }
  };
  poll();
  setInterval(poll, 1000);
};
if (document.documentElement) mount(); else document.addEventListener("DOMContentLoaded", mount);
// apps that replace the whole document element (rare) lose the panel: put it back
// and apps that clear what is beside their body: put it back as well
const back = new MutationObserver(() => { if (host && !host.isConnected) mount(); });
back.observe(document, { childList: true });
if (document.documentElement) back.observe(document.documentElement, { childList: true });
setInterval(() => { if (host && !host.isConnected) mount(); }, 1000);
`;

/**
 * The login prompt of the autopilot: a banner over the app's login page ("Log in as admin, then press
 * Continue"). Shown in a browser context that records nothing; only its cookies are kept afterwards.
 */
export const CONTINUE_BINDING = "__kbxContinue";

export function loginPromptScript(message: string): string {
  return `(() => {
if (window.top !== window || window.__kbxPrompt) return;
window.__kbxPrompt = true;
const mount = () => {
  const host = document.createElement("kbx-login-prompt");
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = "<style>:host{all:initial}.p{position:fixed;z-index:2147483647;left:50%;bottom:12px;transform:translateX(-50%);pointer-events:none;font:13px/1.4 system-ui,sans-serif;background:#fff8c5;color:#1f2328;border:1px solid #d4a72c;border-radius:8px;padding:8px 12px;box-shadow:0 4px 16px rgba(0,0,0,.15);display:flex;gap:10px;align-items:center}button{all:unset;pointer-events:auto;cursor:pointer;padding:4px 10px;border-radius:6px;background:#1f883d;color:#fff}</style><div class=p><span></span><button>Continue</button></div>";
  root.querySelector("span").textContent = ${JSON.stringify(message)};
  root.querySelector("button").addEventListener("click", () => window.${CONTINUE_BINDING} && window.${CONTINUE_BINDING}());
  document.documentElement.appendChild(host);
};
if (document.documentElement) mount(); else document.addEventListener("DOMContentLoaded", mount);
})();`;
}

