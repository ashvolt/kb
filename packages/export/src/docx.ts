/**
 * A Word file (.docx) from an export document, written directly (Office Open XML in a zip), so kbx needs no
 * Word library. It has what kbx's documents use: headings (in Word's navigation pane and contents), paragraphs
 * with bold, italics, code and links, bullet and numbered lists, tables with a header row that repeats on each
 * page, code blocks, quotes, rules, diagrams as pictures, a contents field, page numbers, and links between
 * chapters as bookmarks.
 */
import { crc32, deflateRawSync } from "node:zlib";
import { linkTarget, unescapeMd, type Drawn, type ExportChapter, type ExportDoc } from "./document.js";
import type { Block } from "./markup.js";

const W = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"`;
const x = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
const xmlHead = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n`;

/** Page: A4, 18 mm margins; the text is 9864 twips (6.85 in) wide. */
const TEXT_TWIPS = 9864;
const EMU_PER_PX = 9525;
const MAX_W = Math.round((TEXT_TWIPS / 1440) * 914400);
const MAX_H = 9 * 914400;

interface Rel {
  id: string;
  type: string;
  target: string;
  external?: boolean;
}

class Writer {
  rels: Rel[] = [];
  media: { name: string; data: Uint8Array }[] = [];
  /** Numbered lists: each starts at 1, so each has its own numbering instance. */
  numbered = 0;
  private bookmark = 0;
  private pic = 0;
  private diagram = 0;
  constructor(
    readonly doc: ExportDoc,
    readonly drawn: Drawn[],
  ) {}

  rel(type: string, target: string, external = false): string {
    const hit = this.rels.find((r) => r.type === type && r.target === target);
    if (hit) return hit.id;
    const id = `rId${this.rels.length + 10}`;
    this.rels.push({ id, type, target, ...(external ? { external } : {}) });
    return id;
  }

  /** Inline Markdown as runs: **bold**, *italics*, `code`, [links](...), <br>. */
  runs(text: string, chapter: ExportChapter, rPr = ""): string {
    const note = text.match(/^_([^_\s][\s\S]*[^\s\\])_$/);
    if (note && note[1]!.includes("`")) return this.runs(note[1]!, chapter, `${rPr}<w:i/>`);
    const out: string[] = [];
    for (const [i, part] of text.split(/(`[^`]+`)/).entries()) {
      if (i % 2) {
        out.push(this.run(part.slice(1, -1), `${rPr}<w:rStyle w:val="CodeChar"/>`, false));
        continue;
      }
      const re = /\*\*([^*]+)\*\*|__([^_]+)__|!?\[([^\]]*)\]\(([^)\s]+)\)|(<br\s*\/?>|\n)|(?<![\w*\\])[*_]([^*_\s][^*_]*)[*_](?!\w)/g;
      let at = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(part))) {
        if (m.index > at) out.push(this.run(part.slice(at, m.index), rPr));
        at = m.index + m[0].length;
        if (m[1] ?? m[2]) out.push(this.runs(m[1] ?? m[2]!, chapter, `${rPr}<w:b/>`));
        else if (m[3] !== undefined) {
          const to = m[0].startsWith("!") ? undefined : linkTarget(this.doc, chapter, m[4]!);
          const inner = this.runs(m[3], chapter, to ? `${rPr}<w:rStyle w:val="Hyperlink"/>` : rPr);
          if (!to) out.push(inner);
          else if (to.startsWith("#")) out.push(`<w:hyperlink w:anchor="${x(to.slice(1))}" w:history="1">${inner}</w:hyperlink>`);
          else out.push(`<w:hyperlink r:id="${this.rel("http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink", to, true)}" w:history="1">${inner}</w:hyperlink>`);
        } else if (m[5]) out.push("<w:r><w:br/></w:r>");
        else if (m[6]) out.push(this.runs(m[6], chapter, `${rPr}<w:i/>`));
      }
      if (at < part.length) out.push(this.run(part.slice(at), rPr));
    }
    return out.join("");
  }

  run(text: string, rPr: string, unescape = true): string {
    const t = unescape ? unescapeMd(text) : text;
    if (!t) return "";
    return `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ""}<w:t xml:space="preserve">${x(t)}</w:t></w:r>`;
  }

  p(content: string, pPr = ""): string {
    return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ""}${content}</w:p>`;
  }

  picture(d: Drawn, alt: string): string {
    const name = `diagram${++this.pic}.png`;
    this.media.push({ name, data: d.png! });
    const id = this.rel("http://schemas.openxmlformats.org/officeDocument/2006/relationships/image", `media/${name}`);
    let cx = Math.round(d.width * EMU_PER_PX);
    let cy = Math.round(d.height * EMU_PER_PX);
    const k = Math.min(1, MAX_W / cx, MAX_H / cy);
    cx = Math.round(cx * k);
    cy = Math.round(cy * k);
    const n = this.pic;
    return this.p(
      `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Diagram ${n}" descr="${x(alt)}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`,
      `<w:keepLines/><w:spacing w:before="120" w:after="200"/><w:jc w:val="center"/>`,
    );
  }

  block(b: Block, c: ExportChapter): string {
    switch (b.t) {
      case "h": {
        const level = Math.min(b.level, 4);
        return this.p(this.runs(b.text, c), `<w:pStyle w:val="Heading${level}"/>`);
      }
      case "p":
        return this.p(this.runs(b.text, c));
      case "quote":
        return b.text
          .split(/\n{2,}/)
          .map((t) => this.p(this.runs(t, c), `<w:pStyle w:val="Quote"/>`))
          .join("");
      case "hr":
        return this.p("", `<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="C7CFD9"/></w:pBdr>`);
      case "code": {
        if (b.lang === "mermaid") {
          const d = this.drawn[this.diagram++];
          if (d?.png) return this.picture(d, "Diagram drawn from the knowledge base");
          return this.p(this.run(`This diagram could not be drawn${d?.error ? ` (${d.error})` : ""}. Its text:`, "<w:i/>")) + this.code(b.text);
        }
        return this.code(b.text);
      }
      case "list": {
        const bulletOrNumber = new Map<number, number>();
        return b.items
          .map((it) => {
            const lvl = Math.min(it.depth - 1, 3);
            let num = 1;
            if (it.ordered) {
              if (!bulletOrNumber.has(lvl)) bulletOrNumber.set(lvl, 1 + ++this.numbered);
              num = bulletOrNumber.get(lvl)!;
            }
            const box = it.check === undefined ? "" : it.check ? "☑ " : "☐ ";
            return this.p(this.run(box, "") + this.runs(it.text, c), `<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="${lvl}"/><w:numId w:val="${num}"/></w:numPr>`);
          })
          .join("");
      }
      case "table": {
        const n = Math.max(b.head.length, ...b.rows.map((r) => r.length), 1);
        const col = Math.floor(TEXT_TWIPS / n);
        const cell = (t: string, head: boolean) =>
          `<w:tc><w:tcPr><w:tcW w:w="${col}" w:type="dxa"/>${head ? `<w:shd w:val="clear" w:color="auto" w:fill="EEF1F5"/>` : ""}</w:tcPr>${this.p(this.runs(t, c, head ? "<w:b/>" : ""), `<w:spacing w:before="20" w:after="20"/>`)}</w:tc>`;
        const pad = (r: string[]) => [...r, ...Array(n - r.length).fill("")];
        return `<w:tbl><w:tblPr><w:tblStyle w:val="KbxTable"/><w:tblW w:w="5000" w:type="pct"/><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid>${Array(n).fill(`<w:gridCol w:w="${col}"/>`).join("")}</w:tblGrid><w:tr><w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>${pad(b.head).map((t) => cell(t, true)).join("")}</w:tr>${b.rows.map((r) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${pad(r).map((t) => cell(t, false)).join("")}</w:tr>`).join("")}</w:tbl>${this.p("", `<w:spacing w:after="60"/>`)}`;
      }
    }
  }

  code(text: string): string {
    return text
      .split("\n")
      .map((l) => this.p(this.run(l || " ", "", false), `<w:pStyle w:val="Code"/>`))
      .join("");
  }

  chapter(c: ExportChapter, first: boolean): string {
    const id = ++this.bookmark;
    const [head, ...rest] = c.blocks.map((b) => this.block(b, c));
    // the bookmark holds the chapter's first paragraph (Word drops an empty one); the page break goes before it
    const start = `<w:bookmarkStart w:id="${id}" w:name="${c.anchor}"/>`;
    const end = `<w:bookmarkEnd w:id="${id}"/>`;
    const pageBreak = first ? "" : "<w:pageBreakBefore/>";
    const m = head?.match(/^<w:p>(?:<w:pPr>([\s\S]*?)<\/w:pPr>)?/);
    if (!head || !m) return this.p(start + this.run(c.title, "") + end, pageBreak) + (head ?? "") + rest.join("");
    // in the paragraph's properties, a page break comes after its style
    const pPr = pageBreak ? (m[1] ?? "").replace(/^(<w:pStyle [^>]*\/>)?/, `$1${pageBreak}`) : (m[1] ?? "");
    const after = head.slice(m[0].length);
    const close = after.indexOf("</w:p>");
    return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ""}${start}${after.slice(0, close)}${end}</w:p>${after.slice(close + 6)}` + rest.join("");
  }

  contents(): string {
    if (this.doc.chapters.length < 2) return "";
    // a contents field (right-click, Update field, for page numbers), filled with the chapters and their links
    const lines = this.doc.chapters.map((c, i) => {
      const begin = i === 0 ? `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> TOC \\o "1-2" \\h \\z \\u </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>` : "";
      const end = i === this.doc.chapters.length - 1 ? `<w:r><w:fldChar w:fldCharType="end"/></w:r>` : "";
      return this.p(`${begin}<w:hyperlink w:anchor="${c.anchor}" w:history="1">${this.run(c.title, `<w:rStyle w:val="Hyperlink"/>`)}</w:hyperlink>${end}`, `<w:pStyle w:val="TOC1"/>`);
    });
    return this.p(this.run("Contents", ""), `<w:pStyle w:val="TOCHeading"/>`) + lines.join("") + `<w:p><w:r><w:br w:type="page"/></w:r></w:p>`;
  }
}

