import { guardOutgoing, logBinaryEgress } from "@kbx/spec";
import type { TrackerFetch } from "./types.js";

/** Where a request goes and what it does, for the egress log: host, method and path (no query). */
const metaOf = (method: string, url: string) => {
  try {
    const u = new URL(url);
    return { to: u.host, task: `${method} ${u.pathname}` };
  } catch {
    return { to: "unknown", task: method };
  }
};

/** JSON over HTTP with the tracker's auth headers; retries rate limits (429/503) a few times. */
export class Http {
  constructor(
    private readonly f: TrackerFetch,
    private readonly headers: Record<string, string>,
    private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  /** POST one file as multipart/form-data (field "file"). */
  async form<T = any>(url: string, file: UploadFile, extra: Record<string, string> = {}): Promise<T> {
    // a picture or a file: logged with its hash; text files are checked like any body
    if (/^text\/|json|xml|svg/.test(file.type)) file = { ...file, data: new TextEncoder().encode(guardOutgoing(new TextDecoder().decode(file.data), { ...metaOf("POST", url), task: `${metaOf("POST", url).task} (${file.name})` })) };
    else logBinaryEgress(file.data, { ...metaOf("POST", url), task: `${metaOf("POST", url).task} (${file.name})` });
    for (let attempt = 0; ; attempt++) {
      const body = new FormData();
      body.append("file", new Blob([file.data], { type: file.type }), file.name);
      const res = await this.f(url, { method: "POST", headers: { ...this.headers, ...extra }, body });
      if ((res.status === 429 || res.status === 503) && attempt < 3) {
        const after = Number(res.headers.get("retry-after"));
        await this.sleep(Math.min(60_000, (Number.isFinite(after) && after > 0 ? after : 2 ** attempt) * 1000));
        continue;
      }
      const text = await res.text();
      if (!res.ok) throw new Error(`POST ${url.replace(/\?.*/, "")} → ${res.status}: ${text.slice(0, 300)}`);
      return (text ? JSON.parse(text) : undefined) as T;
    }
  }

  async call<T = any>(method: string, url: string, body?: unknown, extra?: Record<string, string>): Promise<T> {
    // what is sent is checked first (secrets and recorded values stop it; masked on real data); reads send nothing
    const sent = body === undefined ? undefined : guardOutgoing(JSON.stringify(body), metaOf(method, url));
    for (let attempt = 0; ; attempt++) {
      const res = await this.f(url, {
        method,
        headers: { ...this.headers, ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...extra },
        body: sent,
      });
      if ((res.status === 429 || res.status === 503) && attempt < 3) {
        const after = Number(res.headers.get("retry-after"));
        await this.sleep(Math.min(60_000, (Number.isFinite(after) && after > 0 ? after : 2 ** attempt) * 1000));
        continue;
      }
      const text = await res.text();
      if (!res.ok) throw new Error(`${method} ${url.replace(/\?.*/, "")} → ${res.status}: ${text.slice(0, 300)}`);
      return (text ? JSON.parse(text) : undefined) as T;
    }
  }
}

export interface UploadFile {
  name: string;
  data: Uint8Array;
  type: string;
}

export const basic = (user: string, secret: string) => `Basic ${Buffer.from(`${user}:${secret}`).toString("base64")}`;
