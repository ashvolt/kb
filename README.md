# kbx: knowledge-base-driven software delivery

`kbx` builds and maintains a **knowledge base (KB) of an application that everyone can read and edit**: business, stakeholders, managers, business analysts, developers and SDETs. That KB then drives delivery. A change request starts as an edit to the KB (spec-first). Work items are generated from the approved change, code is written against it, and verification brings the KB and the code back into agreement.

```
 INPUTS                         DISCOVERY (pluggable)            KB  (graph = docs, in git)
 code, running app ─────────►  brownfield: scan, crawl     ─┐
 BRD/PRD, meetings,            greenfield: import,          ├─►  as-is KB  ◄── diff ──►  to-be KB
 interviews, templates ─────►  interview, transcripts      ─┘          │      (modernization backlog)
                                                                       │
          ┌──────────────── STUDIO (local; optional team server) ──────┴─────────────────┐
          │ WYSIWYG pages · composed docs (BRD/HLD/LLD/WBS/test) · Mermaid · Excalidraw   │
          │ whiteboard · graph view · board · approvals (git PRs underneath)              │
          └──────────────────────────────────────┬───────────────────────────────────────┘
 SPEC-FIRST:  ① CR = KB edit (proposed) → ② review/approve → ③ PLANNER: diff → epics/stories/tasks
              → export Jira / Azure DevOps / Linear / GitHub → ④ AGENT or dev builds from a context pack
              → ⑤ verify code vs spec → ⑥ sync (verified)
```

## The contract: KB Format Specification

Every module reads and writes one format: **[docs/spec/kb-format.md](docs/spec/kb-format.md)**. That is why each module can be used on its own.

- **The graph is the documentation.** Each node is one Markdown file: the frontmatter is the graph (type, edges, evidence) and the body is the readable page.
- **37 node types** across business, functional, UX/API, architecture, quality, ops, delivery and provenance, plus **23 edge types**.
- **Two lifecycles.** *Truth status* (`proposed → approved → verified`, plus `draft`, `changed`, `stale`…) is separate from *work-item state* (`todo → in-progress → done`).
- **Ownership rules.** Generated and human content coexist: tools rewrite only their own `kbx:auto` blocks and the edges they wrote before, recorded in a committed provenance ledger. Nothing is ever deleted automatically.
- **Composed documents.** BRD, functional spec, HLD, LLD, WBS, traceability matrix and test strategy are Markdown templates with `kbx` query blocks, rendered from the graph.

## Modules

| Package | Use it for | Status |
|---|---|---|
| [`@kbx/spec`](packages/spec) | Ontology, schemas, file store, graph index (impact analysis), reconciliation, validation | ✅ |
| [`@kbx/discovery`](packages/discovery) | Pluggable discovery engine. Built-in `static` plugin (tree-sitter). Load your own plugins by package or path. | ✅ static · ⏳ crawler, discriminator, greenfield intake |
| [`@kbx/docs`](packages/docs) | Composed-document engine and 8 built-in templates (overridable per KB) | ✅ |
| [`@kbx/llm`](packages/llm) | Model adapters (Ollama / LM Studio / vLLM / any OpenAI-compatible, Anthropic), per-task routing, local-only guard | ✅ |
| `@kbx/studio` | Local editor: WYSIWYG, Mermaid, Excalidraw + whiteboard, graph, board, approvals | ⏳ next |
| `@kbx/planner` | KB diff → epics/stories/tasks with context packs; exporters | ⏳ |
| `@kbx/flow` | Spec-first workflow: proposals, approvals, git host adapters (GitHub, GitLab, Azure DevOps, Bitbucket, plain git) | ⏳ |
| `@kbx/agent` | Build from context packs: built-in loop or delegate to Claude Code / Aider / OpenHands | ⏳ |
| [`kbx`](packages/cli) | CLI plus a re-export of every module as an SDK | ✅ |

## Quick start

```bash
pnpm install && pnpm build && pnpm test

cd path/to/your/app
node <kbx>/packages/cli/dist/bin.js init   # kbx.config.json + kb/kb.yaml
kbx discover                               # run discovery plugins → reconcile → render documents
kbx discover --enrich                      # + plain-language summaries from a local LLM
kbx docs --list                            # composed document templates
kbx check                                  # validate against the spec
kbx impact ENT-order                       # blast radius of changing Order
kbx ls -t Endpoint · kbx show PAGE-orders · kbx search export csv · kbx plugins · kbx doctor
```

Try it on the bundled multi-stack sample (React + Express + Mongoose, FastAPI + SQLAlchemy, Spring + JPA): `pnpm demo`, then open `examples/sample-app/kb/index.md`.

## Writing a discovery plugin

```js
// my-plugin.js
import { definePlugin } from "@kbx/discovery";

export default definePlugin({
  id: "discovery.openapi",           // producer id: names its provenance ledger, never change it
  mode: "brownfield",
  description: "Endpoints from openapi.yaml",
  async discover(ctx) {              // ctx: repo, kb (read-only use), workDir, options, llm, log
    return {
      drafts: [{ id: "API-get-orders", type: "Endpoint", title: "GET /orders",
                 attrs: { method: "GET", path: "/orders" }, evidence: { code: ["openapi.yaml#L10-L30"] },
                 blocks: { openapi: { heading: "OpenAPI", content: "…" } } }],
      warnings: [],
    };
  },
});
```

Add `"./my-plugin.js"` to `discovery.plugins` in `kbx.config.json`. The runner reconciles your drafts under your producer id. Your plugin cannot overwrite humans or other plugins, and it can merge into nodes that other plugins also produce.

## Static discovery coverage

| Area | Detected |
|---|---|
| Backend routes | Express/Koa (incl. cross-file `app.use` mounting), NestJS, Next.js app & pages routers, FastAPI / Flask (prefixes, blueprints), Django `urls.py`, Spring `@*Mapping` |
| UI | React components and render tree, react-router routes, Next.js pages |
| FE → BE | `fetch`, axios, `api.*`/`http.*` clients matched to endpoints |
| Data | Mongoose, TypeORM, Prisma, SQLAlchemy, SQLModel, Django, JPA |

The runtime crawler will cover what static analysis cannot see: runtime-built URLs, `window.open` downloads, role-gated UI, feature flags.

## Principles

Local-first and private by default (`llm.localOnly`). Deterministic facts check AI output (generator vs discriminator). Every claim carries evidence (`file#Lx-Ly`). Re-running on unchanged code leaves every file byte-identical, so a git diff of `kb/` is a reliable change signal.
