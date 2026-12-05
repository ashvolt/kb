/** KB-relative path of `rel` as seen from the file at `base` (both KB-relative). */
export function resolve(base: string, rel: string): string {
  const parts = base.split("/").slice(0, -1);
  for (const p of rel.split("/")) {
    if (p === "..") parts.pop();
    else if (p !== "." && p !== "") parts.push(p);
  }
  return parts.join("/");
}

/** Browser URL for an image/link target written relative to a KB file. External URLs pass through. */
export function assetUrl(base: string, src: string): string {
  if (/^([a-z]+:|\/\/|#|\/api\/)/i.test(src)) return src;
  const target = resolve(base, decodeURI(src));
  if (!target.startsWith("_assets/")) return src;
  return "/api/assets/" + target.slice("_assets/".length).split("/").map(encodeURIComponent).join("/");
}

/** Store a pasted/dropped image under _assets/images and return the path relative to `base`. */
export async function uploadImage(base: string, file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-1", buf))].slice(0, 6).map((b) => b.toString(16).padStart(2, "0")).join("");
  const ext = (file.name.match(/\.([a-z0-9]+)$/i)?.[1] ?? file.type.split("/")[1] ?? "png").toLowerCase();
  const stem = file.name.replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "image";
  const rel = `images/${stem}-${hash}.${ext}`;
  const res = await fetch(`/api/assets/${rel}`, { method: "PUT", headers: { "x-kbx": "1" }, body: buf });
  if (!res.ok) throw new Error(`upload failed (${res.status})`);
  return `${"../".repeat(base.split("/").length - 1)}_assets/${rel}`;
}
