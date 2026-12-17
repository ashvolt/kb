/**
 * The script `kbx record` adds to every page (an init script, so it is back after each navigation):
 *
 * - a floating panel (Start · Pause · Mark step · Stop, a live counter) in a closed Shadow DOM, so
 *   the app's CSS cannot reach it and its CSS cannot leak out; draggable, collapsible to a dot;
 * - capture of what the person does: click, submit, select, check, and one "fill" per field per focus.
 *   Only the element's identity is sent (test id, accessible name, role, form control, a short
 *   selector). Values, typed text and file names are never read;
 * - route changes (pushState, replaceState, popstate, hashchange, full loads), with the page title
 *   and first heading.
 *
 * It talks to Node through two bindings: `__kbxRecord(event)` and `__kbxState()`. Events inside the
 * panel are ignored. Keyboard: Ctrl+Alt+R start / stop, Ctrl+Alt+M mark step.
 */
export const RECORD_BINDING = "__kbxRecord";
export const STATE_BINDING = "__kbxState";

/** Options the script reads (set as JSON before it). */
export interface InjectOptions {
  /** Show the panel (false for the autopilot's own walks and for tests driving the page). */
  panel: boolean;
  /** Text shown in the panel's title line. */
  title: string;
  /** auto: the autopilot walks; the panel offers Pause, Skip page and Stop, and no Start. */
  mode?: "manual" | "auto";
}

export function injectScript(o: InjectOptions): string {
  return `(() => {
const OPTS = ${JSON.stringify(o)};
${SCRIPT}
})();`;
}

