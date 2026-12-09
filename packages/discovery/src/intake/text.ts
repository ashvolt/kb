import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { inflateRawSync } from "node:zlib";
import { pdfText } from "./pdf.js";

export type SourceKind = "document" | "transcript" | "recording";

export const TEXT_EXT = new Set([".md", ".markdown", ".txt", ".text"]);
export const TRANSCRIPT_EXT = new Set([".vtt", ".srt"]);
export const DOCX_EXT = new Set([".docx"]);
export const PDF_EXT = new Set([".pdf"]);
export const AUDIO_EXT = new Set([".mp3", ".wav", ".m4a", ".ogg", ".webm", ".mp4", ".flac"]);

export function kindOf(file: string): SourceKind | undefined {
  const ext = path.extname(file).toLowerCase();
  if (TEXT_EXT.has(ext) || DOCX_EXT.has(ext) || PDF_EXT.has(ext)) return "document";
  if (TRANSCRIPT_EXT.has(ext)) return "transcript";
  if (AUDIO_EXT.has(ext)) return "recording";
  return undefined;
}

/**
 * Plain text of a source file. Recordings need a local speech-to-text command
 * (e.g. whisper.cpp); audio never leaves the machine.
 */
export async function extractText(abs: string, opts: { transcribe?: string; cacheDir: string }): Promise<string> {
  const ext = path.extname(abs).toLowerCase();
  if (TEXT_EXT.has(ext)) return normalizeNewlines(await readFile(abs, "utf8"));
  if (TRANSCRIPT_EXT.has(ext)) return cleanTranscript(await readFile(abs, "utf8"));
  if (DOCX_EXT.has(ext)) return docxText(await readFile(abs));
  if (PDF_EXT.has(ext)) return pdfText(await readFile(abs));
  if (AUDIO_EXT.has(ext)) return transcribe(abs, opts);
  throw new Error(`unsupported source type ${ext} (supported: md, txt, vtt, srt, docx, pdf, audio with a transcribe command)`);
}

const normalizeNewlines = (s: string) => s.replace(/\r\n?/g, "\n");

/** WebVTT / SRT -> "Speaker: line" text without cue numbers or timestamps; merges consecutive lines of one speaker. */
export function cleanTranscript(raw: string): string {
  const out: string[] = [];
  let last = "";
  for (let line of normalizeNewlines(raw).split("\n")) {
    line = line.trim();
    if (!line || line === "WEBVTT" || /^NOTE\b/.test(line) || /^\d+$/.test(line) || /-->/.test(line) || /^(Kind|Language):/.test(line)) continue;
    let speaker = "";
    const v = /^<v(?:\.[^ >]+)? ([^>]+)>(.*?)(?:<\/v>)?$/.exec(line);
    if (v) {
      speaker = v[1]!.trim();
      line = v[2]!;
    } else {
      const s = /^([A-Z][\w .'-]{0,40}):\s+(.*)$/.exec(line);
      if (s) (speaker = s[1]!), (line = s[2]!);
    }
    line = line.replace(/<[^>]+>/g, "").trim();
    if (!line) continue;
    if (speaker && speaker === last) out[out.length - 1] += " " + line;
    else if (speaker) out.push(`${speaker}: ${line}`), (last = speaker);
    else if (out.length && !last) out[out.length - 1] += " " + line;
    else out.push(line), (last = "");
  }
  return out.join("\n");
}

// ---------------------------------------------------------------- docx (minimal zip reader, no dependencies)

export function docxText(buf: Buffer): string {
  const xml = unzipEntry(buf, "word/document.xml");
  if (!xml) throw new Error("not a .docx file (word/document.xml missing)");
  return xml
    .toString("utf8")
    .replace(/<w:tab\/>/g, "\t")
    .replace(/<w:br\/>/g, "\n")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<w:pStyle w:val="(Heading|Titre|Überschrift)(\d)"\/>/g, (_m, _h, n: string) => `\u0001${"#".repeat(Number(n))} `)
    .replace(/<[^>]+>/g, "")
    .replace(/\u0001/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function unzipEntry(buf: Buffer, name: string): Buffer | undefined {
  // End of central directory record: scan backwards for its signature.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return undefined;
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) return undefined;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const entry = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    if (entry === name) {
      const lNameLen = buf.readUInt16LE(local + 26);
      const lExtraLen = buf.readUInt16LE(local + 28);
      const data = buf.subarray(local + 30 + lNameLen + lExtraLen, local + 30 + lNameLen + lExtraLen + compSize);
      if (method === 0) return Buffer.from(data);
      if (method === 8) return inflateRawSync(data);
      throw new Error(`unsupported zip compression ${method}`);
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return undefined;
}

// ---------------------------------------------------------------- audio

/**
 * Runs the configured local transcriber. `{input}` is the audio file, `{output}` a path without
 * extension; the command must write `{output}.txt` (whisper.cpp: `-otxt -of {output}`) or print text.
 * Results are cached by content hash.
 */
async function transcribe(abs: string, opts: { transcribe?: string; cacheDir: string }): Promise<string> {
  if (!opts.transcribe)
    throw new Error(
      `recordings need a local speech-to-text command: set discovery.options.intake.transcribe, ` +
        `e.g. "whisper-cli -m ggml-base.en.bin -f {input} -otxt -of {output}"`,
    );
  const hash = createHash("sha1").update(await readFile(abs)).digest("hex").slice(0, 16);
  await mkdir(opts.cacheDir, { recursive: true });
  const out = path.join(opts.cacheDir, `transcript-${hash}`);
  const cached = await readFile(out + ".txt", "utf8").catch(() => undefined);
  if (cached !== undefined) return cached;
  const cmd = opts.transcribe.replaceAll("{input}", JSON.stringify(abs)).replaceAll("{output}", JSON.stringify(out));
  const stdout = await new Promise<string>((resolve, reject) => {
    const p = spawn(cmd, { shell: true, stdio: ["ignore", "pipe", "pipe"] });
    let o = "";
    let e = "";
    p.stdout.on("data", (d) => (o += d));
    p.stderr.on("data", (d) => (e += d));
    p.on("exit", (code) => (code === 0 ? resolve(o) : reject(new Error(`transcribe failed (${code}): ${e.trim().split("\n").slice(-3).join(" ")}`))));
  });
  const text = (await readFile(out + ".txt", "utf8").catch(() => stdout)).trim();
  await writeFile(out + ".txt", text);
  return text;
}

// ---------------------------------------------------------------- chunking

/** Split on headings/paragraphs into chunks of at most `max` characters (a paragraph is never cut unless it alone is too long). */
export function chunkText(text: string, max = 8000): string[] {
  const paras = text.split(/\n(?=#{1,6} )|\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const chunks: string[] = [];
  let cur = "";
  for (const p of paras) {
    const pieces = p.length > max ? p.match(new RegExp(`[\\s\\S]{1,${max}}(?=\\s|$)`, "g")) ?? [p] : [p];
    for (const piece of pieces) {
      if (cur && cur.length + piece.length + 2 > max) chunks.push(cur), (cur = "");
      cur = cur ? `${cur}\n\n${piece}` : piece;
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}
