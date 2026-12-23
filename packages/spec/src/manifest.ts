import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { z } from "zod";
import { SPEC_VERSION } from "./schema.js";

export const MANIFEST_FILE = "kb.yaml";

export const BUILTIN_DOCS = ["brd-product", "tdd-application", "tdd-service", "brd-module", "tdd-module", "brd-feature", "tdd-feature", "brd", "brd-capability", "functional-spec", "hld", "lld", "tdd", "wbs", "traceability", "test-strategy", "ui-spec", "cr"] as const;

/** Spec §1.1 */
export const ManifestSchema = z
  .object({
    spec: z.string().default(SPEC_VERSION),
    product: z.string().min(1),
    view: z.enum(["as-is", "to-be"]).default("as-is"),
    baseline: z.string().optional(),
    docs: z.array(z.string()).default([...BUILTIN_DOCS]),
    /** Documentation trees generated as views over the KB, e.g. ["sdlc"] → kb/_sdlc/. */
    layouts: z.array(z.string()).default([]),
    /** How the team writes (spelling, tone, prefer, avoid, notes): every writer follows it. */
    style: z.record(z.string(), z.unknown()).optional(),
  })
  .loose()
  .refine((m) => m.view === "as-is" || !!m.baseline, { message: "a to-be view needs `baseline` (path to the as-is KB)" });

export type Manifest = z.infer<typeof ManifestSchema>;

export async function readManifest(kbRoot: string): Promise<Manifest | undefined> {
  const f = path.join(kbRoot, MANIFEST_FILE);
  if (!existsSync(f)) return undefined;
  return ManifestSchema.parse(YAML.parse(await readFile(f, "utf8")) ?? {});
}

export async function writeManifest(kbRoot: string, m: Partial<Manifest> & { product: string }): Promise<Manifest> {
  const manifest = ManifestSchema.parse(m);
  await mkdir(kbRoot, { recursive: true });
  const header = `# KB manifest — KB Format Specification ${manifest.spec}\n`;
  await writeFile(path.join(kbRoot, MANIFEST_FILE), header + YAML.stringify(manifest), "utf8");
  return manifest;
}

export function checkSpecCompat(m: Manifest): string | undefined {
  const [maj, min] = m.spec.split(".").map(Number);
  const [cmaj, cmin] = SPEC_VERSION.split(".").map(Number);
  if (maj !== cmaj || (maj === 0 && min !== cmin)) return `KB uses spec ${m.spec}; this tool implements ${SPEC_VERSION}`;
  return undefined;
}
