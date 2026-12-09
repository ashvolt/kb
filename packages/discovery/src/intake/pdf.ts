import { inflateSync } from "node:zlib";

/**
 * Text of a PDF, without dependencies: reads the page content streams (Flate or uncompressed), the text
 * operators in them (Tj, TJ, ', ") and the fonts' ToUnicode maps where they have one. Covers PDFs made
 * by word processors, browsers and report libraries. Scanned pages have no text and encrypted files
 * cannot be read: both fail with a message instead of returning garbage.
 */
export function pdfText(buf: Buffer): string {
  const src = buf.toString("latin1");
  if (!src.startsWith("%PDF")) throw new Error("not a PDF file");
  if (/\/Encrypt\s+\d+\s+\d+\s+R/.test(src)) throw new Error("the PDF is encrypted; export it again without a password, or as .docx");
  if (/\/Type\s*\/ObjStm\b/.test(src) && !/\bBT\b/.test(src)) {
    // object streams hide the page objects; their content streams are still found below
  }

  const objects = new Map<number, { dict: string; stream?: Buffer }>();
  const objRe = /(\d+)\s+(\d+)\s+obj\b([\s\S]*?)\bendobj\b/g;
  for (let m = objRe.exec(src); m; m = objRe.exec(src)) {
    const body = m[3]!;
    const s = body.indexOf("stream");
    if (s < 0 || !/stream\s*$/.test(body.slice(0, s + 6))) {
      objects.set(Number(m[1]), { dict: body });
      continue;
    }
    const dict = body.slice(0, s);
    let start = m.index + m[0].indexOf(body) + s + 6;
    if (src[start] === "\r") start++;
    if (src[start] === "\n") start++;
    const len = Number(dict.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/)?.[1]);
    const end = Number.isFinite(len) && len > 0 ? start + len : src.indexOf("endstream", start);
    objects.set(Number(m[1]), { dict, stream: decode(dict, buf.subarray(start, end)) });
  }

  // fonts: resource name -> ToUnicode map (names are usually the same font on every page)
  const cmaps = new Map<string, Map<number, string> & { bytes?: number }>();
  for (const { dict } of objects.values()) {
    for (const f of dict.matchAll(/\/Font\s*<<([\s\S]*?)>>/g))
      for (const r of f[1]!.matchAll(/\/([\w.+-]+)\s+(\d+)\s+\d+\s+R/g)) {
        const font = objects.get(Number(r[2]));
        const tu = font?.dict.match(/\/ToUnicode\s+(\d+)\s+\d+\s+R/);
        const cm = tu && objects.get(Number(tu[1]))?.stream;
        if (cm && !cmaps.has(r[1]!)) cmaps.set(r[1]!, toUnicode(cm.toString("latin1")));
      }
  }

  const pages: string[] = [];
  for (const { dict, stream } of objects.values()) {
    if (!stream || /\/Subtype\s*\/(Image|Form|Type1C|CIDFontType0C|OpenType|XML)\b|\/Type\s*\/(XRef|ObjStm|Metadata|EmbeddedFile)\b|\/Length1\b/.test(dict)) continue;
    const text = stream.toString("latin1");
    if (!/\bBT\b/.test(text) || !/T[Jj]|'|"/.test(text)) continue;
    pages.push(contentText(text, cmaps));
  }
  const out = pages.join("\n\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const letters = (out.match(/\p{L}/gu) ?? []).length;
  if (letters < 8) throw new Error("no readable text in the PDF (a scan, or fonts without a text map); export it as .docx or .txt, or run OCR first");
  return out;
}

/** The stream's filters in order: FlateDecode, ASCII85Decode, ASCIIHexDecode (others: not text we can read). */
function decode(dict: string, raw: Buffer): Buffer | undefined {
  const spec = dict.match(/\/Filter\s*(\[[^\]]*\]|\/\w+)/)?.[1] ?? "";
  const filters = [...spec.matchAll(/\/(\w+)/g)].map((m) => m[1]!);
  let data: Buffer = raw;
  try {
    for (const f of filters) {
      if (f === "FlateDecode" || f === "Fl") data = inflateSync(data);
      else if (f === "ASCII85Decode" || f === "A85") data = ascii85(data.toString("latin1"));
      else if (f === "ASCIIHexDecode" || f === "AHx") data = Buffer.from(hexBytes(data.toString("latin1").replace(/>.*$/s, "")));
      else return undefined;
    }
  } catch {
    return undefined;
  }
  return data;
}

function ascii85(s: string): Buffer {
  const body = s.replace(/^\s*<~/, "").replace(/~>[\s\S]*$/, "").replace(/\s+/g, "");
  const out: number[] = [];
  let group: number[] = [];
  const flush = (n: number) => {
    let v = 0;
    for (let i = 0; i < 5; i++) v = v * 85 + (group[i] ?? 84);
    for (let i = 3; i >= 4 - n; i--) out.push((v >>> (8 * i)) & 0xff);
  };
  for (const ch of body) {
    if (ch === "z" && group.length === 0) {
      out.push(0, 0, 0, 0);
      continue;
    }
    group.push(ch.charCodeAt(0) - 33);
    if (group.length === 5) {
      flush(4);
      group = [];
    }
  }
  if (group.length) flush(group.length - 1);
  return Buffer.from(out);
}

