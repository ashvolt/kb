import type { CallRef, DataAccess, Fact, Reach, Reaction } from "./facts.js";
import { locRef } from "./facts.js";
import type { ClassInfo, FileExtract, FnInfo } from "./extractors/types.js";

/** How far a chain is followed: deep enough for component → service → client, or route → controller → service → repository. */
const MAX_DEPTH = 8;
const MAX_FNS = 60;

const READ_METHODS = new Set([
  "find", "findOne", "findById", "findAll", "findMany", "findUnique", "findUniqueOrThrow", "findFirst", "findFirstOrThrow",
  "findByPk", "findAndCountAll", "findOneBy", "findBy", "count", "countDocuments", "estimatedDocumentCount", "aggregate",
  "exists", "distinct", "getMany", "getOne", "lean", "populate", "getRawMany", "getRawOne", "getManyAndCount", "getCount",
  "findAndCount", "findOneOrFail", "findOneByOrFail", "countBy", "stream",
]);
/** TypeORM: the step of a query-builder chain that makes it a write (`.insert().into(Order)`, `.update(Order).set(…)`). */
const QB_WRITE = /\.(insert|update|delete|softDelete|restore|relation)\(/;
/** TypeORM: where a chain names its entity (`getRepository(Order)`, `.into(Order)`, `.from(Order, "o")`). */
const QB_ENTITY = /\b(?:getRepository|getCustomRepository|getTreeRepository|getMongoRepository|createQueryBuilder|into|from|update|withRepository)\(\s*([A-Z]\w*)/g;
/** EntityManager-style receivers whose first argument is the entity: `manager.save(Order, x)`, `this.dataSource.manager.find(Order)`. */
const MANAGER_RECV = /(^|\.)(manager|em|entityManager|dataSource|connection|queryRunner\.manager|transactionalEntityManager|tx|trx)$/i;
const WRITE_METHODS = new Set([
  "create", "createMany", "save", "insert", "insertMany", "update", "updateOne", "updateMany", "findByIdAndUpdate",
  "findOneAndUpdate", "findOneAndReplace", "replaceOne", "deleteOne", "deleteMany", "delete", "findByIdAndDelete",
  "findOneAndDelete", "findByIdAndRemove", "remove", "destroy", "upsert", "bulkCreate", "bulkWrite", "increment", "decrement",
]);

export interface ImportResolver {
  (fromFile: string, spec: string): string | undefined;
}

interface Fn {
  key: string;
  file: string;
  info: FnInfo;
}

/**
 * Follows calls across functions and files so that a UI action, a component or an API handler is linked to
 * what it really reaches: the HTTP calls behind service wrappers, the messages and navigation it triggers,
 * and the data operations behind controllers and services.
 *
 * Resolution is by what the code declares, never by guessing names across the repo:
 * `this.x.m()` uses the declared type of field `x` (constructor injection, `inject()`, annotations);
 * `x.m()` and `m()` use the file's own functions, then its imports; a class name found in exactly one file
 * stands in for an import the scanner could not resolve (path aliases).
 */
export function linkCallGraph(perFile: Map<string, FileExtract>, facts: Fact[], resolveImport: ImportResolver): void {
  const byFile = new Map<string, Map<string, Fn>>();
  const fnsByKey = new Map<string, Fn>();
  const classes = new Map<string, { file: string; info: ClassInfo }[]>();
  const classIn = new Map<string, ClassInfo>(); // `${file}::${name}`
  for (const [file, ex] of perFile) {
    const m = new Map<string, Fn>();
    for (const info of ex.fns) {
      const fn = { key: `${file}::${info.qual}`, file, info };
      // the first definition wins (overloads, re-declarations)
      if (!m.has(info.qual)) m.set(info.qual, fn);
      fnsByKey.set(fn.key, fn);
    }
    byFile.set(file, m);
    for (const c of ex.classes) {
      classes.set(c.name, [...(classes.get(c.name) ?? []), { file, info: c }]);
      classIn.set(`${file}::${c.name}`, c);
    }
  }

  const apiCalls = new Map<string, { method: string; path: string; ref: string }[]>();
  for (const f of facts) {
    if (f.kind !== "api-call") continue;
    for (const q of f.inFunctions ?? []) {
      const k = `${f.loc.file}::${q}`;
      apiCalls.set(k, [...(apiCalls.get(k) ?? []), { method: f.method, path: f.path, ref: locRef(f.loc) }]);
    }
  }
  const entities = [...new Set(facts.filter((f): f is Extract<Fact, { kind: "entity" }> => f.kind === "entity").map((f) => f.name))];

  const has = (file: string, qual: string) => byFile.get(file)?.get(qual);
  const imported = (file: string, name: string) => {
    const spec = perFile.get(file)?.imports.get(name);
    return spec ? resolveImport(file, spec) : undefined;
  };
  const classFiles = (file: string, type: string): string[] => {
    const t = type.replace(/<.*$/s, "").replace(/\[\]$/, "").trim();
    const viaImport = imported(file, t);
    if (viaImport) return [viaImport];
    if (classIn.has(`${file}::${t}`)) return [file];
    const all = classes.get(t) ?? [];
    return all.length === 1 ? [all[0]!.file] : [];
  };
  const classMethod = (file: string, type: string, method: string): Fn[] => {
    const t = type.replace(/<.*$/s, "").trim();
    return classFiles(file, t)
      .map((f) => has(f, `${t}.${method}`))
      .filter((x): x is Fn => !!x);
  };
  /** Functions of a module that `x.m()` can mean: `x.m` (object literal), a top-level `m` (named/CommonJS export), or a single class method `*.m` (default-exported instance). */
  const moduleMember = (target: string, owner: string, method: string): Fn[] => {
    const direct = has(target, `${owner}.${method}`) ?? has(target, method);
    if (direct) return [direct];
    const cands = [...(byFile.get(target)?.values() ?? [])].filter((f) => f.info.qual.endsWith(`.${method}`) && f.info.qual.split(".").length === 2);
    return cands.length === 1 ? cands : [];
  };

  function resolve(file: string, scope: { qual?: string; cls?: string }, ref: CallRef): Fn[] {
    const m = ref.method;
    const recv = ref.recv;
    if (!recv) {
      // nested scopes first: Outer.inner, then top level, then the class (Angular template calls), then imports
      const parts = scope.qual ? scope.qual.split(".") : [];
      for (let i = parts.length; i >= 0; i--) {
        const hit = has(file, [...parts.slice(0, i), m].join("."));
        if (hit && hit.key !== `${file}::${scope.qual}`) return [hit];
      }
      if (scope.cls) {
        const hit = has(file, `${scope.cls}.${m}`);
        if (hit) return [hit];
      }
      const target = imported(file, m);
      if (target) {
        const hit = has(target, m) ?? has(target, "default");
        return hit ? [hit] : moduleMember(target, m, m);
      }
      return [];
    }
    if (recv === "this") return scope.cls ? classMethod(file, scope.cls, m) : [];
    // Redux: this.props.onSubmit() / props.onSubmit() is the mapDispatchToProps entry of the connected component
    if (recv === "props" || recv === "this.props") {
      const hit = has(file, `mapDispatchToProps.${m}`) ?? has(file, m);
      return hit && hit.key !== `${file}::${scope.qual}` ? [hit] : [];
    }
    const field = recv.match(/^this\.(\w+)$/)?.[1];
    if (field) {
      const type = scope.cls ? (classIn.get(`${file}::${scope.cls}`) ?? classes.get(scope.cls)?.[0]?.info)?.fields[field] : undefined;
      return type ? classMethod(file, type, m) : [];
    }
    if (/^[A-Za-z_$][\w$]*$/.test(recv)) {
      const local = has(file, `${recv}.${m}`);
      if (local) return [local];
      const target = imported(file, recv);
      if (target) return moduleMember(target, recv, m);
      if (classes.has(recv)) return classMethod(file, recv, m);
    }
    // agent.Articles.del(): an object exported by an imported module
    const nested = recv.match(/^([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)$/);
    if (nested) {
      const target = imported(file, nested[1]!);
      const hit = target ? has(target, `${nested[2]}.${m}`) : has(file, `${nested[2]}.${m}`);
      if (hit) return [hit];
    }
    return [];
  }

  /** Calls through a path-taking helper: the caller's argument is the path. */
  function viaHelper(fn: Fn, ref: CallRef, callerFile: string): Reach["calls"] {
    const out: Reach["calls"] = [];
    for (const h of fn.info.http) {
      const arg = ref.args?.[h.index];
      if (typeof arg !== "string") continue;
      const path = h.template.replace("${" + h.param + "}", arg).replace(/^\$\{[^}]*\}(?=\/)/, "");
      const m = h.methodParam !== undefined ? ref.args?.[h.methodParam] : undefined;
      const method = typeof m === "string" && /^[a-z]+$/i.test(m) ? m.toUpperCase() : (h.methodFromCaller && ref.httpMethod) || h.method;
      if (path.startsWith("/") || /^https?:\/\//.test(path)) out.push({ method, path, ref: `${callerFile}#L${ref.line}-L${ref.line}` });
    }
    return out;
  }

  // helpers that wrap helpers: `write(path, method, body) { return this.api.request(path, { method, body }) }`,
  // `all(request, path) => request(path)`. A function passing its own parameter as a helper's path is a helper too.
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    // only calls whose name is a path-taking helper's name can make a new helper: resolve just those
    const helperNames = new Set<string>();
    for (const fns of byFile.values()) for (const f of fns.values()) if (f.info.http.length) helperNames.add(f.info.qual.split(".").pop()!);
    if (!helperNames.size) break;
    for (const fns of byFile.values())
      for (const fn of fns.values()) {
        const params = fn.info.params;
        if (!params.length) continue;
        for (const ref of fn.info.calls) {
          if (!ref.argIdents || !helperNames.has(ref.method)) continue;
          for (const t of resolve(fn.file, { qual: fn.info.qual, cls: fn.info.cls }, ref)) {
            if (t.key === fn.key) continue;
            for (const h of t.info.http) {
              const p = ref.argIdents[h.index];
              if (!p || !params.includes(p)) continue;
              const template = h.template.replace("${" + h.param + "}", "${" + p + "}");
              if (fn.info.http.some((x) => x.template === template)) continue;
              const fixed = h.methodParam !== undefined ? ref.args?.[h.methodParam] : h.methodFromCaller ? ref.httpMethod : undefined;
              const via = h.methodParam !== undefined ? ref.argIdents[h.methodParam] : h.methodFromCaller ? ref.methodIdent : undefined;
              const entry: FnInfo["http"][number] = { method: typeof fixed === "string" ? fixed.toUpperCase() : h.method, template, param: p, index: params.indexOf(p) };
              if (via && params.includes(via)) entry.methodParam = params.indexOf(via);
              else if (h.methodFromCaller && !fixed && !ref.methodIdent) entry.methodFromCaller = true;
              fn.info.http.push(entry);
              changed = true;
            }
          }
        }
      }
    if (!changed) break;
  }

  function reach(file: string, scope: { qual?: string; cls?: string }, start: CallRef[], self?: Fn): Reach {
    const chain: string[] = [];
    const chainLocs: Reach["chainLocs"] = [];
    const seen = new Set<string>();
    const calls: Reach["calls"] = [];
    const reactions: Reaction[] = [];
    const data: DataAccess[] = [];
    const queue: { fn: Fn; depth: number }[] = [];
    const visit = (fn: Fn, depth: number) => {
      if (seen.has(fn.key) || seen.size >= MAX_FNS) return;
      seen.add(fn.key);
      chain.push(fn.info.qual);
      chainLocs.push(fn.info.loc);
      queue.push({ fn, depth });
    };
    const collectData = (f: string, cls: string | undefined, refs: CallRef[]) => {
      for (const r of refs) {
        const d = dataAccess(f, cls, r);
        if (d && !data.some((x) => x.entity === d.entity && x.op === d.op && x.call === d.call)) data.push(d);
      }
    };
    // `requests.del(…)` looks like an HTTP client by name, but when it resolves to a helper in the repo the
    // helper's own call (with its base URL) is the real one: one call per call site, the helper's wins
    const site = (ref: string) => ref.replace(/-L\d+$/, "");
    const helperSites = new Set<string>();
    const addCalls = (cs: Reach["calls"], fromHelper = false) => {
      for (const c of cs) {
        if (fromHelper) {
          helperSites.add(site(c.ref));
          for (let i = calls.length - 1; i >= 0; i--) if (site(calls[i]!.ref) === site(c.ref) && !calls[i]!.helper) calls.splice(i, 1);
        } else if (helperSites.has(site(c.ref))) continue;
        if (!calls.some((x) => x.ref === c.ref && x.path === c.path)) calls.push(fromHelper ? { ...c, helper: true } : c);
      }
    };
    if (self) visit(self, 0);
    else {
      collectData(file, scope.cls, start);
      for (const ref of start)
        for (const fn of resolve(file, scope, ref)) {
          addCalls(viaHelper(fn, ref, file), true);
          visit(fn, 1);
        }
    }
    while (queue.length) {
      const { fn, depth } = queue.shift()!;
      addCalls(apiCalls.get(fn.key) ?? []);
      for (const r of fn.info.reactions) if (!reactions.some((x) => x.kind === r.kind && x.text === r.text && x.branch === r.branch)) reactions.push(r);
      collectData(fn.file, fn.info.cls, fn.info.calls);
      for (const q of fn.info.sql) {
        const hit = data.find((x) => x.entity === q.table && x.op === q.op && x.call === q.via);
        if (hit) hit.columns = [...new Set([...(hit.columns ?? []), ...q.columns])];
        else data.push({ entity: q.table, op: q.op, call: q.via, ref: `${fn.file}#L${q.line}-L${q.line}`, ...(q.columns.length ? { columns: q.columns } : {}) });
      }
      if (depth >= MAX_DEPTH) continue;
      for (const ref of fn.info.calls)
        for (const next of resolve(fn.file, { qual: fn.info.qual, cls: fn.info.cls }, ref)) {
          // every call site of a helper gives its own path, even when the helper was already visited
          addCalls(viaHelper(next, ref, fn.file), true);
          visit(next, depth + 1);
        }
    }
    return { chain, ...(chainLocs.length ? { chainLocs } : {}), calls: calls.map(({ helper: _h, ...c }) => c), reactions, data };
  }

  /** `Order.find`, `OrderModel.create`, `prisma.order.update`, `db.Order.findAll`, `this.repo.save` (Repository<Order>). */
  function dataAccess(file: string, cls: string | undefined, r: CallRef): DataAccess | undefined {
    if (!r.recv) return undefined;
    const recv = r.recv;
    // TypeORM query builders and repositories reached by a call: `this.repo.createQueryBuilder("o").where(…).getMany()`,
    // `getRepository(Order).find()`, `this.dataSource.createQueryBuilder().insert().into(Order).values(…).execute()`
    if (recv.includes("(")) {
      // only the call that runs the query counts: `.execute()`, `.getMany()`, `.save()`; not `.where()` after `.delete()`
      const isWrite = (r.method === "execute" && QB_WRITE.test(recv)) || WRITE_METHODS.has(r.method);
      const isRead = READ_METHODS.has(r.method) || r.method === "execute";
      if (!isWrite && !isRead) return undefined;
      let entity: string | undefined;
      for (const m of recv.matchAll(QB_ENTITY)) entity = entities.find((e) => e === m[1]) ?? entity;
      if (!entity) {
        const base = recv.slice(0, recv.indexOf("(")).replace(/\.\w+$/, "");
        entity = repoEntity(file, cls, base);
      }
      return entity ? { entity, op: isWrite ? "write" : "read", call: `${recv.replace(/\(.*$/, "")}(…).${r.method}`, ref: `${file}#L${r.line}-L${r.line}` } : undefined;
    }
    const op = READ_METHODS.has(r.method) ? "read" : WRITE_METHODS.has(r.method) ? "write" : undefined;
    if (!op) return undefined;
    // EntityManager: the entity is the first argument
    if (MANAGER_RECV.test(recv) && r.arg0) {
      const entity = entities.find((e) => e === r.arg0);
      if (entity) return { entity, op, call: `${recv}.${r.method}`, ref: `${file}#L${r.line}-L${r.line}` };
    }
    const last = recv.split(".").pop()!;
    let entity = entities.find((e) => last === e || last === `${e}Model` || last === `${e}Repository` || last === `${e}Repo`);
    if (!entity && /prisma|(^|\.)db$|models?$/i.test(recv.split(".").slice(0, -1).join("."))) entity = entities.find((e) => last.toLowerCase() === e.toLowerCase());
    entity ??= repoEntity(file, cls, recv);
    return entity ? { entity, op, call: `${recv}.${r.method}`, ref: `${file}#L${r.line}-L${r.line}` } : undefined;
  }

  /** The entity behind a repository receiver: `this.repo` typed `Repository<Order>` / `OrderRepository`, or `ordersRepository`. */
  function repoEntity(file: string, cls: string | undefined, recv: string): string | undefined {
    const last = recv.split(".").pop()!;
    let entity = entities.find((e) => last === e || last === `${e}Model` || last === `${e}Repository` || last === `${e}Repo`);
    if (!entity) {
      const field = recv.match(/^this\.(\w+)$/)?.[1];
      const type = field && cls ? (classIn.get(`${file}::${cls}`) ?? classes.get(cls)?.[0]?.info)?.fields[field] : undefined;
      const generic = type?.match(/<\s*(\w+)\s*>/)?.[1];
      if (generic) entity = entities.find((e) => e === generic);
      if (!entity && type) entity = entities.find((e) => type === `${e}Repository` || type === `${e}Model`);
    }
    // ordersRepository / userRepo (camelCase field names in NestJS services)
    if (!entity) entity = entities.find((e) => new RegExp(`^(this\\.)?${e}s?(Repository|Repo)$`, "i").test(recv));
    return entity;
  }

  for (const f of facts) {
    switch (f.kind) {
      case "endpoint":
        if (f.start?.length) f.reach = reach(f.loc.file, { cls: f.startClass }, f.start);
        break;
      case "interaction": {
        // Angular: template calls are methods of the component class; React: handlers are functions inside the component
        // React class components: handlers are methods of the class too
        const file = f.codeFile ?? f.loc.file;
        const cls = f.framework === "angular" || classIn.has(`${file}::${f.component}`) ? f.component : undefined;
        f.reach = reach(file, { qual: cls ? undefined : `${f.component}.__event`, cls }, f.start);
        break;
      }
      case "component": {
        if (f.framework === "angular" || classIn.has(`${f.loc.file}::${f.name}`)) {
          // everything the class does: ngOnInit loads, handlers, getters
          const file = f.loc.file;
          const methods = [...(byFile.get(file)?.values() ?? [])].filter((x) => x.info.cls === f.name && x.info.qual.split(".").length === 2);
          const merged: Reach = { chain: [], calls: [], reactions: [], data: [] };
          for (const m of methods) {
            const r = reach(file, { cls: f.name }, [], m);
            for (const c of r.calls) if (!merged.calls.some((x) => x.ref === c.ref)) merged.calls.push(c);
          }
          f.reach = merged;
        } else {
          const self = has(f.loc.file, f.name);
          if (self) f.reach = reach(f.loc.file, {}, [], self);
        }
        break;
      }
    }
  }
}
