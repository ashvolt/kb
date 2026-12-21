/**
 * The HAR is written from the moment the window opens, so a login by hand before Start would be in it, with
 * the password. Only what the app's own sites were asked after Start is kept, without cookies and tokens.
 */
import { readFile, writeFile } from "node:fs/promises";

const SECRET_HEADERS = /^(cookie|set-cookie|authorization|proxy-authorization|x-(csrf|xsrf)-token|x-api-key)$/i;

type Side = { headers?: { name: string }[]; cookies?: unknown[] };
type Har = { log: { entries?: { startedDateTime: string; request: Side & { url: string }; response: Side }[]; pages?: { startedDateTime: string; id: string }[] } };

/** Clean the file in place. False when it cannot be read: then it is not kept. */
export async function cleanHar(file: string, startedAt: number, isOurs: (url: string) => boolean): Promise<boolean> {
  try {
    const har = JSON.parse(await readFile(file, "utf8")) as Har;
    har.log.entries = (har.log.entries ?? []).filter((e) => Date.parse(e.startedDateTime) >= startedAt && isOurs(e.request.url));
    for (const e of har.log.entries)
      for (const side of [e.request, e.response]) {
        if (side.headers) side.headers = side.headers.filter((h) => !SECRET_HEADERS.test(h.name));
        if (side.cookies) side.cookies = [];
      }
    await writeFile(file, JSON.stringify(har), "utf8");
    return true;
  } catch {
    return false;
  }
}