/** The .docx file's bytes. */
export function exportDocx(doc: ExportDoc, drawn: Drawn[], o: { now?: Date } = {}): Uint8Array {
  const w = new Writer(doc, drawn);
  const title = w.p(w.run(doc.title, ""), `<w:pStyle w:val="Title"/>`) + (doc.subtitle ? w.p(w.run(doc.subtitle, ""), `<w:pStyle w:val="Subtitle"/>`) : "");
  const chapters = doc.chapters.map((c, i) => w.chapter(c, i === 0)).join("");
  const contents = w.contents();
  const footer = w.rel("http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer", "footer1.xml");
  const body = `${xmlHead}<w:document ${W}><w:body>${title}${contents}${chapters}<w:sectPr><w:footerReference w:type="default" r:id="${footer}"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1021" w:right="1021" w:bottom="1134" w:left="1021" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const nums = Array.from({ length: w.numbered }, (_, i) => `<w:num w:numId="${i + 2}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`).join("");
  const rels = [
    { id: "rId1", type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles", target: "styles.xml" },
    { id: "rId2", type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering", target: "numbering.xml" },
    { id: "rId3", type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings", target: "settings.xml" },
    ...w.rels,
  ];
  const now = (o.now ?? new Date()).toISOString().replace(/\.\d+Z$/, "Z");
  const files: [string, string | Uint8Array][] = [
    [
      "[Content_Types].xml",
      `${xmlHead}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    ],
    [
      "_rels/.rels",
      `${xmlHead}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    ],
    [
      "docProps/core.xml",
      `${xmlHead}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${x(doc.title)}</dc:title><dc:creator>kbx</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`,
    ],
    ["word/document.xml", body],
    [
      "word/_rels/document.xml.rels",
      `${xmlHead}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${x(r.target)}"${"external" in r && r.external ? ' TargetMode="External"' : ""}/>`).join("")}</Relationships>`,
    ],
    ["word/styles.xml", STYLES],
    ["word/numbering.xml", `${xmlHead}<w:numbering ${W}>${NUMBERING}<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${nums}</w:numbering>`],
    ["word/settings.xml", `${xmlHead}<w:settings ${W}><w:defaultTabStop w:val="720"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`],
    [
      "word/footer1.xml",
      `${xmlHead}<w:ftr ${W}><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:color w:val="5B6573"/><w:sz w:val="16"/></w:rPr><w:t xml:space="preserve">${x(doc.title)} · page </w:t></w:r><w:r><w:rPr><w:color w:val="5B6573"/><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr><w:color w:val="5B6573"/><w:sz w:val="16"/></w:rPr><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:rPr><w:color w:val="5B6573"/><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:rPr><w:color w:val="5B6573"/><w:sz w:val="16"/></w:rPr><w:t>1</w:t></w:r><w:r><w:rPr><w:color w:val="5B6573"/><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`,
    ],
    ...w.media.map((m) => [`word/media/${m.name}`, m.data] as [string, Uint8Array]),
  ];
  return zip(files.map(([name, data]) => ({ name, data: typeof data === "string" ? Buffer.from(data, "utf8") : data })));
}

const heading = (n: number, size: number, before: number) =>
  `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="${before}" w:after="80"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:color w:val="1D232B"/><w:sz w:val="${size}"/></w:rPr></w:style>`;

const STYLES = `${xmlHead}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="100" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="120"/></w:pPr><w:rPr><w:b/><w:sz w:val="44"/><w:color w:val="1D232B"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="360"/></w:pPr><w:rPr><w:color w:val="5B6573"/><w:sz w:val="22"/></w:rPr></w:style>
${heading(1, 34, 360)}${heading(2, 28, 280)}${heading(3, 24, 200)}${heading(4, 21, 160)}
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="40"/><w:ind w:left="720"/><w:contextualSpacing/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:shd w:val="clear" w:color="auto" w:fill="F1F3F6"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="17"/></w:rPr></w:style>
<w:style w:type="character" w:styleId="CodeChar"><w:name w:val="Code Char"/><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="18"/><w:shd w:val="clear" w:color="auto" w:fill="F1F3F6"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="C7CFD9"/></w:pBdr><w:ind w:left="360"/></w:pPr><w:rPr><w:color w:val="47505C"/></w:rPr></w:style>
<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="1F5FBF"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="TOCHeading"><w:name w:val="TOC Heading"/><w:basedOn w:val="Heading1"/><w:next w:val="Normal"/><w:pPr><w:outlineLvl w:val="9"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="TOC1"><w:name w:val="toc 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:spacing w:after="60"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="TOC2"><w:name w:val="toc 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:spacing w:after="40"/><w:ind w:left="220"/></w:pPr></w:style>
<w:style w:type="table" w:styleId="KbxTable"><w:name w:val="kbx table"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="C7CFD9"/><w:left w:val="single" w:sz="4" w:space="0" w:color="C7CFD9"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="C7CFD9"/><w:right w:val="single" w:sz="4" w:space="0" w:color="C7CFD9"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="C7CFD9"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="C7CFD9"/></w:tblBorders><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr><w:rPr><w:sz w:val="18"/></w:rPr></w:style>
</w:styles>`;

const level = (i: number, fmt: string, text: string) =>
  `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${360 * (i + 2)}" w:hanging="360"/></w:pPr></w:lvl>`;
const NUMBERING =
  `<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${["•", "◦", "▪", "•"].map((t, i) => level(i, "bullet", t)).join("")}</w:abstractNum>` +
  `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${level(0, "decimal", "%1.")}${level(1, "lowerLetter", "%2.")}${level(2, "lowerRoman", "%3.")}${level(3, "decimal", "%4.")}</w:abstractNum>`;

// ---------------------------------------------------------------------------- zip

/** A zip archive (deflate), as Office files are. */
export function zip(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8");
    const packed = deflateRawSync(f.data);
    const crc = crc32(f.data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x0800, 6);
    head.writeUInt16LE(8, 8);
    head.writeUInt16LE(0, 10);
    head.writeUInt16LE(0x21, 12); // 1980-01-01
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(packed.length, 18);
    head.writeUInt32LE(f.data.length, 22);
    head.writeUInt16LE(name.length, 26);
    head.writeUInt16LE(0, 28);
    local.push(head, name, packed);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(0x0800, 8);
    c.writeUInt16LE(8, 10);
    c.writeUInt16LE(0, 12);
    c.writeUInt16LE(0x21, 14);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(packed.length, 20);
    c.writeUInt32LE(f.data.length, 24);
    c.writeUInt16LE(name.length, 28);
    c.writeUInt32LE(offset, 42);
    central.push(c, name);
    offset += head.length + name.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, dir, end]);
}