/** `beginbfchar <0041> <0041>` and `beginbfrange <0020> <007E> <0020>` / `[<..> ..]` entries. */
function toUnicode(cm: string): Map<number, string> & { bytes?: number } {
  const map = new Map<number, string>() as Map<number, string> & { bytes?: number };
  const hex = (h: string) => parseInt(h, 16);
  const uni = (h: string) => {
    let s = "";
    for (let i = 0; i + 4 <= h.length; i += 4) s += String.fromCharCode(hex(h.slice(i, i + 4)));
    return s || String.fromCharCode(hex(h));
  };
  const range = cm.match(/begincodespacerange\s*<([0-9a-fA-F]+)>/);
  map.bytes = range ? range[1]!.length / 2 : 2;
  for (const b of cm.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
    for (const e of b[1]!.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) map.set(hex(e[1]!), uni(e[2]!));
  for (const b of cm.matchAll(/beginbfrange([\s\S]*?)endbfrange/g))
    for (const e of b[1]!.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<([0-9a-fA-F]+)>|\[([^\]]*)\])/g)) {
      const lo = hex(e[1]!);
      const hi = hex(e[2]!);
      if (e[4]) {
        const base = uni(e[4]);
        for (let c = lo; c <= hi && c - lo < 65536; c++) map.set(c, base.slice(0, -1) + String.fromCharCode(base.charCodeAt(base.length - 1) + (c - lo)));
      } else {
        const list = [...e[5]!.matchAll(/<([0-9a-fA-F]+)>/g)].map((x) => uni(x[1]!));
        list.forEach((u, i) => map.set(lo + i, u));
      }
    }
  return map;
}

/** Text operators of one content stream; a new line for each line move, a space for big gaps in TJ. */
function contentText(s: string, cmaps: Map<string, Map<number, string> & { bytes?: number }>): string {
  let out = "";
  let font: (Map<number, string> & { bytes?: number }) | undefined;
  const show = (bytes: number[]) => {
    if (font?.size) {
      const w = font.bytes ?? 2;
      for (let i = 0; i + w <= bytes.length; i += w) {
        let code = 0;
        for (let k = 0; k < w; k++) code = (code << 8) | bytes[i + k]!;
        out += font.get(code) ?? "";
      }
    } else out += winAnsi(bytes);
  };
  const tokens = /\/([\w.+-]+)\s+[\d.]+\s+Tf|\((?:\\[\s\S]|[^\\)])*\)|<[0-9a-fA-F\s]*>|\[|\]|-?[\d.]+|T[Jj]|T\*|T[dD]|Tm|'|"|ET|BT/g;
  let arr: number[][] | undefined;
  let pending: number[][] = [];
  let lastNum = 0;
  for (let m = tokens.exec(s); m; m = tokens.exec(s)) {
    const t = m[0];
    if (m[1] !== undefined) {
      font = cmaps.get(m[1]);
      continue;
    }
    if (t[0] === "(") (arr ?? pending).push(literal(t.slice(1, -1)));
    else if (t[0] === "<") (arr ?? pending).push(hexBytes(t.slice(1, -1)));
    else if (t === "[") arr = [];
    else if (t === "]") {
      pending = arr ?? [];
      arr = undefined;
    } else if (/^-?[\d.]+$/.test(t)) {
      lastNum = Number(t);
      // TJ kerning: a large negative gap is a word space
      if (arr && lastNum < -180) arr.push([0x20]);
    } else if (t === "Tj" || t === "TJ" || t === "'" || t === '"') {
      if (t !== "Tj" && t !== "TJ") out += "\n";
      for (const p of pending) show(p);
      pending = [];
    } else if (t === "T*" || t === "Td" || t === "TD" || t === "Tm") {
      if (t === "Td" && lastNum === 0 && !out.endsWith("\n")) out += " ";
      else if (!out.endsWith("\n")) out += "\n";
    } else if (t === "ET" && !out.endsWith("\n")) out += "\n";
  }
  return out;
}

function literal(s: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c !== "\\") {
      out.push(c.charCodeAt(0) & 0xff);
      continue;
    }
    const n = s[++i];
    if (n === undefined) break;
    const oct = s.slice(i).match(/^[0-7]{1,3}/);
    if (oct) {
      out.push(parseInt(oct[0], 8) & 0xff);
      i += oct[0].length - 1;
    } else if (n === "\r" || n === "\n") {
      if (n === "\r" && s[i + 1] === "\n") i++;
    } else out.push(({ n: 10, r: 13, t: 9, b: 8, f: 12 } as Record<string, number>)[n] ?? n.charCodeAt(0));
  }
  return out;
}

function hexBytes(h: string): number[] {
  const s = h.replace(/\s+/g, "");
  const out: number[] = [];
  for (let i = 0; i < s.length; i += 2) out.push(parseInt((s.slice(i, i + 2) + "0").slice(0, 2), 16));
  return out;
}

/** WinAnsi is Latin-1 except 0x80–0x9F (quotes, dashes, bullet). */
const CP1252: Record<number, string> = { 0x80: "€", 0x85: "…", 0x91: "‘", 0x92: "’", 0x93: "“", 0x94: "”", 0x95: "•", 0x96: "–", 0x97: "—", 0x99: "™" };
function winAnsi(bytes: number[]): string {
  return bytes.map((b) => CP1252[b] ?? (b >= 0x20 || b === 9 ? String.fromCharCode(b) : "")).join("");
}
