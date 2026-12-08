import type { CallRef, FieldRule, Reaction } from "../facts.js";

/** One user action found in an Angular template. */
export interface TemplateAction {
  tag: string;
  label?: string;
  control?: string;
  event: string;
  handler?: string;
  start: CallRef[];
  line: number;
  /** [formGroup] of the form the action submits, or "" for a template-driven form. */
  form?: string;
  /** Rules and messages of the inputs inside that form. */
  rules: FieldRule[];
  reactions: Reaction[];
}

export interface TemplateScan {
  tags: string[];
  actions: TemplateAction[];
  /** Error text shown per control (and rule, when the condition names one). */
  messages: { control: string; rule?: string; text: string }[];
}

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
/** Native DOM events that are user actions; any event on a custom element is that component's output. */
const ACTIONS = new Set(["click", "ngSubmit", "submit", "dblclick"]);
const RULE_ATTRS: Record<string, string> = { required: "required", minlength: "minLength", maxlength: "maxLength", pattern: "pattern", min: "min", max: "max", email: "email" };

interface Frame {
  tag: string;
  attrs: Map<string, string>;
  start: number;
  form?: string;
  /** Actions whose rules are filled in when this form closes. */
  formActions?: TemplateAction[];
  formRules?: FieldRule[];
  /** Text of the form's submit button: the name of the action. */
  submitLabel?: string;
  lastControl?: string;
}

/**
 * Tolerant reader for Angular templates: elements, event bindings, routerLink, form groups, validator
 * attributes and the error messages shown under *ngIf / @if conditions. Not a full HTML parser: it only
 * needs tags, attributes and text, and it never fails on unknown syntax.
 */