const SCRIPT = String.raw`
if (window.top !== window) return;               // frames: their parent records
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
  if ((el.type || "").toLowerCase() === "password" || /^cc-/.test(el.getAttribute("autocomplete") || "")) t.sensitive = true;
  return t;
}
const actionable = (e) => {
  for (const n of e.composedPath()) {
    if (!(n instanceof Element)) continue;
    if (n.matches(ACTIONABLE) || isField(n) || /^(INPUT|SELECT)$/.test(n.tagName)) return n;
  }
  return e.target instanceof Element ? e.target : null;
};

// ------------------------------------------------------------- capture
const filled = new WeakSet();
document.addEventListener("click", (e) => {
  if (inPanel(e) || !e.isTrusted) return;
  const el = actionable(e);
  if (!el || isField(el)) return;                                  // focusing a field is not a step
  if (el.tagName === "INPUT" && /^(checkbox|radio)$/i.test(el.type)) return;   // reported as "check" on change
  if (el.tagName === "LABEL" && el.control && /^(checkbox|radio)$/i.test(el.control.type || "")) return;
  send({ kind: "click", t: now(), target: describe(el) });
}, true);
document.addEventListener("submit", (e) => {
  if (inPanel(e)) return;
  const el = e.submitter || e.target;
  send({ kind: "submit", t: now(), target: describe(el) });
}, true);
document.addEventListener("change", (e) => {
  if (inPanel(e)) return;
  const el = e.target;
  if (!(el instanceof Element)) return;
  if (el.tagName === "SELECT") send({ kind: "select", t: now(), target: describe(el) });
  else if (el.tagName === "INPUT" && /^(checkbox|radio)$/i.test(el.type)) send({ kind: "check", t: now(), target: describe(el) });
  else if (el.tagName === "INPUT" && el.type === "file") send({ kind: "fill", t: now(), target: describe(el) });
}, true);
document.addEventListener("input", (e) => {
  if (inPanel(e)) return;
  const el = e.composedPath().find((n) => n instanceof Element && isField(n));
  if (!el || el.tagName === "SELECT" || filled.has(el)) return;
  filled.add(el);
  send({ kind: "fill", t: now(), target: describe(el) });
}, true);
document.addEventListener("focusout", (e) => { if (e.target instanceof Element) filled.delete(e.target); }, true);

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
  for (const m of ms) {
    const n = m.type === "characterData" ? m.target.parentElement : m.target;
    if (n instanceof Element && n.closest(LIVE)) queue(n);
    for (const a of m.addedNodes || []) if (a instanceof Element) { if (a.matches(LIVE)) queue(a); else for (const x of a.querySelectorAll(LIVE)) queue(x); }
  }
});
// the init script runs before the document has an element to watch
const watch = () => (document.documentElement ? watcher.observe(document.documentElement, { childList: true, subtree: true, characterData: true }) : setTimeout(watch, 20));
watch();

// ------------------------------------------------------------- routes
let lastPath = null;
const route = () => {
  const p = location.pathname + (location.hash.startsWith("#/") ? location.hash.slice(1).split("?")[0] : "");
  if (p === lastPath) return;
  lastPath = p;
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
const css = ":host{all:initial}" +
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
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = "<style>" + css + "</style>" +
    "<div class=p><div class=h><span class=r></span><b></b><span class=x title='Collapse'>–</span></div>" +
    (OPTS.mode === "auto"
      ? "<div class=b><button data-a=pause disabled>Pause</button><button data-a=skip disabled>Skip page</button><button class=st data-a=stop disabled>Stop</button></div>"
      : "<div class=b><button class=go data-a=start>Start</button><button data-a=pause disabled>Pause</button><button data-a=mark disabled>Mark step</button><button class=st data-a=stop disabled>Stop</button></div>") +
    "<div class=m><input placeholder='Step name, e.g. Step 2: details' maxlength=120><button data-a=markok>Add</button></div>" +
    "<div class=c></div></div>";
  document.documentElement.appendChild(host);
  const p = root.querySelector(".p"), title = root.querySelector("b"), count = root.querySelector(".c"), m = root.querySelector(".m"), input = root.querySelector("input");
  title.textContent = OPTS.title;
  const btn = (a) => root.querySelector("[data-a=" + a + "]");
  const paint = () => {
    p.classList.toggle("rec", state.recording && !state.paused);
    for (const a of ["pause", "mark", "skip", "stop"]) if (btn(a)) btn(a).disabled = !state.recording;
    if (btn("start")) btn("start").disabled = state.recording;
    btn("pause").textContent = state.paused ? "Resume" : "Pause";
    const s = state.recording ? Math.round((Date.now() - state.startedAt) / 1000) : 0;
    const clock = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
    count.textContent = state.recording
      ? (state.paused ? "Paused · " : state.message ? state.message + " · " : "Recording · ") + state.steps + " steps · " + state.calls + " calls · " + clock
      : (state.message || (OPTS.mode === "auto" ? "Starting…" : "Press Start, then use the app. Nothing is recorded before Start."));
  };
  const act = async (a, label) => {
    const r = await window.__kbxRecord({ kind: "control", action: a, label, t: now() });
    if (r) state = r;
    paint();
  };
  root.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-a]");
    if (p.classList.contains("dot")) { p.classList.remove("dot"); return; }
    if (e.target.classList && e.target.classList.contains("x")) { p.classList.add("dot"); return; }
    if (!b || b.disabled) return;
    const a = b.dataset.a;
    if (a === "mark") { m.classList.toggle("on"); input.focus(); return; }
    if (a === "markok") { if (input.value.trim()) act("mark", input.value.trim()); input.value = ""; m.classList.remove("on"); return; }
    act(a);
  });
  input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { if (input.value.trim()) act("mark", input.value.trim()); input.value = ""; m.classList.remove("on"); } });
  // drag by the title line
  const h = root.querySelector(".h");
  h.addEventListener("pointerdown", (e) => {
    if (e.target.classList.contains("x")) return;
    const r = p.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    const move = (ev) => { p.style.left = Math.max(0, ev.clientX - dx) + "px"; p.style.top = Math.max(0, ev.clientY - dy) + "px"; p.style.right = "auto"; p.style.bottom = "auto"; };
    const up = () => { removeEventListener("pointermove", move, true); removeEventListener("pointerup", up, true); };
    addEventListener("pointermove", move, true); addEventListener("pointerup", up, true);
  });
  addEventListener("keydown", (e) => {
    if (!e.ctrlKey || !e.altKey) return;
    if (e.key.toLowerCase() === "r") { e.preventDefault(); act(state.recording ? "stop" : "start"); }
    if (e.key.toLowerCase() === "m" && state.recording) { e.preventDefault(); m.classList.add("on"); input.focus(); }
  }, true);
  const poll = async () => { try { const s = await window.__kbxState(); if (s) state = s; } catch (e) {} paint(); };
  poll();
  setInterval(poll, 1000);
};
if (document.documentElement) mount(); else document.addEventListener("DOMContentLoaded", mount);
// apps that replace the whole document element (rare) lose the panel: put it back
new MutationObserver(() => { if (host && !host.isConnected) mount(); }).observe(document, { childList: true });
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

