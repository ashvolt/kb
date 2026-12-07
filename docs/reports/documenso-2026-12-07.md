# Report: kbx on Documenso, code only, with local models

_7 December 2026 · kbx at `b3af033` plus the scanner fixes in this commit · snapshot: [e2e-documenso-2026-12-07](e2e-documenso-2026-12-07/README.md)_

## 1. Verdict

**kbx turned an unfamiliar real-world app into a navigable KB and a first functional spec, from the code alone, on a laptop CPU, with no data leaving the machine.**

- **Code scan (no model), 4 seconds:**
  - 24 endpoints from all 20 API files;
  - 19 pages, 41 components, 9 of 9 database tables, and 13 calls from the UI to the API.
  - Before this run, the scanner listed most Next.js endpoints as `ANY` and showed four settings pages all titled "Settings Page". Both are fixed (section 5).
- **With qwen2.5:7b as writer, the run produced:**
  - 104 plain-language summaries;
  - 32 proposed features, each linked to the endpoint, page or component it came from;
  - 7 generated documents.
- **qwen2.5:14b as critic:**
  - It sent back one page, correctly: that summary credited a child component's API call to its parent.
  - It left 50 advisory notes. Some of them are wrong; one checked by hand was a false alarm.
- **What a reviewer still has to do:**
  - Roughly 24 of the 32 features are usable as they are. The rest are duplicates, technical items or guesses (section 4.2).
  - The BRD stays mostly empty. That is expected: the repo's documents were excluded by request, and no interview was run, so there is no business source.
- **Time:** about 2 h 40 min in total. The scan took 4 s, the writer 83 min and the critic 77 min.

## 2. Setup

| What | Detail |
|---|---|
| Application | Documenso, github.com/Rubriclab/documenso at `517dfec`: a document-signing app built on Next.js 13.2 (pages router), Prisma and Postgres, with Stripe billing. Monorepo with `apps/web` and `packages/*`; 143 code files scanned |
| Excluded | `**/*.md`, `**/*.mdx`, README, CONTRIBUTING, MANIFEST and `docs/`. The code was the only input |
| Not run | Runtime crawl (it needs Postgres and Stripe keys), guided interview, document intake (no documents allowed) |
| Machine | Laptop, Intel i7-1165G7, 16 GB RAM, no GPU. Ollama 0.35.1 on localhost; `llm.localOnly: true` |
| Writer (generator) | `qwen2.5:7b`. Routes: `summarize`, `generate`, `code` |
| Critic (discriminator) | `qwen2.5:14b`. Route: `critique` |
| Settings | Temperature 0 and seed 0, so a rerun gives the same answers |

### How the writer and the critic work together

This works like a GAN, but nothing is trained: two models with different jobs, plus deterministic checks that neither model can override.

1. **The writer proposes.** qwen2.5:7b reads the code facts for each page and writes its summary. It also proposes features for each module from the endpoints, pages and components in it.
2. **Deterministic checks filter the writer's output before anything is written.**
   - Answers that guess ("appears to be"), loop, return code or JSON, or have the wrong length are rejected.
   - A feature must point to something that exists in the code, otherwise it is dropped. This run dropped 13 candidates.
3. **The critic judges.** `kbx verify --critique` gives each summary to qwen2.5:14b together with the page's code facts and relationships. The critic answers "supported", "partly" or "unsupported".
   - "partly" becomes an advisory note on the page.
   - Only "unsupported" moves the page to the review queue (`--strict-critique` makes "partly" count too).
4. **A person decides.**
   - Model-proposed features wait as `proposed` until someone approves them.
   - Pages that were flagged wait as `needs-review`.

The critic is a bigger model than the writer on purpose: in the benchmark, 14b scored 97% against 89% for 7b.

## 3. Commands and output