export function scanTemplate(src: string, baseLine = 1): TemplateScan {
  const lineAt = lineIndex(src, baseLine);
  const tags = new Set<string>();
  const actions: TemplateAction[] = [];
  const messages: TemplateScan["messages"] = [];
  const stack: Frame[] = [];
  const TAG = /<!--[\s\S]*?-->|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/g;
  let m: RegExpExecArray | null;
  while ((m = TAG.exec(src))) {
    if (m[0].startsWith("<!--")) continue;
    if (m[1]) {
      // closing tag: pop to the matching frame
      const name = m[1].toLowerCase();
      let i = stack.length - 1;
      while (i >= 0 && stack[i]!.tag !== name) i--;
      if (i < 0) continue;
      while (stack.length > i) close(stack.pop()!, m.index);
      continue;
    }
    const tag = m[2]!.toLowerCase();
    tags.add(tag);
    const { attrs, names } = parseAttrs(m[3] ?? "");
    const frame: Frame = { tag, attrs, start: m.index + m[0].length };
    const fg = attrs.get("[formgroup]");
    if (fg !== undefined) frame.form = fg.trim();
    else if (tag === "form" && [...attrs.keys()].some((k) => k === "(ngsubmit)" || /^#\w+$/.test(k))) frame.form = "";
    if (frame.form !== undefined) {
      frame.formActions = [];
      frame.formRules = [];
    }
    const control = controlOf(attrs);
    if (control) for (const f of stack) f.lastControl = control;
    if (control) {
      const form = nearestForm(stack, frame);
      for (const r of attrRules(control, attrs)) form?.formRules?.push(r);
    }

    for (const [k, v] of attrs) {
      const ev = names.get(k)!.match(/^\((\w+)\)$/)?.[1];
      if (!ev) continue;
      const event = ev;
      const custom = tag.includes("-");
      if (!custom && !ACTIONS.has(event)) continue;
      const form = nearestForm(stack, frame);
      const submits = event === "ngSubmit" || event === "submit" || (tag === "button" && (attrs.get("type") ?? "submit") === "submit" && !!form && !frame.form);
      const a: TemplateAction = {
        tag,
        event,
        handler: v.trim(),
        start: handlerCalls(v),
        line: lineAt(m.index),
        rules: [],
        // (click)="selected.emit(status)": the template sends an output event itself
        reactions: handlerCalls(v)
          .filter((c) => c.method === "emit" && c.recv && c.recv !== "this")
          .map((c) => ({ kind: "emit" as const, text: c.recv!.replace(/^this\./, ""), branch: "success" as const })),
        ...(control ? { control } : {}),
        ...(submits && form ? { form: form.form } : {}),
      };
      actions.push(a);
      (a as TemplateAction & { _open?: Frame })._open = frame;
      if (submits && form) form.formActions!.push(a);
    }
    // <a routerLink="/orders/new">: navigation with no handler
    const link = attrs.get("routerlink") ?? attrs.get("[routerlink]");
    if (link !== undefined && ![...attrs.keys()].some((k) => k === "(click)")) {
      const target = routeOf(link, attrs.has("[routerlink]"));
      if (target) {
        const a: TemplateAction = { tag, event: "click", start: [], line: lineAt(m.index), rules: [], reactions: [{ kind: "navigate", text: target, branch: "success" }] };
        (a as TemplateAction & { _fallback?: string })._fallback = `link to ${target}`;
        (a as TemplateAction & { _open?: Frame })._open = frame;
        actions.push(a);
      }
    }
    if (m[4] === "/" || VOID.has(tag)) close(frame, m.index + m[0].length, true);
    else stack.push(frame);
  }
  while (stack.length) close(stack.pop()!, src.length);

  // Angular 17 control flow: @if (form.get('email')?.hasError('required')) { <span>…</span> }
  for (const b of src.matchAll(/@if\s*\(/g)) {
    const condStart = b.index! + b[0].length;
    const condEnd = matchParen(src, condStart - 1);
    if (condEnd < 0) continue;
    const cond = src.slice(condStart, condEnd);
    const open = src.indexOf("{", condEnd);
    const close = open < 0 ? -1 : matchBrace(src, open);
    if (close < 0) continue;
    addMessage(cond, src.slice(open + 1, close));
  }

  for (const a of actions) {
    if (!a.label) {
      const f = (a as TemplateAction & { _open?: Frame })._open;
      a.label = (f ? labelOf(f, src) : undefined) ?? (a as TemplateAction & { _fallback?: string })._fallback;
      if (!a.label) delete a.label;
    }
    delete (a as TemplateAction & { _open?: Frame })._open;
    delete (a as TemplateAction & { _fallback?: string })._fallback;
  }
  return { tags: [...tags].sort(), actions, messages };

  function close(f: Frame, end: number, selfClosing = false) {
    const inner = selfClosing ? "" : src.slice(f.start, end);
    (f as Frame & { inner?: string }).inner = inner;
    const cond = f.attrs.get("*ngif");
    if (cond !== undefined) addMessage(cond, inner);
    else if (f.tag === "mat-error") {
      const parent = stack[stack.length - 1];
      const text = textOf(inner);
      if (parent?.lastControl && text) messages.push({ control: parent.lastControl, text });
    }
    if (f.tag === "button" && (f.attrs.get("type") ?? "submit") === "submit") {
      const form = nearestForm(stack, f);
      const text = textOf(inner);
      if (form && text && !form.submitLabel) form.submitLabel = text;
    }
    if (f.formActions)
      for (const a of f.formActions) {
        a.rules.push(...(f.formRules ?? []));
        if (!a.label && f.submitLabel && (a.event === "ngSubmit" || a.event === "submit")) a.label = f.submitLabel;
      }
  }

  function addMessage(cond: string, inner: string) {
    if (!/errors|hasError|invalid/.test(cond)) return;
    const control =
      cond.match(/get\(\s*['"]([\w.]+)['"]\s*\)/)?.[1] ??
      cond.match(/controls(?:\.|\[\s*['"])(\w+)/)?.[1] ??
      cond.match(/(\w+)\s*\??\.\s*(?:errors|invalid|hasError)/)?.[1];
    if (!control || control === "form" || /form$/i.test(control)) return;
    const rule = cond.match(/hasError\(\s*['"](\w+)['"]/)?.[1] ?? cond.match(/errors\s*\??\.?\s*\[\s*['"](\w+)['"]\s*\]/)?.[1] ?? cond.match(/errors\s*\??\.\s*(\w+)/)?.[1];
    const text = textOf(inner);
    if (text) messages.push({ control, ...(rule ? { rule } : {}), text });
  }
}

/** Attach template messages to rules (by control and rule name), and add rules a message implies. */
export function withMessages(rules: FieldRule[], messages: TemplateScan["messages"]): FieldRule[] {
  const norm = (s: string) => s.toLowerCase();
  const out: FieldRule[] = [];
  for (const r of rules) if (!out.some((x) => x.field === r.field && norm(x.rule) === norm(r.rule))) out.push({ ...r });
  for (const msg of messages) {
    const field = msg.control.split(".").pop()!;
    const hit = out.find((r) => r.field === field && (!msg.rule || norm(r.rule) === norm(msg.rule)) && !r.message);
    if (hit) hit.message = msg.text;
    else if (msg.rule) out.push({ field, rule: msg.rule, message: msg.text });
    else if (!out.some((r) => r.field === field && r.message === msg.text)) out.push({ field, rule: "invalid", message: msg.text });
  }
  return out;
}

function nearestForm(stack: Frame[], self: Frame): Frame | undefined {
  if (self.form !== undefined) return self;
  for (let i = stack.length - 1; i >= 0; i--) if (stack[i]!.form !== undefined) return stack[i];
  return undefined;
}

/** Attributes by lower-case name (HTML is case-insensitive), plus the names as written (event names are camelCase). */
function parseAttrs(s: string): { attrs: Map<string, string>; names: Map<string, string> } {
  const attrs = new Map<string, string>();
  const names = new Map<string, string>();
  for (const a of s.matchAll(/([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
    attrs.set(a[1]!.toLowerCase(), a[2] ?? a[3] ?? a[4] ?? "");
    names.set(a[1]!.toLowerCase(), a[1]!);
  }
  return { attrs, names };
}

function controlOf(attrs: Map<string, string>): string | undefined {
  return attrs.get("formcontrolname") ?? attrs.get("[formcontrol]")?.replace(/^.*\.get\(['"](\w+)['"]\).*$/, "$1") ?? (attrs.has("[(ngmodel)]") || attrs.has("ngmodel") ? attrs.get("name") ?? attrs.get("[(ngmodel)]") : undefined);
}

function attrRules(field: string, attrs: Map<string, string>): FieldRule[] {
  const rules: FieldRule[] = [];
  for (const [k, v] of attrs) {
    const key = k.replace(/^\[|\]$/g, "");
    const rule = RULE_ATTRS[key];
    if (!rule) continue;
    rules.push({ field, rule, ...(v && rule !== "required" && rule !== "email" ? { value: v } : {}) });
  }
  if (attrs.get("type") === "email" && !rules.some((r) => r.rule === "email")) rules.push({ field, rule: "email" });
  return rules;
}

/** `save()`, `remove(o.id); load()`, `orderService.refresh()` -> calls on the component. */
function handlerCalls(expr: string): CallRef[] {
  const out: CallRef[] = [];
  for (const c of expr.matchAll(/(?:^|[;\s(!&|?:=])((?:[A-Za-z_$][\w$]*\.)*)([A-Za-z_$][\w$]*)\s*\(/g)) {
    const path = c[1]!.replace(/\.$/, "");
    out.push(path ? { recv: `this.${path}`, method: c[2]!, line: 0 } : { recv: "this", method: c[2]!, line: 0 });
  }
  return out;
}

function routeOf(v: string, bound: boolean): string | undefined {
  if (!bound) return v.startsWith("/") ? v : `/${v}`;
  const arr = v.trim().match(/^\[(.*)\]$/s)?.[1];
  if (arr === undefined) return v.trim().match(/^['"](.*)['"]$/)?.[1];
  const parts = arr.split(",").map((p) => p.trim().match(/^['"](.*)['"]$/)?.[1] ?? ":param");
  return ("/" + parts.join("/")).replace(/\/+/g, "/");
}

function labelOf(f: Frame, src: string): string | undefined {
  if (f.tag === "form") return f.attrs.get("aria-label") ?? f.attrs.get("name") ?? undefined;
  const inner = (f as Frame & { inner?: string }).inner ?? "";
  const text = textOf(inner);
  if (text && text.length <= 60) return text;
  for (const k of ["aria-label", "title", "placeholder", "mattooltip", "formcontrolname", "name", "id", "value"]) {
    const v = f.attrs.get(k);
    if (v) return v;
  }
  return f.tag.includes("-") ? f.tag : undefined;
  void src;
}

function textOf(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\{\{[^}]*\}\}/g, " ")
    .replace(/@\w+[^{]*\{|\}/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function lineIndex(src: string, base: number) {
  const starts = [0];
  for (let i = 0; i < src.length; i++) if (src[i] === "\n") starts.push(i + 1);
  return (idx: number) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid]! <= idx) lo = mid;
      else hi = mid - 1;
    }
    return base + lo;
  };
}

function matchParen(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === "(") depth++;
    else if (s[i] === ")" && --depth === 0) return i;
  }
  return -1;
}

function matchBrace(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === "{") depth++;
    else if (s[i] === "}" && --depth === 0) return i;
  }
  return -1;
}
