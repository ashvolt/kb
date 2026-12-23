import type { TrackerFetch } from "./types.js";

/** JSON over HTTP with the tracker's auth headers; retries rate limits (429/503) a few times. */
export class Http {
  constructor(
    private readonly f: TrackerFetch,
    private readonly headers: Record<string, string>,
    private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  /** POST one file as multipart/form-data (field "file"). */
  async form<T = any>(url: string, file: UploadFile, extra: Record<string, string> = {}): Promise<T> {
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
    for (let attempt = 0; ; attempt++) {
      const res = await this.f(url, {
        method,
        headers: { ...this.headers, ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...extra },
        body: body === undefined ? undefined : JSON.stringify(body),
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
