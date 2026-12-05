import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { KbNode } from "./schema.js";

/**
 * Derived, disposable query index over the KB files (files stay the source of truth).
 * Rebuilt in full from files; fast enough for small/medium KBs (thousands of nodes).
 */
export class KbIndex {
  readonly db: DatabaseSync;

  constructor(file: string) {
    mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS nodes (
        id TEXT PRIMARY KEY, type TEXT NOT NULL, title TEXT NOT NULL, path TEXT NOT NULL,
        status TEXT, confidence REAL, origin TEXT, body TEXT
      );
      CREATE TABLE IF NOT EXISTS edges (src TEXT NOT NULL, rel TEXT NOT NULL, dst TEXT NOT NULL,
        PRIMARY KEY (src, rel, dst));
      CREATE INDEX IF NOT EXISTS edges_dst ON edges(dst);
    `);
  }

  static at(workDir: string) {
    return new KbIndex(path.join(workDir, "index.db"));
  }

  static reset(workDir: string) {
    for (const f of ["index.db", "index.db-wal", "index.db-shm"]) rmSync(path.join(workDir, f), { force: true });
  }

  rebuild(nodes: KbNode[]) {
    this.db.exec("BEGIN; DELETE FROM nodes; DELETE FROM edges;");
    try {
      const insN = this.db.prepare("INSERT OR REPLACE INTO nodes VALUES (?,?,?,?,?,?,?,?)");
      const insE = this.db.prepare("INSERT OR IGNORE INTO edges VALUES (?,?,?)");
      for (const n of nodes) {
        const f = n.fm;
        insN.run(f.id, f.type, f.title, n.path, f.status, f.confidence, f.origin, n.body);
        for (const [rel, dsts] of Object.entries(f.edges)) for (const d of dsts ?? []) insE.run(f.id, rel, d);
      }
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  counts(): { type: string; n: number }[] {
    return this.db.prepare("SELECT type, COUNT(*) n FROM nodes GROUP BY type ORDER BY type").all() as any;
  }

  list(type?: string) {
    const sql = "SELECT id, type, title, status, confidence, path FROM nodes" + (type ? " WHERE type = ?" : "") + " ORDER BY type, id";
    const st = this.db.prepare(sql);
    return (type ? st.all(type) : st.all()) as { id: string; type: string; title: string; status: string; confidence: number; path: string }[];
  }

  get(id: string) {
    return this.db.prepare("SELECT * FROM nodes WHERE id = ?").get(id) as Record<string, unknown> | undefined;
  }

  out(id: string) {
    return this.db.prepare("SELECT rel, dst AS id FROM edges WHERE src = ? ORDER BY rel, dst").all(id) as { rel: string; id: string }[];
  }

  in(id: string) {
    return this.db.prepare("SELECT rel, src AS id FROM edges WHERE dst = ? ORDER BY rel, src").all(id) as { rel: string; id: string }[];
  }

  /** Edges that point at ids with no node (broken references). */
  dangling() {
    return this.db
      .prepare("SELECT e.src, e.rel, e.dst FROM edges e LEFT JOIN nodes n ON n.id = e.dst WHERE n.id IS NULL")
      .all() as { src: string; rel: string; dst: string }[];
  }

  /**
   * Impact analysis: everything that transitively depends on `id`
   * (walks edges in reverse — "who points at me"). Basis for CR -> story planning.
   */
  impact(id: string, depth = 3) {
    return this.db
      .prepare(
        `WITH RECURSIVE up(id, d, via) AS (
           SELECT ?, 0, NULL
           UNION
           SELECT e.src, up.d + 1, e.rel FROM edges e JOIN up ON e.dst = up.id WHERE up.d < ?
         )
         SELECT up.id, MIN(up.d) AS depth, n.type, n.title FROM up LEFT JOIN nodes n ON n.id = up.id
         WHERE up.d > 0 GROUP BY up.id ORDER BY depth, n.type, up.id`,
      )
      .all(id, depth) as { id: string; depth: number; type: string; title: string }[];
  }

  /**
   * Substring search over title + body; every term must match. Title hits rank first.
   * (node:sqlite ships without FTS5; swap for FTS/vector search when KBs get large.)
   */
  search(terms: string[], limit = 20) {
    const ts = terms.map((t) => t.toLowerCase()).filter(Boolean);
    if (!ts.length) return [];
    const where = ts.map(() => "(lower(title) LIKE ? OR lower(body) LIKE ?)").join(" AND ");
    const args = ts.flatMap((t) => [`%${t}%`, `%${t}%`]);
    const rows = this.db
      .prepare(`SELECT id, title, body, (lower(title) LIKE ?) AS th FROM nodes WHERE ${where} ORDER BY th DESC, id LIMIT ?`)
      .all(`%${ts[0]}%`, ...args, limit) as { id: string; title: string; body: string }[];
    return rows.map((r) => {
      const i = r.body.toLowerCase().indexOf(ts[0]!);
      const snip = i < 0 ? "" : r.body.slice(Math.max(0, i - 40), i + 60).replace(/\s+/g, " ");
      return { id: r.id, title: r.title, snip };
    });
  }

  close() {
    this.db.close();
  }
}