All outputs are in [the snapshot's `output/` folder](e2e-documenso-2026-12-07/output/).

| # | Command | Time | Result |
|---|---|---|---|
| 1 | `kbx discover` (static) | 4 s | 110 pages created; 8 documents |
| 2 | `kbx discover -p features --enrich` | 83 min | 28 model calls → 52 candidates → 32 proposed, 13 rejected. Summaries: 104 written, 5 not used |
| 3 | `kbx verify --critique` | 77 min | 187 checks: 136 passed, 50 advisory notes, 1 failed → 1 page sent back for review |
| 4 | `kbx review` | – | 32 proposed and 1 needing review |
| 5 | `kbx docs` | < 1 s | 8 documents, all unchanged (a rerun leaves them as they were) |

The five summaries that were not used:
- Four modules: their answers guessed ("appears to be"), so they were rejected. All four modules (Dashboard, 500, Password Reset Tokens, Sessions) have little or no code behind them, so a placeholder is the honest result.
- One component, Logo: the connection to Ollama dropped once while the runner restarted. A retry for this case was added after the run (section 5).

## 4. What came out

### 4.1 Static scan

| Kind | Found | Notes |
|---|---|---|
| Endpoints | 24 | 20 have their real methods, e.g. `POST /api/documents/:param/send` and `DELETE /api/documents/:param/recipients/:param`. The 4 Stripe routes stay `ANY`: they re-export a handler from another package, which the scanner does not follow |
| Pages | 19 | Titled by route where the components share a name: "Settings › Billing", "Settings › Password" |
| Components | 41 | `_app` and `_document` are no longer listed as pages |
| Entities | 9 of 9 | All Prisma models, with their fields |
| Modules | 16 | Grouped by API resource: documents, users, auth, stripe, settings and so on. The 404 and 500 pages each became their own module; this is fixed for the next scan (section 5) |

### 4.2 Proposed features (writer)

32 proposals; all are listed in the [functional spec](e2e-documenso-2026-12-07/kb/_docs/functional-spec.md). The following is from reading through all of them:

| Verdict | Count | Examples |
|---|---|---|
| Good | about 24 | Send a document, Add a recipient to a document, Reset password, View signed document, Initiate Stripe Checkout, View document statistics |
| Duplicate pairs | 3 pairs | "Sign a document" / "Sign document"; "Edit document recipients" / "Manage document recipients"; "Navigate to Home" / "Redirect to home" |
| Technical, not business | 3 | Fetch test sign by ID (a developer endpoint), Redirect users based on session, plus the two 404-page items above |
| Wrong detail | 2 | "Create new user: enables **administrators**…" has no admin check in the code. "Delete a document" also links the delete-field and delete-recipient endpoints |

There are two causes:
- The writer proposes per module, so it does not see that a page and an endpoint describe the same feature.
- Endpoint-level phrasing such as "Get all documents" leaks through.

Both are left to the reviewer for now (section 6).

### 4.3 Summaries (writer) and critique (critic)

- [POST /api/documents/:param/send](e2e-documenso-2026-12-07/kb/api/API-post-api-documents-by-id-send.md):
  - The summary correctly describes the recipient lookup, resend and status codes.
  - The critic's note ("validation of documentId and authentication may be unsupported") is a false alarm: the handler checks both.
  - It is shown as information only, which is why the gate is advisory.
- [ResetPasswordPage](e2e-documenso-2026-12-07/kb/ux/components/CMP-reset-password-page.md):
  - The summary says the page "calls `/api/auth/reset-password`" and "renders a logo and a button". Both belong to its child `ResetPassword`.
  - The critic rejected it, and the page waits in the review queue.
- **Critic scorecard on this run:**
  - 1 hard flag, which was correct.
  - 50 soft notes. Not all were checked; the one checked by hand was wrong.
  - So treat the notes as hints, not findings.

### 4.4 Documents

| Document | State |
|---|---|
| [Functional spec](e2e-documenso-2026-12-07/kb/_docs/functional-spec.md) | 32 features, each with what implements it |
| [LLD](e2e-documenso-2026-12-07/kb/_docs/lld.md) | 893 lines: every endpoint, entity and component with fields and links |
| [HLD](e2e-documenso-2026-12-07/kb/_docs/hld.md), [WBS](e2e-documenso-2026-12-07/kb/_docs/wbs.md), [traceability](e2e-documenso-2026-12-07/kb/_docs/traceability.md), [test strategy](e2e-documenso-2026-12-07/kb/_docs/test-strategy.md) | Generated from the same pages |
| [BRD](e2e-documenso-2026-12-07/kb/_docs/brd.md) | The module list only. Stakeholders, roles, requirements and open questions need a business source (documents, an interview or meeting notes); this run had none by design |

## 5. Bugs found by this run, and fixed

| Problem seen on Documenso | Fix | Test |
|---|---|---|
| Next.js API routes all came out as `ANY` | Methods are read from the handler: keys of `defaultHandler({ GET, POST })`, `req.method !== "POST"` checks, and `switch (req.method)` cases. The result is one endpoint per method, or `ANY` if none is found | static.test: next.js (S-11) |
| `_app` and `_document` were listed as pages | Framework files are skipped | S-12 |
| Four pages titled "Settings Page" | Pages whose titles clash are titled by route ("Settings › Account") | S-13 |
| `404` and `500` became one module each | Error pages share one `errors` module (after the run; not in the snapshot) | S-14 |
| One summary lost to a dropped connection | One retry on connection loss or HTTP 5xx; timeouts are not retried | ollama.test (L-12) |

`pnpm test`: 104 of 104 pass. The static benchmark is still 100% on all four corpora.

## 6. Known issues (not fixed)

- **Re-exported handlers:** these are not followed (the 4 Stripe endpoints stay `ANY`).
- **Duplicate features across a module:** the writer does not merge them. A dedupe step on titles and their implementing nodes would catch the three pairs above.
- **Critic false alarms:** the soft notes are noisy. The critic sees code facts, not the full handler source, so it cannot confirm details that only the source shows.
- **Time:** CPU-only Ollama needs about 2.5 h for an app this size. A GPU, or a smaller critic run (`--strict-critique` off, only on changed pages), would cut this.
- **No runtime check:** pages and endpoints were only checked against the code. A crawl needs a running app with a database.

## Appendix: how to reproduce

```bash
git clone https://github.com/Rubriclab/documenso app && cd app && git checkout 517dfec
kbx init                                  # then use the kbx.config.json from the snapshot
kbx discover                              # static scan
kbx discover -p features --enrich         # writer: qwen2.5:7b
kbx verify --critique                     # critic: qwen2.5:14b
kbx review
kbx docs
```
